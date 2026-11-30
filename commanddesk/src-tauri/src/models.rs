use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workspace {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub issue_prefix: String,
    pub next_issue_num: i64,
    pub scanner_paused: bool,
    pub outbound_paused: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub workspace_id: String,
    pub key: String,
    pub name: String,
    pub description: String,
    pub color: String,
    pub status: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Milestone {
    pub id: String,
    pub project_id: String,
    pub sprint_number: i64,
    pub name: String,
    pub start_date: String,
    pub target_date: String,
    pub status: String,
    pub description: String,
    pub total_issues: i64,
    pub done_issues: i64,
    pub completion_pct: f64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Label {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub color: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Issue {
    pub id: String,
    pub identifier: String,
    pub project_id: String,
    pub milestone_id: Option<String>,
    pub parent_id: Option<String>,
    pub title: String,
    pub description_md: String,
    pub state: String,
    pub priority: i64,
    pub needs_user_input: bool,
    pub sort_order: f64,
    pub labels: Vec<String>,
    pub blocked_by: Vec<String>,
    pub blocks: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Comment {
    pub id: String,
    pub issue_id: String,
    pub author: String,
    pub body_md: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IssueDetail {
    pub issue: Issue,
    pub comments: Vec<Comment>,
    pub sub_issues: Vec<Issue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentRun {
    pub id: String,
    pub runner_name: String,
    pub iteration: i64,
    pub status: String,
    pub tests_passed: i64,
    pub tests_failed: i64,
    pub visual_score: Option<f64>,
    pub duration_ms: i64,
    pub summary: String,
    pub issue_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BootstrapPayload {
    pub workspace: Workspace,
    pub projects: Vec<Project>,
    pub milestones: Vec<Milestone>,
    pub labels: Vec<Label>,
    pub issues: Vec<Issue>,
    pub agent_runs: Vec<AgentRun>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveProjectInput {
    pub id: Option<String>,
    pub key: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub color: Option<String>,
    pub status: Option<String>,
    pub sort_order: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveMilestoneInput {
    pub id: Option<String>,
    pub project_id: String,
    pub sprint_number: Option<i64>,
    pub name: String,
    pub start_date: String,
    pub target_date: Option<String>,
    pub status: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveIssueInput {
    pub id: Option<String>,
    pub identifier: Option<String>,
    pub project_id: Option<String>,
    pub milestone_id: Option<String>,
    pub parent_id: Option<String>,
    pub title: Option<String>,
    pub description_md: Option<String>,
    pub state: Option<String>,
    pub priority: Option<i64>,
    pub needs_user_input: Option<bool>,
    pub sort_order: Option<f64>,
    pub labels: Option<Vec<String>>,
    pub blocked_by: Option<Vec<String>>,
    pub blocks: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddCommentInput {
    pub issue_id: String,
    pub author: Option<String>,
    pub body_md: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TriageResult {
    pub moved_to_blocked: Vec<String>,
    pub moved_to_in_review: Vec<String>,
    pub total_updated: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogAgentRunInput {
    pub runner_name: String,
    pub iteration: i64,
    pub status: String,
    pub tests_passed: i64,
    pub tests_failed: i64,
    pub visual_score: Option<f64>,
    pub duration_ms: i64,
    pub summary: String,
    pub issue_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReinvestmentHeadroom {
    pub available_usd: f64,
    pub monthly_burn_usd: f64,
    pub safe_cap_usd: f64,
    pub utilization_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Killswitches {
    pub scanner_paused: bool,
    pub outbound_paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchdogEvent {
    pub id: String,
    pub severity: String,
    pub component: String,
    pub message: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryPayload {
    pub mode: String,
    pub stripe_mrr_usd: f64,
    pub month1_net_usd: f64,
    pub month1_target_usd: f64,
    pub active_monitored_domains: i64,
    pub daily_scans: i64,
    pub grade_a_hit_rate_pct: f64,
    pub inbox_bounce_rate_pct: f64,
    pub reinvestment_headroom: ReinvestmentHeadroom,
    pub killswitches: Killswitches,
    pub watchdog_events: Vec<WatchdogEvent>,
    pub agent_runs: Vec<AgentRun>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KillswitchInput {
    pub scanner_paused: Option<bool>,
    pub outbound_paused: Option<bool>,
}
