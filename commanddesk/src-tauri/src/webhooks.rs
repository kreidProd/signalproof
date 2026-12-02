use axum::{
    body::Bytes,
    extract::Query,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::reboot_vps;

#[derive(Deserialize)]
pub struct GmailTokenQuery {
    pub token: Option<String>,
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = Sha256::digest(key);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }

    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    outer.finalize().into()
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn verify_github_sig(secret: &str, sig_header: &str, body: &[u8]) -> bool {
    let Some(hex_sig) = sig_header.strip_prefix("sha256=") else {
        return false;
    };
    let expected = hex::encode(hmac_sha256(secret.as_bytes(), body));
    ct_eq(expected.as_bytes(), hex_sig.trim().as_bytes())
}

pub fn verify_slack_sig(secret: &str, ts_header: &str, sig_header: &str, body: &[u8], now: i64) -> bool {
    let Ok(ts) = ts_header.trim().parse::<i64>() else {
        return false;
    };
    if (now - ts).abs() > 300 {
        return false;
    }
    let Some(hex_sig) = sig_header.strip_prefix("v0=") else {
        return false;
    };
    let mut base = format!("v0:{ts}:").into_bytes();
    base.extend_from_slice(body);
    let expected = hex::encode(hmac_sha256(secret.as_bytes(), &base));
    ct_eq(expected.as_bytes(), hex_sig.trim().as_bytes())
}

pub fn slack_route_unit(event: &Value) -> Option<&'static str> {
    if event.get("bot_id").is_some() || event.get("subtype").and_then(Value::as_str) == Some("bot_message") {
        return None;
    }
    let text = event.get("text").and_then(Value::as_str).unwrap_or("").to_lowercase();
    let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
    if text.contains("drain") || text.contains("approve") {
        Some("reboot-drain.service")
    } else if text.contains("digest") {
        Some("reboot-coo-digest.service")
    } else if text.contains("storm") {
        Some("reboot-storm.service")
    } else if text.contains("sync") {
        Some("reboot-sync.service")
    } else if kind == "app_mention" {
        Some("reboot-decision-sync.service")
    } else {
        None
    }
}

async fn trigger_async(unit: &'static str) -> Response {
    match tokio::task::spawn_blocking(move || reboot_vps::trigger_vps_job(unit)).await {
        Ok(Ok(res)) => Json(res).into_response(),
        Ok(Err((code, msg))) => (
            StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            Json(json!({ "error": msg })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("task join error: {e}") })),
        )
            .into_response(),
    }
}

pub async fn github_webhook_handler(headers: HeaderMap, body: Bytes) -> Response {
    let secret = std::env::var("GITHUB_WEBHOOK_SECRET").unwrap_or_default();
    if secret.trim().is_empty() {
        return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "GITHUB_WEBHOOK_SECRET not configured" }))).into_response();
    }
    let sig = headers.get("x-hub-signature-256").and_then(|v| v.to_str().ok()).unwrap_or("");
    if !verify_github_sig(secret.trim(), sig, &body) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "invalid github signature" }))).into_response();
    }
    let event = headers.get("x-github-event").and_then(|v| v.to_str().ok()).unwrap_or("");
    if event == "ping" {
        return Json(json!({ "ok": true, "event": "ping" })).into_response();
    }
    if event != "push" {
        return Json(json!({ "ok": true, "ignored": event })).into_response();
    }
    let payload: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    if payload.get("ref").and_then(Value::as_str) != Some("refs/heads/main") {
        return Json(json!({ "ok": true, "ignored": "non-main branch" })).into_response();
    }
    trigger_async("reboot-sync.service").await
}

pub async fn slack_webhook_handler(headers: HeaderMap, body: Bytes) -> Response {
    let secret = std::env::var("SLACK_SIGNING_SECRET").unwrap_or_default();
    if secret.trim().is_empty() {
        return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "SLACK_SIGNING_SECRET not configured" }))).into_response();
    }
    let ts = headers.get("x-slack-request-timestamp").and_then(|v| v.to_str().ok()).unwrap_or("");
    let sig = headers.get("x-slack-signature").and_then(|v| v.to_str().ok()).unwrap_or("");
    if !verify_slack_sig(secret.trim(), ts, sig, &body, Utc::now().timestamp()) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "invalid slack signature" }))).into_response();
    }
    let payload: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    if payload.get("type").and_then(Value::as_str) == Some("url_verification") {
        return Json(json!({ "challenge": payload.get("challenge").and_then(Value::as_str).unwrap_or("") })).into_response();
    }
    if let Some(unit) = payload.get("event").and_then(slack_route_unit) {
        return trigger_async(unit).await;
    }
    Json(json!({ "ok": true, "ignored": true })).into_response()
}

pub async fn gmail_webhook_handler(
    headers: HeaderMap,
    Query(query): Query<GmailTokenQuery>,
) -> Response {
    let expected = std::env::var("GMAIL_PUBSUB_TOKEN")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| std::env::var("COMMANDDESK_API_TOKEN").ok().filter(|s| !s.trim().is_empty()));
    let Some(expected) = expected else {
        return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "GMAIL_PUBSUB_TOKEN not configured" }))).into_response();
    };
    let bearer = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(str::trim)
        .unwrap_or("");
    let provided = query.token.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or(bearer);
    if !ct_eq(expected.trim().as_bytes(), provided.as_bytes()) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "invalid gmail token" }))).into_response();
    }
    trigger_async("reboot-upload-watch.service").await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_signature_roundtrip() {
        let body = br#"{"ref":"refs/heads/main"}"#;
        let mac = hex::encode(hmac_sha256(b"my-secret", body));
        assert!(verify_github_sig("my-secret", &format!("sha256={mac}"), body));
        assert!(!verify_github_sig("wrong", &format!("sha256={mac}"), body));
    }

    #[test]
    fn slack_signature_roundtrip() {
        let body = br#"{"type":"url_verification","challenge":"abc"}"#;
        let ts = 1_700_000_000i64;
        let base = format!("v0:{ts}:{}", std::str::from_utf8(body).unwrap());
        let mac = hex::encode(hmac_sha256(b"slack-sec", base.as_bytes()));
        assert!(verify_slack_sig("slack-sec", "1700000000", &format!("v0={mac}"), body, ts + 10));
        assert!(!verify_slack_sig("slack-sec", "1700000000", &format!("v0={mac}"), body, ts + 400));
    }

    #[test]
    fn slack_routes_keywords_and_ignores_bots() {
        assert_eq!(slack_route_unit(&json!({"type": "app_mention", "text": "run drain"})), Some("reboot-drain.service"));
        assert_eq!(slack_route_unit(&json!({"type": "app_mention", "text": "hey"})), Some("reboot-decision-sync.service"));
        assert_eq!(slack_route_unit(&json!({"type": "message", "bot_id": "B1", "text": "drain"})), None);
    }
}
