use askama::Template;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::Json;

use crate::guardrails::{noindex_response_headers, validate_observed_copy};
use crate::models::{ScriptEvidence, TrackerEvidence};
use crate::state::AppState;

#[derive(Template)]
#[template(path = "report.html")]
struct ReportTemplate {
    domain: String,
    report_token: String,
    grade: String,
    platform: String,
    pci_merchant_managed: bool,
    unlocked: bool,
    observed_summary: String,
    pre_consent_tracker_count: i32,
    post_optout_tracker_count: i32,
    pci_script_count: i32,
    missing_sri_count: i32,
    csp_present: bool,
    email_posture: String,
    spf_record: Option<String>,
    dmarc_record: Option<String>,
    trackers: Vec<TrackerEvidence>,
    scripts: Vec<ScriptEvidence>,
    fix_pack_pdf_url: Option<String>,
    pci_csv_url: Option<String>,
    proof_of_fix_pdf_url: Option<String>,
}

fn not_found_response() -> Response {
    let html = "<!DOCTYPE html><html><head><meta name=\"robots\" content=\"noindex, nofollow\"><title>Report Not Found</title></head><body><h1>404 — Report Not Found</h1></body></html>";
    (StatusCode::NOT_FOUND, noindex_response_headers(), Html(html)).into_response()
}

pub async fn get_report_handler(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Response {
    let Ok(Some(swt)) = state.repo.get_scan_by_token(&token).await else {
        return not_found_response();
    };

    if validate_observed_copy(&swt.scan.observed_summary).is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            noindex_response_headers(),
            Html("<!DOCTYPE html><html><head><meta name=\"robots\" content=\"noindex, nofollow\"></head><body>Report rendering blocked by copy guardrail.</body></html>"),
        )
            .into_response();
    }

    let evidence = if swt.scan.unlocked {
        swt.scan.parsed_evidence()
    } else {
        Default::default()
    };

    let fix_pack_pdf_url = swt
        .scan
        .fix_pack_pdf_key
        .as_ref()
        .map(|_| format!("/r/{token}/artifacts/fix_pack.pdf"));
    let pci_csv_url = swt
        .scan
        .pci_csv_key
        .as_ref()
        .map(|_| format!("/r/{token}/artifacts/pci_script_inventory.csv"));
    let proof_of_fix_pdf_url = swt
        .scan
        .proof_of_fix_pdf_key
        .as_ref()
        .map(|_| format!("/r/{token}/artifacts/proof_of_fix.pdf"));

    let tmpl = ReportTemplate {
        domain: swt.target.domain,
        report_token: swt.scan.report_token,
        grade: swt.scan.grade,
        platform: swt.scan.platform,
        pci_merchant_managed: swt.scan.pci_merchant_managed,
        unlocked: swt.scan.unlocked,
        observed_summary: swt.scan.observed_summary,
        pre_consent_tracker_count: swt.scan.pre_consent_tracker_count,
        post_optout_tracker_count: swt.scan.post_optout_tracker_count,
        pci_script_count: swt.scan.pci_script_count,
        missing_sri_count: swt.scan.missing_sri_count,
        csp_present: swt.scan.csp_present,
        email_posture: swt.target.email_posture,
        spf_record: swt.target.spf_record,
        dmarc_record: swt.target.dmarc_record,
        trackers: evidence.trackers,
        scripts: evidence.scripts,
        fix_pack_pdf_url,
        pci_csv_url,
        proof_of_fix_pdf_url,
    };

    match tmpl.render() {
        Ok(html) => (StatusCode::OK, noindex_response_headers(), Html(html)).into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            noindex_response_headers(),
            Html("<!DOCTYPE html><html><head><meta name=\"robots\" content=\"noindex, nofollow\"></head><body>Template error</body></html>"),
        )
            .into_response(),
    }
}

