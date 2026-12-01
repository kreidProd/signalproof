use chrono::{Duration, Utc};
use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

use control_plane::db::{PgSignalRepo, SignalRepo};
use control_plane::models::{
    AgentHeartbeatInput, NewCustomer, NewRevenueEntry, NewScan, NewScanJob, NewTarget,
};

const DEFAULT_PG_URL: &str = "postgres://signalproof:signalproof@127.0.0.1:55432/signalproof";

#[tokio::test]
async fn pg_skip_locked_and_repo_roundtrip() {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| DEFAULT_PG_URL.to_string());
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&url)
        .await
        .expect("connect to local postgres on 55432");

    let repo = PgSignalRepo::new(pool);
    let suffix = Uuid::new_v4().simple().to_string();

    // 1. Upsert target
    let target = repo
        .upsert_target(NewTarget {
            domain: format!("pgtest-{suffix}.example.com"),
            canonical_url: format!("https://pgtest-{suffix}.example.com"),
            vertical: "ecommerce".to_string(),
            platform: Some("woocommerce".to_string()),
            source: "integration_test".to_string(),
        })
        .await
        .expect("upsert target");
    assert!(target.pci_merchant_managed);

    // 2. Enqueue job & claim via FOR UPDATE SKIP LOCKED
    let job = repo
        .enqueue_scan_job(NewScanJob {
            target_id: target.id,
            job_type: "initial_scan".to_string(),
            priority: 1000,
            health_data_mode: false,
            parent_scan_id: None,
        })
        .await
        .expect("enqueue job");

    let claimed = repo
        .claim_next_scan_job("pg-test-worker")
        .await
        .expect("claim job")
        .expect("at least one queued job");
    assert_eq!(claimed.id, job.id);
    assert_eq!(claimed.status, "running");
    assert_eq!(claimed.attempts, 1);

    // 3. Insert scan & complete job
    let scan = repo
        .insert_scan(NewScan {
            target_id: target.id,
            report_token: format!("rpt_pg_{suffix}"),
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
            pre_consent_tracker_count: 1,
            post_optout_tracker_count: 1,
            pci_script_count: 1,
            missing_sri_count: 1,
            csp_present: false,
            mobile_cart_redirect_ok: true,
            health_rules_triggered: 0,
            observed_summary: "Observed 1 post-opt-out request.".to_string(),
            evidence_json: serde_json::json!({"trackers": [], "scripts": []}),
            before_screenshot_key: None,
            after_screenshot_key: None,
        })
        .await
        .expect("insert scan");

    repo.complete_scan_job(job.id, scan.id)
        .await
        .expect("complete job");

    // 4. Idempotent webhook event recording
    let evt_id = format!("evt_pg_{suffix}");
    assert!(repo
        .record_webhook_event("stripe", &evt_id, "checkout.session.completed", serde_json::json!({}))
        .await
        .expect("first webhook insert"));
    assert!(!repo
        .record_webhook_event("stripe", &evt_id, "checkout.session.completed", serde_json::json!({}))
        .await
        .expect("duplicate webhook ignored"));

    // 5. Customer + unlock + monitored domain due query
    let customer = repo
        .upsert_customer(NewCustomer {
            email: format!("pg-{suffix}@example.com"),
            company_name: Some("PG Test Co".to_string()),
            stripe_customer_id: Some(format!("cus_{suffix}")),
            stripe_subscription_id: Some(format!("sub_{suffix}")),
            plan_tier: "agency_499".to_string(),
            subscription_status: "active".to_string(),
            portal_api_token: format!("ptok_{suffix}"),
            max_domains: 15,
            trial_ends_at: None,
        })
        .await
        .expect("upsert customer");

    let unlocked = repo
        .unlock_scan(
            &scan.report_token,
            customer.id,
            Some("fix.pdf"),
            Some("pci.csv"),
        )
        .await
        .expect("unlock scan")
        .expect("scan found");
    assert!(unlocked.unlocked);

    let monitored = repo
        .enroll_monitored_domain(customer.id, target.id, Some(scan.id), Some(&customer.email))
        .await
        .expect("enroll monitored");
    repo.mark_monitored_domain_checked(monitored.id, scan.id, Utc::now() - Duration::minutes(5))
        .await
        .expect("mark checked in past");

    let due = repo
        .list_due_monitored_domains(Utc::now(), 50)
        .await
        .expect("list due");
    assert!(due.iter().any(|d| d.monitored.id == monitored.id));

    let overview = repo.get_ops_overview().await.expect("ops overview");
    assert!(overview.total_targets >= 1);

    let portal_domains = repo
        .list_customer_domains(customer.id)
        .await
        .expect("portal domains");
    assert_eq!(portal_domains.len(), 1);

    // 6. Agent runs heartbeat upsert + agent controls
    let sess = format!("pg_sess_{suffix}");
    let run1 = repo
        .upsert_agent_run(AgentHeartbeatInput {
            agent_name: format!("pg-agent-{suffix}"),
            agent_kind: "build".to_string(),
            status: "running".to_string(),
            current_task: "Implementing slice".to_string(),
            current_step: "1/2".to_string(),
            progress_pct: 50,
            repo_or_domain: "signalproof".to_string(),
            session_id: sess.clone(),
            metrics_json: serde_json::json!({ "files": 3 }),
            error_message: None,
        })
        .await
        .expect("upsert agent run 1");
    let run2 = repo
        .upsert_agent_run(AgentHeartbeatInput {
            agent_name: format!("pg-agent-{suffix}"),
            agent_kind: "build".to_string(),
            status: "completed".to_string(),
            current_task: "Implementing slice".to_string(),
            current_step: "2/2".to_string(),
            progress_pct: 100,
            repo_or_domain: "signalproof".to_string(),
            session_id: sess,
            metrics_json: serde_json::json!({ "files": 3 }),
            error_message: None,
        })
        .await
        .expect("upsert agent run 2");
    assert_eq!(run1.id, run2.id);
    assert_eq!(run2.status, "completed");

    let runs = repo
        .list_agent_runs(Some("build"), 50)
        .await
        .expect("list agent runs");
    assert!(runs.iter().any(|r| r.id == run2.id));

    let agent_name = format!("pg-rev-{suffix}");
    let ctrl = repo
        .upsert_agent_control(&agent_name, Some(true), Some(true), "pg-test")
        .await
        .expect("upsert control");
    assert!(ctrl.paused);
    assert!(!ctrl.bounce_breaker_tripped);
    let ctrls = repo.list_agent_controls().await.expect("list controls");
    assert!(ctrls.iter().any(|c| c.agent_name == agent_name));

    // 7. Revenue ledger idempotent insert & summary
    let rev_evt = format!("evt_pg_rev_{suffix}");
    let inserted = repo
        .insert_revenue_entry(NewRevenueEntry {
            stripe_event_id: Some(rev_evt.clone()),
            stripe_object_id: format!("cs_pg_{suffix}"),
            customer_email: customer.email.clone(),
            plan_tier: "single_setup_497".to_string(),
            event_kind: "setup_497".to_string(),
            amount_cents: 49_700,
            currency: "usd".to_string(),
            metadata: serde_json::json!({}),
        })
        .await
        .expect("insert revenue");
    assert!(inserted.is_some());
    let dup = repo
        .insert_revenue_entry(NewRevenueEntry {
            stripe_event_id: Some(rev_evt),
            stripe_object_id: format!("cs_pg_{suffix}"),
            customer_email: customer.email.clone(),
            plan_tier: "single_setup_497".to_string(),
            event_kind: "setup_497".to_string(),
            amount_cents: 49_700,
            currency: "usd".to_string(),
            metadata: serde_json::json!({}),
        })
        .await
        .expect("dup revenue");
    assert!(dup.is_none());

    let rev_list = repo.list_revenue_entries(20).await.expect("list revenue");
    assert!(!rev_list.is_empty());
    let summary = repo
        .compute_revenue_summary()
        .await
        .expect("compute revenue summary");
    assert!(summary.setup_497_cents >= 49_700);
}
