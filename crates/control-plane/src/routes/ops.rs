use std::convert::Infallible;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::Json;
use serde::Deserialize;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::{Stream, StreamExt};

use crate::models::{
    AgentControl, AgentEvent, AgentHeartbeatInput, AgentRun, LiveOpsEvent, NewRevenueEntry,
    NewScanJob, NewTarget, OpsDashboardResponse, OpsOverview, Target,
};
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct EnqueueOpsTargetRequest {
    pub domain: String,
    pub canonical_url: Option<String>,
    pub vertical: Option<String>,
    pub health_data_mode: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct LimitQuery {
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_limit() -> i64 {
    50
}

fn check_ops_auth(
    headers: &HeaderMap,
    expected_token: &str,
) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    if expected_token.is_empty() {
        return Ok(());
    }
    let auth = headers
        .get("Authorization")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let expected = format!("Bearer {expected_token}");
    if auth != expected {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "invalid ops token" })),
        ));
    }
    Ok(())
}

pub async fn ops_overview_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<OpsOverview>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    state.repo.get_ops_overview().await.map(Json).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })
}

pub async fn ops_targets_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<LimitQuery>,
) -> Result<Json<Vec<Target>>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let limit = q.limit.clamp(1, 500);
    state
        .repo
        .list_ops_targets(limit)
        .await
        .map(Json)
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })
}

pub async fn ops_agents_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<LimitQuery>,
) -> Result<Json<Vec<AgentEvent>>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let limit = q.limit.clamp(1, 500);
    state
        .repo
        .list_agent_events(limit)
        .await
        .map(Json)
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })
}

pub async fn ops_enqueue_target_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<EnqueueOpsTargetRequest>,
) -> Result<(StatusCode, Json<serde_json::Value>), (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let domain = req.domain.trim().to_ascii_lowercase();
    if domain.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "domain cannot be empty" })),
        ));
    }
    let vertical = req.vertical.unwrap_or_else(|| "ecommerce".to_string());
    let health_data_mode = req
        .health_data_mode
        .unwrap_or_else(|| vertical == "health_wellness");
    let canonical_url = req
        .canonical_url
        .unwrap_or_else(|| format!("https://{domain}"));

    let target = state
        .repo
        .upsert_target(NewTarget {
            domain,
            canonical_url,
            vertical,
            platform: None,
            source: "ops".to_string(),
        })
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?;

    let job = state
        .repo
        .enqueue_scan_job(NewScanJob {
            target_id: target.id,
            job_type: "initial_scan".to_string(),
            priority: 10,
            health_data_mode,
            parent_scan_id: None,
        })
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({ "target": target, "job": job })),
    ))
}

#[derive(Debug, Deserialize)]
pub struct AgentControlRequest {
    pub paused: Option<bool>,
    pub reset_bounce_breaker: Option<bool>,
    pub updated_by: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct StreamTokenQuery {
    pub token: Option<String>,
}

fn internal_err(e: impl std::fmt::Display) -> (StatusCode, Json<serde_json::Value>) {
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(serde_json::json!({ "error": e.to_string() })),
    )
}

fn check_ops_stream_auth(
    headers: &HeaderMap,
    query_token: Option<&str>,
    expected_token: &str,
) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    if expected_token.is_empty() || query_token == Some(expected_token) {
        return Ok(());
    }
    check_ops_auth(headers, expected_token)
}

pub async fn ops_dashboard_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<OpsDashboardResponse>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let (overview, revenue, recent_transactions, agent_runs, agent_controls, recent_events) =
        tokio::try_join!(
            state.repo.get_ops_overview(),
            state.repo.compute_revenue_summary(),
            state.repo.list_revenue_entries(50),
            state.repo.list_agent_runs(None, 50),
            state.repo.list_agent_controls(),
            state.repo.list_agent_events(50),
        )
        .map_err(internal_err)?;

    Ok(Json(OpsDashboardResponse {
        overview,
        revenue,
        recent_transactions,
        agent_runs,
        agent_controls,
        recent_events,
    }))
}

pub async fn ops_agent_heartbeat_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<AgentHeartbeatInput>,
) -> Result<Json<AgentRun>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let run = state.repo.upsert_agent_run(input).await.map_err(internal_err)?;
    let _ = state
        .ops_tx
        .send(LiveOpsEvent::AgentHeartbeat(Box::new(run.clone())));
    Ok(Json(run))
}

pub async fn ops_agent_control_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(agent_name): Path<String>,
    Json(req): Json<AgentControlRequest>,
) -> Result<Json<AgentControl>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let updated_by = req.updated_by.unwrap_or_else(|| "founder".to_string());
    let control = state
        .repo
        .upsert_agent_control(&agent_name, req.paused, req.reset_bounce_breaker, &updated_by)
        .await
        .map_err(internal_err)?;
    let _ = state
        .ops_tx
        .send(LiveOpsEvent::AgentControl(control.clone()));
    Ok(Json(control))
}

