use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use serde::Serialize;
use uuid::Uuid;

use crate::diff::{compute_scan_diff, ScanDiff};
use crate::dns::evaluate_dns_posture;
use crate::guardrails::{pci_scope_for_platform, validate_observed_copy};
use crate::models::{NewScan, SidecarPdfRequest, SidecarScanRequest};
use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct VerifyFixResponse {
    pub verified_scan_id: Uuid,
    pub report_token: String,
    pub grade: String,
    pub proof_of_fix_pdf_key: String,
    pub diff: ScanDiff,
}

fn err_json(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(serde_json::json!({ "error": msg.into() })))
}

pub async fn verify_fix_handler(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<VerifyFixResponse>, (StatusCode, Json<serde_json::Value>)> {
    let swt = state
        .repo
        .get_scan_by_token(&token)
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| err_json(StatusCode::NOT_FOUND, "report token not found"))?;

    if !swt.scan.unlocked {
        return Err(err_json(
            StatusCode::PAYMENT_REQUIRED,
            "report must be unlocked before running 1-click verify-fix",
        ));
    }

    let prev_dns = swt.target.email_posture.clone();
    let dns = evaluate_dns_posture(state.dns.as_ref(), &swt.target.domain).await;
    let _ = state
        .repo
        .update_target_dns(
            swt.target.id,
            dns.spf_record.as_deref(),
            dns.dmarc_record.as_deref(),
            &dns.email_posture,
        )
        .await;

    let resp = state
        .sidecar
        .scan(&SidecarScanRequest {
            domain: swt.target.domain.clone(),
            canonical_url: swt.target.canonical_url.clone(),
            platform_hint: swt.target.platform.clone(),
            health_data_mode: false,
            scan_kind: "verify_fix".to_string(),
        })
        .await
        .map_err(|e| err_json(StatusCode::BAD_GATEWAY, e.to_string()))?;

    validate_observed_copy(&resp.observed_summary)
        .map_err(|e| err_json(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()))?;

    let evidence_json = serde_json::to_value(&resp.evidence)
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let new_token = format!("rpt_{}", Uuid::new_v4().simple());
    let new_scan = state
        .repo
        .insert_scan(NewScan {
            target_id: swt.target.id,
            report_token: new_token.clone(),
            scan_kind: "verify_fix".to_string(),
            parent_scan_id: Some(swt.scan.id),
            grade: resp.grade.clone(),
            unlocked: true,
            customer_id: swt.scan.customer_id,
            pci_merchant_managed: pci_scope_for_platform(&resp.platform),
            platform: resp.platform,
            cmp_vendor: resp.cmp_vendor,
            opt_out_clicked: resp.opt_out_clicked,
            gpc_sent: resp.gpc_sent,
            pre_consent_tracker_count: resp.pre_consent_tracker_count,
            post_optout_tracker_count: resp.post_optout_tracker_count,
            pci_script_count: resp.pci_script_count,
            missing_sri_count: resp.missing_sri_count,
            csp_present: resp.csp_present,
            mobile_cart_redirect_ok: resp.mobile_cart_redirect_ok,
            health_rules_triggered: resp.health_rules_triggered,
            observed_summary: resp.observed_summary.clone(),
            evidence_json,
            before_screenshot_key: resp.before_screenshot_key,
            after_screenshot_key: resp.after_screenshot_key,
        })
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let diff = compute_scan_diff(&swt.scan, &new_scan, Some(&prev_dns), Some(&dns.email_posture));
    let pdf_bytes = state
        .sidecar
        .render_pdf(&SidecarPdfRequest {
            title: format!("SignalProof Proof-of-Fix — {}", swt.target.domain),
            kind: "proof_of_fix".to_string(),
            domain: swt.target.domain.clone(),
            report_token: new_token.clone(),
            grade: Some(resp.grade.clone()),
            platform: Some(new_scan.platform.clone()),
            observed_summary: resp.observed_summary.clone(),
            html_body: format!(
                "<h1>Proof-of-Fix: {}</h1><p>Grade: {}</p><p>{}</p><p>{}</p>",
                swt.target.domain, resp.grade, resp.observed_summary, diff.summary
            ),
            post_opt_out_trackers: Vec::new(),
            scripts: Vec::new(),
        })
        .await
        .map_err(|e| err_json(StatusCode::BAD_GATEWAY, e.to_string()))?;

    let proof_key = format!("reports/{token}/proof_of_fix.pdf");
    state
        .storage
        .put_object(&proof_key, "application/pdf", pdf_bytes)
        .await
        .map_err(|e| err_json(StatusCode::BAD_GATEWAY, e.to_string()))?;

    let _ = state
        .repo
        .update_scan_proof_of_fix(swt.scan.id, &proof_key)
        .await;
    let _ = state
        .repo
        .update_scan_proof_of_fix(new_scan.id, &proof_key)
        .await;

    Ok(Json(VerifyFixResponse {
        verified_scan_id: new_scan.id,
        report_token: new_token,
        grade: resp.grade,
        proof_of_fix_pdf_key: proof_key,
        diff,
    }))
}
