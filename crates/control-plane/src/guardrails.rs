use axum::http::{HeaderMap, HeaderValue};
use once_cell::sync::Lazy;
use regex::Regex;
use thiserror::Error;

static FORBIDDEN_COPY_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?i)\b(illegal|violations?|unlawful|non-compliant|breach\s+of\s+law|hipaa\s+violations?)\b",
    )
    .expect("valid forbidden copy regex")
});

#[derive(Debug, Error, PartialEq, Eq)]
pub enum GuardrailError {
    #[error("observed copy contains forbidden legal terminology: {0}")]
    ForbiddenCopy(String),
}

/// Validates that generated copy describes observed technical behavior only
/// and contains zero forbidden legal-conclusion terms.
pub fn validate_observed_copy(text: &str) -> Result<(), GuardrailError> {
    if let Some(m) = FORBIDDEN_COPY_RE.find(text) {
        return Err(GuardrailError::ForbiddenCopy(m.as_str().to_string()));
    }
    Ok(())
}

/// Returns true when the ecommerce platform uses merchant-managed checkout scripts
/// (`woocommerce`, `magento`, `bigcommerce`, `custom`) rather than locked platform checkout (`shopify`).
pub fn pci_scope_for_platform(platform: &str) -> bool {
    matches!(
        platform.trim().to_ascii_lowercase().as_str(),
        "woocommerce" | "magento" | "bigcommerce" | "custom"
    )
}

/// Standard privacy/crawler response headers required on every `/r/{token}` response.
pub fn noindex_response_headers() -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert(
        "X-Robots-Tag",
        HeaderValue::from_static("noindex, nofollow"),
    );
    headers.insert("Referrer-Policy", HeaderValue::from_static("no-referrer"));
    headers
}
