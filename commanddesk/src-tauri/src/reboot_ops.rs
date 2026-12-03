use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

static REBOOT_CACHE: OnceLock<Mutex<HashMap<String, (Instant, Value)>>> = OnceLock::new();

fn cache_get<T: serde::de::DeserializeOwned>(key: &str, ttl_secs: u64) -> Option<T> {
    if std::env::var("COMMANDDESK_REBOOT_FORCE_FALLBACK").ok().as_deref() == Some("1") {
        return None;
    }
    let map = REBOOT_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let guard = map.lock().ok()?;
    let (ts, val) = guard.get(key)?;
    if ts.elapsed() > Duration::from_secs(ttl_secs) {
        return None;
    }
    serde_json::from_value::<T>(val.clone()).ok()
}

fn cache_set<T: Serialize>(key: &str, item: &T) {
    if std::env::var("COMMANDDESK_REBOOT_FORCE_FALLBACK").ok().as_deref() == Some("1") {
        return;
    }
    if let Ok(val) = serde_json::to_value(item) {
        let map = REBOOT_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = map.lock() {
            guard.insert(key.to_string(), (Instant::now(), val));
        }
    }
}

pub fn invalidate_reboot_cache() {
    if let Some(map) = REBOOT_CACHE.get() {
        if let Ok(mut guard) = map.lock() {
            guard.clear();
        }
    }
}

