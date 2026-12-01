use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use chrono::{Duration, TimeZone, Utc};
use hmac::{Hmac, Mac};
use http_body_util::BodyExt;
use sha2::Sha256;
use tower::ServiceExt;
use uuid::Uuid;

use control_plane::build_app;
use control_plane::checkout::{build_checkout_form_params, CreateCheckoutRequest, MockStripeClient};
use control_plane::cron::audit_log::run_audit_log_cycle;
use control_plane::cron::regression::run_regression_cycle;
use control_plane::db::{InMemorySignalRepo, SignalRepo};
use control_plane::diff::compute_scan_diff;
use control_plane::dispatcher::run_once;
use control_plane::dns::{evaluate_dns_posture, MockDnsChecker};
use control_plane::guardrails::{pci_scope_for_platform, validate_observed_copy};
use control_plane::mailer::MockMailer;
use control_plane::models::{
    AgentHeartbeatInput, LiveOpsEvent, NewCustomer, NewRevenueEntry, NewScan, NewScanJob,
    NewTarget, OpsDashboardResponse, Scan, ScanEvidence, ScriptEvidence, SidecarScanResponse,
    TrackerEvidence,
};
use control_plane::pci_csv::build_pci_script_inventory_csv;
use control_plane::sidecar_client::MockSidecarClient;
use control_plane::state::{new_ops_channel, AppConfig, AppState};
use control_plane::storage::ArtifactStorage;
use control_plane::storage::{sign_s3_put_headers, MemoryArtifactStorage};

fn test_config() -> AppConfig {
    AppConfig {
        public_base_url: "https://reports.signalproof.test".to_string(),
        stripe_secret_key: "sk_test_123".to_string(),
        stripe_webhook_secret: "whsec_test_secret".to_string(),
        stripe_price_setup_497: "price_setup_497".to_string(),
        stripe_price_monitor_249: "price_monitor_249".to_string(),
        stripe_price_agency_499: "price_agency_499".to_string(),
        ops_api_token: "ops_secret_token".to_string(),
    }
}

fn sample_scan_response(grade: &str, post_optout: i32) -> SidecarScanResponse {
    SidecarScanResponse {
        grade: grade.to_string(),
        platform: "woocommerce".to_string(),
        cmp_vendor: Some("OneTrust".to_string()),
        opt_out_clicked: true,
        gpc_sent: true,
        pre_consent_tracker_count: 2,
        post_optout_tracker_count: post_optout,
        pci_script_count: 1,
        missing_sri_count: 1,
        csp_present: false,
        mobile_cart_redirect_ok: true,
        health_rules_triggered: 0,
        observed_summary: "Observed 2 pre-consent requests and 1 checkout script without SRI."
            .to_string(),
        evidence: ScanEvidence {
            trackers: vec![TrackerEvidence {
                name: "Meta Pixel".to_string(),
                url: "https://connect.facebook.net/en_US/fbevents.js".to_string(),
                category: "advertising".to_string(),
                phase: if post_optout > 0 {
                    "post_opt_out".to_string()
                } else {
                    "pre_consent".to_string()
                },
                initiator: "https://shop.example.com/".to_string(),
            }],
            scripts: vec![ScriptEvidence {
                url: "https://cdn.example.com/checkout.js".to_string(),
                sha256: "abc123def456".to_string(),
                sri_present: false,
                sri_integrity: None,
                csp_covered: false,
                first_seen_at: "2026-11-30T00:00:00Z".to_string(),
            }],
            csp_header: None,
            health_signals: vec![],
        },
        before_screenshot_key: Some("shots/before.png".to_string()),
        after_screenshot_key: Some("shots/after.png".to_string()),
    }
}

struct TestHarness {
    state: AppState,
    repo: Arc<InMemorySignalRepo>,
    sidecar: Arc<MockSidecarClient>,
    storage: Arc<MemoryArtifactStorage>,
    mailer: Arc<MockMailer>,
    stripe: Arc<MockStripeClient>,
}

fn build_test_harness() -> TestHarness {
    let repo = Arc::new(InMemorySignalRepo::new());
    let sidecar = Arc::new(MockSidecarClient::new(sample_scan_response("A", 1)));
    let mut dns_records = HashMap::new();
    dns_records.insert(
        "shop.example.com".to_string(),
        vec!["v=spf1 include:_spf.google.com ~all".to_string()],
    );
    dns_records.insert(
        "_dmarc.shop.example.com".to_string(),
        vec!["v=DMARC1; p=reject; rua=mailto:dmarc@example.com".to_string()],
    );
    let dns = Arc::new(MockDnsChecker::new(dns_records));
    let storage = Arc::new(MemoryArtifactStorage::new());
    let mailer = Arc::new(MockMailer::new());
    let stripe = Arc::new(MockStripeClient::new());

    let state = AppState {
        config: test_config(),
        repo: repo.clone(),
        sidecar: sidecar.clone(),
        dns,
        storage: storage.clone(),
        mailer: mailer.clone(),
        stripe: stripe.clone(),
        ops_tx: new_ops_channel(),
    };
    TestHarness {
        state,
        repo,
        sidecar,
        storage,
        mailer,
        stripe,
    }
}

