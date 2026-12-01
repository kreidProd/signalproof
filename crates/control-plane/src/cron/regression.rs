use chrono::{Duration, Utc};
use thiserror::Error;
use uuid::Uuid;

use crate::diff::compute_scan_diff;
use crate::dns::evaluate_dns_posture;
use crate::guardrails::{pci_scope_for_platform, validate_observed_copy};
use crate::mailer::EmailMessage;
use crate::models::{DueMonitoredDomain, NewAgentEvent, NewScan, Scan, SidecarScanRequest};
use crate::state::AppState;

#[derive(Debug, Error)]
pub enum RegressionError {
    #[error("repo error: {0}")]
    Repo(String),
    #[error("sidecar error: {0}")]
    Sidecar(String),
    #[error("guardrail error: {0}")]
    Guardrail(String),
}

async fn process_due_domain(state: &AppState, due: &DueMonitoredDomain) -> Result<(), RegressionError> {
    let prev_scan: Option<Scan> = match due.monitored.last_scan_id {
        Some(id) => state
            .repo
            .get_scan_by_id(id)
            .await
            .map_err(|e| RegressionError::Repo(e.to_string()))?,
        None => None,
    };

    let prev_dns = due.target.email_posture.clone();
    let dns = evaluate_dns_posture(state.dns.as_ref(), &due.target.domain).await;
    let _ = state
        .repo
        .update_target_dns(
            due.target.id,
            dns.spf_record.as_deref(),
            dns.dmarc_record.as_deref(),
            &dns.email_posture,
        )
        .await;

    let resp = state
        .sidecar
        .scan(&SidecarScanRequest {
            domain: due.target.domain.clone(),
            canonical_url: due.target.canonical_url.clone(),
            platform_hint: due.target.platform.clone(),
            health_data_mode: false,
            scan_kind: "regression".to_string(),
        })
        .await
        .map_err(|e| RegressionError::Sidecar(e.to_string()))?;

    validate_observed_copy(&resp.observed_summary)
        .map_err(|e| RegressionError::Guardrail(e.to_string()))?;

    let evidence_json =
        serde_json::to_value(&resp.evidence).map_err(|e| RegressionError::Repo(e.to_string()))?;

    let curr_scan = state
        .repo
        .insert_scan(NewScan {
            target_id: due.target.id,
            report_token: format!("rpt_{}", Uuid::new_v4().simple()),
            scan_kind: "regression".to_string(),
            parent_scan_id: prev_scan.as_ref().map(|s| s.id),
            grade: resp.grade,
            unlocked: true,
            customer_id: Some(due.customer.id),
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
            observed_summary: resp.observed_summary,
            evidence_json,
            before_screenshot_key: resp.before_screenshot_key,
            after_screenshot_key: resp.after_screenshot_key,
        })
        .await
        .map_err(|e| RegressionError::Repo(e.to_string()))?;

    let next_check = Utc::now() + Duration::days(i64::from(due.monitored.cadence_days));
    state
        .repo
        .mark_monitored_domain_checked(due.monitored.id, curr_scan.id, next_check)
        .await
        .map_err(|e| RegressionError::Repo(e.to_string()))?;

    if let Some(prev) = prev_scan {
        let diff = compute_scan_diff(&prev, &curr_scan, Some(&prev_dns), Some(&dns.email_posture));
        if diff.has_regression {
            validate_observed_copy(&diff.summary)
                .map_err(|e| RegressionError::Guardrail(e.to_string()))?;
            let recipient = due
                .monitored
                .regression_alert_email
                .as_deref()
                .unwrap_or(&due.customer.email);
            let msg = EmailMessage {
                to: recipient.to_string(),
                subject: format!("SignalProof Regression Alert — {}", due.target.domain),
                html_body: format!(
                    "<p>Technical regression observed on <strong>{}</strong>:</p><p>{}</p>",
                    due.target.domain, diff.summary
                ),
                text_body: format!(
                    "Technical regression observed on {}: {}",
                    due.target.domain, diff.summary
                ),
            };
            let _ = state.mailer.send_email(&msg).await;
            let _ = state
                .repo
                .insert_agent_event(NewAgentEvent {
                    agent_name: "regression_cron".to_string(),
                    severity: "warn".to_string(),
                    event_type: "regression_detected".to_string(),
                    message: diff.summary,
                    metadata: serde_json::json!({
                        "domain": due.target.domain,
                        "scan_id": curr_scan.id
                    }),
                })
                .await;
        }
    }

    Ok(())
}

pub async fn run_regression_cycle(state: &AppState) -> Result<usize, RegressionError> {
    let due_list = state
        .repo
        .list_due_monitored_domains(Utc::now(), 50)
        .await
        .map_err(|e| RegressionError::Repo(e.to_string()))?;

    let mut processed = 0usize;
    for due in &due_list {
        process_due_domain(state, due).await?;
        processed += 1;
    }
    Ok(processed)
}
