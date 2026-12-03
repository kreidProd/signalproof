use std::convert::Infallible;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use axum::extract::{Path, Query, Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use futures_util::stream::Stream;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::broadcast;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use crate::db::AppDatabase;
use crate::import::{self, LinearBundle};
use crate::mcp;
use crate::models::{
    AddCommentInput, KillswitchInput, LogAgentRunInput, SaveIssueInput, SaveMilestoneInput,
    SaveProjectInput,
};
use crate::passkey_auth::{self, LoginFinishInput, RegisterFinishInput, RegisterStartInput};
use crate::reboot_intel;
use crate::reboot_ml::{self, ApplyMlReportInput, SaveMlWeightsInput, SimulateMlInput, StartMlRunInput};
use crate::reboot_ops::{self, DecideApprovalInput};
use crate::reboot_profile::{self, SendChatInput};
use crate::reboot_sop::{self, CaptureCheckpointInput, DecideSopGateInput, RunReadonlyInput};
use crate::reboot_vps;
use crate::webhooks;
use crate::repo::{self, IssueFilter};
use crate::{telemetry, triage};

#[derive(Clone)]
pub struct AppState {
    pub db: AppDatabase,
    pub tx: broadcast::Sender<String>,
}

#[derive(Debug, Deserialize)]
pub struct MilestoneQuery {
    pub project_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CommentBody {
    pub author: Option<String>,
    pub body_md: String,
}

pub fn resolve_port() -> u16 {
    for var in ["PORT", "COMMANDDESK_PORT"] {
        if let Ok(val) = std::env::var(var) {
            if let Ok(p) = val.trim().parse::<u16>() {
                return p;
            }
        }
    }
    4141
}

pub fn resolve_bind_ip() -> [u8; 4] {
    if std::env::var("COMMANDDESK_BIND").ok().as_deref() == Some("0.0.0.0") {
        [0, 0, 0, 0]
    } else {
        [127, 0, 0, 1]
    }
}

fn is_public_auth_path(path: &str) -> bool {
    matches!(
        path,
        "/api/health"
            | "/api/auth/passkey/status"
            | "/api/auth/passkey/login/start"
            | "/api/auth/passkey/login/finish"
            | "/api/webhooks/github"
            | "/api/webhooks/slack"
            | "/api/webhooks/gmail"
    )
}

fn extract_bearer_or_query_token(req: &Request) -> Option<String> {
    if let Some(tok) = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        return Some(tok);
    }
    req.uri().query().and_then(|q| {
        q.split('&')
            .find_map(|pair| pair.strip_prefix("token=").map(|v| v.trim().to_string()))
            .filter(|s| !s.is_empty())
    })
}

async fn bearer_auth_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let Ok(expected) = std::env::var("COMMANDDESK_API_TOKEN") else {
        return next.run(req).await;
    };
    let expected = expected.trim();
    if expected.is_empty() {
        return next.run(req).await;
    }
    let path = req.uri().path();
    let is_protected = (path.starts_with("/api/") && !is_public_auth_path(path)) || path == "/mcp";
    if !is_protected || req.method() == Method::OPTIONS {
        return next.run(req).await;
    }
    if let Some(tok) = extract_bearer_or_query_token(&req) {
        if tok == expected || passkey_auth::is_valid_session(&state.db, &tok) {
            return next.run(req).await;
        }
    }
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": "unauthorized" }))).into_response()
}

pub fn build_router(db: AppDatabase) -> Router {
    let (tx, _) = broadcast::channel(128);
    spawn_data_version_poller(db.clone(), tx.clone());
    let state = AppState { db, tx };
    build_router_with_state(state)
}

