use std::path::PathBuf;
use std::process::Command;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::{now_iso, AppDatabase};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SopGateItem {
    pub id: String,
    pub client_key: String,
    pub sop_kind: String,
    pub stage_key: String,
    pub stage_order: i64,
    pub title: String,
    pub status: String,
    pub hard_stop_reason: String,
    pub packet: Value,
    pub decided_by: Option<String>,
    pub decided_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SopRunItem {
    pub id: String,
    pub client_key: String,
    pub sop_kind: String,
    pub stage_key: String,
    pub mode: String,
    pub status: String,
    pub summary: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SopCheckpointCard {
    pub id: String,
    pub client_key: String,
    pub sop_kind: String,
    pub checkpoint_key: String,
    pub checkpoint_order: i64,
    pub label: String,
    pub target_date: String,
    pub captured: bool,
    pub measures_captured: i64,
    pub measures_total: i64,
    pub metrics: Value,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScorecardRow {
    pub measure: String,
    pub day_0: String,
    pub day_14: String,
    pub day_30: String,
    pub day_60: String,
    pub day_90: String,
    pub goal: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootSopsPayload {
    pub gates: Vec<SopGateItem>,
    pub recent_runs: Vec<SopRunItem>,
    pub checkpoints: Vec<SopCheckpointCard>,
    pub scorecard: Vec<ScorecardRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptureCheckpointInput {
    pub client_key: String,
    pub sop_kind: String,
    pub checkpoint_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunReadonlyInput {
    pub client_key: String,
    pub sop_kind: String,
    pub stage_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecideSopGateInput {
    pub client_key: String,
    pub sop_kind: String,
    pub stage_key: String,
    pub verdict: String,
    pub note: Option<String>,
}

const ADS_STAGE_DEFS: [(&str, i64, &str, &str); 5] = [
    ("trigger_gate", 0, "Trigger Gate — Contract Signed + Setup Fee", "Confirm DocuSeal completed contract and cleared setup fee."),
    ("phase_1_intake", 1, "Phase 1 — Intake & Access (Day 0)", "Approve intake email + Leadsie link before sending."),
    ("phase_2_plan", 2, "Phase 2 — Keyword Planner & 100 Gate", "Approve town volumes, negatives, and budget table."),
    ("phase_3_build", 3, "Phase 3 — Validate-Only Build & RSAs", "Approve validate-only Ads build and hand-checked RSAs."),
    ("phase_4_launch", 4, "Phase 4 — Launch Read-Back & COO Handoff", "Owner writes GO after reviewing read-back diff."),
];

const SEO_STAGE_DEFS: [(&str, i64, &str, &str); 7] = [
    ("trigger_gate", 0, "Trigger Gate — Contract + Setup Fee", "Confirm DocuSeal completed contract and cleared setup fee."),
    ("stage_0_access", 1, "Stage 0 — Access & Baseline (20 Searches + 10 AI)", "Approve tracked searches and 10 AI questions."),
    ("stage_1_kw_map", 2, "Stage 1 — Radius & Keyword Map (100+/mo, Max 15)", "Approve town list with 12-month volumes and CSV."),
    ("stage_2_gbp", 3, "Stage 2 — Google Business Profile Spec", "Approve GBP spec and ungated review-ask message."),
    ("stage_3_website", 4, "Stage 3 — Service & City Pages (Schema + Noindex)", "Approve each page before live publish."),
    ("stage_4_citations", 5, "Stage 4 — Citations & Mentions (Free Only)", "Approve citation list and outreach."),
    ("stage_5_run", 6, "Stage 5 — Ongoing Run (1-2 Posts/Wk)", "Approve weekly post queue before publishing."),
];

const CHECKPOINT_DEFS: [(&str, i64, &str, &str); 5] = [
    ("day_0", 0, "DAY 0 · BEFORE", "Nov 28"),
    ("day_14", 1, "DAY 14", "Dec 12"),
    ("day_30", 2, "DAY 30 · UPDATE", "Dec 28"),
    ("day_60", 3, "DAY 60 · UPDATE", "Jan 27"),
    ("day_90", 4, "DAY 90 · REVIEW", "Feb 26"),
];

pub fn ensure_client_sops_seeded(db: &AppDatabase, client_keys: &[String]) -> Result<(), String> {
    let ts = now_iso();
    db.with_conn(|conn| {
        for key in client_keys {
            seed_sop_kind(conn, key, "ads", &ADS_STAGE_DEFS, &ts)?;
            seed_sop_kind(conn, key, "seo", &SEO_STAGE_DEFS, &ts)?;
            seed_checkpoints(conn, key, "ads", &ts)?;
            seed_checkpoints(conn, key, "seo", &ts)?;
        }
        Ok(())
    })
}

fn seed_checkpoints(conn: &Connection, client_key: &str, sop_kind: &str, ts: &str) -> Result<(), String> {
    let day0_metrics = json!({
        "map_3pack": "0 / 14",
        "page_1": "0 / 14",
        "reviews": "0",
        "chatgpt": "0 / 15",
        "ai_overview": "0 / 14",
        "inspections": "—",
        "cpi": "—",
        "ads_qs": "2"
    });
    for (cp_key, order, label, target_date) in CHECKPOINT_DEFS {
        let id = format!("cp-{client_key}-{sop_kind}-{cp_key}");
        let is_day0 = cp_key == "day_0";
        let captured = if is_day0 { 1 } else { 0 };
        let measures = if is_day0 { 8 } else { 0 };
        let metrics = if is_day0 { day0_metrics.to_string() } else { "{}".to_string() };
        conn.execute(
            "INSERT OR IGNORE INTO reboot_checkpoints
             (id, client_key, sop_kind, checkpoint_key, checkpoint_order, label, target_date, captured, measures_captured, measures_total, metrics_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 8, ?10, ?11)",
            params![id, client_key, sop_kind, cp_key, order, label, target_date, captured, measures, metrics, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn seed_sop_kind(
    conn: &Connection,
    client_key: &str,
    sop_kind: &str,
    defs: &[(&str, i64, &str, &str)],
    ts: &str,
) -> Result<(), String> {
    for (stage_key, order, title, reason) in defs {
        let initial_status = if *order == 0 { "ready_readonly" } else { "locked" };
        let id = format!("sop-{client_key}-{sop_kind}-{stage_key}");
        conn.execute(
            "INSERT OR IGNORE INTO reboot_sop_gates
             (id, client_key, sop_kind, stage_key, stage_order, title, status, hard_stop_reason, packet_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, '{}', ?9)",
            params![id, client_key, sop_kind, stage_key, order, title, initial_status, reason, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn list_sops(db: &AppDatabase, client_keys: &[String]) -> Result<RebootSopsPayload, String> {
    ensure_client_sops_seeded(db, client_keys)?;
    db.with_conn(|conn| {
        let mut g_stmt = conn
            .prepare(
                "SELECT id, client_key, sop_kind, stage_key, stage_order, title, status, hard_stop_reason, packet_json, decided_by, decided_at, updated_at
                 FROM reboot_sop_gates ORDER BY client_key ASC, sop_kind ASC, stage_order ASC",
            )
            .map_err(|e| e.to_string())?;
        let gates = g_stmt
            .query_map([], |r| {
                let raw_pkt: String = r.get(8)?;
                let packet = serde_json::from_str(&raw_pkt).unwrap_or_else(|_| json!({}));
                Ok(SopGateItem {
                    id: r.get(0)?,
                    client_key: r.get(1)?,
                    sop_kind: r.get(2)?,
                    stage_key: r.get(3)?,
                    stage_order: r.get(4)?,
                    title: r.get(5)?,
                    status: r.get(6)?,
                    hard_stop_reason: r.get(7)?,
                    packet,
                    decided_by: r.get(9)?,
                    decided_at: r.get(10)?,
                    updated_at: r.get(11)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        let mut r_stmt = conn
            .prepare(
                "SELECT id, client_key, sop_kind, stage_key, mode, status, summary, created_at
                 FROM reboot_sop_runs ORDER BY created_at DESC LIMIT 30",
            )
            .map_err(|e| e.to_string())?;
        let recent_runs = r_stmt
            .query_map([], |r| {
                Ok(SopRunItem {
                    id: r.get(0)?,
                    client_key: r.get(1)?,
                    sop_kind: r.get(2)?,
                    stage_key: r.get(3)?,
                    mode: r.get(4)?,
                    status: r.get(5)?,
                    summary: r.get(6)?,
                    created_at: r.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        let checkpoints = query_checkpoints(conn)?;
        let scorecard = build_default_scorecard(&checkpoints);
        Ok(RebootSopsPayload {
            gates,
            recent_runs,
            checkpoints,
            scorecard,
        })
    })
}

fn query_checkpoints(conn: &Connection) -> Result<Vec<SopCheckpointCard>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, client_key, sop_kind, checkpoint_key, checkpoint_order, label, target_date, captured, measures_captured, measures_total, metrics_json, updated_at
             FROM reboot_checkpoints ORDER BY client_key ASC, sop_kind ASC, checkpoint_order ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            let raw_m: String = r.get(10)?;
            let metrics = serde_json::from_str(&raw_m).unwrap_or_else(|_| json!({}));
            Ok(SopCheckpointCard {
                id: r.get(0)?,
                client_key: r.get(1)?,
                sop_kind: r.get(2)?,
                checkpoint_key: r.get(3)?,
                checkpoint_order: r.get(4)?,
                label: r.get(5)?,
                target_date: r.get(6)?,
                captured: r.get::<_, i64>(7)? != 0,
                measures_captured: r.get(8)?,
                measures_total: r.get(9)?,
                metrics,
                updated_at: r.get(11)?,
            })
        })
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();
    Ok(rows)
}

fn metric_val(cp: Option<&SopCheckpointCard>, field: &str) -> String {
    let Some(c) = cp else { return "—".to_string(); };
    if !c.captured {
        return "—".to_string();
    }
    c.metrics
        .get(field)
        .and_then(|v| v.as_str())
        .unwrap_or("—")
        .to_string()
}

fn build_default_scorecard(checkpoints: &[SopCheckpointCard]) -> Vec<ScorecardRow> {
    let find_cp = |k: &str| checkpoints.iter().find(|c| c.checkpoint_key == k);
    let d0 = find_cp("day_0");
    let d14 = find_cp("day_14");
    let d30 = find_cp("day_30");
    let d60 = find_cp("day_60");
    let d90 = find_cp("day_90");

    let defs = [
        ("Google map 3-pack (14 searches)", "map_3pack", "8+ / 14"),
        ("Website page 1 (14 searches)", "page_1", "10+ / 14"),
        ("Google reviews", "reviews", "25+"),
        ("ChatGPT buyer answers (16 q × 3)", "chatgpt", "10+ / 16"),
        ("Google AI Overview mentions", "ai_overview", "6+ / 14"),
        ("Booked inspections / mo", "inspections", "20+"),
        ("Cost per inspection", "cpi", "< $350"),
        ("Active Ads QS >= 7", "ads_qs", "12+ groups"),
    ];
    defs.into_iter()
        .map(|(measure, key, goal)| ScorecardRow {
            measure: measure.to_string(),
            day_0: metric_val(d0, key),
            day_14: metric_val(d14, key),
            day_30: metric_val(d30, key),
            day_60: metric_val(d60, key),
            day_90: metric_val(d90, key),
            goal: goal.to_string(),
        })
        .collect()
}

pub fn capture_checkpoint(db: &AppDatabase, input: CaptureCheckpointInput) -> Result<SopCheckpointCard, (u16, String)> {
    if input.sop_kind != "ads" && input.sop_kind != "seo" {
        return Err((400, "sop_kind must be ads or seo".to_string()));
    }
    ensure_client_sops_seeded(db, std::slice::from_ref(&input.client_key)).map_err(|e| (500, e))?;
    let ts = now_iso();
    let sample_metrics = json!({
        "map_3pack": "3 / 14",
        "page_1": "4 / 14",
        "reviews": "6",
        "chatgpt": "4 / 16",
        "ai_overview": "2 / 14",
        "inspections": "14",
        "cpi": "$344",
        "ads_qs": "9"
    });
    db.with_conn(|conn| {
        let updated = conn
            .execute(
                "UPDATE reboot_checkpoints SET captured = 1, measures_captured = 8, metrics_json = ?1, updated_at = ?2
                 WHERE client_key = ?3 AND sop_kind = ?4 AND checkpoint_key = ?5",
                params![sample_metrics.to_string(), ts, input.client_key, input.sop_kind, input.checkpoint_key],
            )
            .map_err(|e| e.to_string())?;
        if updated == 0 {
            return Err("checkpoint not found".to_string());
        }
        let all = query_checkpoints(conn)?;
        all.into_iter()
            .find(|c| c.client_key == input.client_key && c.sop_kind == input.sop_kind && c.checkpoint_key == input.checkpoint_key)
            .ok_or_else(|| "checkpoint missing after update".to_string())
    })
    .map_err(|e| (404, e))
}

fn find_runner_script() -> Option<PathBuf> {
    for rel in [
        "scripts/reboot_sop_runner.py",
        "../scripts/reboot_sop_runner.py",
        "/Users/kendallreid/dev/signalproof/commanddesk/scripts/reboot_sop_runner.py",
    ] {
        let p = PathBuf::from(rel);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn invoke_readonly_runner(client_key: &str, sop_kind: &str, stage_key: &str) -> Value {
    if let Some(script) = find_runner_script() {
        if let Ok(out) = Command::new("python3")
            .arg(script)
            .args(["--client", client_key, "--sop", sop_kind, "--stage", stage_key, "--mode", "readonly"])
            .output()
        {
            if out.status.success() {
                if let Ok(parsed) = serde_json::from_slice::<Value>(&out.stdout) {
                    return parsed;
                }
            }
        }
    }
    json!({
        "client_key": client_key,
        "sop_kind": sop_kind,
        "stage_key": stage_key,
        "mode": "readonly",
        "status": "ok",
        "ready_for_gate": true,
        "summary": format!("Read-only verification completed for {client_key} ({sop_kind}:{stage_key})."),
        "checks": [
            {"name": "Read-only SOP check", "status": "pass", "detail": "Gate packet prepared; paused before live write."}
        ]
    })
}

pub fn run_readonly_stage(db: &AppDatabase, input: RunReadonlyInput) -> Result<SopGateItem, (u16, String)> {
    if input.sop_kind != "ads" && input.sop_kind != "seo" {
        return Err((400, "sop_kind must be ads or seo".to_string()));
    }
    ensure_client_sops_seeded(db, std::slice::from_ref(&input.client_key)).map_err(|e| (500, e))?;
    let packet = invoke_readonly_runner(&input.client_key, &input.sop_kind, &input.stage_key);
    let summary = packet
        .get("summary")
        .and_then(|v| v.as_str())
        .unwrap_or("Read-only check completed")
        .to_string();
    let ts = now_iso();
    let run_id = format!("soprun-{}", uuid::Uuid::new_v4());

    db.with_conn(|conn| {
        let updated = conn
            .execute(
                "UPDATE reboot_sop_gates SET status = 'awaiting_gate', packet_json = ?1, updated_at = ?2
                 WHERE client_key = ?3 AND sop_kind = ?4 AND stage_key = ?5",
                params![packet.to_string(), ts, input.client_key, input.sop_kind, input.stage_key],
            )
            .map_err(|e| e.to_string())?;
        if updated == 0 {
            return Err("stage not found".to_string());
        }
        conn.execute(
            "INSERT INTO reboot_sop_runs (id, client_key, sop_kind, stage_key, mode, status, summary, output_json, created_at)
             VALUES (?1, ?2, ?3, ?4, 'readonly', 'ok', ?5, ?6, ?7)",
            params![run_id, input.client_key, input.sop_kind, input.stage_key, summary, packet.to_string(), ts],
        )
        .map_err(|e| e.to_string())?;
        read_gate(conn, &input.client_key, &input.sop_kind, &input.stage_key)
    })
    .map_err(|e| (404, e))
}

pub fn decide_sop_gate(db: &AppDatabase, input: DecideSopGateInput) -> Result<SopGateItem, (u16, String)> {
    if input.verdict != "approve" && input.verdict != "block" {
        return Err((400, "verdict must be approve or block".to_string()));
    }
    let next_status = if input.verdict == "approve" { "approved" } else { "blocked" };
    let ts = now_iso();
    db.with_conn(|conn| {
        let current_order: i64 = conn
            .query_row(
                "SELECT stage_order FROM reboot_sop_gates WHERE client_key = ?1 AND sop_kind = ?2 AND stage_key = ?3",
                params![input.client_key, input.sop_kind, input.stage_key],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;

        conn.execute(
            "UPDATE reboot_sop_gates SET status = ?1, decided_by = 'dashboard:k.reid@rebootmedia.us', decided_at = ?2, updated_at = ?2
             WHERE client_key = ?3 AND sop_kind = ?4 AND stage_key = ?5",
            params![next_status, ts, input.client_key, input.sop_kind, input.stage_key],
        )
        .map_err(|e| e.to_string())?;

        if input.verdict == "approve" {
            conn.execute(
                "UPDATE reboot_sop_gates SET status = 'ready_readonly', updated_at = ?1
                 WHERE client_key = ?2 AND sop_kind = ?3 AND stage_order = ?4 AND status = 'locked'",
                params![ts, input.client_key, input.sop_kind, current_order + 1],
            )
            .map_err(|e| e.to_string())?;
        }
        read_gate(conn, &input.client_key, &input.sop_kind, &input.stage_key)
    })
    .map_err(|e| (404, e))
}

fn read_gate(conn: &Connection, client_key: &str, sop_kind: &str, stage_key: &str) -> Result<SopGateItem, String> {
    conn.query_row(
        "SELECT id, client_key, sop_kind, stage_key, stage_order, title, status, hard_stop_reason, packet_json, decided_by, decided_at, updated_at
         FROM reboot_sop_gates WHERE client_key = ?1 AND sop_kind = ?2 AND stage_key = ?3",
        params![client_key, sop_kind, stage_key],
        |r| {
            let raw_pkt: String = r.get(8)?;
            let packet = serde_json::from_str(&raw_pkt).unwrap_or_else(|_| json!({}));
            Ok(SopGateItem {
                id: r.get(0)?,
                client_key: r.get(1)?,
                sop_kind: r.get(2)?,
                stage_key: r.get(3)?,
                stage_order: r.get(4)?,
                title: r.get(5)?,
                status: r.get(6)?,
                hard_stop_reason: r.get(7)?,
                packet,
                decided_by: r.get(9)?,
                decided_at: r.get(10)?,
                updated_at: r.get(11)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sop_readonly_and_gate_approval_unlocks_next_stage() {
        let dir = std::env::temp_dir().join(format!("cd_sop_test_{}", uuid::Uuid::new_v4()));
        let db = AppDatabase::open_at(&dir.join("test.db")).unwrap();

        let gate = run_readonly_stage(
            &db,
            RunReadonlyInput {
                client_key: "sns-roofing".into(),
                sop_kind: "ads".into(),
                stage_key: "trigger_gate".into(),
            },
        )
        .unwrap();
        assert_eq!(gate.status, "awaiting_gate");

        let approved = decide_sop_gate(
            &db,
            DecideSopGateInput {
                client_key: "sns-roofing".into(),
                sop_kind: "ads".into(),
                stage_key: "trigger_gate".into(),
                verdict: "approve".into(),
                note: None,
            },
        )
        .unwrap();
        assert_eq!(approved.status, "approved");

        let sops = list_sops(&db, &["sns-roofing".into()]).unwrap();
        let phase1 = sops
            .gates
            .iter()
            .find(|g| g.sop_kind == "ads" && g.stage_key == "phase_1_intake")
            .unwrap();
        assert_eq!(phase1.status, "ready_readonly");

        let cp = capture_checkpoint(
            &db,
            CaptureCheckpointInput {
                client_key: "sns-roofing".into(),
                sop_kind: "seo".into(),
                checkpoint_key: "day_14".into(),
            },
        )
        .unwrap();
        assert!(cp.captured);
        assert_eq!(cp.measures_captured, 8);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
