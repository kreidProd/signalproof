use std::collections::HashMap;

use chrono::Utc;
use thiserror::Error;
use uuid::Uuid;

use crate::guardrails::validate_observed_copy;
use crate::models::{DueMonitoredDomain, SidecarPdfRequest};
use crate::state::AppState;

#[derive(Debug, Error)]
pub enum AuditLogError {
    #[error("repo error: {0}")]
    Repo(String),
    #[error("sidecar error: {0}")]
    Sidecar(String),
    #[error("storage error: {0}")]
    Storage(String),
    #[error("guardrail error: {0}")]
    Guardrail(String),
}

pub async fn run_audit_log_cycle(state: &AppState) -> Result<usize, AuditLogError> {
    let active = state
        .repo
        .list_active_monitored_domains()
        .await
        .map_err(|e| AuditLogError::Repo(e.to_string()))?;

    let mut by_customer: HashMap<Uuid, Vec<DueMonitoredDomain>> = HashMap::new();
    for item in active {
        by_customer
            .entry(item.customer.id)
            .or_default()
            .push(item);
    }

    let period = Utc::now().format("%Y-%m").to_string();
    let mut generated = 0usize;

    for (customer_id, domains) in by_customer {
        let domain_list: Vec<String> = domains.iter().map(|d| d.target.domain.clone()).collect();
        let summary = format!(
            "Periodic technical observation log for {} monitored domain(s): {}.",
            domain_list.len(),
            domain_list.join(", ")
        );
        validate_observed_copy(&summary).map_err(|e| AuditLogError::Guardrail(e.to_string()))?;

        let html_body = format!(
            "<h1>Monthly Technical Audit Log ({period})</h1><p>{summary}</p>"
        );
        let pdf_bytes = state
            .sidecar
            .render_pdf(&SidecarPdfRequest {
                title: format!("SignalProof Audit Log — {period}"),
                kind: "audit_log".to_string(),
                domain: domain_list.first().cloned().unwrap_or_default(),
                report_token: format!("audit_{customer_id}"),
                grade: None,
                platform: None,
                observed_summary: summary,
                html_body,
                post_opt_out_trackers: Vec::new(),
                scripts: Vec::new(),
            })
            .await
            .map_err(|e| AuditLogError::Sidecar(e.to_string()))?;

        let key = format!("audit-logs/{customer_id}/{period}.pdf");
        state
            .storage
            .put_object(&key, "application/pdf", pdf_bytes)
            .await
            .map_err(|e| AuditLogError::Storage(e.to_string()))?;
        generated += 1;
    }

    Ok(generated)
}