pub fn build_router_with_state(state: AppState) -> Router {
    let auth_state = state.clone();
    let api = Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/auth/passkey/status", get(passkey_status_handler))
        .route("/api/auth/passkey/register/start", post(passkey_register_start_handler))
        .route("/api/auth/passkey/register/finish", post(passkey_register_finish_handler))
        .route("/api/auth/passkey/login/start", post(passkey_login_start_handler))
        .route("/api/auth/passkey/login/finish", post(passkey_login_finish_handler))
        .route("/api/bootstrap", get(bootstrap_handler))
        .route("/api/projects", get(list_projects_handler).post(save_project_handler))
        .route("/api/milestones", get(list_milestones_handler).post(save_milestone_handler))
        .route("/api/labels", get(list_labels_handler))
        .route("/api/issues", get(list_issues_handler).post(save_issue_handler))
        .route("/api/issues/:id", get(get_issue_handler).patch(patch_issue_handler))
        .route("/api/issues/:id/comments", post(add_comment_handler))
        .route("/api/triage/auto", post(auto_triage_handler))
        .route("/api/agent-runs", get(list_agent_runs_handler).post(log_agent_run_handler))
        .route("/api/ops/telemetry", get(telemetry_handler))
        .route("/api/ops/killswitch", post(killswitch_handler))
        .route("/api/reboot/overview", get(reboot_overview_handler))
        .route("/api/reboot/sops", get(reboot_sops_handler))
        .route("/api/reboot/sops/run-readonly", post(reboot_sop_run_handler))
        .route("/api/reboot/sops/gate-decide", post(reboot_sop_decide_handler))
        .route("/api/reboot/sops/capture-checkpoint", post(reboot_sop_capture_handler))
        .route("/api/reboot/coo", get(reboot_coo_handler))
        .route("/api/reboot/cro", get(reboot_cro_handler))
        .route("/api/reboot/intel", get(reboot_intel_handler))
        .route(
            "/api/reboot/notification-rules/:trigger_key",
            patch(reboot_toggle_notification_rule_handler),
        )
        .route("/api/reboot/approvals", get(reboot_approvals_handler))
        .route("/api/reboot/approvals/:id/decide", post(reboot_approval_decide_handler))
        .route("/api/reboot/monte-carlo", get(reboot_monte_carlo_handler))
        .route("/api/reboot/clients/:client_key/profile", get(reboot_client_profile_handler))
        .route("/api/reboot/clients/:client_key/chat", post(reboot_client_chat_handler))
        .route("/api/reboot/clients/:client_key/config", post(reboot_client_config_handler))
        .route("/api/reboot/clients/:client_key/health-audit", get(reboot_client_health_audit_handler))
        .route("/api/reboot/clients/:client_key/health-audit/run", post(reboot_client_health_audit_run_handler))
        .route("/api/reboot/ml/status", get(reboot_ml_status_handler))
        .route("/api/reboot/ml/weights", post(reboot_ml_weights_handler))
        .route("/api/reboot/ml/run", post(reboot_ml_run_handler))
        .route("/api/reboot/ml/stop", post(reboot_ml_stop_handler))
        .route("/api/reboot/ml/apply", post(reboot_ml_apply_handler))
        .route("/api/reboot/ml/simulate", post(reboot_ml_simulate_handler))
        .route("/api/reboot/ml/keywords", get(reboot_ml_keywords_handler))
        .route("/api/reboot/ml/bigquery", get(reboot_ml_bigquery_handler))
        .route("/api/reboot/vps/jobs", get(reboot_vps_jobs_handler))
        .route("/api/reboot/vps/jobs/:unit/trigger", post(reboot_vps_trigger_handler))
        .route("/api/reboot/vps/jobs/:unit/logs", get(reboot_vps_logs_handler))
        .route("/api/webhooks/github", post(webhooks::github_webhook_handler))
        .route("/api/webhooks/slack", post(webhooks::slack_webhook_handler))
        .route("/api/webhooks/ads-health-change", post(ads_health_change_webhook_handler))
        .route("/api/webhooks/gmail", post(webhooks::gmail_webhook_handler))
        .route("/api/import/linear", post(import_linear_handler))
        .route("/api/internal/refresh", post(internal_refresh_handler))
        .route("/api/events", get(events_handler))
        .route("/mcp", post(mcp_handler))
        .with_state(state)
        .layer(middleware::from_fn_with_state(auth_state, bearer_auth_middleware))
        .layer(localhost_cors());

    attach_static_fallback(api)
}

pub async fn serve(db: AppDatabase, port: u16) -> Result<(), String> {
    let app = build_router(db);
    let addr = SocketAddr::from((resolve_bind_ip(), port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("failed to bind {addr}: {e}"))?;
    axum::serve(listener, app)
        .await
        .map_err(|e| format!("axum serve error: {e}"))
}

fn spawn_data_version_poller(db: AppDatabase, tx: broadcast::Sender<String>) {
    if tokio::runtime::Handle::try_current().is_err() {
        return;
    }
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_millis(200));
        let mut last_ver = db.data_version().unwrap_or(0);
        loop {
            interval.tick().await;
            if let Ok(ver) = db.data_version() {
                if ver != last_ver {
                    last_ver = ver;
                    let _ = tx.send("sync".to_string());
                }
            }
        }
    });
}

