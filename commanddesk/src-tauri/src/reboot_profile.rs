use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

type ConnectorTuple = (Value, Value, Value, Value);
type ConnectorCacheMap = HashMap<String, (Instant, ConnectorTuple)>;

static CONNECTOR_CACHE: OnceLock<Mutex<ConnectorCacheMap>> = OnceLock::new();

use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::{now_iso, AppDatabase};
use crate::reboot_ops::{self, load_supabase_config, RebootClientRow};
use crate::reboot_sop::{self, SopCheckpointCard, SopGateItem};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompletenessItem {
    pub key: String,
    pub label: String,
    pub category: String,
    pub present: bool,
    pub value: Option<String>,
    pub action_hint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnboardingTaskItem {
    pub task_key: String,
    pub owner: String,
    pub status: String,
    pub waiting_on: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthAudit {
    pub overall_status: String,
    pub have_count: usize,
    pub missing_count: usize,
    pub behind_targets: Vec<String>,
    pub on_target: Vec<String>,
    pub missing_items: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientChatMessage {
    pub id: String,
    pub client_key: String,
    pub role: String,
    pub body_md: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientActionItem {
    pub id: String,
    pub lane: String,
    pub title: String,
    pub detail: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientOpsLanes {
    pub coo_doing: Vec<ClientActionItem>,
    pub cro_doing: Vec<ClientActionItem>,
    pub needs_me: Vec<ClientActionItem>,
    pub autonomous_no_me: Vec<ClientActionItem>,
    pub blocked: Vec<ClientActionItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientProfilePayload {
    pub mode: String,
    pub client: RebootClientRow,
    pub completeness: Vec<CompletenessItem>,
    pub onboarding_tasks: Vec<OnboardingTaskItem>,
    pub health_audit: HealthAudit,
    pub ops_lanes: ClientOpsLanes,
    pub ads_checkpoints: Vec<SopCheckpointCard>,
    pub seo_checkpoints: Vec<SopCheckpointCard>,
    pub ads_gates: Vec<SopGateItem>,
    pub seo_gates: Vec<SopGateItem>,
    pub ads_detail: Value,
    pub ga4: Value,
    pub clarity: Value,
    pub bing: Value,
    pub chat_history: Vec<ClientChatMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendChatInput {
    pub message: String,
}

fn find_connector_script() -> Option<PathBuf> {
    for rel in [
        "scripts/reboot_client_connectors.py",
        "../scripts/reboot_client_connectors.py",
        "/Users/kendallreid/dev/signalproof/commanddesk/scripts/reboot_client_connectors.py",
    ] {
        let p = PathBuf::from(rel);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

async fn pg_get_rows(base: &str, key: &str, path: &str) -> Option<Vec<Value>> {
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

fn opt_str(v: Option<&Value>, key: &str) -> Option<String> {
    v?.get(key)
        .and_then(|x| x.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

async fn run_connector_cmd(
    client_key: &str,
    customer_id: Option<&str>,
    ga4_id: Option<&str>,
    clarity_id: Option<&str>,
    bing_site: Option<&str>,
    mode: &str,
) -> ConnectorTuple {
    let Some(script) = find_connector_script() else {
        return fallback_empty_connectors();
    };
    let Ok(out) = tokio::process::Command::new("python3")
        .arg(script)
        .args([
            "--client",
            client_key,
            "--customer-id",
            customer_id.unwrap_or(""),
            "--ga4-id",
            ga4_id.unwrap_or(""),
            "--clarity-id",
            clarity_id.unwrap_or(""),
            "--bing-site",
            bing_site.unwrap_or(""),
            "--mode",
            mode,
        ])
        .output()
        .await
    else {
        return fallback_empty_connectors();
    };
    if !out.status.success() {
        return fallback_empty_connectors();
    }
    match serde_json::from_slice::<Value>(&out.stdout) {
        Ok(parsed) => (
            parsed.get("ads_detail").cloned().unwrap_or_else(|| json!({})),
            parsed.get("ga4").cloned().unwrap_or_else(|| json!({})),
            parsed.get("clarity").cloned().unwrap_or_else(|| json!({})),
            parsed.get("bing").cloned().unwrap_or_else(|| json!({})),
        ),
        Err(_) => fallback_empty_connectors(),
    }
}

async fn invoke_connectors(
    client_key: &str,
    customer_id: Option<&str>,
    ga4_id: Option<&str>,
    clarity_id: Option<&str>,
    bing_site: Option<&str>,
    live: bool,
) -> ConnectorTuple {
    let mode = if live { "live" } else { "fallback" };
    let cache_key = format!("{client_key}:{mode}");
    if live {
        let map = CONNECTOR_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(guard) = map.lock() {
            if let Some((ts, cached)) = guard.get(&cache_key) {
                if ts.elapsed() <= Duration::from_secs(120) {
                    return cached.clone();
                }
            }
        }
    }
    let result = run_connector_cmd(client_key, customer_id, ga4_id, clarity_id, bing_site, mode).await;
    if live {
        let map = CONNECTOR_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = map.lock() {
            guard.insert(cache_key, (Instant::now(), result.clone()));
        }
    }
    result
}

fn fallback_empty_connectors() -> ConnectorTuple {
    (
        json!({"connected": false, "status_note": "Connector script unavailable", "rsas": [], "keywords": []}),
        json!({"connected": false, "status_note": "GA4 connector unavailable"}),
        json!({"connected": false, "status_note": "Clarity connector unavailable"}),
        json!({"connected": false, "status_note": "Bing Webmaster connector unavailable"}),
    )
}

fn make_item(key: &str, label: &str, cat: &str, val: Option<String>, hint: &str) -> CompletenessItem {
    let present = val.is_some();
    CompletenessItem {
        key: key.to_string(),
        label: label.to_string(),
        category: cat.to_string(),
        present,
        value: val,
        action_hint: if present { "Verified".to_string() } else { hint.to_string() },
    }
}

fn build_completeness(
    client: &RebootClientRow,
    raw: Option<&Value>,
    tasks: &[OnboardingTaskItem],
) -> Vec<CompletenessItem> {
    let zoom_task = tasks
        .iter()
        .find(|t| t.task_key.to_lowercase().contains("zoom") || t.task_key.to_lowercase().contains("kickoff"));
    let zoom_val = zoom_task.and_then(|t| {
        if t.status.eq_ignore_ascii_case("done") || t.status.eq_ignore_ascii_case("completed") {
            Some(format!("{} ({})", t.task_key, t.status))
        } else {
            None
        }
    });

    vec![
        make_item("google_ads_customer_id", "Google Ads Customer ID", "Ads", opt_str(raw, "google_ads_customer_id"), "Link Google Ads CID in Leadsie"),
        make_item("google_ads_conversion_id", "Google Ads Conversion ID", "Tracking", opt_str(raw, "google_ads_conversion_id"), "Configure AW- conversion tag"),
        make_item("ads_access_landed_at", "Google Ads Access Landed", "Access", opt_str(raw, "ads_access_landed_at"), "Accept MCC link"),
        make_item("ads_verification_status", "Advertiser Verification", "Compliance", opt_str(raw, "ads_verification_status"), "Start advertiser verification Day 0"),
        make_item("gbp_access_landed_at", "GBP Manager Access", "SEO/GEO", opt_str(raw, "gbp_access_landed_at"), "Send GBP manager invite"),
        make_item("gbp_verification_status", "GBP Verification", "SEO/GEO", opt_str(raw, "gbp_verification_status"), "Verify GBP ownership"),
        make_item("lsa_verification_status", "LSA Verification", "Ads", opt_str(raw, "lsa_verification_status"), "Start LSA background & license check"),
        make_item("ga4_property_id", "Google Analytics (GA4)", "Analytics", opt_str(raw, "ga4_property_id"), "Connect GA4 property & GTM tag"),
        make_item("clarity_project_id", "Microsoft Clarity", "Analytics", opt_str(raw, "clarity_project_id"), "Install Clarity project snippet"),
        make_item("bing_site_url", "Bing Webmaster Tools", "Analytics", opt_str(raw, "bing_site_url").or_else(|| opt_str(raw, "website_url")), "Verify site URL in Bing Webmaster"),
        make_item("crm_source", "CRM Pipeline Link", "CRM", client.crm_source.clone(), "Connect Arc CRM"),
        make_item("contract_drive_url", "Signed Contract URL", "Onboarding", opt_str(raw, "contract_drive_url"), "Attach DocuSeal PDF"),
        make_item("goal", "Cycle Goal Documented", "Pacing", client.goal_window.clone(), "Set 30-day inspection target"),
        make_item("zoom_kickoff", "Kickoff / Zoom Setup", "Onboarding", zoom_val, "Schedule & confirm kickoff Zoom call"),
    ]
}

fn build_health_audit(client: &RebootClientRow, completeness: &[CompletenessItem]) -> HealthAudit {
    let have_count = completeness.iter().filter(|c| c.present).count();
    let missing_items: Vec<String> = completeness.iter().filter(|c| !c.present).map(|c| c.label.clone()).collect();
    let missing_count = missing_items.len();

    let mut behind_targets = Vec::new();
    let mut on_target = Vec::new();
    if let Some(pace) = client.pace_pct {
        if pace >= 90.0 {
            on_target.push(format!("Inspection pace at {pace:.0}% (target >= 90%)"));
        } else {
            behind_targets.push(format!("Inspection pace at {pace:.0}% (behind 90% target)"));
        }
    } else {
        behind_targets.push("Inspection pace unavailable (missing goal or CRM actuals)".to_string());
    }
    if client.monte_carlo.hit_goal_prob_pct >= 70.0 {
        on_target.push(format!("Monte Carlo P(hit goal) {:.0}%", client.monte_carlo.hit_goal_prob_pct));
    } else {
        behind_targets.push(format!("Monte Carlo P(hit goal) {:.0}% (< 70%)", client.monte_carlo.hit_goal_prob_pct));
    }

    let overall_status = if client.health == "At risk" || missing_count > 6 {
        "At Risk"
    } else if client.health == "On pace" && missing_count <= 2 {
        "Healthy"
    } else {
        "Needs Attention"
    }
    .to_string();

    HealthAudit {
        overall_status,
        have_count,
        missing_count,
        behind_targets,
        on_target,
        missing_items,
    }
}

fn fallback_onboarding_tasks(client_key: &str) -> Vec<OnboardingTaskItem> {
    vec![
        OnboardingTaskItem {
            task_key: "kickoff_zoom_setup".to_string(),
            owner: "Kendall".to_string(),
            status: if client_key == "sns-roofing" { "done" } else { "pending" }.to_string(),
            waiting_on: if client_key == "sns-roofing" { None } else { Some("Roofer calendar confirm".to_string()) },
        },
        OnboardingTaskItem {
            task_key: "leadsie_access_bundle".to_string(),
            owner: "COO".to_string(),
            status: "done".to_string(),
            waiting_on: None,
        },
    ]
}

fn item(id: &str, lane: &str, title: String, detail: String, status: &str) -> ClientActionItem {
    ClientActionItem {
        id: id.to_string(),
        lane: lane.to_string(),
        title,
        detail,
        status: status.to_string(),
    }
}

fn collect_gate_lanes(
    gates: &[SopGateItem],
    needs_me: &mut Vec<ClientActionItem>,
    blocked: &mut Vec<ClientActionItem>,
    auto: &mut Vec<ClientActionItem>,
) {
    for g in gates {
        if g.status == "awaiting_gate" {
            needs_me.push(item(&g.id, "SOP Gate", g.title.clone(), g.hard_stop_reason.clone(), "Needs Kendall"));
        } else if g.status == "blocked" {
            blocked.push(item(&g.id, "SOP Gate", g.title.clone(), g.hard_stop_reason.clone(), "Blocked"));
        } else if g.status == "ready_readonly" || g.status == "approved" {
            auto.push(item(&g.id, "SOP", g.title.clone(), g.hard_stop_reason.clone(), &g.status));
        }
    }
}

fn collect_task_lanes(
    tasks: &[OnboardingTaskItem],
    needs_me: &mut Vec<ClientActionItem>,
    blocked: &mut Vec<ClientActionItem>,
    auto: &mut Vec<ClientActionItem>,
) {
    for t in tasks {
        let is_done = t.status.eq_ignore_ascii_case("done") || t.status.eq_ignore_ascii_case("completed");
        if t.status.eq_ignore_ascii_case("blocked") || t.waiting_on.is_some() {
            blocked.push(item(&t.task_key, "Onboarding", t.task_key.clone(), format!("Waiting on: {}", t.waiting_on.as_deref().unwrap_or("unblock")), "Blocked"));
        } else if !is_done && t.owner.to_lowercase().contains("kendall") {
            needs_me.push(item(&t.task_key, "Task", t.task_key.clone(), format!("Owner: {}", t.owner), &t.status));
        } else {
            auto.push(item(&t.task_key, "Onboarding", t.task_key.clone(), format!("Owner: {} · {}", t.owner, t.status), &t.status));
        }
    }
}

fn build_ops_lanes(
    client: &RebootClientRow,
    tasks: &[OnboardingTaskItem],
    ads_gates: &[SopGateItem],
    seo_gates: &[SopGateItem],
    approvals: &reboot_ops::RebootApprovalsPayload,
    coo: &reboot_ops::RebootCooPayload,
) -> ClientOpsLanes {
    let mut needs_me = Vec::new();
    let mut blocked = Vec::new();
    let mut autonomous_no_me = Vec::new();

    for a in approvals.approvals.iter().filter(|a| a.client_key == client.client_id) {
        if a.ui_state == "Needs Kendall" {
            needs_me.push(item(&a.id, "Approval", a.kind.clone(), a.explanation.clone(), "Needs Kendall"));
        } else if a.ui_state == "Stale" {
            blocked.push(item(&a.id, "Approval", a.kind.clone(), "Approval expired/stale".to_string(), "Stale"));
        }
    }
    collect_gate_lanes(ads_gates, &mut needs_me, &mut blocked, &mut autonomous_no_me);
    collect_gate_lanes(seo_gates, &mut needs_me, &mut blocked, &mut autonomous_no_me);
    collect_task_lanes(tasks, &mut needs_me, &mut blocked, &mut autonomous_no_me);

    for hb in coo.heartbeats.iter().filter(|h| h.is_incident && h.job.contains(&client.client_id)) {
        blocked.push(item(&hb.job, "Heartbeat", hb.job.clone(), format!("Status: {}", hb.last_status), "Incident"));
    }

    let mut coo_doing: Vec<ClientActionItem> = coo
        .agents
        .iter()
        .filter(|a| a.side.eq_ignore_ascii_case("COO"))
        .take(4)
        .map(|a| item(&a.key, "COO Agent", a.name.clone(), format!("{} ({})", a.role, a.mode), &a.mode))
        .collect();
    for r in approvals.agent_runs.iter().filter(|r| r.client_key.as_deref() == Some(&client.client_id)).take(2) {
        coo_doing.push(item(&r.id, "Run", r.agent_key.clone(), r.summary.clone(), &r.status));
    }

    let cro_doing = vec![
        item(
            "cro-crm",
            "CRO Pipeline",
            format!("CRM: {}", client.crm_source.as_deref().unwrap_or("Not connected")),
            format!(
                "Leads: {} · Inspections: {} · Signed: {}",
                client.leads.map(|v| format!("{v:.0}")).unwrap_or_else(|| "—".into()),
                client.inspections.map(|v| format!("{v:.0}")).unwrap_or_else(|| "—".into()),
                client.signed.map(|v| format!("{v:.0}")).unwrap_or_else(|| "—".into()),
            ),
            &client.health,
        ),
        item(
            "cro-mc",
            "CRO Forecast",
            format!("MC P(Hit Goal): {:.0}%", client.monte_carlo.hit_goal_prob_pct),
            format!("Median P50 {:.1} inspections ({})", client.monte_carlo.p50_inspections, client.monte_carlo.risk_band),
            &client.monte_carlo.risk_band,
        ),
    ];

    ClientOpsLanes {
        coo_doing,
        cro_doing,
        needs_me,
        autonomous_no_me,
        blocked,
    }
}

fn query_chat_history(db: &AppDatabase, client_key: &str) -> Vec<ClientChatMessage> {
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare("SELECT id, client_key, role, body_md, created_at FROM reboot_client_chat WHERE client_key = ?1 ORDER BY created_at ASC LIMIT 50")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![client_key], |r| {
                Ok(ClientChatMessage {
                    id: r.get(0)?,
                    client_key: r.get(1)?,
                    role: r.get(2)?,
                    body_md: r.get(3)?,
                    created_at: r.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();
        Ok(rows)
    })
    .unwrap_or_default()
}

async fn fetch_live_client_and_tasks(
    client_key: &str,
    is_live: bool,
) -> (Option<Value>, Vec<OnboardingTaskItem>) {
    let mut raw_client: Option<Value> = None;
    let mut tasks = fallback_onboarding_tasks(client_key);
    if !is_live {
        return (raw_client, tasks);
    }
    let Some(cfg) = load_supabase_config() else {
        return (raw_client, tasks);
    };
    if let Some(rows) = pg_get_rows(&cfg.ops_url, &cfg.ops_key, &format!("clients?client_id=eq.{client_key}&select=*")).await {
        raw_client = rows.into_iter().next();
    }
    if let Some(t_rows) = pg_get_rows(&cfg.ops_url, &cfg.ops_key, &format!("onboarding_tasks?client_key=eq.{client_key}&select=task_key,owner,status,waiting_on")).await {
        if !t_rows.is_empty() {
            tasks = t_rows
                .into_iter()
                .map(|t| OnboardingTaskItem {
                    task_key: opt_str(Some(&t), "task_key").unwrap_or_default(),
                    owner: opt_str(Some(&t), "owner").unwrap_or_else(|| "Reboot".to_string()),
                    status: opt_str(Some(&t), "status").unwrap_or_else(|| "pending".to_string()),
                    waiting_on: opt_str(Some(&t), "waiting_on"),
                })
                .collect();
        }
    }
    (raw_client, tasks)
}

pub async fn get_client_profile(db: &AppDatabase, client_key: &str) -> Result<ClientProfilePayload, (u16, String)> {
    let overview = reboot_ops::get_overview(db).await;
    let client = overview
        .clients
        .into_iter()
        .find(|c| c.client_id == client_key)
        .ok_or_else(|| (404, format!("client {client_key} not found")))?;

    let is_live = overview.mode == "live";
    let (raw_tasks, approvals, coo) = tokio::join!(
        fetch_live_client_and_tasks(client_key, is_live),
        reboot_ops::get_approvals(db),
        reboot_ops::get_coo(),
    );
    let (raw_client, tasks) = raw_tasks;

    let sops = reboot_sop::list_sops(db, &[client_key.to_string()]).map_err(|e| (500, e))?;
    let completeness = build_completeness(&client, raw_client.as_ref(), &tasks);
    let health_audit = build_health_audit(&client, &completeness);
    let ads_gates: Vec<SopGateItem> = sops.gates.iter().filter(|g| g.client_key == client_key && g.sop_kind == "ads").cloned().collect();
    let seo_gates: Vec<SopGateItem> = sops.gates.iter().filter(|g| g.client_key == client_key && g.sop_kind == "seo").cloned().collect();
    let ops_lanes = build_ops_lanes(&client, &tasks, &ads_gates, &seo_gates, &approvals, &coo);

    let cid = opt_str(raw_client.as_ref(), "google_ads_customer_id");
    let ga4_id = opt_str(raw_client.as_ref(), "ga4_property_id");
    let clarity_id = opt_str(raw_client.as_ref(), "clarity_project_id");
    let bing_site = opt_str(raw_client.as_ref(), "bing_site_url").or_else(|| opt_str(raw_client.as_ref(), "website_url"));
    let (ads_detail, ga4, clarity, bing) = invoke_connectors(
        client_key,
        cid.as_deref(),
        ga4_id.as_deref(),
        clarity_id.as_deref(),
        bing_site.as_deref(),
        is_live,
    )
    .await;

    Ok(ClientProfilePayload {
        mode: overview.mode,
        client,
        completeness,
        onboarding_tasks: tasks,
        health_audit,
        ops_lanes,
        ads_checkpoints: sops.checkpoints.iter().filter(|c| c.client_key == client_key && c.sop_kind == "ads").cloned().collect(),
        seo_checkpoints: sops.checkpoints.iter().filter(|c| c.client_key == client_key && c.sop_kind == "seo").cloned().collect(),
        ads_gates,
        seo_gates,
        ads_detail,
        ga4,
        clarity,
        bing,
        chat_history: query_chat_history(db, client_key),
    })
}

fn analytics_note(v: &Value) -> &str {
    v.get("status_note").and_then(Value::as_str).unwrap_or("—")
}

fn format_analytics_reply(profile: &ClientProfilePayload) -> String {
    let name = &profile.client.display_name;
    let status = |v: &Value| if v.get("connected").and_then(Value::as_bool).unwrap_or(false) { "Connected" } else { "Not connected" };
    format!(
        "**{name} — Website Analytics:**\n- GA4: **{}** ({})\n- Microsoft Clarity: **{}** ({})\n- Bing Webmaster: **{}** ({})",
        status(&profile.ga4),
        analytics_note(&profile.ga4),
        status(&profile.clarity),
        analytics_note(&profile.clarity),
        status(&profile.bing),
        analytics_note(&profile.bing),
    )
}

fn generate_grounded_reply(profile: &ClientProfilePayload, query: &str) -> String {
    let q = query.to_lowercase();
    let name = &profile.client.display_name;

    if q.contains("zoom") || q.contains("kickoff") || q.contains("onboarding") {
        let zoom_tasks: Vec<String> = profile
            .onboarding_tasks
            .iter()
            .map(|t| format!("- `{}`: **{}** (owner: {}{})", t.task_key, t.status, t.owner, t.waiting_on.as_deref().map(|w| format!(", waiting on: {w}")).unwrap_or_default()))
            .collect();
        return if zoom_tasks.is_empty() {
            format!("**{name} — Zoom / Onboarding:** No `onboarding_tasks` rows found yet; Kickoff Zoom is marked **Missing**.")
        } else {
            format!("**{name} — Zoom & Onboarding Status:**\n{}", zoom_tasks.join("\n"))
        };
    }

    if q.contains("headline") || q.contains("rsa") || q.contains("ad ") || q.contains("ads") {
        let count = profile.ads_detail.get("rsas").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
        let note = profile.ads_detail.get("status_note").and_then(|v| v.as_str()).unwrap_or("Unavailable");
        return format!("**{name} — Google Ads & Headlines:** {note}. Active RSAs loaded: **{count}**.");
    }

    if q.contains("keyword") || q.contains("search") {
        let kw_count = profile.ads_detail.get("keywords").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
        let note = profile.ads_detail.get("status_note").and_then(|v| v.as_str()).unwrap_or("Unavailable");
        return format!("**{name} — Keyword Report:** {note}. Keywords loaded: **{kw_count}**.");
    }

    if q.contains("ga4") || q.contains("analytics") || q.contains("clarity") || q.contains("bing") {
        return format_analytics_reply(profile);
    }

    if q.contains("need") || q.contains("blocked") || q.contains("coo") || q.contains("cro") {
        let l = &profile.ops_lanes;
        return format!(
            "**{name} — COO / CRO & Action Lanes:**\n- **Needs Me ({})**: {}\n- **Blocked ({})**: {}\n- **Doesn't Need Me ({})** | **COO Doing ({})** | **CRO Doing ({})**",
            l.needs_me.len(),
            l.needs_me.iter().map(|i| i.title.as_str()).collect::<Vec<_>>().join(", "),
            l.blocked.len(),
            l.blocked.iter().map(|i| i.title.as_str()).collect::<Vec<_>>().join(", "),
            l.autonomous_no_me.len(),
            l.coo_doing.len(),
            l.cro_doing.len(),
        );
    }

    let a = &profile.health_audit;
    let missing_str = if a.missing_items.is_empty() { "None".to_string() } else { a.missing_items.join(", ") };
    let behind_str = if a.behind_targets.is_empty() { "None".to_string() } else { a.behind_targets.join("; ") };
    let on_str = if a.on_target.is_empty() { "None".to_string() } else { a.on_target.join("; ") };
    format!(
        "**{name} — Full Health Audit: {}**\n- Have: **{}** items | Missing: **{}** ({})\n- On target: {}\n- Behind / Attention: {}",
        a.overall_status, a.have_count, a.missing_count, missing_str, on_str, behind_str
    )
}

fn join_titles(items: &[ClientActionItem]) -> String {
    if items.is_empty() {
        return "None".to_string();
    }
    items
        .iter()
        .map(|i| i.title.as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

fn summarize_gates(gates: &[SopGateItem]) -> String {
    if gates.is_empty() {
        return "None".to_string();
    }
    gates
        .iter()
        .map(|g| format!("{} [{}]", g.title, g.status))
        .collect::<Vec<_>>()
        .join("; ")
}

fn build_ops_chat_context(profile: &ClientProfilePayload) -> String {
    let a = &profile.health_audit;
    let tasks: String = profile
        .onboarding_tasks
        .iter()
        .map(|t| format!("{}:{}", t.task_key, t.status))
        .collect::<Vec<_>>()
        .join(", ");
    let history: String = profile
        .chat_history
        .iter()
        .rev()
        .take(6)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(|m| format!("{}: {}", m.role, m.body_md))
        .collect::<Vec<_>>()
        .join("\n");
    let ga4_ok = profile.ga4.get("connected").and_then(Value::as_bool).unwrap_or(false);
    let clr_ok = profile.clarity.get("connected").and_then(Value::as_bool).unwrap_or(false);
    let bing_ok = profile.bing.get("connected").and_then(Value::as_bool).unwrap_or(false);
    let ads_note = profile.ads_detail.get("status_note").and_then(Value::as_str).unwrap_or("Unavailable");

    format!(
        "Client: {} ({})\nHealth: {} (Have {}, Missing {}: {})\nOn target: {}\nBehind: {}\nOnboarding: {}\nAds SOP gates: {}\nSEO SOP gates: {}\nNeeds Me: {}\nBlocked: {}\nCOO Doing: {}\nCRO Doing: {}\nGA4 connected: {} | Clarity connected: {} | Bing connected: {} | Ads note: {}\nRecent chat:\n{}",
        profile.client.display_name,
        profile.client.client_id,
        a.overall_status,
        a.have_count,
        a.missing_count,
        a.missing_items.join(", "),
        a.on_target.join("; "),
        a.behind_targets.join("; "),
        tasks,
        summarize_gates(&profile.ads_gates),
        summarize_gates(&profile.seo_gates),
        join_titles(&profile.ops_lanes.needs_me),
        join_titles(&profile.ops_lanes.blocked),
        join_titles(&profile.ops_lanes.coo_doing),
        join_titles(&profile.ops_lanes.cro_doing),
        ga4_ok,
        clr_ok,
        bing_ok,
        ads_note,
        history
    )
}

fn parse_gemini_text(body: &Value) -> Option<String> {
    let parts = body
        .get("candidates")
        .and_then(Value::as_array)?
        .first()?
        .get("content")?
        .get("parts")?
        .as_array()?;
    let text = parts
        .iter()
        .filter_map(|p| p.get("text").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn classify_gemini_http_error(status: u16) -> &'static str {
    match status {
        402 => "ERR_BILLING_DEPLETED",
        429 => "ERR_RATE_LIMITED",
        401 | 403 => "ERR_AUTH_UNAUTHORIZED",
        408 | 504 => "ERR_NETWORK_TIMEOUT",
        _ => "ERR_UNKNOWN",
    }
}

async fn call_gemini_ops_chat(
    profile: &ClientProfilePayload,
    user_msg: &str,
) -> Result<String, &'static str> {
    if std::env::var("COMMANDDESK_REBOOT_FORCE_FALLBACK").ok().as_deref() == Some("1") {
        return Err("ERR_CONFIG_MISSING");
    }
    let api_key = std::env::var("GEMINI_API_KEY")
        .map_err(|_| "ERR_CONFIG_MISSING")?
        .trim()
        .to_string();
    if api_key.is_empty() {
        return Err("ERR_CONFIG_MISSING");
    }
    let model = std::env::var("COMMANDDESK_GEMINI_MODEL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "gemini-2.5-flash".to_string());
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    );
    let system_prompt = format!(
        "You are Reboot Media's CommandDesk Ops Assistant. Answer concisely using ONLY the grounded client context below. If a metric or item is missing, state that clearly without inventing numbers.\n\n{}",
        build_ops_chat_context(profile)
    );
    let payload = json!({
        "systemInstruction": { "parts": [{ "text": system_prompt }] },
        "contents": [{ "role": "user", "parts": [{ "text": user_msg }] }],
        "generationConfig": { "temperature": 0.2, "maxOutputTokens": 700 }
    });
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "ERR_NETWORK_TIMEOUT")?;
    let res = client.post(url).json(&payload).send().await.map_err(|_| {
        eprintln!("[ops_chat] client={} code=ERR_NETWORK_TIMEOUT", profile.client.client_id);
        "ERR_NETWORK_TIMEOUT"
    })?;
    let status = res.status();
    if !status.is_success() {
        let code = classify_gemini_http_error(status.as_u16());
        eprintln!(
            "[ops_chat] client={} code={} http={}",
            profile.client.client_id,
            code,
            status.as_u16()
        );
        return Err(code);
    }
    let body: Value = res.json().await.map_err(|_| {
        eprintln!("[ops_chat] client={} code=ERR_UNKNOWN parse_error", profile.client.client_id);
        "ERR_UNKNOWN"
    })?;
    parse_gemini_text(&body).ok_or_else(|| {
        eprintln!("[ops_chat] client={} code=ERR_UNKNOWN empty_text", profile.client.client_id);
        "ERR_UNKNOWN"
    })
}

pub async fn send_client_chat(
    db: &AppDatabase,
    client_key: &str,
    input: SendChatInput,
) -> Result<Vec<ClientChatMessage>, (u16, String)> {
    let trimmed = input.message.trim();
    if trimmed.is_empty() {
        return Err((400, "message cannot be empty".to_string()));
    }
    let profile = get_client_profile(db, client_key).await?;
    let reply = match call_gemini_ops_chat(&profile, trimmed).await {
        Ok(ai_reply) => ai_reply,
        Err("ERR_CONFIG_MISSING") => generate_grounded_reply(&profile, trimmed),
        Err(code) => format!(
            "{}\n\n_Fallback ({code}) — see journalctl -u commanddesk_",
            generate_grounded_reply(&profile, trimmed)
        ),
    };
    let ts = now_iso();

    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO reboot_client_chat (id, client_key, role, body_md, created_at) VALUES (?1, ?2, 'user', ?3, ?4)",
            params![uuid::Uuid::new_v4().to_string(), client_key, trimmed, ts],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO reboot_client_chat (id, client_key, role, body_md, created_at) VALUES (?1, ?2, 'assistant', ?3, ?4)",
            params![uuid::Uuid::new_v4().to_string(), client_key, reply, now_iso()],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
    .map_err(|e| (500, e))?;

    Ok(query_chat_history(db, client_key))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GbpQueueItem {
    pub id: String,
    pub client_id: String,
    pub external_job_id: Option<String>,
    pub job_type: Option<String>,
    pub what_we_found: Option<String>,
    pub photo_urls: Vec<String>,
    pub gbp_post_status: Option<String>,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct EnqueueGbpPostInput {
    pub post_copy: String,
    pub cta_type: String,
    pub photo_base64: Option<String>,
    pub photo_filename: Option<String>,
    pub photo_content_type: Option<String>,
    pub photo_url: Option<String>,
}

fn sanitize_storage_filename(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let trimmed = cleaned.trim_matches('.');
    if trimmed.is_empty() { "photo.jpg".to_string() } else { trimmed.to_string() }
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let raw = input.split(',').next_back().unwrap_or(input).trim();
    let mut out = Vec::with_capacity(raw.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in raw.bytes() {
        if b == b'=' || b.is_ascii_whitespace() {
            continue;
        }
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return Err("Invalid base64 character".to_string()),
        };
        buf = (buf << 6) | u32::from(val);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

async fn upload_gbp_photo_to_storage(
    client: &reqwest::Client,
    supa_url: &str,
    supa_key: &str,
    client_key: &str,
    filename: &str,
    content_type: &str,
    bytes: Vec<u8>,
) -> Result<String, (u16, String)> {
    let safe_name = sanitize_storage_filename(filename);
    let object_path = format!("gbp/{}/{}-{}", client_key, uuid::Uuid::new_v4(), safe_name);
    let upload_url = format!("{}/storage/v1/object/demo-assets/{}", supa_url.trim_end_matches('/'), object_path);
    let resp = client
        .post(&upload_url)
        .header("apikey", supa_key)
        .header("Authorization", format!("Bearer {supa_key}"))
        .header("Content-Type", content_type)
        .header("x-upsert", "true")
        .body(bytes)
        .send()
        .await
        .map_err(|e| (502, format!("Storage upload failed: {e}")))?;
    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err((502, format!("Storage upload error: {txt}")));
    }
    Ok(format!("{}/storage/v1/object/public/demo-assets/{}", supa_url.trim_end_matches('/'), object_path))
}

/// Fetches queued and published GBP posts from `seo_jobs` for a client.
pub async fn get_gbp_queue(client_key: &str) -> Result<Vec<GbpQueueItem>, (u16, String)> {
    let cfg = load_supabase_config().ok_or((500, "Supabase config missing".to_string()))?;
    let (supa_url, supa_key) = (cfg.ops_url, cfg.ops_key);
    let client = reqwest::Client::new();
    let url = format!(
        "{}/rest/v1/seo_jobs?client_id=eq.{}&select=id,client_id,external_job_id,job_type,what_we_found,photo_urls,gbp_post_status,created_at&order=created_at.desc&limit=50",
        supa_url.trim_end_matches('/'),
        client_key
    );
    let resp = client
        .get(&url)
        .header("apikey", &supa_key)
        .header("Authorization", format!("Bearer {supa_key}"))
        .send()
        .await
        .map_err(|e| (502, format!("GBP queue fetch failed: {e}")))?;
    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err((502, format!("GBP queue error: {txt}")));
    }
    resp.json::<Vec<GbpQueueItem>>().await.map_err(|e| (502, format!("GBP queue parse error: {e}")))
}

/// Uploads an optional photo to Supabase Storage and queues a GBP post in `seo_jobs` + `change_log`.
pub async fn enqueue_gbp_post(client_key: &str, input: EnqueueGbpPostInput) -> Result<GbpQueueItem, (u16, String)> {
    let copy = input.post_copy.trim();
    if copy.is_empty() {
        return Err((400, "Post copy cannot be empty".to_string()));
    }
    let cfg = load_supabase_config().ok_or((500, "Supabase config missing".to_string()))?;
    let (supa_url, supa_key) = (cfg.ops_url, cfg.ops_key);
    let client = reqwest::Client::new();
    let mut photo_urls: Vec<String> = Vec::new();
    if let Some(b64) = input.photo_base64.as_deref().filter(|s| !s.trim().is_empty()) {
        let bytes = decode_base64(b64).map_err(|e| (400, e))?;
        let fname = input.photo_filename.as_deref().unwrap_or("photo.jpg");
        let ctype = input.photo_content_type.as_deref().unwrap_or("image/jpeg");
        let pub_url = upload_gbp_photo_to_storage(&client, &supa_url, &supa_key, client_key, fname, ctype, bytes).await?;
        photo_urls.push(pub_url);
    } else if let Some(u) = input.photo_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        photo_urls.push(u.to_string());
    }

    let cta = if input.cta_type.trim().is_empty() { "BOOK" } else { input.cta_type.trim() };
    let job_key = format!("manual-{}", uuid::Uuid::new_v4());
    let payload = json!({
        "client_id": client_key,
        "external_job_id": job_key,
        "town": "Local",
        "job_type": cta,
        "what_we_found": copy,
        "photo_urls": photo_urls,
        "completed_at": now_iso(),
        "gbp_post_status": "queued"
    });
    let insert_url = format!("{}/rest/v1/seo_jobs", supa_url.trim_end_matches('/'));
    let resp = client
        .post(&insert_url)
        .header("apikey", &supa_key)
        .header("Authorization", format!("Bearer {supa_key}"))
        .header("Prefer", "return=representation")
        .json(&payload)
        .send()
        .await
        .map_err(|e| (502, format!("GBP queue insert failed: {e}")))?;
    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err((502, format!("GBP queue insert error: {txt}")));
    }
    let rows = resp.json::<Vec<GbpQueueItem>>().await.map_err(|e| (502, format!("GBP queue parse error: {e}")))?;
    let item = rows.into_iter().next().ok_or((502, "No row returned from seo_jobs".to_string()))?;

    let log_url = format!("{}/rest/v1/change_log", supa_url.trim_end_matches('/'));
    let _ = client
        .post(&log_url)
        .header("apikey", &supa_key)
        .header("Authorization", format!("Bearer {supa_key}"))
        .json(&json!({
            "client_key": client_key,
            "module": "seo",
            "event": "gbp_post_queued",
            "detail": { "seo_job_id": item.id, "cta_type": cta, "has_photo": !item.photo_urls.is_empty() }
        }))
        .send()
        .await;

    Ok(item)
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateClientConfigInput {
    pub field: String,
    pub value: String,
}

const ALLOWED_CONFIG_FIELDS: [&str; 6] = [
    "google_ads_customer_id",
    "google_ads_conversion_id",
    "ga4_property_id",
    "clarity_project_id",
    "bing_site_url",
    "launch_date",
];

pub async fn update_client_config(
    client_key: &str,
    field: &str,
    value: &str,
) -> Result<Value, (u16, String)> {
    if !ALLOWED_CONFIG_FIELDS.contains(&field) {
        return Err((400, format!("Unsupported config field: {field}")));
    }
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err((400, "Config value cannot be empty".to_string()));
    }
    let Some(cfg) = load_supabase_config() else {
        return Ok(json!({ "ok": true, "mode": "local_fallback", "field": field, "value": trimmed }));
    };

    let patch_body = if field == "launch_date" {
        let rows = pg_get_rows(
            &cfg.ops_url,
            &cfg.ops_key,
            &format!("clients?client_id=eq.{client_key}&select=goal"),
        )
        .await
        .unwrap_or_default();
        let mut goal = rows
            .first()
            .and_then(|r| r.get("goal"))
            .cloned()
            .filter(|v| v.is_object())
            .unwrap_or_else(|| json!({}));
        if let Some(obj) = goal.as_object_mut() {
            obj.insert("start_date".to_string(), json!(trimmed));
        }
        json!({ "goal": goal })
    } else {
        json!({ field: trimmed })
    };

    reboot_ops::pg_patch_ops(
        &cfg.ops_url,
        &cfg.ops_key,
        &format!("clients?client_id=eq.{client_key}"),
        &patch_body,
    )
    .await
    .map_err(|e| (502, e))?;

    reboot_ops::invalidate_reboot_cache();
    if let Some(map) = CONNECTOR_CACHE.get() {
        if let Ok(mut guard) = map.lock() {
            guard.retain(|k, _| !k.starts_with(&format!("{client_key}:")));
        }
    }

    Ok(json!({ "ok": true, "mode": "live", "field": field, "value": trimmed }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn client_profile_have_missing_and_chat_audit() {
        std::env::set_var("COMMANDDESK_REBOOT_FORCE_FALLBACK", "1");
        let dir = std::env::temp_dir().join(format!("cd_prof_{}", uuid::Uuid::new_v4()));
        let db = AppDatabase::open_at(&dir.join("test.db")).unwrap();

        let profile = get_client_profile(&db, "sns-roofing").await.unwrap();
        assert!(!profile.completeness.is_empty());
        assert_eq!(profile.ads_checkpoints.len(), 5);
        assert!(!profile.ops_lanes.coo_doing.is_empty());
        assert!(!profile.ops_lanes.cro_doing.is_empty());
        assert!(!profile.ops_lanes.needs_me.is_empty());

        let msgs = send_client_chat(
            &db,
            "sns-roofing",
            SendChatInput { message: "Did you set up the Zoom?".into() },
        )
        .await
        .unwrap();
        assert_eq!(msgs.len(), 2);
        assert!(msgs[1].body_md.contains("kickoff_zoom_setup"));

        let audit_msgs = send_client_chat(
            &db,
            "sns-roofing",
            SendChatInput { message: "Audit it — what are we missing?".into() },
        )
        .await
        .unwrap();
        assert_eq!(audit_msgs.len(), 4);
        assert!(audit_msgs[3].body_md.contains("Full Health Audit"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_gemini_chat_response() {
        let valid = json!({
            "candidates": [{
                "content": { "parts": [{ "text": "S&S is on track." }, { "text": "Next: verify 7d check-in." }] }
            }]
        });
        assert_eq!(
            parse_gemini_text(&valid).as_deref(),
            Some("S&S is on track.\nNext: verify 7d check-in.")
        );
        let empty = json!({ "candidates": [{ "content": { "parts": [{ "text": "   " }] } }] });
        assert_eq!(parse_gemini_text(&empty), None);
    }

    #[test]
    fn classifies_gemini_http_errors() {
        assert_eq!(classify_gemini_http_error(402), "ERR_BILLING_DEPLETED");
        assert_eq!(classify_gemini_http_error(429), "ERR_RATE_LIMITED");
        assert_eq!(classify_gemini_http_error(401), "ERR_AUTH_UNAUTHORIZED");
        assert_eq!(classify_gemini_http_error(504), "ERR_NETWORK_TIMEOUT");
        assert_eq!(classify_gemini_http_error(500), "ERR_UNKNOWN");
    }

    #[test]
    fn sanitizes_filename_and_decodes_base64() {
        assert_eq!(sanitize_storage_filename("../my photo (1).png"), "_my_photo__1_.png");
        assert_eq!(sanitize_storage_filename("..."), "photo.jpg");
        let decoded = decode_base64("data:image/png;base64,SGVsbG8=").unwrap();
        assert_eq!(decoded, b"Hello");
        assert!(decode_base64("not*valid!").is_err());
    }
}
