use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use reqwest::Client;
use sha2::{Digest, Sha256};
use thiserror::Error;
use tokio::sync::RwLock;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("storage configuration error: {0}")]
    Config(String),
    #[error("storage transport error: {0}")]
    Transport(String),
    #[error("storage returned HTTP {0}: {1}")]
    HttpStatus(u16, String),
    #[error("artifact not found: {0}")]
    NotFound(String),
}

#[async_trait]
pub trait ArtifactStorage: Send + Sync {
    async fn put_object(
        &self,
        key: &str,
        content_type: &str,
        body: Vec<u8>,
    ) -> Result<String, StorageError>;

    async fn get_object(&self, key: &str) -> Result<(String, Vec<u8>), StorageError>;
}

#[derive(Debug, Clone)]
pub struct S3SigV4Headers {
    pub amz_date: String,
    pub payload_sha256: String,
    pub authorization: String,
}

fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn derive_signing_key(secret_key: &str, date_stamp: &str, region: &str, service: &str) -> Vec<u8> {
    let k_date = hmac_sha256(format!("AWS4{secret_key}").as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, service.as_bytes());
    hmac_sha256(&k_service, b"aws4_request")
}

pub fn sign_s3_request_headers(
    method: &str,
    host: &str,
    canonical_uri: &str,
    region: &str,
    creds: (&str, &str),
    payload: &[u8],
    now: DateTime<Utc>,
) -> S3SigV4Headers {
    let (access_key, secret_key) = creds;
    let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
    let date_stamp = now.format("%Y%m%d").to_string();
    let payload_sha256 = sha256_hex(payload);

    let canonical_headers = format!(
        "host:{host}\nx-amz-content-sha256:{payload_sha256}\nx-amz-date:{amz_date}\n"
    );
    let signed_headers = "host;x-amz-content-sha256;x-amz-date";
    let canonical_request = format!(
        "{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_sha256}"
    );

    let credential_scope = format!("{date_stamp}/{region}/s3/aws4_request");
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n{}",
        sha256_hex(canonical_request.as_bytes())
    );

    let signing_key = derive_signing_key(secret_key, &date_stamp, region, "s3");
    let signature = hex::encode(hmac_sha256(&signing_key, string_to_sign.as_bytes()));

    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={access_key}/{credential_scope}, SignedHeaders={signed_headers}, Signature={signature}"
    );

    S3SigV4Headers {
        amz_date,
        payload_sha256,
        authorization,
    }
}

pub fn sign_s3_put_headers(
    host: &str,
    canonical_uri: &str,
    region: &str,
    access_key: &str,
    secret_key: &str,
    payload: &[u8],
    now: DateTime<Utc>,
) -> S3SigV4Headers {
    sign_s3_request_headers(
        "PUT",
        host,
        canonical_uri,
        region,
        (access_key, secret_key),
        payload,
        now,
    )
}

pub struct SupabaseS3Storage {
    endpoint: String,
    region: String,
    bucket: String,
    access_key: String,
    secret_key: String,
    http: Client,
}

impl SupabaseS3Storage {
    pub fn new(
        endpoint: impl Into<String>,
        region: impl Into<String>,
        bucket: impl Into<String>,
        access_key: impl Into<String>,
        secret_key: impl Into<String>,
    ) -> Self {
        Self {
            endpoint: endpoint.into().trim_end_matches('/').to_string(),
            region: region.into(),
            bucket: bucket.into(),
            access_key: access_key.into(),
            secret_key: secret_key.into(),
            http: Client::new(),
        }
    }

    fn parse_host_and_prefix(&self) -> Result<(String, String), StorageError> {
        let stripped = self
            .endpoint
            .strip_prefix("https://")
            .or_else(|| self.endpoint.strip_prefix("http://"))
            .ok_or_else(|| StorageError::Config("invalid S3 endpoint URL".to_string()))?;
        match stripped.split_once('/') {
            Some((host, path)) => Ok((host.to_string(), format!("/{}", path.trim_matches('/')))),
            None => Ok((stripped.to_string(), String::new())),
        }
    }
}