fn is_real_stripe_key(key: &str) -> bool {
    let trimmed = key.trim();
    trimmed.starts_with("sk_live_")
        || (trimmed.starts_with("sk_test_") && trimmed != "sk_test_placeholder" && trimmed.len() >= 24)
}

fn entry_from_stripe_charge(ch: &serde_json::Value) -> Option<NewRevenueEntry> {
    let charge_id = ch["id"].as_str()?;
    let amount = ch["amount"].as_i64().unwrap_or(0);
    let refunded = ch["amount_refunded"].as_i64().unwrap_or(0);
    let paid = ch["paid"].as_bool().unwrap_or(false);
    let (event_kind, plan_tier, entry_amount) = if refunded > 0 {
        ("refund", "single_setup_497", refunded)
    } else if !paid {
        ("failed_payment", "monitor_249", amount)
    } else if amount == 49_900 {
        ("agency_499", "agency_499", amount)
    } else if amount == 24_900 {
        ("monitor_249", "monitor_249", amount)
    } else {
        ("setup_497", "single_setup_497", amount)
    };

    Some(NewRevenueEntry {
        stripe_event_id: Some(format!("sync_ch_{charge_id}")),
        stripe_object_id: charge_id.to_string(),
        customer_email: ch["billing_details"]["email"]
            .as_str()
            .or_else(|| ch["receipt_email"].as_str())
            .unwrap_or("")
            .to_string(),
        plan_tier: plan_tier.to_string(),
        event_kind: event_kind.to_string(),
        amount_cents: entry_amount,
        currency: ch["currency"].as_str().unwrap_or("usd").to_string(),
        metadata: serde_json::json!({ "source": "stripe_sync" }),
    })
}

async fn sync_stripe_charges(state: &AppState) -> Result<usize, (StatusCode, Json<serde_json::Value>)> {
    let resp = reqwest::Client::new()
        .get("https://api.stripe.com/v1/charges?limit=25")
        .bearer_auth(state.config.stripe_secret_key.trim())
        .send()
        .await
        .map_err(internal_err)?;
    let body: serde_json::Value = resp.json().await.map_err(internal_err)?;
    let charges = body["data"].as_array().cloned().unwrap_or_default();
    let mut synced = 0usize;
    for ch in &charges {
        if let Some(entry) = entry_from_stripe_charge(ch) {
            if state.repo.insert_revenue_entry(entry).await.map_err(internal_err)?.is_some() {
                synced += 1;
            }
        }
    }
    Ok(synced)
}

pub async fn ops_stripe_sync_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let synced = if is_real_stripe_key(&state.config.stripe_secret_key) {
        sync_stripe_charges(&state).await?
    } else {
        0
    };
    let summary = state.repo.compute_revenue_summary().await.map_err(internal_err)?;
    let _ = state.ops_tx.send(LiveOpsEvent::Revenue(summary.clone()));
    Ok(Json(serde_json::json!({ "synced": synced, "summary": summary })))
}

#[derive(Debug, Deserialize)]
pub struct LeadsQuery {
    pub grade: Option<String>,
    #[serde(default = "default_limit")]
    pub limit: i64,
}

pub async fn ops_leads_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<LeadsQuery>,
) -> Result<Json<Vec<serde_json::Value>>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let limit = q.limit.clamp(1, 500);
    let rows = state
        .repo
        .list_ops_leads(q.grade.as_deref(), limit)
        .await
        .map_err(internal_err)?;
    let base = state.config.public_base_url.trim_end_matches('/');
    let enriched: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|row| {
            let report_url = format!("{base}/r/{}", row.report_token);
            let mut val = serde_json::to_value(&row).unwrap_or_default();
            if let Some(obj) = val.as_object_mut() {
                obj.insert("report_url".to_string(), serde_json::json!(report_url));
            }
            val
        })
        .collect();
    Ok(Json(enriched))
}

pub async fn ops_update_target_outreach_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(target_id): Path<uuid::Uuid>,
    Json(input): Json<crate::models::UpdateTargetOutreachInput>,
) -> Result<Json<Target>, (StatusCode, Json<serde_json::Value>)> {
    check_ops_auth(&headers, &state.config.ops_api_token)?;
    let updated = state
        .repo
        .update_target_outreach(target_id, input)
        .await
        .map_err(internal_err)?;
    match updated {
        Some(target) => Ok(Json(target)),
        None => Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "target not found" })),
        )),
    }
}

pub async fn ops_stream_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<StreamTokenQuery>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, (StatusCode, Json<serde_json::Value>)>
{
    check_ops_stream_auth(&headers, q.token.as_deref(), &state.config.ops_api_token)?;
    let rx = state.ops_tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(ev) => serde_json::to_string(&ev)
            .ok()
            .map(|json| Ok(Event::default().data(json))),
        Err(_) => None,
    });

    Ok(Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    ))
}
