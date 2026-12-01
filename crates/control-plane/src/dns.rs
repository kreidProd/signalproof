use std::collections::HashMap;

use async_trait::async_trait;
use hickory_resolver::config::{ResolverConfig, ResolverOpts};
use hickory_resolver::TokioAsyncResolver;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DnsError {
    #[error("dns lookup failed: {0}")]
    Lookup(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DnsPosture {
    pub spf_record: Option<String>,
    pub dmarc_record: Option<String>,
    pub email_posture: String,
}

#[async_trait]
pub trait DnsPostureChecker: Send + Sync {
    async fn lookup_txt(&self, name: &str) -> Result<Vec<String>, DnsError>;
}

pub struct HickoryDnsChecker {
    resolver: TokioAsyncResolver,
}

impl HickoryDnsChecker {
    pub fn new() -> Self {
        let resolver = TokioAsyncResolver::tokio_from_system_conf().unwrap_or_else(|_| {
            TokioAsyncResolver::tokio(ResolverConfig::default(), ResolverOpts::default())
        });
        Self { resolver }
    }
}

impl Default for HickoryDnsChecker {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl DnsPostureChecker for HickoryDnsChecker {
    async fn lookup_txt(&self, name: &str) -> Result<Vec<String>, DnsError> {
        let resp = self
            .resolver
            .txt_lookup(name)
            .await
            .map_err(|e| DnsError::Lookup(e.to_string()))?;
        let records = resp
            .iter()
            .map(|r| {
                r.txt_data()
                    .iter()
                    .map(|b| String::from_utf8_lossy(b).into_owned())
                    .collect::<String>()
            })
            .collect();
        Ok(records)
    }
}

#[derive(Debug, Default, Clone)]
pub struct MockDnsChecker {
    records: HashMap<String, Vec<String>>,
}

impl MockDnsChecker {
    pub fn new(records: HashMap<String, Vec<String>>) -> Self {
        Self { records }
    }
}

#[async_trait]
impl DnsPostureChecker for MockDnsChecker {
    async fn lookup_txt(&self, name: &str) -> Result<Vec<String>, DnsError> {
        let key = name.trim_end_matches('.').to_ascii_lowercase();
        Ok(self.records.get(&key).cloned().unwrap_or_default())
    }
}

pub fn extract_spf_record(txt_records: &[String]) -> Option<String> {
    txt_records
        .iter()
        .find(|r| r.to_ascii_lowercase().starts_with("v=spf1"))
        .cloned()
}

pub fn extract_dmarc_record(txt_records: &[String]) -> Option<String> {
    txt_records
        .iter()
        .find(|r| r.to_ascii_lowercase().starts_with("v=dmarc1"))
        .cloned()
}

pub fn classify_email_posture(spf: Option<&str>, dmarc: Option<&str>) -> String {
    let (Some(_), Some(dmarc_val)) = (spf, dmarc) else {
        return "weak".to_string();
    };
    let lower = dmarc_val.to_ascii_lowercase();
    if lower.contains("p=reject") || lower.contains("p=quarantine") {
        "strong".to_string()
    } else {
        "moderate".to_string()
    }
}

pub async fn evaluate_dns_posture(checker: &dyn DnsPostureChecker, domain: &str) -> DnsPosture {
    let clean_domain = domain.trim().trim_end_matches('.');
    let spf_txt = checker.lookup_txt(clean_domain).await.unwrap_or_default();
    let dmarc_name = format!("_dmarc.{clean_domain}");
    let dmarc_txt = checker.lookup_txt(&dmarc_name).await.unwrap_or_default();

    let spf_record = extract_spf_record(&spf_txt);
    let dmarc_record = extract_dmarc_record(&dmarc_txt);
    let email_posture = classify_email_posture(spf_record.as_deref(), dmarc_record.as_deref());

    DnsPosture {
        spf_record,
        dmarc_record,
        email_posture,
    }
}