#[async_trait]
impl ArtifactStorage for SupabaseS3Storage {
    async fn put_object(
        &self,
        key: &str,
        content_type: &str,
        body: Vec<u8>,
    ) -> Result<String, StorageError> {
        let clean_key = key.trim_start_matches('/');
        let (host, prefix) = self.parse_host_and_prefix()?;
        let canonical_uri = format!("{}/{}/{}", prefix, self.bucket, clean_key);
        let url = format!("{}/{}/{}", self.endpoint, self.bucket, clean_key);
        let sig = sign_s3_put_headers(
            &host,
            &canonical_uri,
            &self.region,
            &self.access_key,
            &self.secret_key,
            &body,
            Utc::now(),
        );

        let resp = self
            .http
            .put(&url)
            .header("Host", &host)
            .header("Content-Type", content_type)
            .header("x-amz-date", &sig.amz_date)
            .header("x-amz-content-sha256", &sig.payload_sha256)
            .header("Authorization", &sig.authorization)
            .body(body)
            .send()
            .await
            .map_err(|e| StorageError::Transport(e.to_string()))?;

        if !resp.status().is_success() {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(StorageError::HttpStatus(code, text));
        }

        Ok(clean_key.to_string())
    }

    async fn get_object(&self, key: &str) -> Result<(String, Vec<u8>), StorageError> {
        let clean_key = key.trim_start_matches('/');
        let (host, prefix) = self.parse_host_and_prefix()?;
        let canonical_uri = format!("{}/{}/{}", prefix, self.bucket, clean_key);
        let url = format!("{}/{}/{}", self.endpoint, self.bucket, clean_key);
        let sig = sign_s3_request_headers(
            "GET",
            &host,
            &canonical_uri,
            &self.region,
            (&self.access_key, &self.secret_key),
            b"",
            Utc::now(),
        );

        let resp = self
            .http
            .get(&url)
            .header("Host", &host)
            .header("x-amz-date", &sig.amz_date)
            .header("x-amz-content-sha256", &sig.payload_sha256)
            .header("Authorization", &sig.authorization)
            .send()
            .await
            .map_err(|e| StorageError::Transport(e.to_string()))?;

        if resp.status().as_u16() == 404 {
            return Err(StorageError::NotFound(clean_key.to_string()));
        }
        if !resp.status().is_success() {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(StorageError::HttpStatus(code, text));
        }

        let content_type = resp
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        let bytes = resp
            .bytes()
            .await
            .map(|b| b.to_vec())
            .map_err(|e| StorageError::Transport(e.to_string()))?;
        Ok((content_type, bytes))
    }
}

#[derive(Debug, Clone)]
pub struct StoredObject {
    pub content_type: String,
    pub body: Vec<u8>,
}

#[derive(Debug, Default, Clone)]
pub struct MemoryArtifactStorage {
    objects: Arc<RwLock<HashMap<String, StoredObject>>>,
}

impl MemoryArtifactStorage {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn get(&self, key: &str) -> Option<StoredObject> {
        self.objects.read().await.get(key).cloned()
    }
}

#[async_trait]
impl ArtifactStorage for MemoryArtifactStorage {
    async fn put_object(
        &self,
        key: &str,
        content_type: &str,
        body: Vec<u8>,
    ) -> Result<String, StorageError> {
        let clean_key = key.trim_start_matches('/').to_string();
        self.objects.write().await.insert(
            clean_key.clone(),
            StoredObject {
                content_type: content_type.to_string(),
                body,
            },
        );
        Ok(clean_key)
    }

    async fn get_object(&self, key: &str) -> Result<(String, Vec<u8>), StorageError> {
        let clean_key = key.trim_start_matches('/');
        let guard = self.objects.read().await;
        let obj = guard
            .get(clean_key)
            .ok_or_else(|| StorageError::NotFound(clean_key.to_string()))?;
        Ok((obj.content_type.clone(), obj.body.clone()))
    }
}