use chrono::{DateTime, NaiveDate, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::{now_iso, AppDatabase};
use crate::monte_carlo::{
    run_ops_stress_simulation, simulate_cro_funnel, simulate_roofer_pace, CroMonteCarlo,
    RooferMonteCarlo, StressSimulationReport,
};

#[derive(Debug, Clone)]
pub struct SupabaseConfig {
    pub ops_url: String,
    pub ops_key: String,
    pub crm_url: Option<String>,
    pub crm_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootClientRow {
    pub client_id: String,
    pub display_name: String,
    pub market: Option<String>,
    pub active: bool,
    pub goal_target: Option<f64>,
    pub goal_window: Option<String>,
    pub inspections: Option<f64>,
    pub expected_inspections: Option<f64>,
    pub pace_pct: Option<f64>,
    pub spend: Option<f64>,
    pub leads: Option<f64>,
    pub showed: Option<f64>,
    pub signed: Option<f64>,
    pub cost_per_inspection: Option<f64>,
    pub crm_source: Option<String>,
    pub health: String,
    pub next_action: String,
    pub storm_enabled: bool,
    pub monte_carlo: RooferMonteCarlo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootOverviewKpis {
    pub active_clients: usize,
    pub total_clients: usize,
    pub total_spend_usd: Option<f64>,
    pub total_leads: Option<f64>,
    pub total_inspections: Option<f64>,
    pub total_signed: Option<f64>,
    pub avg_cpi_usd: Option<f64>,
    pub pending_approvals: usize,
    pub open_incidents: usize,
    pub cro_book_rate_pct: Option<f64>,
    pub cro_mrr_p50_usd: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootOverviewPayload {
    pub mode: String,
    pub synced_at: String,
    pub kpis: RebootOverviewKpis,
    pub clients: Vec<RebootClientRow>,
    pub cro_forecast: CroMonteCarlo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootAgent {
    pub key: String,
    pub name: String,
    pub side: String,
    pub pod: String,
    pub role: String,
    pub mode: String,
    pub model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootHeartbeat {
    pub job: String,
    pub expected_every: String,
    pub last_run_at: Option<String>,
    pub last_ok_at: Option<String>,
    pub last_status: String,
    pub is_incident: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootChangeLog {
    pub id: String,
    pub client_key: String,
    pub kind: String,
    pub origin: String,
    pub verdict: Option<String>,
    pub success_score: Option<f64>,
    pub effective_date: Option<String>,
    pub actor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootStormClient {
    pub client_key: String,
    pub display_name: String,
    pub enabled: bool,
    pub auto_apply: bool,
    pub counties: Vec<String>,
    pub budget_multiplier: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootCooPayload {
    pub mode: String,
    pub synced_at: String,
    pub agents: Vec<RebootAgent>,
    pub heartbeats: Vec<RebootHeartbeat>,
    pub change_log: Vec<RebootChangeLog>,
    pub storm_clients: Vec<RebootStormClient>,
    pub open_incidents: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CroFunnelMetrics {
    pub connects: u32,
    pub booked: u32,
    pub showed: u32,
    pub closed: u32,
    pub book_rate_pct: f64,
    pub show_rate_pct: f64,
    pub close_rate_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CroStageCount {
    pub stage: String,
    pub count: u32,
    pub total_value_usd: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootCroPayload {
    pub mode: String,
    pub synced_at: String,
    pub funnel: CroFunnelMetrics,
    pub over_1m_count: u32,
    pub under_1m_count: u32,
    pub active_pipeline_usd: f64,
    pub stage_counts: Vec<CroStageCount>,
    pub monte_carlo: CroMonteCarlo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootApprovalItem {
    pub id: String,
    pub client_key: String,
    pub kind: String,
    pub action_hash: String,
    pub status: String,
    pub ui_state: String,
    pub confidence: Option<f64>,
    pub explanation: String,
    pub predicted_impact: Option<String>,
    pub requested_by: Option<String>,
    pub decided_by: Option<String>,
    pub decided_at: Option<String>,
    pub expires_at: Option<String>,
    pub decline_reason: Option<String>,
    pub action_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootAgentRunItem {
    pub id: String,
    pub agent_key: String,
    pub client_key: Option<String>,
    pub mode: String,
    pub status: String,
    pub job: Option<String>,
    pub created_at: String,
    pub finished_at: Option<String>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootApprovalsPayload {
    pub mode: String,
    pub synced_at: String,
    pub approvals: Vec<RebootApprovalItem>,
    pub agent_runs: Vec<RebootAgentRunItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecideApprovalInput {
    pub action_hash: String,
    pub verdict: String,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecideApprovalResult {
    pub id: String,
    pub status: String,
    pub ui_state: String,
    pub decided_at: String,
    pub mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootMonteCarloReport {
    pub mode: String,
    pub synced_at: String,
    pub stress_report: StressSimulationReport,
    pub cro_forecast: CroMonteCarlo,
    pub clients: Vec<RooferMonteCarlo>,
}

pub fn load_supabase_config() -> Option<SupabaseConfig> {
    if std::env::var("COMMANDDESK_REBOOT_FORCE_FALLBACK").ok().as_deref() == Some("1") {
        return None;
    }
    let mut vars = read_env_file(Path::new("/Users/kendallreid/dev/reboot-automation-hub/.env"));
    for key in [
        "SUPABASE_URL",
        "SUPABASE_SERVICE_ROLE_KEY",
        "ROOFER_CRM_SUPABASE_URL",
        "ROOFER_CRM_SERVICE_ROLE_KEY",
    ] {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim().to_string();
            if !trimmed.is_empty() {
                vars.insert(key.to_string(), trimmed);
            }
        }
    }
    let ops_url = vars.get("SUPABASE_URL")?.trim_end_matches('/').to_string();
    let ops_key = vars.get("SUPABASE_SERVICE_ROLE_KEY")?.clone();
    if ops_url.is_empty() || ops_key.is_empty() {
        return None;
    }
    Some(SupabaseConfig {
        ops_url,
        ops_key,
        crm_url: vars.get("ROOFER_CRM_SUPABASE_URL").map(|s| s.trim_end_matches('/').to_string()),
        crm_key: vars.get("ROOFER_CRM_SERVICE_ROLE_KEY").cloned(),
    })
}

fn read_env_file(path: &Path) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Ok(content) = std::fs::read_to_string(path) else {
        return out;
    };
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
            out.insert(k.trim().to_string(), val);
        }
    }
    out
}

pub(crate) async fn pg_get_ops(base: &str, key: &str, path: &str) -> Option<Vec<Value>> {
    let client = http_client()?;
    pg_get(&client, base, key, path).await
}

pub(crate) async fn pg_patch_ops(
    base: &str,
    key: &str,
    path: &str,
    body: &Value,
) -> Result<(), String> {
    pg_patch(base, key, path, body).await
}

fn http_client() -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_millis(6000))
        .build()
        .ok()
}

async fn pg_get(_client: &reqwest::Client, base: &str, key: &str, path: &str) -> Option<Vec<Value>> {
    use tokio::io::AsyncWriteExt;
    let url = format!("{base}/rest/v1/{path}");
    let mut child = tokio::process::Command::new("curl")
        .args(["-sf", "--max-time", "6", "--config", "-", &url])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .ok()?;
    if let Some(mut stdin) = child.stdin.take() {
        let cfg = format!("header = \"apikey: {key}\"\nheader = \"Authorization: Bearer {key}\"\n");
        let _ = stdin.write_all(cfg.as_bytes()).await;
    }
    let out = child.wait_with_output().await.ok()?;
    if !out.status.success() {
        return None;
    }
    serde_json::from_slice::<Vec<Value>>(&out.stdout).ok()
}

async fn pg_patch(base: &str, key: &str, path: &str, body: &Value) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let url = format!("{base}/rest/v1/{path}");
    let body_str = body.to_string();
    let mut child = tokio::process::Command::new("curl")
        .args(["-sf", "--max-time", "6", "-X", "PATCH", "--config", "-", "-d", &body_str, &url])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("curl spawn failed: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        let cfg = format!(
            "header = \"apikey: {key}\"\nheader = \"Authorization: Bearer {key}\"\nheader = \"Content-Type: application/json\"\n"
        );
        let _ = stdin.write_all(cfg.as_bytes()).await;
    }
    let out = child.wait_with_output().await.map_err(|e| format!("curl wait failed: {e}"))?;
    if !out.status.success() {
        return Err("supabase patch failed".to_string());
    }
    Ok(())
}

fn str_field(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(|x| x.as_str()).map(|s| s.to_string())
}

fn f64_field(v: &Value, key: &str) -> Option<f64> {
    let raw = v.get(key)?;
    if let Some(n) = raw.as_f64() {
        return if n.is_finite() { Some(n) } else { None };
    }
    raw.as_str().and_then(|s| s.parse::<f64>().ok()).filter(|n| n.is_finite())
}

pub fn compute_health(active: bool, pace_pct: Option<f64>) -> String {
    if !active {
        return "Historical".to_string();
    }
    match pace_pct {
        None => "Unavailable".to_string(),
        Some(p) if p >= 90.0 => "On pace".to_string(),
        Some(p) if p >= 60.0 => "Behind".to_string(),
        _ => "At risk".to_string(),
    }
}

pub fn compute_next_action(health: &str, has_goal: bool, has_crm: bool) -> String {
    if health == "Historical" {
        return "None".to_string();
    }
    if !has_goal {
        return "Document goal".to_string();
    }
    if !has_crm {
        return "Connect CRM".to_string();
    }
    if health == "On pace" {
        "Monitor".to_string()
    } else {
        "Review pacing".to_string()
    }
}

pub fn clamp_book_rate(connects: u32, booked: u32) -> f64 {
    if connects == 0 {
        return 0.0;
    }
    ((booked as f64 / connects as f64) * 100.0).min(100.0)
}

pub fn map_approval_ui_state(status: &str, expires_at: Option<&str>) -> String {
    if status == "pending" {
        if let Some(exp) = expires_at {
            if let Ok(dt) = DateTime::parse_from_rfc3339(exp) {
                if dt.with_timezone(&Utc) <= Utc::now() {
                    return "Stale".to_string();
                }
            }
        }
        return "Needs Kendall".to_string();
    }
    match status {
        "approved" => "Approved",
        "rejected" => "Declined",
        "applied" => "Applied",
        "expired" => "Stale",
        _ => "Needs Kendall",
    }
    .to_string()
}

fn parse_goal(goal_val: Option<&Value>) -> Option<(f64, String, String, i64, i64)> {
    let g = goal_val?;
    let target = f64_field(g, "target")?;
    let start = str_field(g, "start_date")?;
    let end = str_field(g, "end_date")?;
    let s_date = NaiveDate::parse_from_str(&start, "%Y-%m-%d").ok()?;
    let e_date = NaiveDate::parse_from_str(&end, "%Y-%m-%d").ok()?;
    let cycle_days = (e_date - s_date).num_days().max(0) + 1;
    let today = Utc::now().date_naive();
    let day_of_cycle = ((today - s_date).num_days() + 1).clamp(1, cycle_days);
    Some((target, start, end, day_of_cycle, cycle_days))
}

pub fn is_excluded_client(client_key: &str) -> bool {
    let lower = client_key.trim().to_lowercase();
    matches!(
        lower.as_str(),
        "adc" | "gfc" | "reboot" | "reboot-partners" | "whitestone" | "roofing-baseline" | "live-test"
    )
}

pub fn clean_client_display_name(client_id: &str, raw_name: &str) -> String {
    if client_id.eq_ignore_ascii_case("paula-hartley-clayton") {
        return "The 121".to_string();
    }
    let stripped = raw_name.split(" (").next().unwrap_or(raw_name).trim();
    if stripped.is_empty() {
        client_id.to_string()
    } else {
        stripped.to_string()
    }
}

fn build_client_row(
    row: &Value,
    funnel_map: &HashMap<String, &Value>,
    snaps: &[Value],
) -> Option<RebootClientRow> {
    let client_id = str_field(row, "client_id")?;
    if is_excluded_client(&client_id) {
        return None;
    }
    let raw_name = str_field(row, "display_name").unwrap_or_else(|| client_id.clone());
    let display_name = clean_client_display_name(&client_id, &raw_name);
    let metro = str_field(row, "metro");
    let state = str_field(row, "state");
    let market = match (metro, state) {
        (Some(m), Some(s)) => Some(format!("{m}, {s}")),
        (Some(m), None) => Some(m),
        (None, Some(s)) => Some(s),
        _ => None,
    };
    let active = row.get("active").and_then(|v| v.as_bool()).unwrap_or(true);
    let crm_type = str_field(row, "crm_type");
    let crm_source = match crm_type.as_deref() {
        Some("reboot_crm") => Some("Reboot CRM".to_string()),
        Some("gohighlevel") => None,
        _ => None,
    };
    let goal = parse_goal(row.get("goal"));
    let funnel = funnel_map.get(&client_id).copied();
    let inspections = funnel.and_then(|f| f64_field(f, "booked"));
    let leads = funnel.and_then(|f| f64_field(f, "leads"));
    let showed = funnel.and_then(|f| f64_field(f, "showed"));
    let signed = funnel.and_then(|f| f64_field(f, "sold"));

    let snap_spend = sum_snapshot_spend(snaps, &client_id, goal.as_ref().map(|g| (g.1.as_str(), g.2.as_str())));
    let spend = funnel.and_then(|f| f64_field(f, "spend")).or(snap_spend);
    let (goal_target, goal_window, expected, pace_pct, day_c, cyc_d) = match &goal {
        Some((t, s, e, day, cyc)) => {
            let exp = ((*t) * (*day as f64) / (*cyc as f64)).round();
            let pct = inspections.map(|i| if exp > 0.0 { ((i / exp) * 100.0).round() } else { 0.0 });
            (Some(*t), Some(format!("{s} → {e}")), Some(exp), pct, *day, *cyc)
        }
        None => (None, None, None, None, 15, 30),
    };
    let cpi = match (spend, inspections) {
        (Some(sp), Some(ins)) if ins > 0.0 => Some(((sp / ins) * 100.0).round() / 100.0),
        _ => None,
    };
    let health = compute_health(active, pace_pct);
    let next_action = compute_next_action(&health, goal.is_some(), crm_source.is_some());
    let storm_enabled = row
        .get("storm")
        .and_then(|s| s.get("enabled"))
        .and_then(|b| b.as_bool())
        .unwrap_or(false);
    let mc = simulate_roofer_pace(
        &client_id,
        inspections.unwrap_or(0.0),
        spend.unwrap_or(0.0),
        goal_target.unwrap_or(0.0),
        day_c,
        cyc_d,
        10_000,
        hash_seed(&client_id),
    );
    Some(RebootClientRow {
        client_id,
        display_name,
        market,
        active,
        goal_target,
        goal_window,
        inspections,
        expected_inspections: expected,
        pace_pct,
        spend,
        leads,
        showed,
        signed,
        cost_per_inspection: cpi,
        crm_source,
        health,
        next_action,
        storm_enabled,
        monte_carlo: mc,
    })
}

fn sum_snapshot_spend(snaps: &[Value], client_id: &str, win: Option<(&str, &str)>) -> Option<f64> {
    let mut sum = 0.0;
    let mut count = 0usize;
    for s in snaps {
        if str_field(s, "client_key").as_deref() != Some(client_id) {
            continue;
        }
        if let Some((start, end)) = win {
            let Some(dt) = str_field(s, "data_date") else { continue; };
            if dt.as_str() < start || dt.as_str() > end {
                continue;
            }
        }
        if let Some(sp) = s.get("totals").and_then(|t| f64_field(t, "spend")) {
            sum += sp;
            count += 1;
        }
    }
    if count > 0 { Some((sum * 100.0).round() / 100.0) } else { None }
}

fn hash_seed(s: &str) -> u64 {
    s.bytes().fold(0xCBF2_9CE4_8422_2325u64, |acc, b| {
        (acc ^ (b as u64)).wrapping_mul(0x0100_0000_01B3)
    })
}

struct FallbackClientSpec {
    id: &'static str,
    name: &'static str,
    market: &'static str,
    active: bool,
    goal: f64,
    insp: f64,
    spend: f64,
    leads: f64,
    showed: f64,
    signed: f64,
    storm: bool,
}

fn fallback_clients() -> Vec<RebootClientRow> {
    let specs = [
        FallbackClientSpec { id: "sns-roofing", name: "S&S Roofing and Construction", market: "Dallas-Fort Worth, TX", active: true, goal: 24.0, insp: 14.0, spend: 4820.0, leads: 31.0, showed: 11.0, signed: 5.0, storm: true },
        FallbackClientSpec { id: "whitestone", name: "Whitestone Roofing", market: "Austin, TX", active: true, goal: 20.0, insp: 11.0, spend: 4150.0, leads: 26.0, showed: 8.0, signed: 4.0, storm: true },
        FallbackClientSpec { id: "apex-storm", name: "Apex Storm & Roof", market: "San Antonio, TX", active: true, goal: 18.0, insp: 6.0, spend: 3490.0, leads: 18.0, showed: 4.0, signed: 1.0, storm: false },
        FallbackClientSpec { id: "lone-star-legacy", name: "Lone Star Legacy Roofers", market: "Houston, TX", active: false, goal: 15.0, insp: 15.0, spend: 3900.0, leads: 22.0, showed: 12.0, signed: 6.0, storm: false },
    ];
    specs
        .into_iter()
        .map(|s| {
            let expected = (s.goal * 15.0 / 30.0).round();
            let pace_pct = ((s.insp / expected) * 100.0).round();
            let health = compute_health(s.active, Some(pace_pct));
            let cpi = ((s.spend / s.insp) * 100.0).round() / 100.0;
            let mc = simulate_roofer_pace(s.id, s.insp, s.spend, s.goal, 15, 30, 10_000, hash_seed(s.id));
            RebootClientRow {
                client_id: s.id.to_string(),
                display_name: s.name.to_string(),
                market: Some(s.market.to_string()),
                active: s.active,
                goal_target: Some(s.goal),
                goal_window: Some("2026-11-16 → 2026-12-15".to_string()),
                inspections: Some(s.insp),
                expected_inspections: Some(expected),
                pace_pct: Some(pace_pct),
                spend: Some(s.spend),
                leads: Some(s.leads),
                showed: Some(s.showed),
                signed: Some(s.signed),
                cost_per_inspection: Some(cpi),
                crm_source: Some("Reboot CRM".to_string()),
                next_action: compute_next_action(&health, true, true),
                health,
                storm_enabled: s.storm,
                monte_carlo: mc,
            }
        })
        .collect()
}

pub async fn get_overview(db: &AppDatabase) -> RebootOverviewPayload {
    if let Some(cached) = cache_get::<RebootOverviewPayload>("overview", 60) {
        return cached;
    }
    let (mode, clients, pending_approvals, open_incidents, cro) = match load_live_overview(db).await {
        Some(res) => res,
        None => {
            let clients = fallback_clients();
            let cro = fallback_cro_payload();
            let approvals = fallback_approvals(db);
            let pending = approvals.iter().filter(|a| a.ui_state == "Needs Kendall").count();
            ("local_fallback".to_string(), clients, pending, 1usize, cro)
        }
    };

    let active_clients = clients.iter().filter(|c| c.active).count();
    let total_spend = sum_opt(clients.iter().filter_map(|c| c.spend));
    let total_leads = sum_opt(clients.iter().filter_map(|c| c.leads));
    let total_inspections = sum_opt(clients.iter().filter_map(|c| c.inspections));
    let total_signed = sum_opt(clients.iter().filter_map(|c| c.signed));
    let avg_cpi = match (total_spend, total_inspections) {
        (Some(sp), Some(ins)) if ins > 0.0 => Some(((sp / ins) * 100.0).round() / 100.0),
        _ => None,
    };

    let payload = RebootOverviewPayload {
        mode: mode.clone(),
        synced_at: now_iso(),
        kpis: RebootOverviewKpis {
            active_clients,
            total_clients: clients.len(),
            total_spend_usd: total_spend,
            total_leads,
            total_inspections,
            total_signed,
            avg_cpi_usd: avg_cpi,
            pending_approvals,
            open_incidents,
            cro_book_rate_pct: Some(cro.funnel.book_rate_pct),
            cro_mrr_p50_usd: cro.monte_carlo.p50_mrr_usd,
        },
        clients,
        cro_forecast: cro.monte_carlo,
    };
    if mode == "live" {
        cache_set("overview", &payload);
    }
    payload
}

fn sum_opt<I: Iterator<Item = f64>>(iter: I) -> Option<f64> {
    let mut sum = 0.0;
    let mut any = false;
    for v in iter {
        sum += v;
        any = true;
    }
    if any { Some((sum * 100.0).round() / 100.0) } else { None }
}

fn find_connector_script() -> Option<std::path::PathBuf> {
    for rel in [
        "scripts/reboot_client_connectors.py",
        "../scripts/reboot_client_connectors.py",
        "/Users/kendallreid/dev/signalproof/commanddesk/scripts/reboot_client_connectors.py",
    ] {
        let p = std::path::PathBuf::from(rel);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

pub(crate) fn aggregate_crm_jobs(jobs: &[Value], start_date: Option<&str>) -> Value {
    let mut leads = 0u64;
    let mut booked = 0u64;
    let mut showed = 0u64;
    let mut signed = 0u64;

    for job in jobs {
        if let Some(start) = start_date {
            if let Some(created) = str_field(job, "created_at") {
                let date_part = created.get(0..10).unwrap_or("");
                if !date_part.is_empty() && date_part < start {
                    continue;
                }
            }
        }
        leads += 1;
        let stage = str_field(job, "stage").unwrap_or_default().to_lowercase();
        let has_insp = str_field(job, "inspection_at").is_some();
        let is_signed = matches!(
            stage.as_str(),
            "signed" | "contract_signed" | "scheduled" | "installed" | "paid" | "completed"
        );
        let is_showed = is_signed
            || matches!(
                stage.as_str(),
                "inspection_done" | "inspected" | "quoted" | "quote_sent"
            );
        let is_booked = is_showed || has_insp || stage == "inspection_booked";

        if is_booked {
            booked += 1;
        }
        if is_showed {
            showed += 1;
        }
        if is_signed {
            signed += 1;
        }
    }

    json!({
        "leads": leads as f64,
        "booked": booked as f64,
        "showed": showed as f64,
        "signed": signed as f64,
    })
}

async fn fetch_crm_funnel_map(
    cfg: &SupabaseConfig,
    http: &reqwest::Client,
    raw_clients: &[Value],
) -> HashMap<String, Value> {
    let mut out = HashMap::new();
    let (Some(crm_url), Some(crm_key)) = (&cfg.crm_url, &cfg.crm_key) else {
        return out;
    };
    for row in raw_clients {
        let Some(client_id) = str_field(row, "client_id") else { continue; };
        if str_field(row, "crm_type").as_deref() != Some("reboot_crm") {
            continue;
        }
        let Some(ext_id) = str_field(row, "crm_external_id").filter(|s| !s.trim().is_empty()) else {
            continue;
        };
        let start_date = row
            .get("goal")
            .and_then(|g| g.get("start_date"))
            .and_then(|s| s.as_str());
        let path = format!(
            "jobs?company_id=eq.{ext_id}&deleted_at=is.null&select=id,stage,created_at,inspection_at"
        );
        if let Some(jobs) = pg_get(http, crm_url, crm_key, &path).await {
            out.insert(client_id, aggregate_crm_jobs(&jobs, start_date));
        }
    }
    out
}

async fn fetch_live_ads_spend(
    client_id: &str,
    customer_id: &str,
    start_date: &str,
    end_date: &str,
) -> Option<f64> {
    let cache_key = format!("spend:{client_id}:{start_date}");
    if let Some(cached) = cache_get::<f64>(&cache_key, 300) {
        return Some(cached);
    }
    let script = find_connector_script()?;
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let effective_end = if end_date > today.as_str() { today.as_str() } else { end_date };
    let out = tokio::process::Command::new("python3")
        .arg(script)
        .args([
            "--client",
            client_id,
            "--customer-id",
            customer_id,
            "--start",
            start_date,
            "--end",
            effective_end,
            "--mode",
            "spend",
        ])
        .output()
        .await
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let parsed: Value = serde_json::from_slice(&out.stdout).ok()?;
    let spend = f64_field(&parsed, "spend_usd")?;
    cache_set(&cache_key, &spend);
    Some(spend)
}

async fn load_live_overview(
    _db: &AppDatabase,
) -> Option<(String, Vec<RebootClientRow>, usize, usize, RebootCroPayload)> {
    let cfg = load_supabase_config()?;
    let http = http_client()?;
    let (raw_clients_opt, snaps_opt, approvals_opt, heartbeats_opt, cro) = tokio::join!(
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "clients?select=client_id,display_name,metro,state,active,goal,crm_type,crm_external_id,google_ads_customer_id,storm&order=display_name.asc"),
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "daily_snapshots?select=client_key,data_date,totals&order=data_date.desc&limit=500"),
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "approvals?select=id,status,expires_at&status=eq.pending"),
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "heartbeats?select=job,alerted_at,last_ok_at"),
        get_cro(),
    );
    let raw_clients = raw_clients_opt?;
    let snaps = snaps_opt.unwrap_or_default();
    let approvals = approvals_opt.unwrap_or_default();
    let heartbeats = heartbeats_opt.unwrap_or_default();

    let mut f_map = fetch_crm_funnel_map(&cfg, &http, &raw_clients).await;
    for row in &raw_clients {
        let active = row.get("active").and_then(|b| b.as_bool()).unwrap_or(false);
        if !active {
            continue;
        }
        let Some(cid_key) = str_field(row, "client_id") else { continue; };
        let Some(ads_cid) = str_field(row, "google_ads_customer_id")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && s != "none" && s.chars().any(|c| c.is_ascii_digit()))
        else {
            continue;
        };
        let start = row
            .get("goal")
            .and_then(|g| g.get("start_date"))
            .and_then(|s| s.as_str())
            .unwrap_or("2026-11-01");
        let end = row
            .get("goal")
            .and_then(|g| g.get("end_date"))
            .and_then(|s| s.as_str())
            .unwrap_or("2027-01-31");
        if let Some(live_spend) = fetch_live_ads_spend(&cid_key, &ads_cid, start, end).await {
            let entry = f_map.entry(cid_key).or_insert_with(|| json!({}));
            if let Some(obj) = entry.as_object_mut() {
                obj.insert("spend".to_string(), json!(live_spend));
            }
        }
    }

    let f_ref_map: HashMap<String, &Value> = f_map.iter().map(|(k, v)| (k.clone(), v)).collect();
    let clients: Vec<RebootClientRow> = raw_clients.iter().filter_map(|r| build_client_row(r, &f_ref_map, &snaps)).collect();
    let pending = approvals
        .iter()
        .filter(|a| map_approval_ui_state("pending", str_field(a, "expires_at").as_deref()) == "Needs Kendall")
        .count();
    let incidents = heartbeats.iter().filter(|h| is_heartbeat_incident(h)).count();
    Some(("live".to_string(), clients, pending, incidents, cro))
}

fn is_heartbeat_incident(h: &Value) -> bool {
    let Some(alerted) = str_field(h, "alerted_at") else {
        return false;
    };
    match str_field(h, "last_ok_at") {
        Some(ok) => ok < alerted,
        None => true,
    }
}

pub async fn get_coo() -> RebootCooPayload {
    if let Some(cached) = cache_get::<RebootCooPayload>("coo", 60) {
        return cached;
    }
    if let Some(live) = load_live_coo().await {
        cache_set("coo", &live);
        return live;
    }
    let ts = now_iso();
    RebootCooPayload {
        mode: "local_fallback".to_string(),
        synced_at: ts.clone(),
        agents: vec![
            RebootAgent {
                key: "ads-monitor".to_string(),
                name: "ADC & Spend Monitor".to_string(),
                side: "COO".to_string(),
                pod: "Paid Search".to_string(),
                role: "Watchdog & anomaly detector".to_string(),
                mode: "propose".to_string(),
                model: Some("gemini-4-hydrogen".to_string()),
            },
            RebootAgent {
                key: "negatives-agent".to_string(),
                name: "Search Term Negatives".to_string(),
                side: "COO".to_string(),
                pod: "Paid Search".to_string(),
                role: "Monday/Thursday negative card proposer".to_string(),
                mode: "propose".to_string(),
                model: Some("gemini-4-hydrogen".to_string()),
            },
            RebootAgent {
                key: "storm-watcher".to_string(),
                name: "NWS Storm Trigger".to_string(),
                side: "COO".to_string(),
                pod: "Weather Ops".to_string(),
                role: "Hail inbound & passed proposal".to_string(),
                mode: "propose".to_string(),
                model: Some("gemini-3.5-flash-lite".to_string()),
            },
        ],
        heartbeats: vec![
            RebootHeartbeat {
                job: "ads_daily_snapshot".to_string(),
                expected_every: "24h".to_string(),
                last_run_at: Some(ts.clone()),
                last_ok_at: Some(ts.clone()),
                last_status: "ok".to_string(),
                is_incident: false,
            },
            RebootHeartbeat {
                job: "whitestone_search_terms_sync".to_string(),
                expected_every: "24h".to_string(),
                last_run_at: Some(ts),
                last_ok_at: None,
                last_status: "permission_denied".to_string(),
                is_incident: true,
            },
        ],
        change_log: vec![
            RebootChangeLog {
                id: "2777".to_string(),
                client_key: "sns-roofing".to_string(),
                kind: "rsa_and_negatives_batch".to_string(),
                origin: "sop_playbook".to_string(),
                verdict: Some("monitoring".to_string()),
                success_score: Some(0.92),
                effective_date: Some("2026-11-30".to_string()),
                actor: Some("kendall".to_string()),
            },
        ],
        storm_clients: vec![
            RebootStormClient {
                client_key: "sns-roofing".to_string(),
                display_name: "S&S Roofing and Construction".to_string(),
                enabled: true,
                auto_apply: false,
                counties: vec!["Dallas, TX".to_string(), "Tarrant, TX".to_string()],
                budget_multiplier: Some(1.5),
            },
            RebootStormClient {
                client_key: "whitestone".to_string(),
                display_name: "Whitestone Roofing".to_string(),
                enabled: true,
                auto_apply: false,
                counties: vec!["Travis, TX".to_string(), "Williamson, TX".to_string()],
                budget_multiplier: Some(1.5),
            },
        ],
        open_incidents: 1,
    }
}

async fn load_live_coo() -> Option<RebootCooPayload> {
    let cfg = load_supabase_config()?;
    let http = http_client()?;
    let (agents_opt, hb_opt, cl_opt, clients_opt) = tokio::join!(
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "agents?select=key,name,side,pod,role,mode,model&limit=50"),
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "heartbeats?select=job,expected_every,last_run_at,last_ok_at,last_status,alerted_at&limit=50"),
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "ads_change_log?select=id,client_key,kind,origin,verdict,success_score,effective_date,actor&order=id.desc&limit=30"),
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "clients?select=client_id,display_name,storm&active=eq.true"),
    );
    let agents_raw = agents_opt?;
    let hb_raw = hb_opt.unwrap_or_default();
    let cl_raw = cl_opt.unwrap_or_default();
    let clients_raw = clients_opt.unwrap_or_default();

    let agents = agents_raw
        .iter()
        .map(|a| RebootAgent {
            key: str_field(a, "key").unwrap_or_default(),
            name: str_field(a, "name").unwrap_or_default(),
            side: str_field(a, "side").unwrap_or_else(|| "COO".to_string()),
            pod: str_field(a, "pod").unwrap_or_default(),
            role: str_field(a, "role").unwrap_or_default(),
            mode: str_field(a, "mode").unwrap_or_else(|| "propose".to_string()),
            model: str_field(a, "model"),
        })
        .collect();

    let heartbeats: Vec<RebootHeartbeat> = hb_raw
        .iter()
        .map(|h| RebootHeartbeat {
            job: str_field(h, "job").unwrap_or_default(),
            expected_every: str_field(h, "expected_every").unwrap_or_else(|| "24h".to_string()),
            last_run_at: str_field(h, "last_run_at"),
            last_ok_at: str_field(h, "last_ok_at"),
            last_status: str_field(h, "last_status").unwrap_or_else(|| "unknown".to_string()),
            is_incident: is_heartbeat_incident(h),
        })
        .collect();
    let open_incidents = heartbeats.iter().filter(|h| h.is_incident).count();

    let change_log = cl_raw
        .iter()
        .filter_map(|c| {
            let ck = str_field(c, "client_key").unwrap_or_default();
            if is_excluded_client(&ck) {
                return None;
            }
            Some(RebootChangeLog {
                id: c.get("id").map(|v| v.to_string()).unwrap_or_default(),
                client_key: ck,
                kind: str_field(c, "kind").unwrap_or_default(),
                origin: str_field(c, "origin").unwrap_or_default(),
                verdict: str_field(c, "verdict"),
                success_score: f64_field(c, "success_score"),
                effective_date: str_field(c, "effective_date"),
                actor: str_field(c, "actor"),
            })
        })
        .collect();

    let storm_clients = clients_raw
        .iter()
        .filter_map(|c| {
            let key = str_field(c, "client_id")?;
            if is_excluded_client(&key) {
                return None;
            }
            let storm = c.get("storm")?;
            let counties = storm
                .get("counties")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let raw_name = str_field(c, "display_name").unwrap_or_default();
            Some(RebootStormClient {
                display_name: clean_client_display_name(&key, &raw_name),
                client_key: key,
                enabled: storm.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false),
                auto_apply: storm.get("auto_apply").and_then(|v| v.as_bool()).unwrap_or(false),
                counties,
                budget_multiplier: f64_field(storm, "budget_multiplier"),
            })
        })
        .collect();

    Some(RebootCooPayload {
        mode: "live".to_string(),
        synced_at: now_iso(),
        agents,
        heartbeats,
        change_log,
        storm_clients,
        open_incidents,
    })
}

fn fallback_cro_payload() -> RebootCroPayload {
    let connects = 84;
    let booked = 29;
    let showed = 21;
    let closed = 6;
    let book_rate = clamp_book_rate(connects, booked);
    let show_rate = (showed as f64 / booked as f64) * 100.0;
    let close_rate = (closed as f64 / showed as f64) * 100.0;
    let mc = simulate_cro_funnel(
        connects,
        book_rate / 100.0,
        show_rate / 100.0,
        close_rate / 100.0,
        3500.0,
        2500.0,
        20_000.0,
        10_000,
        20261201,
    );
    RebootCroPayload {
        mode: "local_fallback".to_string(),
        synced_at: now_iso(),
        funnel: CroFunnelMetrics {
            connects,
            booked,
            showed,
            closed,
            book_rate_pct: (book_rate * 10.0).round() / 10.0,
            show_rate_pct: (show_rate * 10.0).round() / 10.0,
            close_rate_pct: (close_rate * 10.0).round() / 10.0,
        },
        over_1m_count: 142,
        under_1m_count: 64,
        active_pipeline_usd: 112_000.0,
        stage_counts: vec![
            CroStageCount { stage: "Connects".to_string(), count: 84, total_value_usd: 294_000.0 },
            CroStageCount { stage: "Booked".to_string(), count: 29, total_value_usd: 101_500.0 },
            CroStageCount { stage: "Showed".to_string(), count: 21, total_value_usd: 73_500.0 },
            CroStageCount { stage: "Closed".to_string(), count: 6, total_value_usd: 21_000.0 },
        ],
        monte_carlo: mc,
    }
}

pub async fn get_cro() -> RebootCroPayload {
    if let Some(cached) = cache_get::<RebootCroPayload>("cro", 60) {
        return cached;
    }
    if let Some(live) = load_live_cro().await {
        cache_set("cro", &live);
        return live;
    }
    fallback_cro_payload()
}

#[derive(Default)]
struct CrmLeadCounts {
    connects: u32,
    booked: u32,
    showed: u32,
    closed: u32,
    over_1m: u32,
    under_1m: u32,
    active_pipeline_usd: f64,
}

fn aggregate_crm_leads(rows: &[Value]) -> CrmLeadCounts {
    let mut acc = CrmLeadCounts::default();
    for r in rows {
        let stage = str_field(r, "stage").unwrap_or_default().to_lowercase();
        let status = str_field(r, "status").unwrap_or_default().to_lowercase();
        let outcome = str_field(r, "last_outcome").unwrap_or_default().to_lowercase();
        let reviews = r.get("review_count").and_then(|v| v.as_i64()).unwrap_or(0);
        if reviews >= 70 { acc.over_1m += 1; } else { acc.under_1m += 1; }
        let has_meeting = r.get("meeting_at").is_some_and(|v| !v.is_null());
        let is_closed = stage == "closed" || status == "closed" || outcome == "closed";
        let is_showed = is_closed || stage == "showed" || outcome == "showed";
        let is_booked = is_showed || stage == "booked" || has_meeting;
        let is_connect = is_booked || matches!(stage.as_str(), "connected" | "contacted") || outcome == "connected";
        if is_connect { acc.connects += 1; }
        if is_booked {
            acc.booked += 1;
            acc.active_pipeline_usd += f64_field(r, "deal_value").unwrap_or(3500.0);
        }
        if is_showed { acc.showed += 1; }
        if is_closed { acc.closed += 1; }
    }
    acc
}

async fn load_live_cro() -> Option<RebootCroPayload> {
    let cfg = load_supabase_config()?;
    let http = http_client()?;
    let rows = pg_get(
        &http,
        &cfg.ops_url,
        &cfg.ops_key,
        "crm_leads?select=stage,status,review_count,deal_value,meeting_at,last_outcome&limit=1000",
    )
    .await?;
    let acc = aggregate_crm_leads(&rows);
    let book_rate = clamp_book_rate(acc.connects, acc.booked);
    let show_rate = if acc.booked > 0 { ((acc.showed as f64 / acc.booked as f64) * 100.0).min(100.0) } else { 0.0 };
    let close_rate = if acc.showed > 0 { ((acc.closed as f64 / acc.showed as f64) * 100.0).min(100.0) } else { 0.0 };
    let mc = simulate_cro_funnel(
        acc.connects.max(1),
        book_rate / 100.0,
        show_rate / 100.0,
        close_rate / 100.0,
        3500.0,
        2500.0,
        20_000.0,
        10_000,
        20261201,
    );

    Some(RebootCroPayload {
        mode: "live".to_string(),
        synced_at: now_iso(),
        funnel: CroFunnelMetrics {
            connects: acc.connects,
            booked: acc.booked,
            showed: acc.showed,
            closed: acc.closed,
            book_rate_pct: (book_rate * 10.0).round() / 10.0,
            show_rate_pct: (show_rate * 10.0).round() / 10.0,
            close_rate_pct: (close_rate * 10.0).round() / 10.0,
        },
        over_1m_count: acc.over_1m,
        under_1m_count: acc.under_1m,
        active_pipeline_usd: (acc.active_pipeline_usd * 100.0).round() / 100.0,
        stage_counts: vec![
            CroStageCount { stage: "Connects".to_string(), count: acc.connects, total_value_usd: acc.connects as f64 * 3500.0 },
            CroStageCount { stage: "Booked".to_string(), count: acc.booked, total_value_usd: acc.booked as f64 * 3500.0 },
            CroStageCount { stage: "Showed".to_string(), count: acc.showed, total_value_usd: acc.showed as f64 * 3500.0 },
            CroStageCount { stage: "Closed".to_string(), count: acc.closed, total_value_usd: acc.closed as f64 * 3500.0 },
        ],
        monte_carlo: mc,
    })
}

fn fallback_approvals(db: &AppDatabase) -> Vec<RebootApprovalItem> {
    let mut items = vec![
        RebootApprovalItem {
            id: "apr-demo-1".to_string(),
            client_key: "sns-roofing".to_string(),
            kind: "negative_keywords".to_string(),
            action_hash: "sha256-sns-neg-20261201".to_string(),
            status: "pending".to_string(),
            ui_state: "Needs Kendall".to_string(),
            confidence: Some(0.94),
            explanation: "Exclude 6 non-residential commercial metal/flat-roof queries from Roof Replacement.".to_string(),
            predicted_impact: Some("Save ~$340/wk wasted spend".to_string()),
            requested_by: Some("negatives-agent".to_string()),
            decided_by: None,
            decided_at: None,
            expires_at: Some("2026-12-08T00:00:00Z".to_string()),
            decline_reason: None,
            action_preview: "6 phrase negatives -> Roof Replacement".to_string(),
        },
        RebootApprovalItem {
            id: "apr-demo-2".to_string(),
            client_key: "paula-hartley-clayton".to_string(),
            kind: "storm_budget_boost".to_string(),
            action_hash: "sha256-phc-storm-20261201".to_string(),
            status: "pending".to_string(),
            ui_state: "Needs Kendall".to_string(),
            confidence: Some(0.89),
            explanation: "NWS hail warning passed market; propose 1.5x storm budget raise (validate-only passed).".to_string(),
            predicted_impact: Some("+4-6 storm inspections / 7d".to_string()),
            requested_by: Some("storm-watcher".to_string()),
            decided_by: None,
            decided_at: None,
            expires_at: Some("2026-12-05T00:00:00Z".to_string()),
            decline_reason: None,
            action_preview: "Storm Damage budget $180/d -> $270/d".to_string(),
        },
    ];

    let _ = db.with_conn(|conn| {
        let mut stmt = conn
            .prepare("SELECT approval_id, verdict, reason, decided_by, decided_at FROM reboot_local_decisions ORDER BY decided_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            if let Some(item) = items.iter_mut().find(|i| i.id == row.0) {
                item.status = if row.1 == "approve" { "approved".into() } else { "rejected".into() };
                item.ui_state = map_approval_ui_state(&item.status, item.expires_at.as_deref());
                item.decline_reason = row.2;
                item.decided_by = Some(row.3);
                item.decided_at = Some(row.4);
            }
        }
        Ok(())
    });
    items
}

pub async fn get_approvals(db: &AppDatabase) -> RebootApprovalsPayload {
    if let Some(cached) = cache_get::<RebootApprovalsPayload>("approvals", 60) {
        return cached;
    }
    if let Some(live) = load_live_approvals().await {
        cache_set("approvals", &live);
        return live;
    }
    let ts = now_iso();
    RebootApprovalsPayload {
        mode: "local_fallback".to_string(),
        synced_at: ts.clone(),
        approvals: fallback_approvals(db),
        agent_runs: vec![
            RebootAgentRunItem {
                id: "run-1".to_string(),
                agent_key: "ads-monitor".to_string(),
                client_key: Some("sns-roofing".to_string()),
                mode: "propose".to_string(),
                status: "ok".to_string(),
                job: Some("daily_adc_check".to_string()),
                created_at: ts.clone(),
                finished_at: Some(ts),
                summary: "406 search terms synced; 0 budget anomalies".to_string(),
            },
        ],
    }
}

async fn load_live_approvals() -> Option<RebootApprovalsPayload> {
    let cfg = load_supabase_config()?;
    let http = http_client()?;
    let (apr_opt, runs_opt) = tokio::join!(
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "approvals?select=id,client_key,kind,action_hash,status,confidence,explanation,predicted_impact,requested_by,decided_by,decided_at,expires_at,decline_reason,action&order=id.desc&limit=50"),
        pg_get(&http, &cfg.ops_url, &cfg.ops_key, "agent_runs?select=id,agent_key,client_key,mode,status,job,created_at,finished_at,result&order=created_at.desc&limit=30"),
    );
    let apr_raw = apr_opt?;
    let runs_raw = runs_opt.unwrap_or_default();

    let approvals = apr_raw
        .iter()
        .filter_map(|a| {
            let client_key = str_field(a, "client_key").unwrap_or_default();
            if is_excluded_client(&client_key) {
                return None;
            }
            let status = str_field(a, "status").unwrap_or_else(|| "pending".to_string());
            let expires_at = str_field(a, "expires_at");
            let ui_state = map_approval_ui_state(&status, expires_at.as_deref());
            let action_preview = a
                .get("action")
                .map(|v| v.to_string().chars().take(120).collect())
                .unwrap_or_else(|| "—".to_string());
            Some(RebootApprovalItem {
                id: a.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()).unwrap_or_else(|| a.get("id").map(|v| v.to_string()).unwrap_or_default()),
                client_key,
                kind: str_field(a, "kind").unwrap_or_default(),
                action_hash: str_field(a, "action_hash").unwrap_or_default(),
                status,
                ui_state,
                confidence: f64_field(a, "confidence"),
                explanation: str_field(a, "explanation").unwrap_or_default(),
                predicted_impact: str_field(a, "predicted_impact"),
                requested_by: str_field(a, "requested_by"),
                decided_by: str_field(a, "decided_by"),
                decided_at: str_field(a, "decided_at"),
                expires_at,
                decline_reason: str_field(a, "decline_reason"),
                action_preview,
            })
        })
        .collect();

    let agent_runs = runs_raw
        .iter()
        .filter_map(|r| {
            let ck = str_field(r, "client_key");
            if let Some(ref k) = ck {
                if is_excluded_client(k) {
                    return None;
                }
            }
            Some(RebootAgentRunItem {
                id: r.get("id").map(|v| v.to_string()).unwrap_or_default(),
                agent_key: str_field(r, "agent_key").unwrap_or_default(),
                client_key: ck,
                mode: str_field(r, "mode").unwrap_or_else(|| "propose".to_string()),
                status: str_field(r, "status").unwrap_or_else(|| "ok".to_string()),
                job: str_field(r, "job"),
                created_at: str_field(r, "created_at").unwrap_or_default(),
                finished_at: str_field(r, "finished_at"),
                summary: r.get("result").map(|v| v.to_string().chars().take(120).collect()).unwrap_or_default(),
            })
        })
        .collect();

    Some(RebootApprovalsPayload {
        mode: "live".to_string(),
        synced_at: now_iso(),
        approvals,
        agent_runs,
    })
}