fn sign_stripe_body(secret: &str, ts: &str, body: &[u8]) -> String {
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(ts.as_bytes());
    mac.update(b".");
    mac.update(body);
    let hex_sig = hex::encode(mac.finalize().into_bytes());
    format!("t={ts},v1={hex_sig}")
}

#[test]
fn guardrails_and_pci_scope_work() {
    assert!(validate_observed_copy("Observed 2 beacons after opt-out click.").is_ok());
    assert!(validate_observed_copy("This is illegal tracking.").is_err());
    assert!(validate_observed_copy("HIPAA violations detected.").is_err());
    assert!(validate_observed_copy("Unlawful non-compliant script.").is_err());

    assert!(pci_scope_for_platform("woocommerce"));
    assert!(pci_scope_for_platform("Magento"));
    assert!(pci_scope_for_platform("bigcommerce"));
    assert!(pci_scope_for_platform("custom"));
    assert!(!pci_scope_for_platform("shopify"));
}

#[tokio::test]
async fn dns_posture_evaluates_spf_and_dmarc() {
    let mut records = HashMap::new();
    records.insert(
        "strong.example.com".to_string(),
        vec!["v=spf1 include:_spf.google.com ~all".to_string()],
    );
    records.insert(
        "_dmarc.strong.example.com".to_string(),
        vec!["v=DMARC1; p=reject".to_string()],
    );
    records.insert(
        "mod.example.com".to_string(),
        vec!["v=spf1 -all".to_string()],
    );
    records.insert(
        "_dmarc.mod.example.com".to_string(),
        vec!["v=DMARC1; p=none".to_string()],
    );
    let checker = MockDnsChecker::new(records);

    let strong = evaluate_dns_posture(&checker, "strong.example.com").await;
    assert_eq!(strong.email_posture, "strong");
    assert!(strong.spf_record.is_some());
    assert!(strong.dmarc_record.is_some());

    let moderate = evaluate_dns_posture(&checker, "mod.example.com").await;
    assert_eq!(moderate.email_posture, "moderate");

    let weak = evaluate_dns_posture(&checker, "missing.example.com").await;
    assert_eq!(weak.email_posture, "weak");
}

#[test]
fn pci_csv_escapes_rfc4180_and_sanitizes_formulas() {
    let scripts = vec![ScriptEvidence {
        url: "=HYPERLINK(\"http://evil.test\",\"click\")".to_string(),
        sha256: "+deadbeef,123".to_string(),
        sri_present: false,
        sri_integrity: Some("@SUM(1+1)".to_string()),
        csp_covered: true,
        first_seen_at: "-2026-11-30".to_string(),
    }];
    let csv = build_pci_script_inventory_csv("shop.example.com", &scripts);
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(lines.len(), 2);
    assert!(lines[1].contains("\"'=HYPERLINK(\"\"http://evil.test\"\",\"\"click\"\")\""));
    assert!(lines[1].contains("\"'+deadbeef,123\""));
    assert!(lines[1].contains("'@SUM(1+1)"));
    assert!(lines[1].contains("'-2026-11-30"));
}

#[test]
fn s3_sigv4_signature_is_deterministic() {
    let now = Utc.with_ymd_and_hms(2026, 11, 30, 12, 0, 0).unwrap();
    let h1 = sign_s3_put_headers(
        "proj.supabase.co",
        "/storage/v1/s3/signalproof/test.pdf",
        "us-east-1",
        "AKIA123",
        "SECRET456",
        b"pdf-bytes",
        now,
    );
    let h2 = sign_s3_put_headers(
        "proj.supabase.co",
        "/storage/v1/s3/signalproof/test.pdf",
        "us-east-1",
        "AKIA123",
        "SECRET456",
        b"pdf-bytes",
        now,
    );
    assert_eq!(h1.amz_date, "20261130T120000Z");
    assert_eq!(h1.authorization, h2.authorization);
    assert!(h1.authorization.starts_with("AWS4-HMAC-SHA256 Credential=AKIA123/20261130/us-east-1/s3/aws4_request"));
}

