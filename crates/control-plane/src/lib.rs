pub mod checkout;
pub mod cron;
pub mod db;
pub mod diff;
pub mod dispatcher;
pub mod dns;
pub mod guardrails;
pub mod mailer;
pub mod models;
pub mod pci_csv;
pub mod routes;
pub mod sidecar_client;
pub mod state;
pub mod storage;
pub mod webhooks;

use axum::Router;

use crate::routes::build_router;
use crate::state::AppState;

pub fn build_app(state: AppState) -> Router {
    build_router(state)
}
