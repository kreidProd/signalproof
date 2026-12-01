use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use chrono::{Duration, Utc};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use uuid::Uuid;

use crate::guardrails::validate_observed_copy;
use crate::mailer::EmailMessage;
use crate::models::{LiveOpsEvent, NewCustomer, NewRevenueEntry, SidecarPdfRequest};
use crate::pci_csv::build_pci_script_inventory_csv;
use crate::state::AppState;

type HmacSha256 = Hmac<Sha256>;

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn verify_stripe_signature(
    secret: &str,
    sig_header: &str,
    raw_body: &[u8],
) -> Result<(), String> {
    let mut timestamp: Option<&str> = None;
    let mut v1_sig: Option<&str> = None;

    for part in sig_header.split(',') {
        let trimmed = part.trim();
        if let Some(ts) = trimmed.strip_prefix("t=") {
            timestamp = Some(ts);
        } else if let Some(sig) = trimmed.strip_prefix("v1=") {
            v1_sig = Some(sig);
        }
    }

    let ts = timestamp.ok_or_else(|| "missing timestamp in Stripe-Signature".to_string())?;
    let expected_hex = v1_sig.ok_or_else(|| "missing v1 signature in Stripe-Signature".to_string())?;
    let expected_bytes =
        hex::decode(expected_hex).map_err(|_| "invalid hex in v1 signature".to_string())?;

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| "invalid webhook secret".to_string())?;
    mac.update(ts.as_bytes());
    mac.update(b".");
    mac.update(raw_body);
    let computed = mac.finalize().into_bytes();

    if !constant_time_eq(&computed, &expected_bytes) {
        return Err("Stripe signature mismatch".to_string());
    }
    Ok(())
}

async fn fulfill_unlocked_report(
    state: &AppState,
    customer_id: Uuid,
    customer_email: &str,
    portal_token: &str,
    report_token: &str,
) -> Result<(), String> {
    let Some(swt) = state
        .repo
        .get_scan_by_token(report_token)
        .await
        .map_err(|e| e.to_string())?
    else {
        return Ok(());
    };

    validate_observed_copy(&swt.scan.observed_summary).map_err(|e| e.to_string())?;

    let evidence = swt.scan.parsed_evidence();
    let post_opt_out_trackers = evidence
        .trackers
        .iter()
        .filter(|t| t.phase == "post_opt_out")
        .cloned()
        .collect();

    let pdf_req = SidecarPdfRequest {
        title: format!("SignalProof Fix Pack — {}", swt.target.domain),
        kind: "fix_pack".to_string(),
        domain: swt.target.domain.clone(),
        report_token: report_token.to_string(),
        grade: Some(swt.scan.grade.clone()),
        platform: Some(swt.scan.platform.clone()),
        observed_summary: swt.scan.observed_summary.clone(),
        html_body: format!(
            "<h1>Fix Pack: {}</h1><p>{}</p>",
            swt.target.domain, swt.scan.observed_summary
        ),
        post_opt_out_trackers,
        scripts: evidence.scripts.clone(),
    };
    let pdf_bytes = state
        .sidecar
        .render_pdf(&pdf_req)
        .await
        .map_err(|e| e.to_string())?;
    let fix_pack_key = format!("reports/{report_token}/fix_pack.pdf");
    state
        .storage
        .put_object(&fix_pack_key, "application/pdf", pdf_bytes)
        .await
        .map_err(|e| e.to_string())?;

    let csv = build_pci_script_inventory_csv(&swt.target.domain, &evidence.scripts);
    let pci_csv_key = format!("reports/{report_token}/pci_script_inventory.csv");
    state
        .storage
        .put_object(&pci_csv_key, "text/csv", csv.into_bytes())
        .await
        .map_err(|e| e.to_string())?;

    state
        .repo
        .unlock_scan(
            report_token,
            customer_id,
            Some(&fix_pack_key),
            Some(&pci_csv_key),
        )
        .await
        .map_err(|e| e.to_string())?;

    state
        .repo
        .enroll_monitored_domain(
            customer_id,
            swt.target.id,
            Some(swt.scan.id),
            Some(customer_email),
        )
        .await
        .map_err(|e| e.to_string())?;

    let base = state.config.public_base_url.trim_end_matches('/');
    let msg = EmailMessage {
        to: customer_email.to_string(),
        subject: format!("SignalProof Fix Pack Unlocked — {}", swt.target.domain),
        html_body: format!(
            "<p>Your SignalProof Fix Pack and PCI script inventory for <strong>{}</strong> are ready.</p><p><a href=\"{}/r/{}\">Open Unlocked Report</a></p><p>Portal API Token: <code>{}</code></p>",
            swt.target.domain, base, report_token, portal_token
        ),
        text_body: format!(
            "Your SignalProof Fix Pack for {} is unlocked: {}/r/{}\nPortal Token: {}",
            swt.target.domain, base, report_token, portal_token
        ),
    };
    state
        .mailer
        .send_email(&msg)
        .await
        .map_err(|e| e.to_string())?;

    Ok(())
}

