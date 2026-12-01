use askama::Template;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{Html, IntoResponse, Response};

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
        fix_pack_pdf_url: swt.scan.fix_pack_pdf_key,
        pci_csv_url: swt.scan.pci_csv_key,
        proof_of_fix_pdf_url: swt.scan.proof_of_fix_pdf_key,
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