pub async fn decide_approval(
    db: &AppDatabase,
    approval_id: &str,
    input: DecideApprovalInput,
) -> Result<DecideApprovalResult, (u16, String)> {
    if input.verdict != "approve" && input.verdict != "decline" {
        return Err((400, "verdict must be approve or decline".to_string()));
    }
    if input.action_hash.trim().is_empty() {
        return Err((400, "action_hash is required".to_string()));
    }

    let payload = get_approvals(db).await;
    let item = payload
        .approvals
        .iter()
        .find(|a| a.id == approval_id)
        .ok_or_else(|| (404, format!("approval {approval_id} not found")))?;

    if item.status != "pending" {
        return Err((409, format!("already_decided:{}", item.status)));
    }
    if item.ui_state == "Stale" {
        return Err((409, "expired".to_string()));
    }
    if item.action_hash != input.action_hash {
        return Err((409, "stale: action_hash mismatch".to_string()));
    }

    let new_status = if input.verdict == "approve" { "approved" } else { "rejected" };
    let decided_at = now_iso();
    if payload.mode == "live" {
        if let Some(cfg) = load_supabase_config() {
            let path = format!("approvals?id=eq.{approval_id}&action_hash=eq.{}&status=eq.pending", input.action_hash);
            let body = json!({
                "status": new_status,
                "decided_by": "dashboard:k.reid@rebootmedia.us",
                "decided_at": decided_at,
                "decline_reason": input.reason,
            });
            pg_patch(&cfg.ops_url, &cfg.ops_key, &path, &body)
                .await
                .map_err(|e| (502, e))?;
            invalidate_reboot_cache();
            return Ok(DecideApprovalResult {
                id: approval_id.to_string(),
                status: new_status.to_string(),
                ui_state: map_approval_ui_state(new_status, None),
                decided_at,
                mode: "live".to_string(),
            });
        }
    }

    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO reboot_local_decisions (id, approval_id, action_hash, verdict, reason, decided_by, decided_at, mode)
             VALUES (?1, ?2, ?3, ?4, ?5, 'dashboard:k.reid@rebootmedia.us', ?6, 'local_fallback')",
            params![
                uuid::Uuid::new_v4().to_string(),
                approval_id,
                input.action_hash,
                input.verdict,
                input.reason,
                decided_at
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
    .map_err(|e| (500, e))?;

    Ok(DecideApprovalResult {
        id: approval_id.to_string(),
        status: new_status.to_string(),
        ui_state: map_approval_ui_state(new_status, None),
        decided_at,
        mode: "local_fallback".to_string(),
    })
}

pub async fn get_monte_carlo_report(db: &AppDatabase) -> RebootMonteCarloReport {
    let overview = get_overview(db).await;
    let stress_report = run_ops_stress_simulation(10_000, 20261201);
    RebootMonteCarloReport {
        mode: overview.mode,
        synced_at: overview.synced_at,
        stress_report,
        cro_forecast: overview.cro_forecast,
        clients: overview.clients.into_iter().map(|c| c.monte_carlo).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn excludes_internal_clients_and_strips_parentheticals() {
        assert!(is_excluded_client("adc"));
        assert!(is_excluded_client("gfc"));
        assert!(is_excluded_client("reboot"));
        assert!(is_excluded_client("reboot-partners"));
        assert!(is_excluded_client("whitestone"));
        assert!(!is_excluded_client("sns-roofing"));
        assert!(!is_excluded_client("paula-hartley-clayton"));
        assert_eq!(
            clean_client_display_name("paula-hartley-clayton", "paula-hartley-clayton"),
            "The 121"
        );
        assert_eq!(
            clean_client_display_name("sns-roofing", "S&S Roofing & Construction (Seth Hopkins, Texarkana)"),
            "S&S Roofing & Construction"
        );
    }

    #[test]
    fn health_and_book_rate_invariants() {
        assert_eq!(compute_health(false, Some(100.0)), "Historical");
        assert_eq!(compute_health(true, None), "Unavailable");
        assert_eq!(compute_health(true, Some(92.0)), "On pace");
        assert_eq!(compute_health(true, Some(75.0)), "Behind");
        assert_eq!(compute_health(true, Some(40.0)), "At risk");
        assert_eq!(clamp_book_rate(0, 5), 0.0);
        assert_eq!(clamp_book_rate(10, 15), 100.0);
    }

    #[tokio::test]
    async fn fallback_approval_rejects_stale_hash_and_records_valid_decision() {
        std::env::set_var("COMMANDDESK_REBOOT_FORCE_FALLBACK", "1");
        let dir = std::env::temp_dir().join(format!("cd_reboot_test_{}", uuid::Uuid::new_v4()));
        let db = AppDatabase::open_at(&dir.join("test.db")).unwrap();

        let err = decide_approval(
            &db,
            "apr-demo-1",
            DecideApprovalInput {
                action_hash: "wrong-hash".into(),
                verdict: "approve".into(),
                reason: None,
            },
        )
        .await
        .unwrap_err();
        assert_eq!(err.0, 409);
        assert!(err.1.contains("stale"));

        let ok = decide_approval(
            &db,
            "apr-demo-1",
            DecideApprovalInput {
                action_hash: "sha256-sns-neg-20261201".into(),
                verdict: "approve".into(),
                reason: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(ok.status, "approved");
        assert_eq!(ok.ui_state, "Approved");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
