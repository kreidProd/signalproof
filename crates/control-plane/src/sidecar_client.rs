use std::sync::Arc;

use async_trait::async_trait;
use reqwest::Client;
use thiserror::Error;
use tokio::sync::RwLock;

use crate::models::{SidecarHealthResponse, SidecarPdfRequest, SidecarScanRequest, SidecarScanResponse};

#[derive(Debug, Error)]
pub enum SidecarError {
    #[error("sidecar transport error: {0}")]
    Transport(String),
    #[error("sidecar returned HTTP {0}: {1}")]
    HttpStatus(u16, String),
}

#[async_trait]
pub trait SidecarClient: Send + Sync {
    async fn healthz(&self) -> Result<SidecarHealthResponse, SidecarError>;
    async fn scan(&self, req: &SidecarScanRequest) -> Result<SidecarScanResponse, SidecarError>;
    async fn render_pdf(&self, req: &SidecarPdfRequest) -> Result<Vec<u8>, SidecarError>;
}

pub struct HttpSidecarClient {
    base_url: String,
    shared_secret: Option<String>,
    http: Client,
}

impl HttpSidecarClient {
    pub fn new(base_url: impl Into<String>, shared_secret: Option<String>) -> Self {
        Self {
            base_url: base_url.into().trim_end_matches('/').to_string(),
            shared_secret,
            http: Client::new(),
        }
    }

    fn apply_secret(&self, req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        match &self.shared_secret {
            Some(secret) if !secret.is_empty() => req.header("x-sidecar-secret", secret),
            _ => req,
        }
    }
}

#[async_trait]
impl SidecarClient for HttpSidecarClient {
    async fn healthz(&self) -> Result<SidecarHealthResponse, SidecarError> {
        let url = format!("{}/healthz", self.base_url);
        let resp = self
            .apply_secret(self.http.get(&url))
            .send()
            .await
            .map_err(|e| SidecarError::Transport(e.to_string()))?;
        if !resp.status().is_success() {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(SidecarError::HttpStatus(code, text));
        }
        resp.json()
            .await
            .map_err(|e| SidecarError::Transport(e.to_string()))
    }

    async fn scan(&self, req: &SidecarScanRequest) -> Result<SidecarScanResponse, SidecarError> {
        let url = format!("{}/scan", self.base_url);
        let resp = self
            .apply_secret(self.http.post(&url).json(req))
            .send()
            .await
            .map_err(|e| SidecarError::Transport(e.to_string()))?;
        if !resp.status().is_success() {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(SidecarError::HttpStatus(code, text));
        }
        resp.json()
            .await
            .map_err(|e| SidecarError::Transport(e.to_string()))
    }

    async fn render_pdf(&self, req: &SidecarPdfRequest) -> Result<Vec<u8>, SidecarError> {
        let url = format!("{}/render-pdf", self.base_url);
        let resp = self
            .apply_secret(self.http.post(&url).json(req))
            .send()
            .await
            .map_err(|e| SidecarError::Transport(e.to_string()))?;
        if !resp.status().is_success() {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(SidecarError::HttpStatus(code, text));
        }
        resp.bytes()
            .await
            .map(|b| b.to_vec())
            .map_err(|e| SidecarError::Transport(e.to_string()))
    }
}

#[derive(Clone)]
pub struct MockSidecarClient {
    scan_response: Arc<RwLock<SidecarScanResponse>>,
    pdf_bytes: Arc<RwLock<Vec<u8>>>,
}

impl MockSidecarClient {
    pub fn new(scan_response: SidecarScanResponse) -> Self {
        Self {
            scan_response: Arc::new(RwLock::new(scan_response)),
            pdf_bytes: Arc::new(RwLock::new(b"%PDF-1.4\n%SignalProofMock\n%%EOF\n".to_vec())),
        }
    }

    pub async fn set_scan_response(&self, resp: SidecarScanResponse) {
        *self.scan_response.write().await = resp;
    }
}

#[async_trait]
impl SidecarClient for MockSidecarClient {
    async fn healthz(&self) -> Result<SidecarHealthResponse, SidecarError> {
        Ok(SidecarHealthResponse {
            status: "ok".to_string(),
            active_contexts: Some(0),
            memory_mb: Some(128.0),
        })
    }

    async fn scan(&self, _req: &SidecarScanRequest) -> Result<SidecarScanResponse, SidecarError> {
        Ok(self.scan_response.read().await.clone())
    }

    async fn render_pdf(&self, _req: &SidecarPdfRequest) -> Result<Vec<u8>, SidecarError> {
        Ok(self.pdf_bytes.read().await.clone())
    }
}
