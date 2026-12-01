use std::sync::Arc;

use tokio::sync::broadcast;

use crate::checkout::StripeClient;
use crate::db::SignalRepo;
use crate::dns::DnsPostureChecker;
use crate::mailer::Mailer;
use crate::models::LiveOpsEvent;
use crate::sidecar_client::SidecarClient;
use crate::storage::ArtifactStorage;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub public_base_url: String,
    pub stripe_secret_key: String,
    pub stripe_webhook_secret: String,
    pub stripe_price_setup_497: String,
    pub stripe_price_monitor_249: String,
    pub stripe_price_agency_499: String,
    pub ops_api_token: String,
}

impl AppConfig {
    pub fn from_env() -> Self {
        Self {
            public_base_url: std::env::var("PUBLIC_BASE_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:8080".to_string()),
            stripe_secret_key: std::env::var("STRIPE_SECRET_KEY").unwrap_or_default(),
            stripe_webhook_secret: std::env::var("STRIPE_WEBHOOK_SECRET").unwrap_or_default(),
            stripe_price_setup_497: std::env::var("STRIPE_PRICE_SETUP_497")
                .unwrap_or_else(|_| "price_setup_497".to_string()),
            stripe_price_monitor_249: std::env::var("STRIPE_PRICE_MONITOR_249")
                .unwrap_or_else(|_| "price_monitor_249".to_string()),
            stripe_price_agency_499: std::env::var("STRIPE_PRICE_AGENCY_499")
                .unwrap_or_else(|_| "price_agency_499".to_string()),
            ops_api_token: std::env::var("OPS_API_TOKEN").unwrap_or_default(),
        }
    }
}

pub fn new_ops_channel() -> broadcast::Sender<LiveOpsEvent> {
    let (tx, _) = broadcast::channel(128);
    tx
}

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub repo: Arc<dyn SignalRepo>,
    pub sidecar: Arc<dyn SidecarClient>,
    pub dns: Arc<dyn DnsPostureChecker>,
    pub storage: Arc<dyn ArtifactStorage>,
    pub mailer: Arc<dyn Mailer>,
    pub stripe: Arc<dyn StripeClient>,
    pub ops_tx: broadcast::Sender<LiveOpsEvent>,
}
