use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TrackerEvidence {
    pub name: String,
    pub url: String,
    pub category: String,
    pub phase: String,
    #[serde(default)]
    pub initiator: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScriptEvidence {
    pub url: String,
    pub sha256: String,
    pub sri_present: bool,
    #[serde(default)]
    pub sri_integrity: Option<String>,
    pub csp_covered: bool,
    #[serde(default)]
    pub first_seen_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScanEvidence {
    #[serde(default)]
    pub trackers: Vec<TrackerEvidence>,
    #[serde(default)]
    pub scripts: Vec<ScriptEvidence>,
    #[serde(default)]
    pub csp_header: Option<String>,
    #[serde(default)]
    pub health_signals: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct Target {
    pub id: Uuid,
    pub domain: String,
    pub canonical_url: String,
    pub vertical: String,
    pub platform: Option<String>,
    pub cmp_vendor: Option<String>,
    pub pci_merchant_managed: bool,
    pub spf_record: Option<String>,
    pub dmarc_record: Option<String>,
    pub email_posture: String,
    pub estimated_revenue_band: Option<String>,
    pub source: String,
    pub enrichment_status: String,
    pub contact_email: Option<String>,
    pub contact_name: Option<String>,
    pub contact_title: Option<String>,
    pub sequencer_status: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewTarget {
    pub domain: String,
    pub canonical_url: String,
    pub vertical: String,
    pub platform: Option<String>,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct Customer {
    pub id: Uuid,
    pub email: String,
    pub company_name: Option<String>,
    pub stripe_customer_id: Option<String>,
    pub stripe_subscription_id: Option<String>,
    pub plan_tier: String,
    pub subscription_status: String,
    pub portal_api_token: String,
    pub max_domains: i32,
    pub trial_ends_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewCustomer {
    pub email: String,
    pub company_name: Option<String>,
    pub stripe_customer_id: Option<String>,
    pub stripe_subscription_id: Option<String>,
    pub plan_tier: String,
    pub subscription_status: String,
    pub portal_api_token: String,
    pub max_domains: i32,
    pub trial_ends_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct Scan {
    pub id: Uuid,
    pub target_id: Uuid,
    pub report_token: String,
    pub scan_kind: String,
    pub parent_scan_id: Option<Uuid>,
    pub grade: String,
    pub unlocked: bool,
    pub customer_id: Option<Uuid>,
    pub platform: String,
    pub pci_merchant_managed: bool,
    pub cmp_vendor: Option<String>,
    pub opt_out_clicked: bool,
    pub gpc_sent: bool,
    pub pre_consent_tracker_count: i32,
    pub post_optout_tracker_count: i32,
    pub pci_script_count: i32,
    pub missing_sri_count: i32,
    pub csp_present: bool,
    pub mobile_cart_redirect_ok: bool,
    pub health_rules_triggered: i32,
    pub observed_summary: String,
    pub evidence_json: serde_json::Value,
    pub before_screenshot_key: Option<String>,
    pub after_screenshot_key: Option<String>,
    pub fix_pack_pdf_key: Option<String>,
    pub pci_csv_key: Option<String>,
    pub proof_of_fix_pdf_key: Option<String>,
    pub scanned_at: DateTime<Utc>,
}

impl Scan {
    pub fn parsed_evidence(&self) -> ScanEvidence {
        serde_json::from_value(self.evidence_json.clone()).unwrap_or_default()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewScan {
    pub target_id: Uuid,
    pub report_token: String,
    pub scan_kind: String,
    pub parent_scan_id: Option<Uuid>,
    pub grade: String,
    pub unlocked: bool,
    pub customer_id: Option<Uuid>,
    pub platform: String,
    pub pci_merchant_managed: bool,
    pub cmp_vendor: Option<String>,
    pub opt_out_clicked: bool,
    pub gpc_sent: bool,
    pub pre_consent_tracker_count: i32,
    pub post_optout_tracker_count: i32,
    pub pci_script_count: i32,
    pub missing_sri_count: i32,
    pub csp_present: bool,
    pub mobile_cart_redirect_ok: bool,
    pub health_rules_triggered: i32,
    pub observed_summary: String,
    pub evidence_json: serde_json::Value,
    pub before_screenshot_key: Option<String>,
    pub after_screenshot_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanWithTarget {
    pub scan: Scan,
    pub target: Target,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct ScanJob {
    pub id: Uuid,
    pub target_id: Uuid,
    pub job_type: String,
    pub status: String,
    pub priority: i32,
    pub attempts: i32,
    pub max_attempts: i32,
    pub health_data_mode: bool,
    pub parent_scan_id: Option<Uuid>,
    pub worker_id: Option<String>,
    pub last_error: Option<String>,
    pub run_after: DateTime<Utc>,
    pub locked_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
    pub result_scan_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewScanJob {
    pub target_id: Uuid,
    pub job_type: String,
    pub priority: i32,
    pub health_data_mode: bool,
    pub parent_scan_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct MonitoredDomain {
    pub id: Uuid,
    pub customer_id: Uuid,
    pub target_id: Uuid,
    pub active: bool,
    pub cadence_days: i32,
    pub last_scan_id: Option<Uuid>,
    pub last_checked_at: Option<DateTime<Utc>>,
    pub next_check_at: DateTime<Utc>,
    pub regression_alert_email: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DueMonitoredDomain {
    pub monitored: MonitoredDomain,
    pub target: Target,
    pub customer: Customer,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct AgentEvent {
    pub id: Uuid,
    pub agent_name: String,
    pub severity: String,
    pub event_type: String,
    pub message: String,
    pub metadata: serde_json::Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewAgentEvent {
    pub agent_name: String,
    pub severity: String,
    pub event_type: String,
    pub message: String,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarScanRequest {
    pub domain: String,
    pub canonical_url: String,
    pub platform_hint: Option<String>,
    pub health_data_mode: bool,
    pub scan_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarScanResponse {
    pub grade: String,
    pub platform: String,
    pub cmp_vendor: Option<String>,
    pub opt_out_clicked: bool,
    pub gpc_sent: bool,
    pub pre_consent_tracker_count: i32,
    pub post_optout_tracker_count: i32,
    pub pci_script_count: i32,
    pub missing_sri_count: i32,
    pub csp_present: bool,
    pub mobile_cart_redirect_ok: bool,
    pub health_rules_triggered: i32,
    pub observed_summary: String,
    pub evidence: ScanEvidence,
    pub before_screenshot_key: Option<String>,
    pub after_screenshot_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarPdfRequest {
    pub title: String,
    pub kind: String,
    pub domain: String,
    pub report_token: String,
    #[serde(default)]
    pub grade: Option<String>,
    #[serde(default)]
    pub platform: Option<String>,
    pub observed_summary: String,
    pub html_body: String,
    #[serde(default)]
    pub post_opt_out_trackers: Vec<TrackerEvidence>,
    #[serde(default)]
    pub scripts: Vec<ScriptEvidence>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarHealthResponse {
    pub status: String,
    #[serde(default)]
    pub active_contexts: Option<usize>,
    #[serde(default)]
    pub memory_mb: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct OpsOverview {
    pub total_targets: i64,
    pub grade_a_scans: i64,
    pub grade_b_scans: i64,
    pub clean_scans: i64,
    pub queued_jobs: i64,
    pub active_customers: i64,
    pub monitored_domains: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct PortalDomainSummary {
    pub monitored_id: Uuid,
    pub target_id: Uuid,
    pub domain: String,
    pub canonical_url: String,
    pub active: bool,
    pub cadence_days: i32,
    pub last_checked_at: Option<DateTime<Utc>>,
    pub next_check_at: DateTime<Utc>,
    pub latest_grade: Option<String>,
    pub latest_report_token: Option<String>,
}

fn default_json_object() -> serde_json::Value {
    serde_json::json!({})
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct AgentRun {
    pub id: Uuid,
    pub agent_name: String,
    pub agent_kind: String,
    pub status: String,
    pub current_task: String,
    pub current_step: String,
    pub progress_pct: i32,
    pub repo_or_domain: String,
    pub session_id: String,
    pub started_at: DateTime<Utc>,
    pub last_heartbeat_at: DateTime<Utc>,
    pub completed_at: Option<DateTime<Utc>>,
    pub metrics_json: serde_json::Value,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentHeartbeatInput {
    pub agent_name: String,
    pub agent_kind: String,
    pub status: String,
    pub current_task: String,
    #[serde(default)]
    pub current_step: String,
    #[serde(default)]
    pub progress_pct: i32,
    #[serde(default)]
    pub repo_or_domain: String,
    pub session_id: String,
    #[serde(default = "default_json_object")]
    pub metrics_json: serde_json::Value,
    #[serde(default)]
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct AgentControl {
    pub agent_name: String,
    pub paused: bool,
    pub bounce_breaker_tripped: bool,
    pub updated_at: DateTime<Utc>,
    pub updated_by: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct RevenueLedgerEntry {
    pub id: Uuid,
    pub stripe_event_id: Option<String>,
    pub stripe_object_id: String,
    pub customer_email: String,
    pub plan_tier: String,
    pub event_kind: String,
    pub amount_cents: i64,
    pub currency: String,
    pub occurred_at: DateTime<Utc>,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewRevenueEntry {
    pub stripe_event_id: Option<String>,
    pub stripe_object_id: String,
    pub customer_email: String,
    pub plan_tier: String,
    pub event_kind: String,
    pub amount_cents: i64,
    pub currency: String,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct RevenueDashboardSummary {
    pub mrr_cents: i64,
    pub setup_497_cents: i64,
    pub setup_497_count: i64,
    pub monitor_249_count: i64,
    pub agency_499_count: i64,
    pub day31_trial_pipeline_cents: i64,
    pub refunds_cents: i64,
    pub failed_payments_count: i64,
    pub net_cash_cents: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpsDashboardResponse {
    pub overview: OpsOverview,
    pub revenue: RevenueDashboardSummary,
    pub recent_transactions: Vec<RevenueLedgerEntry>,
    pub agent_runs: Vec<AgentRun>,
    pub agent_controls: Vec<AgentControl>,
    pub recent_events: Vec<AgentEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct OpsLeadRow {
    pub target_id: Uuid,
    pub domain: String,
    pub vertical: String,
    pub grade: String,
    pub platform: String,
    pub pci_merchant_managed: bool,
    pub pre_consent_tracker_count: i32,
    pub post_optout_tracker_count: i32,
    pub pci_script_count: i32,
    pub missing_sri_count: i32,
    pub observed_summary: String,
    pub report_token: String,
    pub enrichment_status: String,
    pub contact_email: Option<String>,
    pub contact_name: Option<String>,
    pub contact_title: Option<String>,
    pub sequencer_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateTargetOutreachInput {
    pub enrichment_status: Option<String>,
    pub contact_email: Option<String>,
    pub contact_name: Option<String>,
    pub contact_title: Option<String>,
    pub sequencer_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", content = "data", rename_all = "snake_case")]
pub enum LiveOpsEvent {
    AgentHeartbeat(Box<AgentRun>),
    AgentControl(AgentControl),
    Revenue(RevenueDashboardSummary),
    Ping { timestamp: DateTime<Utc> },
}