pub async fn get_report_artifact_handler(
    State(state): State<AppState>,
    Path((token, artifact_name)): Path<(String, String)>,
) -> Response {
    let Ok(Some(swt)) = state.repo.get_scan_by_token(&token).await else {
        return not_found_response();
    };

    if !swt.scan.unlocked {
        return (
            StatusCode::PAYMENT_REQUIRED,
            noindex_response_headers(),
            Json(serde_json::json!({ "error": "report must be unlocked to download artifacts" })),
        )
            .into_response();
    }

    let (storage_key, fallback_ct, filename) = match artifact_name.as_str() {
        "fix_pack.pdf" => (
            swt.scan.fix_pack_pdf_key.as_deref(),
            "application/pdf",
            format!("signalproof-fix-pack-{}.pdf", swt.target.domain),
        ),
        "pci_script_inventory.csv" => (
            swt.scan.pci_csv_key.as_deref(),
            "text/csv; charset=utf-8",
            format!("signalproof-pci-inventory-{}.csv", swt.target.domain),
        ),
        "proof_of_fix.pdf" => (
            swt.scan.proof_of_fix_pdf_key.as_deref(),
            "application/pdf",
            format!("signalproof-proof-of-fix-{}.pdf", swt.target.domain),
        ),
        _ => return not_found_response(),
    };

    let Some(key) = storage_key else {
        return not_found_response();
    };

    let Ok((ct, bytes)) = state.storage.get_object(key).await else {
        return not_found_response();
    };

    let content_type = if ct.is_empty() || ct == "application/octet-stream" {
        fallback_ct.to_string()
    } else {
        ct
    };
    let mut headers = HeaderMap::new();
    headers.insert(
        header::HeaderName::from_static("x-robots-tag"),
        HeaderValue::from_static("noindex, nofollow"),
    );
    if let Ok(val) = HeaderValue::from_str(&content_type) {
        headers.insert(header::CONTENT_TYPE, val);
    }
    if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")) {
        headers.insert(header::CONTENT_DISPOSITION, disp);
    }

    (StatusCode::OK, headers, bytes).into_response()
}

pub async fn create_billing_portal_handler(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let swt = state
        .repo
        .get_scan_by_token(&token)
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?
        .ok_or_else(|| {
            (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "error": "report token not found" })),
            )
        })?;

    if !swt.scan.unlocked {
        return Err((
            StatusCode::PAYMENT_REQUIRED,
            Json(serde_json::json!({ "error": "report is not unlocked" })),
        ));
    }

    let customer_id = swt.scan.customer_id.ok_or_else(|| {
        (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "no customer associated with report" })),
        )
    })?;

    let customer = state
        .repo
        .get_customer_by_id(customer_id)
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?
        .ok_or_else(|| {
            (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "error": "customer not found" })),
            )
        })?;

    let stripe_customer_id = customer.stripe_customer_id.ok_or_else(|| {
        (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "stripe customer id not linked yet" })),
        )
    })?;

    let return_url = format!(
        "{}/r/{token}",
        state.config.public_base_url.trim_end_matches('/')
    );
    let key = state.config.stripe_secret_key.trim();
    if key.is_empty()
        || key == "sk_test_placeholder"
        || (key.starts_with("sk_test_") && key.len() < 24)
    {
        return Ok(Json(serde_json::json!({
            "portal_url": format!("https://billing.stripe.com/p/session/mock_{stripe_customer_id}")
        })));
    }

    let resp = reqwest::Client::new()
        .post("https://api.stripe.com/v1/billing_portal/sessions")
        .bearer_auth(key)
        .form(&[("customer", stripe_customer_id.as_str()), ("return_url", return_url.as_str())])
        .send()
        .await
        .map_err(|e| {
            (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?;

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        return Err((
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": format!("Stripe portal HTTP {code}: {text}") })),
        ));
    }

    let body: serde_json::Value = resp.json().await.map_err(|e| {
        (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;
    let portal_url = body["url"].as_str().unwrap_or_default().to_string();
    Ok(Json(serde_json::json!({ "portal_url": portal_url })))
}
