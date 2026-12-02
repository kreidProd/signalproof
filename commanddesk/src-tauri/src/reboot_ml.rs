use std::collections::HashMap;
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::broadcast;

use crate::db::now_iso;
use crate::reboot_ops::{load_supabase_config, pg_get_ops, pg_patch_ops};

const RUNNER_SCRIPT: &str = "/Users/kendallreid/dev/reboot-google-ads-scripts/run_ml_weekly_pipeline.sh";
const MAX_LOG_LINES: usize = 400;

static ML_RUN_STATE: OnceLock<Arc<Mutex<MlRunState>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MlWeights {
    pub target_net_margin: f64,
    pub weekly_budget_cap: f64,
    pub min_waste_spend: f64,
    pub gamma: f64,
    pub risk_aversion: f64,
    pub min_cluster_size: i64,
    pub lookback_days: i64,
    pub model_backend: String,
    pub colab_gpu: String,
}

impl Default for MlWeights {
    fn default() -> Self {
        Self {
            target_net_margin: 0.30,
            weekly_budget_cap: 700.0,
            min_waste_spend: 50.0,
            gamma: 0.78,
            risk_aversion: 0.25,
            min_cluster_size: 4,
            lookback_days: 30,
            model_backend: "lightgbm".to_string(),
            colab_gpu: "T4".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlRunState {
    pub run_id: String,
    pub org_id: Option<String>,
    pub status: String,
    pub mode: String,
    pub stage: u8,
    pub stage_label: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub exit_code: Option<i32>,
    pub log_lines: Vec<String>,
    #[serde(skip_serializing)]
    pub pid: Option<u32>,
}

impl Default for MlRunState {
    fn default() -> Self {
        Self {
            run_id: String::new(),
            org_id: None,
            status: "idle".to_string(),
            mode: "full".to_string(),
            stage: 0,
            stage_label: "Idle".to_string(),
            started_at: None,
            finished_at: None,
            exit_code: None,
            log_lines: Vec::new(),
            pid: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlOrgAccount {
    pub org_id: String,
    pub client_id: String,
    pub google_ads_customer_id: String,
    pub is_active: bool,
    pub weights: MlWeights,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlReportSummary {
    pub id: String,
    pub org_id: String,
    pub run_date: String,
    pub lookback_days: i64,
    pub approval_status: String,
    pub applied_at: Option<String>,
    pub backend: String,
    pub close_roc_auc: f64,
    pub profit_mae_usd: f64,
    pub scored_leads: i64,
    pub waste_clusters: usize,
    pub bid_shifts: usize,
    pub market_allocations: usize,
    pub report_markdown: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlTrainingProgress {
    pub search_term_rows: usize,
    pub total_leads: usize,
    pub closed_jobs: usize,
    pub min_leads_for_gbdt: usize,
    pub min_closed_for_gbdt: usize,
    pub gbdt_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlStatusPayload {
    pub mode: String,
    pub accounts: Vec<MlOrgAccount>,
    pub selected_org_id: String,
    pub weights: MlWeights,
    pub progress: MlTrainingProgress,
    pub reports: Vec<MlReportSummary>,
    pub run_state: MlRunState,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SaveMlWeightsInput {
    pub org_id: String,
    pub weights: MlWeights,
}

#[derive(Debug, Clone, Deserialize)]
pub struct StartMlRunInput {
    pub org_id: String,
    pub mode: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApplyMlReportInput {
    pub org_id: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SimulateMlInput {
    pub org_id: String,
    pub scenario: String,
    pub weights: MlWeights,
    pub trials: Option<usize>,
    pub seed: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarketSimResult {
    pub market_geo: String,
    pub current_weekly_spend_usd: f64,
    pub simulated_weekly_spend_usd: f64,
    pub delta_usd: f64,
    pub p10_net_profit_usd: f64,
    pub p50_net_profit_usd: f64,
    pub p90_net_profit_usd: f64,
    pub expected_net_profit_usd: f64,
    pub prob_profitable_pct: f64,
    pub verdict: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScenarioComparisonRow {
    pub scenario: String,
    pub label: String,
    pub total_spend_usd: f64,
    pub p10_net_profit_usd: f64,
    pub p50_net_profit_usd: f64,
    pub p90_net_profit_usd: f64,
    pub expected_net_profit_usd: f64,
    pub prob_profitable_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlSimulationPayload {
    pub scenario: String,
    pub scenario_label: String,
    pub trials: usize,
    pub elapsed_ms: u64,
    pub total_spend_usd: f64,
    pub p10_net_profit_usd: f64,
    pub p50_net_profit_usd: f64,
    pub p90_net_profit_usd: f64,
    pub expected_net_profit_usd: f64,
    pub prob_profitable_pct: f64,
    pub markets: Vec<MarketSimResult>,
    pub comparisons: Vec<ScenarioComparisonRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeywordProjectionRow {
    pub search_term: String,
    pub campaign_name: String,
    pub market_geo: String,
    pub clicks: i64,
    pub spend_usd: f64,
    pub crm_leads: i64,
    pub closed_jobs: i64,
    pub net_profit_usd: f64,
    pub projected_30d_spend_usd: f64,
    pub projected_30d_profit_usd: f64,
    pub verdict: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChannelTotalityRow {
    pub channel: String,
    pub leads: usize,
    pub won_or_completed: usize,
    pub revenue_usd: f64,
    pub share_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlKeywordProjectionsPayload {
    pub org_id: String,
    pub total_terms: usize,
    pub working_count: usize,
    pub watch_count: usize,
    pub wasting_count: usize,
    pub keywords: Vec<KeywordProjectionRow>,
    pub channels: Vec<ChannelTotalityRow>,
}

#[derive(Debug, Clone)]
pub struct MarketBaseline {
    market_geo: String,
    weekly_spend: f64,
    weekly_leads: f64,
    total_leads: f64,
    closed_jobs: f64,
    avg_profit: f64,
}

#[derive(Debug, Clone, Copy)]
struct ScenarioParams {
    key: &'static str,
    label: &'static str,
    spend_mult: f64,
    demand_mult: f64,
    profit_mult: f64,
    reallocate_by_score: bool,
}

fn run_state_handle() -> Arc<Mutex<MlRunState>> {
    ML_RUN_STATE
        .get_or_init(|| Arc::new(Mutex::new(MlRunState::default())))
        .clone()
}

pub fn validate_weights(w: &MlWeights) -> Result<(), String> {
    if !(0.05..=0.80).contains(&w.target_net_margin) {
        return Err("target_net_margin must be between 0.05 and 0.80".to_string());
    }
    if !(100.0..=50_000.0).contains(&w.weekly_budget_cap) {
        return Err("weekly_budget_cap must be between 100 and 50000".to_string());
    }
    if !(10.0..=5_000.0).contains(&w.min_waste_spend) {
        return Err("min_waste_spend must be between 10 and 5000".to_string());
    }
    if !(0.30..=0.98).contains(&w.gamma) {
        return Err("gamma must be between 0.30 and 0.98".to_string());
    }
    if !(0.0..=1.0).contains(&w.risk_aversion) {
        return Err("risk_aversion must be between 0.0 and 1.0".to_string());
    }
    if !(2..=20).contains(&w.min_cluster_size) || !(7..=365).contains(&w.lookback_days) {
        return Err("min_cluster_size (2..20) or lookback_days (7..365) out of range".to_string());
    }
    if !matches!(w.model_backend.as_str(), "lightgbm" | "xgboost") {
        return Err("model_backend must be lightgbm or xgboost".to_string());
    }
    if !matches!(w.colab_gpu.as_str(), "T4" | "L4") {
        return Err("colab_gpu must be T4 or L4".to_string());
    }
    Ok(())
}

pub fn parse_stage_marker(line: &str) -> Option<(u8, String)> {
    if line.contains("[1/4]") {
        return Some((1, "Syncing Google Ads search terms".to_string()));
    }
    if line.contains("[2/4]") {
        return Some((2, "Syncing Arc CRM job margins".to_string()));
    }
    if line.contains("[3/4]") {
        return Some((3, "Training & allocating on Colab GPU".to_string()));
    }
    if line.contains("[4/4]") {
        return Some((4, "Running dry-run conflict preview".to_string()));
    }
    if line.contains("[DONE]") {
        return Some((4, "Completed".to_string()));
    }
    None
}

fn parse_weights_from_row(row: &Value) -> MlWeights {
    let mut w = MlWeights::default();
    if let Some(m) = row.get("target_net_margin_pct").and_then(Value::as_f64) {
        w.target_net_margin = m;
    }
    if let Some(cap) = row.get("weekly_budget_cap_usd").and_then(Value::as_f64) {
        w.weekly_budget_cap = cap;
    }
    let cfg = row.get("ml_config").and_then(Value::as_object);
    if let Some(c) = cfg {
        apply_ml_config_overrides(&mut w, c);
    }
    w
}

fn apply_ml_config_overrides(w: &mut MlWeights, c: &serde_json::Map<String, Value>) {
    if let Some(v) = c.get("min_waste_spend").and_then(Value::as_f64) {
        w.min_waste_spend = v;
    }
    if let Some(v) = c.get("gamma").and_then(Value::as_f64) {
        w.gamma = v;
    }
    if let Some(v) = c.get("risk_aversion").and_then(Value::as_f64) {
        w.risk_aversion = v;
    }
    if let Some(v) = c.get("min_cluster_size").and_then(Value::as_i64) {
        w.min_cluster_size = v;
    }
    if let Some(v) = c.get("lookback_days").and_then(Value::as_i64) {
        w.lookback_days = v;
    }
    if let Some(v) = c.get("model_backend").and_then(Value::as_str) {
        w.model_backend = v.to_string();
    }
    if let Some(v) = c.get("colab_gpu").and_then(Value::as_str) {
        w.colab_gpu = v.to_string();
    }
}

fn parse_report_row(row: &Value) -> MlReportSummary {
    let metrics = row.get("model_metrics").and_then(Value::as_object);
    let str_field = |k: &str| row.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let arr_len = |k: &str| row.get(k).and_then(Value::as_array).map_or(0, Vec::len);
    MlReportSummary {
        id: str_field("id"),
        org_id: str_field("org_id"),
        run_date: str_field("run_date"),
        lookback_days: row.get("lookback_days").and_then(Value::as_i64).unwrap_or(30),
        approval_status: str_field("approval_status"),
        applied_at: row.get("applied_at").and_then(Value::as_str).map(str::to_string),
        backend: metrics
            .and_then(|m| m.get("backend"))
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string(),
        close_roc_auc: metrics
            .and_then(|m| m.get("close_classifier_roc_auc"))
            .and_then(Value::as_f64)
            .unwrap_or(0.5),
        profit_mae_usd: metrics
            .and_then(|m| m.get("profit_regressor_in_sample_mae_usd"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        scored_leads: metrics
            .and_then(|m| m.get("scored_leads"))
            .and_then(Value::as_i64)
            .unwrap_or(0),
        waste_clusters: arr_len("negative_keywords"),
        bid_shifts: arr_len("bid_shifts"),
        market_allocations: arr_len("market_reallocation"),
        report_markdown: str_field("report_markdown"),
    }
}

fn fallback_status() -> MlStatusPayload {
    let default_org = "b44d0f7d-b4d6-4c32-8236-c1f9dfd6dba0".to_string();
    let weights = MlWeights::default();
    let run_state = run_state_handle()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    MlStatusPayload {
        mode: "local_fallback".to_string(),
        accounts: vec![MlOrgAccount {
            org_id: default_org.clone(),
            client_id: "sns-roofing".to_string(),
            google_ads_customer_id: "7652614543".to_string(),
            is_active: true,
            weights: weights.clone(),
        }],
        selected_org_id: default_org,
        weights,
        progress: MlTrainingProgress {
            search_term_rows: 0,
            total_leads: 0,
            closed_jobs: 0,
            min_leads_for_gbdt: 20,
            min_closed_for_gbdt: 3,
            gbdt_ready: false,
        },
        reports: Vec::new(),
        run_state,
    }
}

pub async fn get_ml_status(org_id: Option<&str>) -> MlStatusPayload {
    let Some(cfg) = load_supabase_config() else {
        return fallback_status();
    };
    let Some(acct_rows) = pg_get_ops(
        &cfg.ops_url,
        &cfg.ops_key,
        "ads_org_accounts?is_active=eq.true&select=*",
    )
    .await
    else {
        return fallback_status();
    };
    let accounts: Vec<MlOrgAccount> = acct_rows
        .iter()
        .map(|r| MlOrgAccount {
            org_id: r.get("org_id").and_then(Value::as_str).unwrap_or("").to_string(),
            client_id: r.get("client_id").and_then(Value::as_str).unwrap_or("").to_string(),
            google_ads_customer_id: r
                .get("google_ads_customer_id")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            is_active: r.get("is_active").and_then(Value::as_bool).unwrap_or(true),
            weights: parse_weights_from_row(r),
        })
        .collect();

    let selected = accounts
        .iter()
        .find(|a| Some(a.org_id.as_str()) == org_id)
        .or_else(|| accounts.first())
        .cloned();
    let Some(active) = selected else {
        return fallback_status();
    };

    let (reports, progress) = fetch_org_metrics(&cfg.ops_url, &cfg.ops_key, &active.org_id).await;
    let run_state = run_state_handle()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();

    MlStatusPayload {
        mode: "live".to_string(),
        accounts,
        selected_org_id: active.org_id,
        weights: active.weights,
        progress,
        reports,
        run_state,
    }
}

async fn fetch_org_metrics(
    base: &str,
    key: &str,
    org_id: &str,
) -> (Vec<MlReportSummary>, MlTrainingProgress) {
    let rep_q = format!("ml_weekly_action_reports?org_id=eq.{org_id}&order=run_date.desc&limit=20");
    let lead_q = format!("arc_lead_ad_attribution?org_id=eq.{org_id}&select=job_status");
    let st_q = format!("ads_search_term_daily?org_id=eq.{org_id}&select=id");

    let (rep_rows, lead_rows, st_rows) = tokio::join!(
        pg_get_ops(base, key, &rep_q),
        pg_get_ops(base, key, &lead_q),
        pg_get_ops(base, key, &st_q),
    );
    let reports = rep_rows
        .unwrap_or_default()
        .iter()
        .map(parse_report_row)
        .collect();
    let leads = lead_rows.unwrap_or_default();
    let total_leads = leads.len();
    let closed_jobs = leads
        .iter()
        .filter(|r| {
            matches!(
                r.get("job_status").and_then(Value::as_str),
                Some("won") | Some("completed")
            )
        })
        .count();
    let search_term_rows = st_rows.map_or(0, |v| v.len());
    let progress = MlTrainingProgress {
        search_term_rows,
        total_leads,
        closed_jobs,
        min_leads_for_gbdt: 20,
        min_closed_for_gbdt: 3,
        gbdt_ready: total_leads >= 20 && closed_jobs >= 3,
    };
    (reports, progress)
}

pub async fn save_ml_weights(input: SaveMlWeightsInput) -> Result<MlWeights, (u16, String)> {
    validate_weights(&input.weights).map_err(|e| (400, e))?;
    let cfg = load_supabase_config().ok_or((503, "ops Supabase not configured".to_string()))?;
    let body = json!({
        "target_net_margin_pct": input.weights.target_net_margin,
        "weekly_budget_cap_usd": input.weights.weekly_budget_cap,
        "ml_config": {
            "min_waste_spend": input.weights.min_waste_spend,
            "gamma": input.weights.gamma,
            "risk_aversion": input.weights.risk_aversion,
            "min_cluster_size": input.weights.min_cluster_size,
            "lookback_days": input.weights.lookback_days,
            "model_backend": input.weights.model_backend,
            "colab_gpu": input.weights.colab_gpu,
        },
        "updated_at": now_iso(),
    });
    let path = format!("ads_org_accounts?org_id=eq.{}", input.org_id);
    pg_patch_ops(&cfg.ops_url, &cfg.ops_key, &path, &body)
        .await
        .map_err(|e| (502, e))?;
    Ok(input.weights)
}

fn spawn_streaming_cmd(
    mut cmd: Command,
    org_id: String,
    mode: String,
    stage: u8,
    stage_label: String,
    initial_log: String,
    tx: broadcast::Sender<String>,
) -> Result<MlRunState, (u16, String)> {
    let handle = run_state_handle();
    {
        let guard = handle.lock().map_err(|_| (500, "state lock poisoned".to_string()))?;
        if guard.status == "running" {
            return Err((409, "An ML pipeline run is already in progress".to_string()));
        }
    }

    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| (500, format!("failed to spawn ML runner: {e}")))?;
    let pid = child.id();
    let run_id = format!("ml-{}", now_iso());

    let snapshot = {
        let mut guard = handle.lock().map_err(|_| (500, "state lock poisoned".to_string()))?;
        *guard = MlRunState {
            run_id,
            org_id: Some(org_id),
            status: "running".to_string(),
            mode,
            stage,
            stage_label,
            started_at: Some(now_iso()),
            finished_at: None,
            exit_code: None,
            log_lines: vec![initial_log],
            pid,
        };
        guard.clone()
    };
    let _ = tx.send("refresh".to_string());

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    tokio::spawn(async move {
        monitor_child(child, stdout, stderr, handle, tx).await;
    });
    Ok(snapshot)
}

pub async fn start_ml_run(
    input: StartMlRunInput,
    tx: broadcast::Sender<String>,
) -> Result<MlRunState, (u16, String)> {
    let mode = input.mode.unwrap_or_else(|| "full".to_string());
    if !matches!(mode.as_str(), "full" | "sync_only" | "dry_run_only") {
        return Err((400, "mode must be full, sync_only, or dry_run_only".to_string()));
    }

    let status = get_ml_status(Some(&input.org_id)).await;
    let w = status.weights;
    let mut cmd = Command::new("bash");
    cmd.arg(RUNNER_SCRIPT)
        .env("ORG_ID", &input.org_id)
        .env("PIPELINE_MODE", &mode)
        .env("LOOKBACK_DAYS", w.lookback_days.to_string())
        .env("MIN_WASTE_SPEND", format!("{:.2}", w.min_waste_spend))
        .env("TARGET_NET_MARGIN", format!("{:.4}", w.target_net_margin))
        .env("WEEKLY_BUDGET_CAP", format!("{:.2}", w.weekly_budget_cap))
        .env("GAMMA", format!("{:.4}", w.gamma))
        .env("RISK_AVERSION", format!("{:.4}", w.risk_aversion))
        .env("MIN_CLUSTER_SIZE", w.min_cluster_size.to_string())
        .env("MODEL_BACKEND", &w.model_backend)
        .env("COLAB_GPU", &w.colab_gpu);

    spawn_streaming_cmd(
        cmd,
        input.org_id,
        mode,
        1,
        "Starting pipeline".to_string(),
        "[runner] Spawned run_ml_weekly_pipeline.sh".to_string(),
        tx,
    )
}

pub async fn apply_pending_ml_report(
    input: ApplyMlReportInput,
    tx: broadcast::Sender<String>,
) -> Result<MlRunState, (u16, String)> {
    let mut cmd = Command::new("bash");
    cmd.arg("-c")
        .arg("set -a && . /Users/kendallreid/dev/reboot-automation-hub/.env && set +a && /Users/kendallreid/dev/reboot-google-ads-scripts/.venv/bin/python /Users/kendallreid/dev/reboot-google-ads-scripts/apply_ml_weekly_actions.py --org-id \"$ORG_ID\" --apply")
        .env("ORG_ID", &input.org_id);

    spawn_streaming_cmd(
        cmd,
        input.org_id,
        "apply".to_string(),
        4,
        "Applying negative keywords to Google Ads".to_string(),
        "[apply] Running apply_ml_weekly_actions.py --apply".to_string(),
        tx,
    )
}

async fn drain_lines<R: tokio::io::AsyncRead + Unpin>(
    reader: R,
    handle: Arc<Mutex<MlRunState>>,
) {
    let mut lines = BufReader::new(reader).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        if let Ok(mut guard) = handle.lock() {
            if let Some((st, lbl)) = parse_stage_marker(&line) {
                guard.stage = st;
                guard.stage_label = lbl;
            }
            guard.log_lines.push(line);
            if guard.log_lines.len() > MAX_LOG_LINES {
                let excess = guard.log_lines.len() - MAX_LOG_LINES;
                guard.log_lines.drain(0..excess);
            }
        }
    }
}

async fn monitor_child(
    mut child: tokio::process::Child,
    stdout: Option<tokio::process::ChildStdout>,
    stderr: Option<tokio::process::ChildStderr>,
    handle: Arc<Mutex<MlRunState>>,
    tx: broadcast::Sender<String>,
) {
    let t_out = stdout.map(|s| tokio::spawn(drain_lines(s, handle.clone())));
    let t_err = stderr.map(|s| tokio::spawn(drain_lines(s, handle.clone())));
    let exit_code = child.wait().await.ok().and_then(|s| s.code());
    if let Some(t) = t_out {
        let _ = t.await;
    }
    if let Some(t) = t_err {
        let _ = t.await;
    }
    if let Ok(mut guard) = handle.lock() {
        if guard.status == "running" {
            guard.status = if exit_code == Some(0) {
                "succeeded".to_string()
            } else {
                "failed".to_string()
            };
        }
        guard.exit_code = exit_code;
        guard.finished_at = Some(now_iso());
        guard.pid = None;
    }
    let _ = tx.send("refresh".to_string());
}

pub fn stop_ml_run() -> MlRunState {
    let handle = run_state_handle();
    let mut guard = match handle.lock() {
        Ok(g) => g,
        Err(_) => return MlRunState::default(),
    };
    if let Some(pid) = guard.pid {
        let _ = std::process::Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .status();
    }
    if guard.status == "running" {
        guard.status = "stopped".to_string();
        guard.stage_label = "Stopped by user".to_string();
        guard.finished_at = Some(now_iso());
        guard.pid = None;
    }
    guard.clone()
}

const SCENARIOS: [ScenarioParams; 6] = [
    ScenarioParams {
        key: "baseline",
        label: "Baseline (Current Spend)",
        spend_mult: 1.0,
        demand_mult: 1.0,
        profit_mult: 1.0,
        reallocate_by_score: false,
    },
    ScenarioParams {
        key: "reallocate_optimal",
        label: "Optimal Reallocation",
        spend_mult: 1.0,
        demand_mult: 1.05,
        profit_mult: 1.0,
        reallocate_by_score: true,
    },
    ScenarioParams {
        key: "storm_surge",
        label: "Storm Surge (+45% Demand)",
        spend_mult: 1.15,
        demand_mult: 1.45,
        profit_mult: 1.15,
        reallocate_by_score: true,
    },
    ScenarioParams {
        key: "cpc_spike",
        label: "CPC Spike (+30% Cost)",
        spend_mult: 1.30,
        demand_mult: 0.70,
        profit_mult: 1.0,
        reallocate_by_score: false,
    },
    ScenarioParams {
        key: "margin_compression",
        label: "Margin Shock (-20% Profit)",
        spend_mult: 1.0,
        demand_mult: 1.0,
        profit_mult: 0.80,
        reallocate_by_score: false,
    },
    ScenarioParams {
        key: "scale_budget_2x",
        label: "Scale 2x Budget",
        spend_mult: 2.0,
        demand_mult: 1.0,
        profit_mult: 1.0,
        reallocate_by_score: true,
    },
];

fn next_u01(state: &mut u64) -> f64 {
    let mut x = *state;
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    *state = x;
    let v = (x.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64;
    (v / ((1u64 << 53) as f64)).clamp(1e-9, 1.0 - 1e-9)
}

fn next_normal(state: &mut u64) -> f64 {
    let u1 = next_u01(state);
    let u2 = next_u01(state);
    (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
}

fn percentile_sorted(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() - 1) as f64 * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn default_market_baselines() -> Vec<MarketBaseline> {
    vec![
        MarketBaseline {
            market_geo: "SNS - Search - Roofing".to_string(),
            weekly_spend: 133.13,
            weekly_leads: 2.5,
            total_leads: 10.0,
            closed_jobs: 2.0,
            avg_profit: 4200.0,
        },
        MarketBaseline {
            market_geo: "Roofers".to_string(),
            weekly_spend: 23.12,
            weekly_leads: 1.0,
            total_leads: 4.0,
            closed_jobs: 1.0,
            avg_profit: 4800.0,
        },
        MarketBaseline {
            market_geo: "Metal Roofing".to_string(),
            weekly_spend: 15.50,
            weekly_leads: 0.8,
            total_leads: 3.0,
            closed_jobs: 1.0,
            avg_profit: 5200.0,
        },
    ]
}

async fn load_market_baselines(org_id: &str, lookback_days: i64) -> Vec<MarketBaseline> {
    let Some(cfg) = load_supabase_config() else {
        return default_market_baselines();
    };
    let st_q = format!(
        "vw_ads_job_margin_attribution?org_id=eq.{org_id}&select=market_geo,spend_usd,crm_leads,closed_jobs,total_net_profit_usd"
    );
    let Some(rows) = pg_get_ops(&cfg.ops_url, &cfg.ops_key, &st_q).await else {
        return default_market_baselines();
    };
    if rows.is_empty() {
        return default_market_baselines();
    }
    let weeks = (lookback_days.max(7) as f64) / 7.0;
    let mut map: HashMap<String, (f64, f64, f64, f64)> = HashMap::new();
    for r in rows {
        let geo = r
            .get("market_geo")
            .and_then(Value::as_str)
            .unwrap_or("Primary-Market")
            .to_string();
        let entry = map.entry(geo).or_insert((0.0, 0.0, 0.0, 0.0));
        entry.0 += r.get("spend_usd").and_then(Value::as_f64).unwrap_or(0.0);
        entry.1 += r.get("crm_leads").and_then(Value::as_f64).unwrap_or(0.0);
        entry.2 += r.get("closed_jobs").and_then(Value::as_f64).unwrap_or(0.0);
        entry.3 += r
            .get("total_net_profit_usd")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
    }
    map.into_iter()
        .map(|(geo, (spend, leads, closed, profit))| MarketBaseline {
            market_geo: geo,
            weekly_spend: (spend / weeks).max(10.0),
            weekly_leads: (leads / weeks).max(0.5),
            total_leads: leads.max(2.0),
            closed_jobs: closed,
            avg_profit: if closed > 0.0 && profit > 0.0 {
                (profit / closed).max(500.0)
            } else {
                4500.0
            },
        })
        .collect()
}

fn allocate_market_spends(
    baselines: &[MarketBaseline],
    weights: &MlWeights,
    sc: ScenarioParams,
) -> Vec<f64> {
    let cur_sum: f64 = baselines.iter().map(|b| b.weekly_spend).sum::<f64>().max(1.0);
    let target_total = if sc.reallocate_by_score {
        weights.weekly_budget_cap * sc.spend_mult
    } else {
        cur_sum * sc.spend_mult
    };
    if !sc.reallocate_by_score {
        return baselines
            .iter()
            .map(|b| (b.weekly_spend / cur_sum) * target_total)
            .collect();
    }
    let scores: Vec<f64> = baselines
        .iter()
        .map(|b| {
            let close_p = (2.0 + b.closed_jobs) / (10.0 + b.total_leads);
            (b.weekly_leads * close_p * b.avg_profit).max(1.0)
        })
        .collect();
    let score_sum: f64 = scores.iter().sum::<f64>().max(1.0);
    scores
        .iter()
        .map(|s| (s / score_sum) * target_total)
        .collect()
}

fn simulate_single_market(
    b: &MarketBaseline,
    sim_spend: f64,
    weights: &MlWeights,
    sc: ScenarioParams,
    trials: usize,
    rng: &mut u64,
) -> (MarketSimResult, Vec<f64>) {
    let scale = (sim_spend.max(1.0) / b.weekly_spend.max(1.0)).powf(weights.gamma);
    let base_leads = b.weekly_leads * scale * sc.demand_mult;
    let close_mean = (2.0 + b.closed_jobs) / (10.0 + b.total_leads);
    let close_sd = (close_mean * (1.0 - close_mean) / (10.0 + b.total_leads)).sqrt();
    let profit_mu = (b.avg_profit * sc.profit_mult).max(500.0);

    let mut nets = Vec::with_capacity(trials);
    let mut sum = 0.0;
    let mut wins = 0usize;
    for _ in 0..trials {
        let z1 = next_normal(rng);
        let z2 = next_normal(rng);
        let z3 = next_normal(rng);
        let leads = (base_leads + z1 * base_leads.sqrt() * 0.5).max(0.0);
        let close_p = (close_mean + z2 * close_sd).clamp(0.01, 0.95);
        let job_profit = profit_mu * (0.35 * z3 - 0.5 * 0.35 * 0.35).exp();
        let net = leads * close_p * job_profit - sim_spend;
        if net > 0.0 {
            wins += 1;
        }
        sum += net;
        nets.push(net);
    }

    let mut sorted = nets.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let expected = sum / (trials as f64);
    let prob = (wins as f64) * 100.0 / (trials as f64);
    let verdict = if prob >= 70.0 && expected > 0.0 {
        "Working"
    } else if prob >= 45.0 {
        "Watch"
    } else {
        "Not Working"
    };

    let res = MarketSimResult {
        market_geo: b.market_geo.clone(),
        current_weekly_spend_usd: (b.weekly_spend * 100.0).round() / 100.0,
        simulated_weekly_spend_usd: (sim_spend * 100.0).round() / 100.0,
        delta_usd: ((sim_spend - b.weekly_spend) * 100.0).round() / 100.0,
        p10_net_profit_usd: percentile_sorted(&sorted, 0.10).round(),
        p50_net_profit_usd: percentile_sorted(&sorted, 0.50).round(),
        p90_net_profit_usd: percentile_sorted(&sorted, 0.90).round(),
        expected_net_profit_usd: expected.round(),
        prob_profitable_pct: (prob * 10.0).round() / 10.0,
        verdict: verdict.to_string(),
    };
    (res, nets)
}

pub fn run_simulation_sync(
    baselines: &[MarketBaseline],
    weights: &MlWeights,
    scenario_key: &str,
    trials: usize,
    seed: u64,
) -> MlSimulationPayload {
    let t0 = Instant::now();
    let clamped_trials = trials.clamp(1_000, 50_000);
    let sc = SCENARIOS
        .iter()
        .find(|s| s.key == scenario_key)
        .copied()
        .unwrap_or(SCENARIOS[0]);

    let spends = allocate_market_spends(baselines, weights, sc);
    let mut rng = seed.max(1);
    let mut market_results = Vec::with_capacity(baselines.len());
    let mut portfolio = vec![0.0; clamped_trials];

    for (b, spend) in baselines.iter().zip(spends.iter()) {
        let (m_res, nets) = simulate_single_market(b, *spend, weights, sc, clamped_trials, &mut rng);
        for (acc, v) in portfolio.iter_mut().zip(nets.iter()) {
            *acc += *v;
        }
        market_results.push(m_res);
    }

    let total_spend: f64 = spends.iter().sum();
    let wins = portfolio.iter().filter(|&&v| v > 0.0).count();
    let expected = portfolio.iter().sum::<f64>() / (clamped_trials as f64);
    portfolio.sort_by(|a, b| a.total_cmp(b));

    let comparisons = if scenario_key == "compare_all" {
        SCENARIOS
            .iter()
            .enumerate()
            .map(|(idx, s)| {
                let sub = run_simulation_sync(baselines, weights, s.key, clamped_trials, seed + (idx as u64) + 1);
                ScenarioComparisonRow {
                    scenario: s.key.to_string(),
                    label: s.label.to_string(),
                    total_spend_usd: sub.total_spend_usd,
                    p10_net_profit_usd: sub.p10_net_profit_usd,
                    p50_net_profit_usd: sub.p50_net_profit_usd,
                    p90_net_profit_usd: sub.p90_net_profit_usd,
                    expected_net_profit_usd: sub.expected_net_profit_usd,
                    prob_profitable_pct: sub.prob_profitable_pct,
                }
            })
            .collect()
    } else {
        Vec::new()
    };

    MlSimulationPayload {
        scenario: sc.key.to_string(),
        scenario_label: sc.label.to_string(),
        trials: clamped_trials,
        elapsed_ms: t0.elapsed().as_millis() as u64,
        total_spend_usd: (total_spend * 100.0).round() / 100.0,
        p10_net_profit_usd: percentile_sorted(&portfolio, 0.10).round(),
        p50_net_profit_usd: percentile_sorted(&portfolio, 0.50).round(),
        p90_net_profit_usd: percentile_sorted(&portfolio, 0.90).round(),
        expected_net_profit_usd: expected.round(),
        prob_profitable_pct: ((wins as f64) * 1000.0 / (clamped_trials as f64)).round() / 10.0,
        markets: market_results,
        comparisons,
    }
}

pub async fn simulate_ml_scenarios(input: SimulateMlInput) -> Result<MlSimulationPayload, (u16, String)> {
    validate_weights(&input.weights).map_err(|e| (400, e))?;
    let baselines = load_market_baselines(&input.org_id, input.weights.lookback_days).await;
    let trials = input.trials.unwrap_or(10_000);
    let seed = input.seed.unwrap_or(2026);
    Ok(run_simulation_sync(
        &baselines,
        &input.weights,
        &input.scenario,
        trials,
        seed,
    ))
}

pub fn classify_keyword_verdict(spend_usd: f64, crm_leads: i64, closed_jobs: i64, net_profit_usd: f64) -> &'static str {
    if (closed_jobs > 0 && net_profit_usd > spend_usd) || (crm_leads > 0 && spend_usd < 100.0) {
        return "Working";
    }
    if (spend_usd >= 50.0 && closed_jobs == 0 && crm_leads == 0)
        || (closed_jobs > 0 && net_profit_usd <= 0.0)
    {
        return "Wasting";
    }
    "Watch"
}

fn classify_crm_channel(row: &Value) -> &'static str {
    let src = row.get("source").and_then(Value::as_str).unwrap_or("").to_lowercase();
    let utm_src = row.get("utm_source").and_then(Value::as_str).unwrap_or("").to_lowercase();
    let utm_med = row.get("utm_medium").and_then(Value::as_str).unwrap_or("").to_lowercase();
    if src.contains("google") || utm_src.contains("google") || utm_med == "cpc" || utm_med == "ppc" {
        return "Google Ads";
    }
    if src.contains("seo") || src.contains("organic") || src.contains("gbp") || utm_med == "organic" {
        return "SEO / Organic / GBP";
    }
    "Direct / Referral / Other"
}

fn build_channel_totality(jobs: &[Value]) -> Vec<ChannelTotalityRow> {
    let mut map: HashMap<&'static str, (usize, usize, f64)> = HashMap::new();
    for ch in ["Google Ads", "SEO / Organic / GBP", "Direct / Referral / Other"] {
        map.insert(ch, (0, 0, 0.0));
    }
    for j in jobs {
        let ch = classify_crm_channel(j);
        let stage = j.get("stage").and_then(Value::as_str).unwrap_or("").to_lowercase();
        let won = matches!(stage.as_str(), "paid" | "installed" | "completed" | "contract_signed" | "approved" | "won");
        let rev = j.get("contract_value").and_then(Value::as_f64).unwrap_or(0.0);
        if let Some(entry) = map.get_mut(ch) {
            entry.0 += 1;
            if won {
                entry.1 += 1;
                entry.2 += rev;
            }
        }
    }
    let total = jobs.len().max(1) as f64;
    ["Google Ads", "SEO / Organic / GBP", "Direct / Referral / Other"]
        .into_iter()
        .map(|ch| {
            let (leads, won, rev) = map.get(ch).copied().unwrap_or((0, 0, 0.0));
            ChannelTotalityRow {
                channel: ch.to_string(),
                leads,
                won_or_completed: won,
                revenue_usd: rev.round(),
                share_pct: ((leads as f64) * 1000.0 / total).round() / 10.0,
            }
        })
        .collect()
}

pub async fn get_keyword_projections(org_id: &str) -> MlKeywordProjectionsPayload {
    let Some(cfg) = load_supabase_config() else {
        return MlKeywordProjectionsPayload {
            org_id: org_id.to_string(),
            total_terms: 0,
            working_count: 0,
            watch_count: 0,
            wasting_count: 0,
            keywords: Vec::new(),
            channels: Vec::new(),
        };
    };
    let kw_q = format!(
        "vw_ads_job_margin_attribution?org_id=eq.{org_id}&order=spend_usd.desc&limit=60"
    );
    let kw_rows = pg_get_ops(&cfg.ops_url, &cfg.ops_key, &kw_q).await.unwrap_or_default();
    let crm_rows = match (&cfg.crm_url, &cfg.crm_key) {
        (Some(u), Some(k)) => {
            let j_q = format!(
                "jobs?company_id=eq.{org_id}&deleted_at=is.null&select=source,utm_source,utm_medium,stage,contract_value"
            );
            pg_get_ops(u, k, &j_q).await.unwrap_or_default()
        }
        _ => Vec::new(),
    };

    let mut working_count = 0usize;
    let mut watch_count = 0usize;
    let mut wasting_count = 0usize;
    let keywords: Vec<KeywordProjectionRow> = kw_rows
        .iter()
        .map(|r| {
            let spend = r.get("spend_usd").and_then(Value::as_f64).unwrap_or(0.0);
            let clicks = r.get("clicks").and_then(Value::as_i64).unwrap_or(0);
            let leads = r.get("crm_leads").and_then(Value::as_i64).unwrap_or(0);
            let closed = r.get("closed_jobs").and_then(Value::as_i64).unwrap_or(0);
            let profit = r.get("total_net_profit_usd").and_then(Value::as_f64).unwrap_or(0.0);
            let verdict = classify_keyword_verdict(spend, leads, closed, profit);
            match verdict {
                "Working" => working_count += 1,
                "Wasting" => wasting_count += 1,
                _ => watch_count += 1,
            }
            KeywordProjectionRow {
                search_term: r.get("search_term_norm").and_then(Value::as_str).unwrap_or("").to_string(),
                campaign_name: r.get("campaign_name").and_then(Value::as_str).unwrap_or("").to_string(),
                market_geo: r.get("market_geo").and_then(Value::as_str).unwrap_or("").to_string(),
                clicks,
                spend_usd: (spend * 100.0).round() / 100.0,
                crm_leads: leads,
                closed_jobs: closed,
                net_profit_usd: profit.round(),
                projected_30d_spend_usd: spend.round(),
                projected_30d_profit_usd: profit.round(),
                verdict: verdict.to_string(),
            }
        })
        .collect();

    MlKeywordProjectionsPayload {
        org_id: org_id.to_string(),
        total_terms: keywords.len(),
        working_count,
        watch_count,
        wasting_count,
        keywords,
        channels: build_channel_totality(&crm_rows),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BqImpressionShareRow {
    pub customer_id: String,
    pub campaign_id: String,
    pub campaign_name: String,
    pub campaign_status: String,
    pub spend_usd: f64,
    pub avg_search_is: Option<f64>,
    pub avg_lost_is_budget: Option<f64>,
    pub avg_lost_is_rank: Option<f64>,
    pub avg_search_top_is: Option<f64>,
    pub avg_search_abs_top_is: Option<f64>,
    pub scaling_diagnosis: String,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BqZipEquityRow {
    pub customer_id: String,
    pub campaign_id: String,
    pub geo_target_resource: String,
    pub location_type: String,
    pub impressions: i64,
    pub clicks: i64,
    pub spend_usd: f64,
    pub conversions: f64,
    pub avg_zip_home_value_usd: Option<f64>,
    pub avg_zip_home_upper_quartile_usd: Option<f64>,
    pub avg_zip_mortgaged_units: Option<f64>,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BqPaidOrganicRow {
    pub query_norm: String,
    pub paid_clicks: i64,
    pub paid_spend_usd: f64,
    pub paid_conversions: f64,
    pub organic_clicks: i64,
    pub organic_impressions: i64,
    pub avg_organic_pos: Option<f64>,
    pub cross_channel_action: String,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BqDiagnosticsPayload {
    pub impression_share: Vec<BqImpressionShareRow>,
    pub zip_equity: Vec<BqZipEquityRow>,
    pub paid_organic: Vec<BqPaidOrganicRow>,
    pub last_synced_at: Option<String>,
}

fn j_str(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

fn j_f64(v: &Value, key: &str) -> f64 {
    v.get(key)
        .and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0.0)
}

fn j_opt_f64(v: &Value, key: &str) -> Option<f64> {
    v.get(key)
        .and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
}

fn j_i64(v: &Value, key: &str) -> i64 {
    v.get(key)
        .and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0)
}

fn map_bq_is_row(r: &Value) -> BqImpressionShareRow {
    BqImpressionShareRow {
        customer_id: j_str(r, "customer_id"),
        campaign_id: j_str(r, "campaign_id"),
        campaign_name: j_str(r, "campaign_name"),
        campaign_status: j_str(r, "campaign_status"),
        spend_usd: j_f64(r, "spend_usd"),
        avg_search_is: j_opt_f64(r, "avg_search_is"),
        avg_lost_is_budget: j_opt_f64(r, "avg_lost_is_budget"),
        avg_lost_is_rank: j_opt_f64(r, "avg_lost_is_rank"),
        avg_search_top_is: j_opt_f64(r, "avg_search_top_is"),
        avg_search_abs_top_is: j_opt_f64(r, "avg_search_abs_top_is"),
        scaling_diagnosis: j_str(r, "scaling_diagnosis"),
        synced_at: j_str(r, "synced_at"),
    }
}

fn map_bq_zip_row(r: &Value) -> BqZipEquityRow {
    BqZipEquityRow {
        customer_id: j_str(r, "customer_id"),
        campaign_id: j_str(r, "campaign_id"),
        geo_target_resource: j_str(r, "geo_target_resource"),
        location_type: j_str(r, "location_type"),
        impressions: j_i64(r, "impressions"),
        clicks: j_i64(r, "clicks"),
        spend_usd: j_f64(r, "spend_usd"),
        conversions: j_f64(r, "conversions"),
        avg_zip_home_value_usd: j_opt_f64(r, "avg_zip_home_value_usd"),
        avg_zip_home_upper_quartile_usd: j_opt_f64(r, "avg_zip_home_upper_quartile_usd"),
        avg_zip_mortgaged_units: j_opt_f64(r, "avg_zip_mortgaged_units"),
        synced_at: j_str(r, "synced_at"),
    }
}

fn map_bq_gap_row(r: &Value) -> BqPaidOrganicRow {
    BqPaidOrganicRow {
        query_norm: j_str(r, "query_norm"),
        paid_clicks: j_i64(r, "paid_clicks"),
        paid_spend_usd: j_f64(r, "paid_spend_usd"),
        paid_conversions: j_f64(r, "paid_conversions"),
        organic_clicks: j_i64(r, "organic_clicks"),
        organic_impressions: j_i64(r, "organic_impressions"),
        avg_organic_pos: j_opt_f64(r, "avg_organic_pos"),
        cross_channel_action: j_str(r, "cross_channel_action"),
        synced_at: j_str(r, "synced_at"),
    }
}

pub async fn get_bq_diagnostics() -> BqDiagnosticsPayload {
    let Some(cfg) = load_supabase_config() else {
        return BqDiagnosticsPayload {
            impression_share: Vec::new(),
            zip_equity: Vec::new(),
            paid_organic: Vec::new(),
            last_synced_at: None,
        };
    };
    let is_q = "bq_impression_share_diagnostics?order=spend_usd.desc&limit=50";
    let zip_q = "bq_zip_equity_priors?order=spend_usd.desc,impressions.desc&limit=50";
    let gap_q = "bq_paid_organic_gap?order=paid_spend_usd.desc,organic_impressions.desc&limit=50";
    let (is_raw, zip_raw, gap_raw) = tokio::join!(
        pg_get_ops(&cfg.ops_url, &cfg.ops_key, is_q),
        pg_get_ops(&cfg.ops_url, &cfg.ops_key, zip_q),
        pg_get_ops(&cfg.ops_url, &cfg.ops_key, gap_q),
    );
    let impression_share: Vec<BqImpressionShareRow> =
        is_raw.unwrap_or_default().iter().map(map_bq_is_row).collect();
    let zip_equity: Vec<BqZipEquityRow> =
        zip_raw.unwrap_or_default().iter().map(map_bq_zip_row).collect();
    let paid_organic: Vec<BqPaidOrganicRow> =
        gap_raw.unwrap_or_default().iter().map(map_bq_gap_row).collect();
    let last_synced_at = impression_share
        .first()
        .map(|r| r.synced_at.clone())
        .or_else(|| zip_equity.first().map(|r| r.synced_at.clone()))
        .or_else(|| paid_organic.first().map(|r| r.synced_at.clone()));

    BqDiagnosticsPayload {
        impression_share,
        zip_equity,
        paid_organic,
        last_synced_at,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_weights_accepts_defaults_and_rejects_out_of_range() {
        let w = MlWeights::default();
        assert!(validate_weights(&w).is_ok());

        let mut bad_margin = w.clone();
        bad_margin.target_net_margin = 0.01;
        assert!(validate_weights(&bad_margin).is_err());

        let mut bad_gamma = w;
        bad_gamma.gamma = 1.2;
        assert!(validate_weights(&bad_gamma).is_err());
    }

    #[test]
    fn parse_stage_marker_detects_all_stages() {
        assert_eq!(parse_stage_marker("[1/4] Syncing...").unwrap().0, 1);
        assert_eq!(parse_stage_marker("[2/4] Syncing...").unwrap().0, 2);
        assert_eq!(parse_stage_marker("[3/4] Running...").unwrap().0, 3);
        assert_eq!(parse_stage_marker("[4/4] Previewing...").unwrap().0, 4);
        assert_eq!(parse_stage_marker("[DONE] ok").unwrap().0, 4);
        assert!(parse_stage_marker("random log").is_none());
    }

    #[test]
    fn monte_carlo_simulation_ordering_and_scenario_sensitivity() {
        let baselines = default_market_baselines();
        let w = MlWeights::default();
        let base = run_simulation_sync(&baselines, &w, "baseline", 10_000, 42);
        assert!(base.p10_net_profit_usd <= base.p50_net_profit_usd);
        assert!(base.p50_net_profit_usd <= base.p90_net_profit_usd);
        assert!((0.0..=100.0).contains(&base.prob_profitable_pct));

        let storm = run_simulation_sync(&baselines, &w, "storm_surge", 10_000, 42);
        let spike = run_simulation_sync(&baselines, &w, "cpc_spike", 10_000, 42);
        assert!(storm.expected_net_profit_usd > base.expected_net_profit_usd);
        assert!(spike.expected_net_profit_usd < base.expected_net_profit_usd);

        let all = run_simulation_sync(&baselines, &w, "compare_all", 2_000, 42);
        assert_eq!(all.comparisons.len(), 6);
    }

    #[test]
    fn keyword_verdict_classifies_working_watch_wasting() {
        assert_eq!(classify_keyword_verdict(45.0, 1, 0, 0.0), "Working");
        assert_eq!(classify_keyword_verdict(200.0, 1, 1, 1500.0), "Working");
        assert_eq!(classify_keyword_verdict(85.0, 0, 0, 0.0), "Wasting");
        assert_eq!(classify_keyword_verdict(20.0, 0, 0, 0.0), "Watch");
    }
}