fn localhost_cors() -> CorsLayer {
    let mut origins: Vec<HeaderValue> = [
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        "http://localhost:4141",
        "http://127.0.0.1:4141",
        "tauri://localhost",
    ]
    .iter()
    .filter_map(|o| HeaderValue::from_str(o).ok())
    .collect();

    if let Ok(extra) = std::env::var("COMMANDDESK_ALLOWED_ORIGIN") {
        for part in extra.split(',') {
            if let Ok(val) = HeaderValue::from_str(part.trim()) {
                origins.push(val);
            }
        }
    }

    CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION, header::ACCEPT])
}

fn attach_static_fallback(router: Router) -> Router {
    let Some(dist_dir) = resolve_dist_dir() else {
        return router;
    };
    let index = dist_dir.join("index.html");
    let service = ServeDir::new(&dist_dir).not_found_service(ServeFile::new(index));
    router.fallback_service(service)
}

fn resolve_dist_dir() -> Option<PathBuf> {
    if let Ok(env_dir) = std::env::var("COMMANDDESK_DIST_DIR") {
        let p = PathBuf::from(env_dir.trim());
        if p.join("index.html").exists() {
            return Some(p);
        }
    }
    for candidate in ["./dist", "../dist"] {
        let p = PathBuf::from(candidate);
        if p.join("index.html").exists() {
            return Some(p);
        }
    }
    None
}

fn api_err(msg: String) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response()
}

fn notify_sync(tx: &broadcast::Sender<String>) {
    let _ = tx.send("sync".to_string());
}

async fn health_handler(State(state): State<AppState>) -> Json<Value> {
    Json(json!({
        "ok": true,
        "db_path": state.db.path.to_string_lossy()
    }))
}

async fn bootstrap_handler(State(state): State<AppState>) -> Response {
    match repo::get_bootstrap(&state.db) {
        Ok(payload) => Json(payload).into_response(),
        Err(e) => api_err(e),
    }
}

async fn list_projects_handler(State(state): State<AppState>) -> Response {
    match repo::list_projects(&state.db) {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_err(e),
    }
}

