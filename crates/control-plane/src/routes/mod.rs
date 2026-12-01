pub mod health;
pub mod ops;
pub mod portal;
pub mod report;
pub mod verify;

use axum::routing::{get, post};
use axum::Router;
use tower_http::cors::{Any, CorsLayer};

use crate::checkout::create_checkout_session_handler;
use crate::state::AppState;
use crate::webhooks::stripe_webhook_handler;

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/healthz", get(health::healthz_handler))
        .route("/r/:token", get(report::get_report_handler))
        .route(
            "/r/:token/artifacts/:artifact_name",
            get(report::get_report_artifact_handler),
        )
        .route(
            "/api/billing-portal/:token",
            post(report::create_billing_portal_handler),
        )
        .route("/api/checkout/session", post(create_checkout_session_handler))
        .route("/api/webhooks/stripe", post(stripe_webhook_handler))
        .route("/api/verify/:token", post(verify::verify_fix_handler))
        .route("/api/ops/overview", get(ops::ops_overview_handler))
        .route("/api/ops/dashboard", get(ops::ops_dashboard_handler))
        .route(
            "/api/ops/targets",
            get(ops::ops_targets_handler).post(ops::ops_enqueue_target_handler),
        )
        .route(
            "/api/ops/targets/:id/outreach",
            post(ops::ops_update_target_outreach_handler),
        )
        .route("/api/ops/leads", get(ops::ops_leads_handler))
        .route("/api/ops/enqueue", post(ops::ops_enqueue_target_handler))
        .route("/api/ops/agents", get(ops::ops_agents_handler))
        .route(
            "/api/ops/agents/heartbeat",
            post(ops::ops_agent_heartbeat_handler),
        )
        .route(
            "/api/ops/agents/:name/control",
            post(ops::ops_agent_control_handler),
        )
        .route("/api/ops/stripe/sync", post(ops::ops_stripe_sync_handler))
        .route("/api/ops/stream", get(ops::ops_stream_handler))
        .route("/api/portal/portfolio", get(portal::get_portfolio_handler))
        .route("/api/portal/domains", post(portal::add_portal_domain_handler))
        .route(
            "/api/portal/domains/:id/rescan",
            post(portal::rescan_portal_domain_handler),
        )
        .layer(cors)
        .with_state(state)
}
