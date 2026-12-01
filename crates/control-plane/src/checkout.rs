use std::sync::Arc;

use async_trait::async_trait;
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::RwLock;

use crate::state::{AppConfig, AppState};

#[derive(Debug, Error)]
pub enum StripeError {
    #[error("invalid checkout plan: {0}")]
    InvalidPlan(String),
    #[error("stripe transport error: {0}")]
    Transport(String),
    #[error("stripe returned HTTP {0}: {1}")]
    HttpStatus(u16, String),
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateCheckoutRequest {
    pub plan: String,
    pub report_token: Option<String>,
    pub customer_email: Option<String>,
    pub success_url: Option<String>,
    pub cancel_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreateCheckoutResponse {
    pub session_id: String,
    pub checkout_url: String,
    pub plan_tier: String,
}

#[async_trait]
pub trait StripeClient: Send + Sync {
    async fn create_checkout_session(
        &self,
        form_params: &[(String, String)],
    ) -> Result<(String, String), StripeError>;
}

pub struct HttpStripeClient {
    secret_key: String,
    http: Client,
}

impl HttpStripeClient {
    pub fn new(secret_key: impl Into<String>) -> Self {
        Self {
            secret_key: secret_key.into(),
            http: Client::new(),
        }
    }
}

#[async_trait]
impl StripeClient for HttpStripeClient {
    async fn create_checkout_session(
        &self,
        form_params: &[(String, String)],
    ) -> Result<(String, String), StripeError> {
        let resp = self
            .http
            .post("https://api.stripe.com/v1/checkout/sessions")
            .bearer_auth(&self.secret_key)
            .form(form_params)
            .send()
            .await
            .map_err(|e| StripeError::Transport(e.to_string()))?;

        if !resp.status().is_success() {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(StripeError::HttpStatus(code, text));
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| StripeError::Transport(e.to_string()))?;
        let id = body["id"].as_str().unwrap_or_default().to_string();
        let url = body["url"].as_str().unwrap_or_default().to_string();
        Ok((id, url))
    }
}

pub type CapturedFormParams = Arc<RwLock<Vec<Vec<(String, String)>>>>;

#[derive(Debug, Default, Clone)]
pub struct MockStripeClient {
    pub captured_params: CapturedFormParams,
}

impl MockStripeClient {
    pub fn new() -> Self {
        Self::default()
    }
}

#[async_trait]
impl StripeClient for MockStripeClient {
    async fn create_checkout_session(
        &self,
        form_params: &[(String, String)],
    ) -> Result<(String, String), StripeError> {
        self.captured_params
            .write()
            .await
            .push(form_params.to_vec());
        Ok((
            "cs_test_mock_123".to_string(),
            "https://checkout.stripe.com/c/pay/cs_test_mock_123".to_string(),
        ))
    }
}

pub fn build_checkout_form_params(
    config: &AppConfig,
    req: &CreateCheckoutRequest,
) -> Result<(String, Vec<(String, String)>), StripeError> {
    let base = config.public_base_url.trim_end_matches('/');
    let default_success = match &req.report_token {
        Some(t) => format!("{base}/r/{t}?unlocked=1"),
        None => format!("{base}/portal?unlocked=1"),
    };
    let default_cancel = match &req.report_token {
        Some(t) => format!("{base}/r/{t}"),
        None => format!("{base}/"),
    };

    let success_url = req.success_url.clone().unwrap_or(default_success);
    let cancel_url = req.cancel_url.clone().unwrap_or(default_cancel);

    let mut params = vec![
        ("mode".to_string(), "subscription".to_string()),
        ("success_url".to_string(), success_url),
        ("cancel_url".to_string(), cancel_url),
    ];

    if let Some(email) = &req.customer_email {
        params.push(("customer_email".to_string(), email.clone()));
    }
    if let Some(token) = &req.report_token {
        params.push(("metadata[report_token]".to_string(), token.clone()));
    }

    let plan_tier = match req.plan.as_str() {
        "option_a" | "single_setup_497" => {
            params.push((
                "line_items[0][price]".to_string(),
                config.stripe_price_setup_497.clone(),
            ));
            params.push(("line_items[0][quantity]".to_string(), "1".to_string()));
            params.push((
                "line_items[1][price]".to_string(),
                config.stripe_price_monitor_249.clone(),
            ));
            params.push(("line_items[1][quantity]".to_string(), "1".to_string()));
            params.push((
                "subscription_data[trial_period_days]".to_string(),
                "30".to_string(),
            ));
            params.push((
                "metadata[plan_tier]".to_string(),
                "single_setup_497".to_string(),
            ));
            "single_setup_497".to_string()
        }
        "agency" | "agency_499" => {
            params.push((
                "line_items[0][price]".to_string(),
                config.stripe_price_agency_499.clone(),
            ));
            params.push(("line_items[0][quantity]".to_string(), "1".to_string()));
            params.push(("metadata[plan_tier]".to_string(), "agency_499".to_string()));
            params.push(("metadata[max_domains]".to_string(), "15".to_string()));
            "agency_499".to_string()
        }
        other => return Err(StripeError::InvalidPlan(other.to_string())),
    };

    Ok((plan_tier, params))
}

pub async fn create_checkout_session_handler(
    State(state): State<AppState>,
    Json(req): Json<CreateCheckoutRequest>,
) -> Result<Json<CreateCheckoutResponse>, (StatusCode, Json<serde_json::Value>)> {
    let (plan_tier, params) = build_checkout_form_params(&state.config, &req).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    let (session_id, checkout_url) = state
        .stripe
        .create_checkout_session(&params)
        .await
        .map_err(|e| {
            (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?;

    Ok(Json(CreateCheckoutResponse {
        session_id,
        checkout_url,
        plan_tier,
    }))
}
