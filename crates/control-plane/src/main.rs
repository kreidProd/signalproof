use std::sync::Arc;

use sqlx::postgres::PgPoolOptions;
use tracing_subscriber::EnvFilter;

use control_plane::build_app;
use control_plane::checkout::HttpStripeClient;
use control_plane::cron::spawn_cron_loops;
use control_plane::db::PgSignalRepo;
use control_plane::dispatcher::spawn_dispatcher_loop;
use control_plane::dns::HickoryDnsChecker;
use control_plane::mailer::{Mailer, MockMailer, ResendMailer};
use control_plane::sidecar_client::HttpSidecarClient;
use control_plane::state::{new_ops_channel, AppConfig, AppState};
use control_plane::storage::{ArtifactStorage, MemoryArtifactStorage, SupabaseS3Storage};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("info,control_plane=debug")),
        )
        .init();

    let database_url = std::env::var("DATABASE_URL")?;
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&database_url)
        .await?;

    let config = AppConfig::from_env();
    let sidecar_url =
        std::env::var("SIDECAR_URL").unwrap_or_else(|_| "http://127.0.0.1:18001".to_string());
    let sidecar_secret = std::env::var("SIDECAR_SHARED_SECRET").ok();

    let s3_endpoint = std::env::var("SUPABASE_S3_ENDPOINT").unwrap_or_default();
    let s3_access_key = std::env::var("SUPABASE_S3_ACCESS_KEY").unwrap_or_default();
    let s3_secret_key = std::env::var("SUPABASE_S3_SECRET_KEY").unwrap_or_default();
    let storage: Arc<dyn ArtifactStorage> = if !s3_endpoint.is_empty()
        && !s3_endpoint.contains("project-ref.supabase.co")
        && !s3_access_key.is_empty()
        && !s3_access_key.contains("placeholder")
        && !s3_secret_key.is_empty()
        && !s3_secret_key.contains("placeholder")
    {
        Arc::new(SupabaseS3Storage::new(
            s3_endpoint,
            std::env::var("SUPABASE_S3_REGION").unwrap_or_else(|_| "us-east-1".to_string()),
            std::env::var("SUPABASE_S3_BUCKET")
                .unwrap_or_else(|_| "signalproof-artifacts".to_string()),
            s3_access_key,
            s3_secret_key,
        ))
    } else {
        Arc::new(MemoryArtifactStorage::default())
    };

    let resend_key = std::env::var("RESEND_API_KEY").unwrap_or_default();
    let mailer: Arc<dyn Mailer> = if !resend_key.is_empty() && resend_key != "re_placeholder" {
        Arc::new(ResendMailer::new(
            resend_key,
            std::env::var("RESEND_FROM_EMAIL")
                .unwrap_or_else(|_| "reports@signalproof.example.com".to_string()),
        ))
    } else {
        Arc::new(MockMailer::default())
    };

    let state = AppState {
        stripe: Arc::new(HttpStripeClient::new(config.stripe_secret_key.clone())),
        config,
        repo: Arc::new(PgSignalRepo::new(pool)),
        sidecar: Arc::new(HttpSidecarClient::new(sidecar_url, sidecar_secret)),
        dns: Arc::new(HickoryDnsChecker::new()),
        storage,
        mailer,
        ops_tx: new_ops_channel(),
    };

    spawn_dispatcher_loop(state.clone(), "control-plane-worker-1".to_string());
    spawn_cron_loops(state.clone());

    let bind_addr =
        std::env::var("CONTROL_PLANE_BIND").unwrap_or_else(|_| "0.0.0.0:8080".to_string());
    let listener = tokio::net::TcpListener::bind(&bind_addr).await?;
    tracing::info!(%bind_addr, "signalproof control-plane listening");

    axum::serve(listener, build_app(state)).await?;
    Ok(())
}
