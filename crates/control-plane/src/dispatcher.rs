use std::time::Duration;

use thiserror::Error;
use uuid::Uuid;

use crate::dns::evaluate_dns_posture;
use crate::guardrails::{pci_scope_for_platform, validate_observed_copy};
use crate::models::{NewScan, ScanJob, SidecarScanRequest, Target};
use crate::state::AppState;

#[derive(Debug, Error)]
pub enum DispatcherError {
    #[error("repo error: {0}")]
    Repo(String),
    #[error("sidecar error: {0}")]
    Sidecar(String),
    #[error("guardrail error: {0}")]
    Guardrail(String),
}

async fn execute_job(state: &AppState, job: &ScanJob, target: &Target) -> Result<Uuid, DispatcherError> {
    let dns = evaluate_dns_posture(state.dns.as_ref(), &target.domain).await;
    state
        .repo
        .update_target_dns(
            target.id,
            dns.spf_record.as_deref(),
            dns.dmarc_record.as_deref(),
            &dns.email_posture,
        )
        .await
        .map_err(|e| DispatcherError::Repo(e.to_string()))?;

    let req = SidecarScanRequest {
        domain: target.domain.clone(),
        canonical_url: target.canonical_url.clone(),
        platform_hint: target.platform.clone(),
        health_data_mode: job.health_data_mode,
        scan_kind: job.job_type.clone(),
    };
    let resp = state
        .sidecar
        .scan(&req)
        .await
        .map_err(|e| DispatcherError::Sidecar(e.to_string()))?;

    validate_observed_copy(&resp.observed_summary)
        .map_err(|e| DispatcherError::Guardrail(e.to_string()))?;

    let evidence_json = serde_json::to_value(&resp.evidence)
        .map_err(|e| DispatcherError::Repo(e.to_string()))?;

    let scan = state
        .repo
        .insert_scan(NewScan {
            target_id: target.id,
            report_token: format!("rpt_{}", Uuid::new_v4().simple()),
            scan_kind: job.job_type.clone(),
            parent_scan_id: job.parent_scan_id,
            grade: resp.grade,
            unlocked: false,
            customer_id: None,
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
        .map_err(|e| DispatcherError::Repo(e.to_string()))?;

    Ok(scan.id)
}

pub async fn run_once(state: &AppState, worker_id: &str) -> Result<bool, DispatcherError> {
    let Some(job) = state
        .repo
        .claim_next_scan_job(worker_id)
        .await
        .map_err(|e| DispatcherError::Repo(e.to_string()))?
    else {
        return Ok(false);
    };

    let target = match state.repo.get_target_by_id(job.target_id).await {
        Ok(Some(t)) => t,
        Ok(None) => {
            let _ = state.repo.fail_scan_job(job.id, "target not found").await;
            return Ok(true);
        }
        Err(e) => {
            let _ = state.repo.fail_scan_job(job.id, &e.to_string()).await;
            return Ok(true);
        }
    };

    match execute_job(state, &job, &target).await {
        Ok(scan_id) => {
            state
                .repo
                .complete_scan_job(job.id, scan_id)
                .await
                .map_err(|e| DispatcherError::Repo(e.to_string()))?;
        }
        Err(err) => {
            let _ = state.repo.fail_scan_job(job.id, &err.to_string()).await;
        }
    }

    Ok(true)
}

pub fn spawn_dispatcher_loop(state: AppState, worker_id: String) {
    tokio::spawn(async move {
        loop {
            match run_once(&state, &worker_id).await {
                Ok(true) => continue,
                Ok(false) => tokio::time::sleep(Duration::from_secs(2)).await,
                Err(err) => {
                    tracing::warn!(error = %err, "dispatcher iteration failed");
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
            }
        }
    });
}