#[tokio::test]
async fn report_teaser_vs_unlocked_and_noindex_headers() {
    let h = build_test_harness();
    let target = h
        .repo
        .upsert_target(NewTarget {
            domain: "shop.example.com".to_string(),
            canonical_url: "https://shop.example.com".to_string(),
            vertical: "ecommerce".to_string(),
            platform: Some("woocommerce".to_string()),
            source: "manual".to_string(),
        })
        .await
        .unwrap();

    let scan = h
        .repo
        .insert_scan(NewScan {
            target_id: target.id,
            report_token: "rpt_teaser_1".to_string(),
            scan_kind: "initial".to_string(),
            parent_scan_id: None,
            grade: "A".to_string(),
            unlocked: false,
            customer_id: None,
            platform: "woocommerce".to_string(),
            pci_merchant_managed: true,
            cmp_vendor: Some("OneTrust".to_string()),
            opt_out_clicked: true,
            gpc_sent: true,
            pre_consent_tracker_count: 2,
            post_optout_tracker_count: 1,
            pci_script_count: 1,
            missing_sri_count: 1,
            csp_present: false,
            mobile_cart_redirect_ok: true,
            health_rules_triggered: 0,
            observed_summary: "Observed 2 pre-consent requests.".to_string(),
            evidence_json: serde_json::to_value(sample_scan_response("A", 1).evidence).unwrap(),
            before_screenshot_key: None,
            after_screenshot_key: None,
        })
        .await
        .unwrap();

    let app = build_app(h.state.clone());

    // Exercise POST /api/checkout/session
    let checkout_res = app
        .clone()
        .oneshot(
            Request::post("/api/checkout/session")
                .header("Content-Type", "application/json")
                .body(Body::from(
                    r#"{"plan":"option_a","report_token":"rpt_pay_1","customer_email":"buyer@example.com"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(checkout_res.status(), StatusCode::OK);
    assert_eq!(h.stripe.captured_params.read().await.len(), 1);

    // Teaser mode
    let resp = app
        .clone()
        .oneshot(Request::get("/r/rpt_teaser_1").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(resp.headers()["X-Robots-Tag"], "noindex, nofollow");
    assert_eq!(resp.headers()["Referrer-Policy"], "no-referrer");
    let body = String::from_utf8(resp.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(body.contains("<meta name=\"robots\" content=\"noindex, nofollow\">"));
    assert!(body.contains("[Redacted"));
    assert!(!body.contains("abc123def456"));
    assert!(body.contains("$497 One-Time"));
    assert!(body.contains("$499/mo 15-Site Agency"));
    assert!(validate_observed_copy(&body).is_ok());

    // 404 also has noindex
    let not_found = app
        .clone()
        .oneshot(Request::get("/r/missing_token").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(not_found.status(), StatusCode::NOT_FOUND);
    assert_eq!(not_found.headers()["X-Robots-Tag"], "noindex, nofollow");

    // Unlock and re-fetch
    let cust = h
        .repo
        .upsert_customer(NewCustomer {
            email: "buyer@example.com".to_string(),
            company_name: None,
            stripe_customer_id: None,
            stripe_subscription_id: None,
            plan_tier: "single_setup_497".to_string(),
            subscription_status: "active".to_string(),
            portal_api_token: "tok_1".to_string(),
            max_domains: 1,
            trial_ends_at: None,
        })
        .await
        .unwrap();
    h.repo
        .unlock_scan(
            &scan.report_token,
            cust.id,
            Some("reports/rpt_teaser_1/fix_pack.pdf"),
            Some("reports/rpt_teaser_1/pci_script_inventory.csv"),
        )
        .await
        .unwrap();

    let unlocked_resp = app
        .oneshot(Request::get("/r/rpt_teaser_1").body(Body::empty()).unwrap())
        .await
        .unwrap();
    let unlocked_body = String::from_utf8(
        unlocked_resp
            .into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .to_vec(),
    )
    .unwrap();
    assert!(unlocked_body.contains("abc123def456"));
    assert!(unlocked_body.contains("1-Click Verify-Fix"));
    assert!(unlocked_body.contains("Download Fix Pack PDF"));
    assert!(validate_observed_copy(&unlocked_body).is_ok());
}

#[tokio::test]
async fn stripe_checkout_option_a_and_webhook_idempotency() {
    let h = build_test_harness();
    let cfg = test_config();
    let (tier, params) = build_checkout_form_params(
        &cfg,
        &CreateCheckoutRequest {
            plan: "option_a".to_string(),
            report_token: Some("rpt_pay_1".to_string()),
            customer_email: Some("buyer@example.com".to_string()),
            success_url: None,
            cancel_url: None,
        },
    )
    .unwrap();
    assert_eq!(tier, "single_setup_497");
    assert!(params.contains(&("subscription_data[trial_period_days]".to_string(), "30".to_string())));
    assert!(params.contains(&("line_items[0][price]".to_string(), "price_setup_497".to_string())));
    assert!(params.contains(&("line_items[1][price]".to_string(), "price_monitor_249".to_string())));

    // Seed target + scan
    let target = h
        .repo
        .upsert_target(NewTarget {
            domain: "pay.example.com".to_string(),
            canonical_url: "https://pay.example.com".to_string(),
            vertical: "ecommerce".to_string(),
            platform: Some("woocommerce".to_string()),
            source: "manual".to_string(),
        })
        .await
        .unwrap();
    h.repo
        .insert_scan(NewScan {
            target_id: target.id,
            report_token: "rpt_pay_1".to_string(),
            scan_kind: "initial".to_string(),
            parent_scan_id: None,
            grade: "A".to_string(),
            unlocked: false,
            customer_id: None,
            platform: "woocommerce".to_string(),
            pci_merchant_managed: true,
            cmp_vendor: None,
            opt_out_clicked: true,
            gpc_sent: true,
            pre_consent_tracker_count: 1,
            post_optout_tracker_count: 1,
            pci_script_count: 1,
            missing_sri_count: 1,
            csp_present: false,
            mobile_cart_redirect_ok: true,
            health_rules_triggered: 0,
            observed_summary: "Observed 1 checkout script without SRI.".to_string(),
            evidence_json: serde_json::to_value(sample_scan_response("A", 1).evidence).unwrap(),
            before_screenshot_key: None,
            after_screenshot_key: None,
        })
        .await
        .unwrap();

    let payload = serde_json::json!({
        "id": "evt_test_1",
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "customer": "cus_123",
                "subscription": "sub_123",
                "customer_details": { "email": "buyer@example.com" },
                "metadata": {
                    "plan_tier": "single_setup_497",
                    "report_token": "rpt_pay_1"
                }
            }
        }
    });
    let raw = serde_json::to_vec(&payload).unwrap();
    let sig = sign_stripe_body(&cfg.stripe_webhook_secret, "1700000000", &raw);

    let app = build_app(h.state.clone());

    // Exercise POST /api/checkout/session
    let checkout_res = app
        .clone()
        .oneshot(
            Request::post("/api/checkout/session")
                .header("Content-Type", "application/json")
                .body(Body::from(
                    r#"{"plan":"option_a","report_token":"rpt_pay_1","customer_email":"buyer@example.com"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(checkout_res.status(), StatusCode::OK);
    assert_eq!(h.stripe.captured_params.read().await.len(), 1);

    // First delivery unlocks report, uploads PDF + CSV, sends email
    let r1 = app
        .clone()
        .oneshot(
            Request::post("/api/webhooks/stripe")
                .header("Stripe-Signature", &sig)
                .body(Body::from(raw.clone()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r1.status(), StatusCode::OK);
    let swt = h.repo.get_scan_by_token("rpt_pay_1").await.unwrap().unwrap();
    assert!(swt.scan.unlocked);
    assert!(h.storage.get("reports/rpt_pay_1/fix_pack.pdf").await.is_some());
    assert!(h.storage.get("reports/rpt_pay_1/pci_script_inventory.csv").await.is_some());
    assert_eq!(h.mailer.sent_messages().await.len(), 1);

    // Duplicate delivery is idempotent (no second email)
    let r2 = app
        .clone()
        .oneshot(
            Request::post("/api/webhooks/stripe")
                .header("Stripe-Signature", &sig)
                .body(Body::from(raw))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r2.status(), StatusCode::OK);
    let body2: serde_json::Value =
        serde_json::from_slice(&r2.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body2["duplicate"], true);
    assert_eq!(h.mailer.sent_messages().await.len(), 1);

    // 1-Click Verify-Fix generates Proof-of-Fix PDF
    h.sidecar
        .set_scan_response(sample_scan_response("Clean", 0))
        .await;
    let verify_resp = app
        .oneshot(
            Request::post("/api/verify/rpt_pay_1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(verify_resp.status(), StatusCode::OK);
    assert!(h.storage.get("reports/rpt_pay_1/proof_of_fix.pdf").await.is_some());
}

#[tokio::test]
async fn dispatcher_regression_diff_and_audit_log_work() {
    let h = build_test_harness();
    let target = h
        .repo
        .upsert_target(NewTarget {
            domain: "shop.example.com".to_string(),
            canonical_url: "https://shop.example.com".to_string(),
            vertical: "ecommerce".to_string(),
            platform: Some("woocommerce".to_string()),
            source: "manual".to_string(),
        })
        .await
        .unwrap();

    h.repo
        .enqueue_scan_job(NewScanJob {
            target_id: target.id,
            job_type: "initial_scan".to_string(),
            priority: 10,
            health_data_mode: false,
            parent_scan_id: None,
        })
        .await
        .unwrap();

    assert!(run_once(&h.state, "worker-test").await.unwrap());
    assert!(!run_once(&h.state, "worker-test").await.unwrap());

    // Test compute_scan_diff directly
    let prev = Scan {
        id: Uuid::new_v4(),
        target_id: target.id,
        report_token: "t1".to_string(),
        scan_kind: "initial".to_string(),
        parent_scan_id: None,
        grade: "Clean".to_string(),
        unlocked: true,
        customer_id: None,
        platform: "woocommerce".to_string(),
        pci_merchant_managed: true,
        cmp_vendor: None,
        opt_out_clicked: true,
        gpc_sent: true,
        pre_consent_tracker_count: 0,
        post_optout_tracker_count: 0,
        pci_script_count: 1,
        missing_sri_count: 0,
        csp_present: true,
        mobile_cart_redirect_ok: true,
        health_rules_triggered: 0,
        observed_summary: "Clean".to_string(),
        evidence_json: serde_json::json!({
            "trackers": [],
            "scripts": [{ "url": "https://cdn/a.js", "sha256": "aaa", "sri_present": true, "csp_covered": true }]
        }),
        before_screenshot_key: None,
        after_screenshot_key: None,
        fix_pack_pdf_key: None,
        pci_csv_key: None,
        proof_of_fix_pdf_key: None,
        scanned_at: Utc::now(),
    };
    let mut curr = prev.clone();
    curr.csp_present = false;
    curr.evidence_json = serde_json::json!({
        "trackers": [{ "name": "Pixel", "url": "https://ad.test/p.js", "category": "ad", "phase": "post_opt_out", "initiator": "" }],
        "scripts": [
            { "url": "https://cdn/a.js", "sha256": "bbb", "sri_present": false, "csp_covered": false },
            { "url": "https://cdn/new.js", "sha256": "ccc", "sri_present": false, "csp_covered": false }
        ]
    });
    let diff = compute_scan_diff(&prev, &curr, Some("strong"), Some("weak"));
    assert!(diff.has_regression);
    assert_eq!(diff.new_post_optout_trackers.len(), 1);
    assert_eq!(diff.new_scripts.len(), 1);
    assert_eq!(diff.mutated_script_hashes.len(), 1);
    assert_eq!(diff.removed_sri_scripts.len(), 1);
    assert!(diff.csp_removed);
    assert!(diff.dns_downgraded);

    // Enroll monitored domain with past next_check_at so regression cron picks it up
    let cust = h
        .repo
        .upsert_customer(NewCustomer {
            email: "mon@example.com".to_string(),
            company_name: None,
            stripe_customer_id: None,
            stripe_subscription_id: None,
            plan_tier: "single_monitor_249".to_string(),
            subscription_status: "active".to_string(),
            portal_api_token: "mon_tok".to_string(),
            max_domains: 1,
            trial_ends_at: None,
        })
        .await
        .unwrap();
    let baseline = h
        .repo
        .insert_scan(NewScan {
            target_id: target.id,
            report_token: "rpt_base".to_string(),
            scan_kind: "initial".to_string(),
            parent_scan_id: None,
            grade: "Clean".to_string(),
            unlocked: true,
            customer_id: Some(cust.id),
            platform: "woocommerce".to_string(),
            pci_merchant_managed: true,
            cmp_vendor: None,
            opt_out_clicked: true,
            gpc_sent: true,
            pre_consent_tracker_count: 0,
            post_optout_tracker_count: 0,
            pci_script_count: 0,
            missing_sri_count: 0,
            csp_present: true,
            mobile_cart_redirect_ok: true,
            health_rules_triggered: 0,
            observed_summary: "Clean baseline.".to_string(),
            evidence_json: serde_json::json!({}),
            before_screenshot_key: None,
            after_screenshot_key: None,
        })
        .await
        .unwrap();
    let m = h
        .repo
        .enroll_monitored_domain(cust.id, target.id, Some(baseline.id), Some("mon@example.com"))
        .await
        .unwrap();
    h.repo
        .mark_monitored_domain_checked(m.id, baseline.id, Utc::now() - Duration::minutes(1))
        .await
        .unwrap();

    let processed = run_regression_cycle(&h.state).await.unwrap();
    assert_eq!(processed, 1);
    assert_eq!(h.mailer.sent_messages().await.len(), 1);

    let audits = run_audit_log_cycle(&h.state).await.unwrap();
    assert_eq!(audits, 1);
    let period = Utc::now().format("%Y-%m").to_string();
    assert!(h.storage.get(&format!("audit-logs/{}/{period}.pdf", cust.id)).await.is_some());
}

#[tokio::test]
async fn ops_and_portal_enforce_auth_and_15_domain_cap() {
    let h = build_test_harness();
    let agency = h
        .repo
        .upsert_customer(NewCustomer {
            email: "agency@example.com".to_string(),
            company_name: Some("Agency Co".to_string()),
            stripe_customer_id: None,
            stripe_subscription_id: None,
            plan_tier: "agency_499".to_string(),
            subscription_status: "active".to_string(),
            portal_api_token: "agency_tok_123".to_string(),
            max_domains: 15,
            trial_ends_at: None,
        })
        .await
        .unwrap();

    let app = build_app(h.state.clone());

    // Exercise POST /api/checkout/session
    let checkout_res = app
        .clone()
        .oneshot(
            Request::post("/api/checkout/session")
                .header("Content-Type", "application/json")
                .body(Body::from(
                    r#"{"plan":"option_a","report_token":"rpt_pay_1","customer_email":"buyer@example.com"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(checkout_res.status(), StatusCode::OK);
    assert_eq!(h.stripe.captured_params.read().await.len(), 1);

    // Ops requires token
    let unauth = app
        .clone()
        .oneshot(Request::get("/api/ops/overview").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

    let auth_ok = app
        .clone()
        .oneshot(
            Request::get("/api/ops/overview")
                .header("Authorization", "Bearer ops_secret_token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(auth_ok.status(), StatusCode::OK);

    // Add 15 domains -> OK; 16th -> 403 Forbidden
    let mut last_monitored_id = String::new();
    for i in 0..15 {
        let body = serde_json::json!({ "domain": format!("site{i}.example.com") });
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/portal/domains")
                    .header("Authorization", "Bearer agency_tok_123")
                    .header("Content-Type", "application/json")
                    .body(Body::from(body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::CREATED);
        let json: serde_json::Value =
            serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
        last_monitored_id = json["monitored_id"].as_str().unwrap().to_string();
    }

    let over_cap = app
        .clone()
        .oneshot(
            Request::post("/api/portal/domains")
                .header("Authorization", "Bearer agency_tok_123")
                .header("Content-Type", "application/json")
                .body(Body::from(r#"{"domain":"site16.example.com"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(over_cap.status(), StatusCode::FORBIDDEN);

    let rescan = app
        .oneshot(
            Request::post(format!("/api/portal/domains/{last_monitored_id}/rescan"))
                .header("Authorization", "Bearer agency_tok_123")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(rescan.status(), StatusCode::ACCEPTED);
    assert_eq!(h.repo.count_customer_domains(agency.id).await.unwrap(), 15);
}

#[tokio::test]
async fn ops_agent_heartbeats_controls_and_dashboard_work() {
    let h = build_test_harness();
    let mut rx = h.state.ops_tx.subscribe();
    let app = build_app(h.state);

    let hb1 = AgentHeartbeatInput {
        agent_name: "prospecting-agent".to_string(),
        agent_kind: "revenue".to_string(),
        status: "running".to_string(),
        current_task: "Scanning Shopify leads".to_string(),
        current_step: "step 1/3".to_string(),
        progress_pct: 35,
        repo_or_domain: "shop.example.com".to_string(),
        session_id: "sess_001".to_string(),
        metrics_json: serde_json::json!({ "scanned": 12 }),
        error_message: None,
    };

    let res = app
        .clone()
        .oneshot(
            Request::post("/api/ops/agents/heartbeat")
                .header("Authorization", "Bearer ops_secret_token")
                .header("Content-Type", "application/json")
                .body(Body::from(serde_json::to_string(&hb1).unwrap()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let ev = rx.try_recv().unwrap();
    assert!(matches!(ev, LiveOpsEvent::AgentHeartbeat(_)));

    let hb2 = AgentHeartbeatInput {
        status: "completed".to_string(),
        progress_pct: 100,
        ..hb1
    };
    let res2 = app
        .clone()
        .oneshot(
            Request::post("/api/ops/agents/heartbeat")
                .header("Authorization", "Bearer ops_secret_token")
                .header("Content-Type", "application/json")
                .body(Body::from(serde_json::to_string(&hb2).unwrap()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res2.status(), StatusCode::OK);
    let _ = rx.try_recv().unwrap();

    // Pause, then resume + reset bounce breaker
    let pause_res = app
        .clone()
        .oneshot(
            Request::post("/api/ops/agents/prospecting-agent/control")
                .header("Authorization", "Bearer ops_secret_token")
                .header("Content-Type", "application/json")
                .body(Body::from(r#"{"paused":true,"updated_by":"kendall"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(pause_res.status(), StatusCode::OK);
    assert!(matches!(rx.try_recv().unwrap(), LiveOpsEvent::AgentControl(c) if c.paused));

    let resume_res = app
        .clone()
        .oneshot(
            Request::post("/api/ops/agents/prospecting-agent/control")
                .header("Authorization", "Bearer ops_secret_token")
                .header("Content-Type", "application/json")
                .body(Body::from(
                    r#"{"paused":false,"reset_bounce_breaker":true,"updated_by":"kendall"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resume_res.status(), StatusCode::OK);
    assert!(matches!(
        rx.try_recv().unwrap(),
        LiveOpsEvent::AgentControl(c) if !c.paused && !c.bounce_breaker_tripped
    ));

    let dash_res = app
        .oneshot(
            Request::get("/api/ops/dashboard")
                .header("Authorization", "Bearer ops_secret_token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dash_res.status(), StatusCode::OK);
    let dash: OpsDashboardResponse =
        serde_json::from_slice(&dash_res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(dash.agent_runs.len(), 1);
    assert_eq!(dash.agent_runs[0].status, "completed");
    assert_eq!(dash.agent_controls.len(), 1);
    assert!(!dash.agent_controls[0].paused);
}

#[tokio::test]
async fn ops_revenue_ledger_math_webhooks_sync_and_stream_auth() {
    let h = build_test_harness();
    let app = build_app(h.state.clone());

    // Insert setup, monitor, agency, refund, failed_payment
    h.repo
        .insert_revenue_entry(NewRevenueEntry {
            stripe_event_id: Some("evt_setup_1".to_string()),
            stripe_object_id: "cs_1".to_string(),
            customer_email: "a@example.com".to_string(),
            plan_tier: "single_setup_497".to_string(),
            event_kind: "setup_497".to_string(),
            amount_cents: 49_700,
            currency: "usd".to_string(),
            metadata: serde_json::json!({}),
        })
        .await
        .unwrap();
    h.repo
        .insert_revenue_entry(NewRevenueEntry {
            stripe_event_id: Some("evt_mon_1".to_string()),
            stripe_object_id: "in_1".to_string(),
            customer_email: "b@example.com".to_string(),
            plan_tier: "monitor_249".to_string(),
            event_kind: "monitor_249".to_string(),
            amount_cents: 24_900,
            currency: "usd".to_string(),
            metadata: serde_json::json!({}),
        })
        .await
        .unwrap();
    h.repo
        .insert_revenue_entry(NewRevenueEntry {
            stripe_event_id: Some("evt_ag_1".to_string()),
            stripe_object_id: "in_2".to_string(),
            customer_email: "c@example.com".to_string(),
            plan_tier: "agency_499".to_string(),
            event_kind: "agency_499".to_string(),
            amount_cents: 49_900,
            currency: "usd".to_string(),
            metadata: serde_json::json!({}),
        })
        .await
        .unwrap();

    // Webhook: invoice.payment_failed + charge.refunded
    let failed_evt = serde_json::json!({
        "id": "evt_fail_1",
        "type": "invoice.payment_failed",
        "data": { "object": { "id": "in_fail", "customer_email": "d@example.com", "amount_due": 24900, "currency": "usd" } }
    })
    .to_string();
    let sig_fail = sign_stripe_body("whsec_test_secret", "1700000001", failed_evt.as_bytes());
    let fail_res = app
        .clone()
        .oneshot(
            Request::post("/api/webhooks/stripe")
                .header("Stripe-Signature", sig_fail)
                .body(Body::from(failed_evt))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(fail_res.status(), StatusCode::OK);

    let refund_evt = serde_json::json!({
        "id": "evt_ref_1",
        "type": "charge.refunded",
        "data": { "object": { "id": "ch_ref", "receipt_email": "a@example.com", "amount_refunded": 10000, "currency": "usd" } }
    })
    .to_string();
    let sig_ref = sign_stripe_body("whsec_test_secret", "1700000002", refund_evt.as_bytes());
    let ref_res = app
        .clone()
        .oneshot(
            Request::post("/api/webhooks/stripe")
                .header("Stripe-Signature", sig_ref)
                .body(Body::from(refund_evt))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ref_res.status(), StatusCode::OK);

    // Stripe sync returns reconciled summary cleanly with placeholder/test key
    let sync_res = app
        .clone()
        .oneshot(
            Request::post("/api/ops/stripe/sync")
                .header("Authorization", "Bearer ops_secret_token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(sync_res.status(), StatusCode::OK);
    let sync_json: serde_json::Value =
        serde_json::from_slice(&sync_res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(sync_json["summary"]["setup_497_cents"], 49_700);
    assert_eq!(sync_json["summary"]["mrr_cents"], 74_800);
    assert_eq!(sync_json["summary"]["refunds_cents"], 10_000);
    assert_eq!(sync_json["summary"]["failed_payments_count"], 1);
    assert_eq!(sync_json["summary"]["net_cash_cents"], 114_500);

    // Stream auth: unauth 401, query token 200, bearer header 200
    let stream_unauth = app
        .clone()
        .oneshot(Request::get("/api/ops/stream").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(stream_unauth.status(), StatusCode::UNAUTHORIZED);

    let stream_q = app
        .clone()
        .oneshot(
            Request::get("/api/ops/stream?token=ops_secret_token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(stream_q.status(), StatusCode::OK);

    let stream_h = app
        .oneshot(
            Request::get("/api/ops/stream")
                .header("Authorization", "Bearer ops_secret_token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(stream_h.status(), StatusCode::OK);
}

#[tokio::test]
async fn artifact_download_billing_portal_and_ops_leads_outreach() {
    let h = build_test_harness();
    let target = h
        .repo
        .upsert_target(NewTarget {
            domain: "store.example.com".to_string(),
            canonical_url: "https://store.example.com".to_string(),
            vertical: "ecommerce".to_string(),
            platform: Some("woocommerce".to_string()),
            source: "harvester".to_string(),
        })
        .await
        .unwrap();

    let scan = h
        .repo
        .insert_scan(NewScan {
            target_id: target.id,
            report_token: "rpt_art_1".to_string(),
            scan_kind: "initial".to_string(),
            parent_scan_id: None,
            grade: "A".to_string(),
            unlocked: false,
            customer_id: None,
            platform: "woocommerce".to_string(),
            pci_merchant_managed: true,
            cmp_vendor: Some("OneTrust".to_string()),
            opt_out_clicked: true,
            gpc_sent: true,
            pre_consent_tracker_count: 2,
            post_optout_tracker_count: 1,
            pci_script_count: 1,
            missing_sri_count: 1,
            csp_present: false,
            mobile_cart_redirect_ok: true,
            health_rules_triggered: 0,
            observed_summary: "Observed 2 pre-consent requests.".to_string(),
            evidence_json: serde_json::to_value(sample_scan_response("A", 1).evidence).unwrap(),
            before_screenshot_key: None,
            after_screenshot_key: None,
        })
        .await
        .unwrap();

    let app = build_app(h.state.clone());

    // Locked: artifact download & billing portal both return 402
    let locked_art = app
        .clone()
        .oneshot(
            Request::get("/r/rpt_art_1/artifacts/fix_pack.pdf")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(locked_art.status(), StatusCode::PAYMENT_REQUIRED);
    assert_eq!(locked_art.headers()["X-Robots-Tag"], "noindex, nofollow");

    let locked_portal = app
        .clone()
        .oneshot(
            Request::post("/api/billing-portal/rpt_art_1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(locked_portal.status(), StatusCode::PAYMENT_REQUIRED);

    // Unlock scan + store artifact + link customer
    let customer = h
        .repo
        .upsert_customer(NewCustomer {
            email: "owner@store.example.com".to_string(),
            company_name: Some("Store Co".to_string()),
            stripe_customer_id: Some("cus_test_portal_1".to_string()),
            stripe_subscription_id: Some("sub_test_portal_1".to_string()),
            plan_tier: "single_setup_497".to_string(),
            subscription_status: "active".to_string(),
            portal_api_token: "portal_tok_art_1".to_string(),
            max_domains: 1,
            trial_ends_at: None,
        })
        .await
        .unwrap();
    let pdf_bytes = b"%PDF-1.4\n%SignalProof Fix Pack\n".to_vec();
    h.storage
        .put_object("artifacts/rpt_art_1/fix_pack.pdf", "application/pdf", pdf_bytes.clone())
        .await
        .unwrap();
    h.repo
        .unlock_scan(
            &scan.report_token,
            customer.id,
            Some("artifacts/rpt_art_1/fix_pack.pdf"),
            None,
        )
        .await
        .unwrap();

    // Unlocked: artifact download returns 200 + noindex + exact PDF bytes
    let unlocked_art = app
        .clone()
        .oneshot(
            Request::get("/r/rpt_art_1/artifacts/fix_pack.pdf")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unlocked_art.status(), StatusCode::OK);
    assert_eq!(unlocked_art.headers()["X-Robots-Tag"], "noindex, nofollow");
    assert_eq!(unlocked_art.headers()["Content-Type"], "application/pdf");
    let got_bytes = unlocked_art.into_body().collect().await.unwrap().to_bytes().to_vec();
    assert_eq!(got_bytes, pdf_bytes);

    // Unlocked: billing portal returns mock portal_url
    let unlocked_portal = app
        .clone()
        .oneshot(
            Request::post("/api/billing-portal/rpt_art_1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unlocked_portal.status(), StatusCode::OK);
    let portal_json: serde_json::Value = serde_json::from_slice(
        &unlocked_portal.into_body().collect().await.unwrap().to_bytes(),
    )
    .unwrap();
    assert_eq!(
        portal_json["portal_url"],
        "https://billing.stripe.com/p/session/mock_cus_test_portal_1"
    );

    // Ops leads: 401 without auth, 200 with auth & report_url
    let leads_unauth = app
        .clone()
        .oneshot(
            Request::get("/api/ops/leads?grade=A")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(leads_unauth.status(), StatusCode::UNAUTHORIZED);

    let leads_ok = app
        .clone()
        .oneshot(
            Request::get("/api/ops/leads?grade=A")
                .header("Authorization", "Bearer ops_secret_token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(leads_ok.status(), StatusCode::OK);
    let leads_json: serde_json::Value =
        serde_json::from_slice(&leads_ok.into_body().collect().await.unwrap().to_bytes()).unwrap();
    let leads_arr = leads_json.as_array().unwrap();
    assert_eq!(leads_arr.len(), 1);
    assert_eq!(leads_arr[0]["domain"], "store.example.com");
    assert_eq!(leads_arr[0]["report_url"], "https://reports.signalproof.test/r/rpt_art_1");

    // Ops target outreach update persists fields
    let outreach_req = serde_json::json!({
        "enrichment_status": "enriched",
        "contact_email": "cto@store.example.com",
        "contact_name": "Alex Rivera",
        "contact_title": "VP Engineering",
        "sequencer_status": "synced"
    });
    let outreach_res = app
        .oneshot(
            Request::post(format!("/api/ops/targets/{}/outreach", target.id))
                .header("Authorization", "Bearer ops_secret_token")
                .header("Content-Type", "application/json")
                .body(Body::from(outreach_req.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(outreach_res.status(), StatusCode::OK);
    let updated: serde_json::Value = serde_json::from_slice(
        &outreach_res.into_body().collect().await.unwrap().to_bytes(),
    )
    .unwrap();
    assert_eq!(updated["enrichment_status"], "enriched");
    assert_eq!(updated["contact_email"], "cto@store.example.com");
    assert_eq!(updated["contact_name"], "Alex Rivera");
    assert_eq!(updated["contact_title"], "VP Engineering");
    assert_eq!(updated["sequencer_status"], "synced");
}
