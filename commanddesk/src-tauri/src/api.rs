use std::convert::Infallible;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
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
    std::env::var("COMMANDDESK_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .unwrap_or(4141)
}

pub fn build_router(db: AppDatabase) -> Router {
    let (tx, _) = broadcast::channel(128);
    spawn_data_version_poller(db.clone(), tx.clone());
    let state = AppState { db, tx };
    build_router_with_state(state)
}

pub fn build_router_with_state(state: AppState) -> Router {
    let api = Router::new()
        .route("/api/health", get(health_handler))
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
        .route("/api/import/linear", post(import_linear_handler))
        .route("/api/internal/refresh", post(internal_refresh_handler))
        .route("/api/events", get(events_handler))
        .route("/mcp", post(mcp_handler))
        .with_state(state)
        .layer(localhost_cors());

    attach_static_fallback(api)
}

pub async fn serve(db: AppDatabase, port: u16) -> Result<(), String> {
    let app = build_router(db);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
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
    let origins: Vec<HeaderValue> = [
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        "http://localhost:4141",
        "http://127.0.0.1:4141",
        "tauri://localhost",
    ]
    .iter()
    .filter_map(|o| HeaderValue::from_str(o).ok())
    .collect();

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