async fn save_project_handler(
    State(state): State<AppState>,
    Json(input): Json<SaveProjectInput>,
) -> Response {
    match repo::save_project(&state.db, &input) {
        Ok(p) => {
            notify_sync(&state.tx);
            Json(p).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn list_milestones_handler(
    State(state): State<AppState>,
    Query(q): Query<MilestoneQuery>,
) -> Response {
    match repo::list_milestones(&state.db, q.project_id.as_deref()) {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_err(e),
    }
}

async fn save_milestone_handler(
    State(state): State<AppState>,
    Json(input): Json<SaveMilestoneInput>,
) -> Response {
    match repo::save_milestone(&state.db, &input) {
        Ok(m) => {
            notify_sync(&state.tx);
            Json(m).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn list_labels_handler(State(state): State<AppState>) -> Response {
    match repo::list_labels(&state.db) {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_err(e),
    }
}

async fn list_issues_handler(
    State(state): State<AppState>,
    Query(filter): Query<IssueFilter>,
) -> Response {
    match repo::list_issues(&state.db, &filter) {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_err(e),
    }
}

async fn save_issue_handler(
    State(state): State<AppState>,
    Json(input): Json<SaveIssueInput>,
) -> Response {
    match repo::save_issue(&state.db, &input) {
        Ok(iss) => {
            notify_sync(&state.tx);
            Json(iss).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn get_issue_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    match repo::get_issue(&state.db, &id) {
        Ok(detail) => Json(detail).into_response(),
        Err(e) => (StatusCode::NOT_FOUND, Json(json!({ "error": e }))).into_response(),
    }
}

async fn patch_issue_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(mut input): Json<SaveIssueInput>,
) -> Response {
    if input.id.is_none() && input.identifier.is_none() {
        input.id = Some(id);
    }
    match repo::save_issue(&state.db, &input) {
        Ok(iss) => {
            notify_sync(&state.tx);
            Json(iss).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn add_comment_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<CommentBody>,
) -> Response {
    let input = AddCommentInput {
        issue_id: id,
        author: body.author,
        body_md: body.body_md,
    };
    match repo::add_comment(&state.db, &input) {
        Ok(c) => {
            notify_sync(&state.tx);
            Json(c).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn auto_triage_handler(State(state): State<AppState>) -> Response {
    match triage::auto_triage_user_input(&state.db) {
        Ok(res) => {
            notify_sync(&state.tx);
            Json(res).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn list_agent_runs_handler(State(state): State<AppState>) -> Response {
    match repo::list_agent_runs(&state.db, 50) {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_err(e),
    }
}

async fn log_agent_run_handler(
    State(state): State<AppState>,
    Json(input): Json<LogAgentRunInput>,
) -> Response {
    match repo::log_agent_run(&state.db, &input) {
        Ok(run) => {
            notify_sync(&state.tx);
            Json(run).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn telemetry_handler(State(state): State<AppState>) -> Response {
    match telemetry::get_telemetry(&state.db).await {
        Ok(payload) => Json(payload).into_response(),
        Err(e) => api_err(e),
    }
}

async fn killswitch_handler(
    State(state): State<AppState>,
    Json(input): Json<KillswitchInput>,
) -> Response {
    match repo::update_killswitches(&state.db, &input) {
        Ok(ks) => {
            notify_sync(&state.tx);
            Json(ks).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn import_linear_handler(
    State(state): State<AppState>,
    Json(bundle): Json<LinearBundle>,
) -> Response {
    match import::import_linear_bundle(&state.db, &bundle) {
        Ok(res) => {
            notify_sync(&state.tx);
            Json(res).into_response()
        }
        Err(e) => api_err(e),
    }
}

async fn internal_refresh_handler(State(state): State<AppState>) -> Json<Value> {
    notify_sync(&state.tx);
    Json(json!({ "ok": true }))
}

async fn events_handler(
    State(state): State<AppState>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(data) => Some(Ok(Event::default().event("sync").data(data))),
        Err(_) => None,
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

async fn mcp_handler(State(state): State<AppState>, Json(req): Json<Value>) -> Response {
    let outcome = mcp::handle_jsonrpc(&state.db, req);
    if outcome.mutated {
        notify_sync(&state.tx);
    }
    match outcome.response {
        Some(resp) => Json(resp).into_response(),
        None => StatusCode::NO_CONTENT.into_response(),
    }
}

fn status_err(code: u16, msg: String) -> Response {
    let st = StatusCode::from_u16(code).unwrap_or(StatusCode::BAD_REQUEST);
    (st, Json(json!({ "error": msg }))).into_response()
}

async fn reboot_overview_handler(State(state): State<AppState>) -> Response {
    Json(reboot_ops::get_overview(&state.db).await).into_response()
}

async fn reboot_sops_handler(State(state): State<AppState>) -> Response {
    let overview = reboot_ops::get_overview(&state.db).await;
    let keys: Vec<String> = overview.clients.into_iter().map(|c| c.client_id).collect();
    match reboot_sop::list_sops(&state.db, &keys) {
        Ok(payload) => Json(payload).into_response(),
        Err(e) => api_err(e),
    }
}

async fn reboot_sop_run_handler(
    State(state): State<AppState>,
    Json(input): Json<RunReadonlyInput>,
) -> Response {
    match reboot_sop::run_readonly_stage(&state.db, input) {
        Ok(gate) => {
            reboot_ops::invalidate_reboot_cache();
            notify_sync(&state.tx);
            Json(gate).into_response()
        }
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_sop_decide_handler(
    State(state): State<AppState>,
    Json(input): Json<DecideSopGateInput>,
) -> Response {
    match reboot_sop::decide_sop_gate(&state.db, input) {
        Ok(gate) => {
            reboot_ops::invalidate_reboot_cache();
            notify_sync(&state.tx);
            Json(gate).into_response()
        }
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_sop_capture_handler(
    State(state): State<AppState>,
    Json(input): Json<CaptureCheckpointInput>,
) -> Response {
    match reboot_sop::capture_checkpoint(&state.db, input) {
        Ok(cp) => {
            reboot_ops::invalidate_reboot_cache();
            notify_sync(&state.tx);
            Json(cp).into_response()
        }
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_coo_handler() -> Response {
    Json(reboot_ops::get_coo().await).into_response()
}

async fn reboot_cro_handler() -> Response {
    Json(reboot_ops::get_cro().await).into_response()
}

#[derive(Debug, Deserialize)]
struct ToggleRuleInput {
    enabled: bool,
}

async fn reboot_intel_handler() -> Response {
    Json(reboot_intel::get_intel().await).into_response()
}

async fn reboot_toggle_notification_rule_handler(
    State(state): State<AppState>,
    Path(trigger_key): Path<String>,
    Json(input): Json<ToggleRuleInput>,
) -> Response {
    match reboot_intel::toggle_notification_rule(&trigger_key, input.enabled).await {
        Ok(rule) => {
            reboot_intel::invalidate_intel_cache();
            notify_sync(&state.tx);
            Json(rule).into_response()
        }
        Err((code, msg)) => status_err(code.as_u16(), msg),
    }
}

async fn reboot_approvals_handler(State(state): State<AppState>) -> Response {
    Json(reboot_ops::get_approvals(&state.db).await).into_response()
}

async fn reboot_approval_decide_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(input): Json<DecideApprovalInput>,
) -> Response {
    match reboot_ops::decide_approval(&state.db, &id, input).await {
        Ok(res) => {
            reboot_ops::invalidate_reboot_cache();
            notify_sync(&state.tx);
            Json(res).into_response()
        }
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_monte_carlo_handler(State(state): State<AppState>) -> Response {
    Json(reboot_ops::get_monte_carlo_report(&state.db).await).into_response()
}

#[derive(serde::Deserialize)]
struct AdsHealthWebhookInput {
    client_key: String,
    cid: String,
    #[serde(default)]
    previous_keywords: Vec<crate::reboot_audit::KeywordVital>,
    #[serde(default)]
    previous_ads: Vec<crate::reboot_audit::AdVital>,
    #[serde(default)]
    current_keywords: Vec<crate::reboot_audit::KeywordVital>,
    #[serde(default)]
    current_ads: Vec<crate::reboot_audit::AdVital>,
}

async fn ads_health_change_webhook_handler(
    Json(input): Json<AdsHealthWebhookInput>,
) -> Json<serde_json::Value> {
    let prev = crate::reboot_audit::evaluate_health(
        &input.client_key,
        &input.cid,
        &input.previous_keywords,
        &input.previous_ads,
        String::new(),
    );
    let next = crate::reboot_audit::evaluate_health(
        &input.client_key,
        &input.cid,
        &input.current_keywords,
        &input.current_ads,
        String::new(),
    );
    let event = crate::reboot_audit::diff_health_transition(&prev, &next);
    Json(serde_json::json!({
        "ok": true,
        "state_changed": event.is_some(),
        "event": event,
        "audit": next
    }))
}

async fn reboot_client_health_audit_handler(
    Path(client_key): Path<String>,
) -> Json<serde_json::Value> {
    let cid = if client_key == "sns-roofing" { "7652614543" } else { "" };
    let report = crate::reboot_audit::evaluate_health(&client_key, cid, &[], &[], String::new());
    Json(serde_json::json!({ "ok": true, "audit": report }))
}

async fn reboot_client_health_audit_run_handler(
    Path(client_key): Path<String>,
) -> Json<serde_json::Value> {
    let cid = if client_key == "sns-roofing" { "7652614543" } else { "" };
    let report = crate::reboot_audit::run_on_demand_audit(&client_key, cid, 14);
    Json(serde_json::json!({ "ok": true, "audit": report }))
}

async fn reboot_client_profile_handler(
    State(state): State<AppState>,
    Path(client_key): Path<String>,
) -> Response {
    match reboot_profile::get_client_profile(&state.db, &client_key).await {
        Ok(payload) => Json(payload).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_client_chat_handler(
    State(state): State<AppState>,
    Path(client_key): Path<String>,
    Json(input): Json<SendChatInput>,
) -> Response {
    match reboot_profile::send_client_chat(&state.db, &client_key, input).await {
        Ok(msgs) => {
            notify_sync(&state.tx);
            Json(msgs).into_response()
        }
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_client_config_handler(
    State(state): State<AppState>,
    Path(client_key): Path<String>,
    Json(input): Json<reboot_profile::UpdateClientConfigInput>,
) -> Response {
    match reboot_profile::update_client_config(&client_key, &input.field, &input.value).await {
        Ok(res) => {
            notify_sync(&state.tx);
            Json(res).into_response()
        }
        Err((code, msg)) => status_err(code, msg),
    }
}

#[derive(Debug, Deserialize)]
pub struct MlStatusQuery {
    pub org_id: Option<String>,
}

async fn reboot_ml_status_handler(Query(q): Query<MlStatusQuery>) -> Response {
    Json(reboot_ml::get_ml_status(q.org_id.as_deref()).await).into_response()
}

async fn reboot_ml_weights_handler(
    State(state): State<AppState>,
    Json(input): Json<SaveMlWeightsInput>,
) -> Response {
    match reboot_ml::save_ml_weights(input).await {
        Ok(weights) => {
            notify_sync(&state.tx);
            Json(weights).into_response()
        }
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_ml_run_handler(
    State(state): State<AppState>,
    Json(input): Json<StartMlRunInput>,
) -> Response {
    match reboot_ml::start_ml_run(input, state.tx.clone()).await {
        Ok(run_state) => Json(run_state).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_ml_stop_handler(State(state): State<AppState>) -> Response {
    let run_state = reboot_ml::stop_ml_run();
    notify_sync(&state.tx);
    Json(run_state).into_response()
}

async fn reboot_ml_apply_handler(
    State(state): State<AppState>,
    Json(input): Json<ApplyMlReportInput>,
) -> Response {
    match reboot_ml::apply_pending_ml_report(input, state.tx.clone()).await {
        Ok(run_state) => Json(run_state).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_ml_simulate_handler(Json(input): Json<SimulateMlInput>) -> Response {
    match reboot_ml::simulate_ml_scenarios(input).await {
        Ok(payload) => Json(payload).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn reboot_ml_keywords_handler(Query(q): Query<MlStatusQuery>) -> Response {
    let org_id = q
        .org_id
        .unwrap_or_else(|| "b44d0f7d-b4d6-4c32-8236-c1f9dfd6dba0".to_string());
    Json(reboot_ml::get_keyword_projections(&org_id).await).into_response()
}

async fn reboot_ml_bigquery_handler() -> Response {
    Json(reboot_ml::get_bq_diagnostics().await).into_response()
}

#[derive(Debug, Deserialize)]
pub struct VpsLogsQuery {
    pub lines: Option<usize>,
}

async fn reboot_vps_jobs_handler() -> Response {
    let payload = tokio::task::spawn_blocking(reboot_vps::list_vps_jobs)
        .await
        .unwrap_or_else(|_| reboot_vps::VpsJobsPayload {
            host: "reboot-ops-vm".to_string(),
            available: false,
            synced_at: String::new(),
            jobs: Vec::new(),
        });
    Json(payload).into_response()
}

async fn reboot_vps_trigger_handler(
    State(state): State<AppState>,
    Path(unit): Path<String>,
) -> Response {
    match tokio::task::spawn_blocking(move || reboot_vps::trigger_vps_job(&unit)).await {
        Ok(Ok(res)) => {
            notify_sync(&state.tx);
            Json(res).into_response()
        }
        Ok(Err((code, msg))) => status_err(code, msg),
        Err(e) => status_err(500, format!("task join error: {e}")),
    }
}

async fn reboot_vps_logs_handler(
    Path(unit): Path<String>,
    Query(q): Query<VpsLogsQuery>,
) -> Response {
    let lines = q.lines.unwrap_or(40);
    match tokio::task::spawn_blocking(move || reboot_vps::get_vps_job_logs(&unit, lines)).await {
        Ok(Ok(payload)) => Json(payload).into_response(),
        Ok(Err((code, msg))) => status_err(code, msg),
        Err(e) => status_err(500, format!("task join error: {e}")),
    }
}

async fn passkey_status_handler(State(state): State<AppState>) -> Response {
    Json(passkey_auth::get_status(&state.db)).into_response()
}

async fn passkey_register_start_handler(
    State(state): State<AppState>,
    input: Option<Json<RegisterStartInput>>,
) -> Response {
    let label = input.and_then(|Json(v)| v.label);
    match passkey_auth::start_register(&state.db, label) {
        Ok(payload) => Json(payload).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn passkey_register_finish_handler(
    State(state): State<AppState>,
    Json(input): Json<RegisterFinishInput>,
) -> Response {
    match passkey_auth::finish_register(&state.db, input) {
        Ok(payload) => Json(payload).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn passkey_login_start_handler(State(state): State<AppState>) -> Response {
    match passkey_auth::start_login(&state.db) {
        Ok(payload) => Json(payload).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

async fn passkey_login_finish_handler(
    State(state): State<AppState>,
    Json(input): Json<LoginFinishInput>,
) -> Response {
    match passkey_auth::finish_login(&state.db, input) {
        Ok(payload) => Json(payload).into_response(),
        Err((code, msg)) => status_err(code, msg),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_bind_ip_defaults_to_localhost() {
        std::env::remove_var("COMMANDDESK_BIND");
        assert_eq!(resolve_bind_ip(), [127, 0, 0, 1]);
        std::env::set_var("COMMANDDESK_BIND", "0.0.0.0");
        assert_eq!(resolve_bind_ip(), [0, 0, 0, 0]);
        std::env::remove_var("COMMANDDESK_BIND");
    }
}
