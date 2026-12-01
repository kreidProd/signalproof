use std::sync::Arc;

use async_trait::async_trait;
use reqwest::Client;
use serde::Serialize;
use thiserror::Error;
use tokio::sync::RwLock;

use crate::guardrails::{validate_observed_copy, GuardrailError};

#[derive(Debug, Error)]
pub enum MailerError {
    #[error("guardrail rejected email copy: {0}")]
    Guardrail(#[from] GuardrailError),
    #[error("mailer transport error: {0}")]
    Transport(String),
    #[error("mailer returned HTTP {0}: {1}")]
    HttpStatus(u16, String),
}

#[derive(Debug, Clone)]
pub struct EmailMessage {
    pub to: String,
    pub subject: String,
    pub html_body: String,
    pub text_body: String,
}

impl EmailMessage {
    pub fn validate(&self) -> Result<(), GuardrailError> {
        validate_observed_copy(&self.subject)?;
        validate_observed_copy(&self.html_body)?;
        validate_observed_copy(&self.text_body)?;
        Ok(())
    }
}

#[async_trait]
pub trait Mailer: Send + Sync {
    async fn send_email(&self, msg: &EmailMessage) -> Result<String, MailerError>;
}

pub struct ResendMailer {
    api_key: String,
    from_email: String,
    http: Client,
}

impl ResendMailer {
    pub fn new(api_key: impl Into<String>, from_email: impl Into<String>) -> Self {
        Self {
            api_key: api_key.into(),
            from_email: from_email.into(),
            http: Client::new(),
        }
    }
}

#[derive(Serialize)]
struct ResendPayload<'a> {
    from: &'a str,
    to: [&'a str; 1],
    subject: &'a str,
    html: &'a str,
    text: &'a str,
}

#[async_trait]
impl Mailer for ResendMailer {
    async fn send_email(&self, msg: &EmailMessage) -> Result<String, MailerError> {
        msg.validate()?;
        let payload = ResendPayload {
            from: &self.from_email,
            to: [&msg.to],
            subject: &msg.subject,
            html: &msg.html_body,
            text: &msg.text_body,
        };
        let resp = self
            .http
            .post("https://api.resend.com/emails")
            .bearer_auth(&self.api_key)
            .json(&payload)
            .send()
            .await
            .map_err(|e| MailerError::Transport(e.to_string()))?;

        if !resp.status().is_success() {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(MailerError::HttpStatus(code, text));
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| MailerError::Transport(e.to_string()))?;
        Ok(body["id"].as_str().unwrap_or("sent").to_string())
    }
}

#[derive(Debug, Default, Clone)]
pub struct MockMailer {
    sent: Arc<RwLock<Vec<EmailMessage>>>,
}

impl MockMailer {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn sent_messages(&self) -> Vec<EmailMessage> {
        self.sent.read().await.clone()
    }
}

#[async_trait]
impl Mailer for MockMailer {
    async fn send_email(&self, msg: &EmailMessage) -> Result<String, MailerError> {
        msg.validate()?;
        self.sent.write().await.push(msg.clone());
        Ok(format!("mock-email-{}", uuid::Uuid::new_v4()))
    }
}