async fn handle_checkout_completed(
    state: &AppState,
    session: &serde_json::Value,
) -> Result<(), String> {
    let email = session["customer_details"]["email"]
        .as_str()
        .or_else(|| session["customer_email"].as_str())
        .unwrap_or("customer@example.com")
        .to_string();

    let stripe_customer_id = session["customer"].as_str().map(str::to_string);
    let stripe_subscription_id = session["subscription"].as_str().map(str::to_string);
    let plan_tier = session["metadata"]["plan_tier"]
        .as_str()
        .unwrap_or("single_setup_497")
        .to_string();
    let max_domains = if plan_tier == "agency_499" { 15 } else { 1 };
    let trial_ends_at = if plan_tier == "single_setup_497" {
        Some(Utc::now() + Duration::days(30))
    } else {
        None
    };

    let portal_token = format!("sp_portal_{}", Uuid::new_v4().simple());
    let customer = state
        .repo
        .upsert_customer(NewCustomer {
            email: email.clone(),
            company_name: None,
            stripe_customer_id,
            stripe_subscription_id,
            plan_tier,
            subscription_status: "active".to_string(),
            portal_api_token: portal_token.clone(),
            max_domains,
            trial_ends_at,
        })
        .await
        .map_err(|e| e.to_string())?;

    if let Some(report_token) = session["metadata"]["report_token"].as_str() {
        fulfill_unlocked_report(
            state,
            customer.id,
            &email,
            &customer.portal_api_token,
            report_token,
        )
        .await?;
    }

    Ok(())
}

fn resolve_plan_and_kind(state: &AppState, obj: &serde_json::Value, default_tier: &str) -> (String, String) {
    let meta_tier = obj["metadata"]["plan_tier"].as_str();
    let price_id = obj["lines"]["data"][0]["price"]["id"].as_str();
    let tier = if let Some(t) = meta_tier {
        t.to_string()
    } else if price_id == Some(state.config.stripe_price_agency_499.as_str()) {
        "agency_499".to_string()
    } else if price_id == Some(state.config.stripe_price_monitor_249.as_str()) {
        "monitor_249".to_string()
    } else {
        default_tier.to_string()
    };
    let kind = match tier.as_str() {
        "agency_499" => "agency_499",
        "monitor_249" => "monitor_249",
        _ => "setup_497",
    };
    (tier, kind.to_string())
}

fn default_amount_for_kind(kind: &str) -> i64 {
    match kind {
        "agency_499" => 49_900,
        "monitor_249" => 24_900,
        "setup_497" => 49_700,
        _ => 0,
    }
}

