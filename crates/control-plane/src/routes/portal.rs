use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::models::{Customer, NewScanJob, NewTarget, PortalDomainSummary};
use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct PortfolioResponse {
    pub customer_id: Uuid,
    pub email: String,
    pub plan_tier: String,
    pub max_domains: i32,
    pub active_domain_count: i64,
    pub domains: Vec<PortalDomainSummary>,
}

#[derive(Debug, Deserialize)]
pub struct AddPortalDomainRequest {
    pub domain: String,
    pub canonical_url: Option<String>,
    pub platform: Option<String>,
}

fn err_json(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(serde_json::json!({ "error": msg.into() })))
}

async fn authenticate_portal_customer(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<Customer, (StatusCode, Json<serde_json::Value>)> {
    let auth = headers
        .get("Authorization")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let token = auth.strip_prefix("Bearer ").unwrap_or("").trim();
    if token.is_empty() {
        return Err(err_json(
            StatusCode::UNAUTHORIZED,
            "missing portal bearer token",
        ));
    }

    state
        .repo
        .get_customer_by_portal_token(token)
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| err_json(StatusCode::UNAUTHORIZED, "invalid portal token"))
}

pub async fn get_portfolio_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<PortfolioResponse>, (StatusCode, Json<serde_json::Value>)> {
    let customer = authenticate_portal_customer(&state, &headers).await?;
    let domains = state
        .repo
        .list_customer_domains(customer.id)
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let active_domain_count = domains.iter().filter(|d| d.active).count() as i64;

    Ok(Json(PortfolioResponse {
        customer_id: customer.id,
        email: customer.email,
        plan_tier: customer.plan_tier,
        max_domains: customer.max_domains,
        active_domain_count,
        domains,
    }))
}

pub async fn add_portal_domain_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AddPortalDomainRequest>,
) -> Result<(StatusCode, Json<serde_json::Value>), (StatusCode, Json<serde_json::Value>)> {
    let customer = authenticate_portal_customer(&state, &headers).await?;
    let current_count = state
        .repo
        .count_customer_domains(customer.id)
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    if current_count >= i64::from(customer.max_domains) {
        return Err(err_json(
            StatusCode::FORBIDDEN,
            format!(
                "domain cap reached ({}/{} domains)",
                current_count, customer.max_domains
            ),
        ));
    }

    let domain = req.domain.trim().to_ascii_lowercase();
    if domain.is_empty() {
        return Err(err_json(StatusCode::BAD_REQUEST, "domain cannot be empty"));
    }
    let canonical_url = req
        .canonical_url
        .unwrap_or_else(|| format!("https://{domain}"));

    let target = state
        .repo
        .upsert_target(NewTarget {
            domain,
            canonical_url,
            vertical: "ecommerce".to_string(),
            platform: req.platform,
            source: "portal".to_string(),
        })
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let monitored = state
        .repo
        .enroll_monitored_domain(customer.id, target.id, None, Some(&customer.email))
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let job = state
        .repo
        .enqueue_scan_job(NewScanJob {
            target_id: target.id,
            job_type: "initial_scan".to_string(),
            priority: 10,
            health_data_mode: false,
            parent_scan_id: None,
        })
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "monitored_id": monitored.id,
            "target_id": target.id,
            "job_id": job.id,
        })),
    ))
}

pub async fn rescan_portal_domain_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(monitored_id): Path<Uuid>,
) -> Result<(StatusCode, Json<serde_json::Value>), (StatusCode, Json<serde_json::Value>)> {
    let customer = authenticate_portal_customer(&state, &headers).await?;
    let monitored = state
        .repo
        .get_customer_domain_by_id(customer.id, monitored_id)
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| err_json(StatusCode::NOT_FOUND, "monitored domain not found"))?;

    let job = state
        .repo
        .enqueue_scan_job(NewScanJob {
            target_id: monitored.target_id,
            job_type: "manual_rescan".to_string(),
            priority: 20,
            health_data_mode: false,
            parent_scan_id: monitored.last_scan_id,
        })
        .await
        .map_err(|e| err_json(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok((
        StatusCode::ACCEPTED,
        Json(serde_json::json!({
            "job_id": job.id,
            "status": job.status,
        })),
    ))
}