fn extract_customer_email(obj: &serde_json::Value) -> String {
    obj["customer_details"]["email"]
        .as_str()
        .or_else(|| obj["customer_email"].as_str())
        .or_else(|| obj["billing_details"]["email"].as_str())
        .or_else(|| obj["receipt_email"].as_str())
        .unwrap_or("")
        .to_string()
}

fn build_revenue_entry(
    state: &AppState,
    event_id: &str,
    event_type: &str,
    obj: &serde_json::Value,
) -> Option<NewRevenueEntry> {
    let stripe_object_id = obj["id"].as_str().unwrap_or(event_id).to_string();
    let customer_email = extract_customer_email(obj);
    let currency = obj["currency"].as_str().unwrap_or("usd").to_string();

    let (plan_tier, event_kind, amount_cents) = match event_type {
        "checkout.session.completed" => {
            let (tier, kind) = resolve_plan_and_kind(state, obj, "single_setup_497");
            let amt = obj["amount_total"]
                .as_i64()
                .unwrap_or_else(|| default_amount_for_kind(&kind));
            (tier, kind, amt)
        }
        "invoice.paid" => {
            let (tier, kind) = resolve_plan_and_kind(state, obj, "monitor_249");
            let amt = obj["amount_paid"]
                .as_i64()
                .unwrap_or_else(|| default_amount_for_kind(&kind));
            (tier, kind, amt)
        }
        "invoice.payment_failed" => {
            let (tier, _) = resolve_plan_and_kind(state, obj, "monitor_249");
            let amt = obj["amount_due"].as_i64().unwrap_or(0);
            (tier, "failed_payment".to_string(), amt)
        }
        "charge.refunded" => {
            let (tier, _) = resolve_plan_and_kind(state, obj, "single_setup_497");
            let amt = obj["amount_refunded"]
                .as_i64()
                .or_else(|| obj["amount"].as_i64())
                .unwrap_or(0);
            (tier, "refund".to_string(), amt)
        }
        _ => return None,
    };

    Some(NewRevenueEntry {
        stripe_event_id: Some(event_id.to_string()),
        stripe_object_id,
        customer_email,
        plan_tier,
        event_kind,
        amount_cents,
        currency,
        metadata: serde_json::json!({ "event_type": event_type }),
    })
}

async fn record_revenue_for_webhook(
    state: &AppState,
    event_id: &str,
    event_type: &str,
    obj: &serde_json::Value,
) -> Result<(), String> {
    let Some(entry) = build_revenue_entry(state, event_id, event_type, obj) else {
        return Ok(());
    };
    state
        .repo
        .insert_revenue_entry(entry)
        .await
        .map_err(|e| e.to_string())?;
    let summary = state
        .repo
        .compute_revenue_summary()
        .await
        .map_err(|e| e.to_string())?;
    let _ = state.ops_tx.send(LiveOpsEvent::Revenue(summary));
    Ok(())
}

pub async fn stripe_webhook_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let sig = headers
        .get("Stripe-Signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if let Err(err) = verify_stripe_signature(&state.config.stripe_webhook_secret, sig, &body) {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": err })),
        ));
    }

    let event: serde_json::Value = serde_json::from_slice(&body).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    let event_id = event["id"].as_str().unwrap_or_default();
    let event_type = event["type"].as_str().unwrap_or_default();
    if event_id.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "missing event id" })),
        ));
    }

    let is_new = state
        .repo
        .record_webhook_event("stripe", event_id, event_type, event.clone())
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?;

    if !is_new {
        return Ok(Json(serde_json::json!({ "received": true, "duplicate": true })));
    }

    if event_type == "checkout.session.completed" {
        handle_checkout_completed(&state, &event["data"]["object"])
            .await
            .map_err(|e| {
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(serde_json::json!({ "error": e })),
                )
            })?;
    }

    record_revenue_for_webhook(&state, event_id, event_type, &event["data"]["object"])
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e })),
            )
        })?;

    Ok(Json(serde_json::json!({ "received": true, "duplicate": false })))
}
