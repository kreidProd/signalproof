use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::{Duration, NaiveDate, Utc};
use rusqlite::{params, Connection};

const INIT_SQL: &str = include_str!("../migrations/001_init.sql");
const REBOOT_OPS_SQL: &str = include_str!("../migrations/002_reboot_ops.sql");
const PASSKEYS_SQL: &str = include_str!("../migrations/003_passkeys.sql");

#[derive(Clone)]
pub struct AppDatabase {
    pub path: PathBuf,
    conn: Arc<Mutex<Connection>>,
}

impl AppDatabase {
    pub fn open_from_env() -> Result<Self, String> {
        let path = resolve_db_path();
        Self::open_at(&path)
    }

    pub fn open_at(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("failed to create db dir: {e}"))?;
        }
        let conn = Connection::open(path).map_err(|e| format!("sqlite open failed: {e}"))?;
        conn.execute_batch(INIT_SQL)
            .map_err(|e| format!("migration failed: {e}"))?;
        conn.execute_batch(REBOOT_OPS_SQL)
            .map_err(|e| format!("reboot_ops migration failed: {e}"))?;
        conn.execute_batch(PASSKEYS_SQL)
            .map_err(|e| format!("passkeys migration failed: {e}"))?;
        let db = Self {
            path: path.to_path_buf(),
            conn: Arc::new(Mutex::new(conn)),
        };
        db.ensure_default_seed()?;
        db.ensure_reboot_workspace_seed()?;
        Ok(db)
    }

    pub fn with_conn<F, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&mut Connection) -> Result<T, String>,
    {
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| "database mutex poisoned".to_string())?;
        f(&mut guard)
    }

    pub fn data_version(&self) -> Result<i64, String> {
        self.with_conn(|conn| {
            conn.query_row("PRAGMA data_version", [], |row| row.get(0))
                .map_err(|e| format!("data_version failed: {e}"))
        })
    }

    fn ensure_default_seed(&self) -> Result<(), String> {
        self.with_conn(|conn| {
            let count: i64 = conn
                .query_row("SELECT COUNT(*) FROM workspaces", [], |row| row.get(0))
                .map_err(|e| e.to_string())?;
            if count > 0 {
                return Ok(());
            }
            seed_default_records(conn)
        })
    }

    fn ensure_reboot_workspace_seed(&self) -> Result<(), String> {
        let ts = now_iso();
        self.with_conn(|conn| {
            conn.execute(
                "INSERT OR IGNORE INTO workspaces (id, slug, name, issue_prefix, next_issue_num, scanner_paused, outbound_paused, created_at)
                 VALUES ('ws-reboot', 'reboot-ops', 'Reboot Ops', 'RBT', 1, 0, 0, ?1)",
                params![ts],
            )
            .map_err(|e| e.to_string())?;
            Ok(())
        })
    }

    pub fn seed_stress_dataset(&self, total_issues: usize) -> Result<(), String> {
        self.with_conn(|conn| seed_stress_records(conn, total_issues))
    }
}

pub fn resolve_db_path() -> PathBuf {
    if let Ok(custom) = std::env::var("COMMANDDESK_DB_PATH") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("com.reboot.commanddesk").join("commanddesk.db")
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

fn seed_labels(conn: &Connection, ts: &str) -> Result<(), String> {
    let labels = [
        ("lbl-user-input", "user input", "#F59E0B"),
        ("lbl-blocked", "blocked", "#EF4444"),
        ("lbl-in-review", "in-review", "#10B981"),
        ("lbl-epic", "epic", "#A855F7"),
        ("lbl-antigravity-ready", "antigravity-ready", "#06B6D4"),
        ("lbl-overnight-runner", "overnight-runner", "#6366F1"),
    ];
    for (id, name, color) in labels {
        conn.execute(
            "INSERT OR IGNORE INTO labels (id, workspace_id, name, color, created_at) VALUES (?1, 'ws-default', ?2, ?3, ?4)",
            params![id, name, color, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn seed_default_records(conn: &mut Connection) -> Result<(), String> {
    let ts = now_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO workspaces (id, slug, name, issue_prefix, next_issue_num, scanner_paused, outbound_paused, created_at)
         VALUES ('ws-default', 'commanddesk', 'CommandDesk', 'CD', 7, 0, 0, ?1)",
        params![ts],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO projects (id, workspace_id, key, name, description, color, status, sort_order, created_at, updated_at)
         VALUES ('proj-cd', 'ws-default', 'CD', 'CommandDesk', 'Linear-speed task manager & Autonomous Agent Command Center', '#5E6AD2', 'active', 1, ?1, ?1)",
        params![ts],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO milestones (id, project_id, sprint_number, name, start_date, target_date, status, description, created_at, updated_at)
         VALUES ('ms-sprint-1', 'proj-cd', 1, 'Sprint 1', '2026-11-30', '2026-12-13', 'active', '2-week launch sprint for CommandDesk v1', ?1, ?1)",
        params![ts],
    )
    .map_err(|e| e.to_string())?;
    seed_labels(&tx, &ts)?;
    seed_starter_issues(&tx, &ts)?;
    tx.commit().map_err(|e| e.to_string())
}

fn seed_starter_issues(conn: &Connection, ts: &str) -> Result<(), String> {
    let items = [
        ("iss-1", "CD-1", None, "CommandDesk v1 Release Epic", "done", 1, 0, 1.0),
        ("iss-2", "CD-2", Some("iss-1"), "Confirm Apple Developer signing identity", "blocked", 1, 1, 2.0),
        ("iss-3", "CD-3", Some("iss-1"), "Notarize CommandDesk.app for distribution", "blocked", 2, 0, 3.0),
        ("iss-4", "CD-4", None, "Wire Axum 127.0.0.1:4141 SSE stream", "in_review", 2, 0, 4.0),
        ("iss-5", "CD-5", None, "Verify 1,000-issue instant filter latency", "in_progress", 2, 0, 5.0),
        ("iss-6", "CD-6", None, "Polish Kanban drag-and-drop persistence", "todo", 3, 0, 6.0),
    ];
    for (id, ident, parent, title, state, prio, needs_input, order) in items {
        conn.execute(
            "INSERT INTO issues (id, identifier, project_id, milestone_id, parent_id, title, description_md, state, priority, needs_user_input, sort_order, created_at, updated_at)
             VALUES (?1, ?2, 'proj-cd', 'ms-sprint-1', ?3, ?4, '', ?5, ?6, ?7, ?8, ?9, ?9)",
            params![id, ident, parent, title, state, prio, needs_input, order, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    conn.execute(
        "INSERT INTO issue_labels (issue_id, label_id) VALUES ('iss-1', 'lbl-epic'), ('iss-2', 'lbl-user-input'), ('iss-3', 'lbl-blocked'), ('iss-4', 'lbl-in-review'), ('iss-5', 'lbl-overnight-runner')",
        [],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO issue_relations (id, issue_id, related_issue_id, relation_type, created_at) VALUES ('rel-1', 'iss-3', 'iss-2', 'blocked_by', ?1)",
        params![ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn seed_stress_records(conn: &mut Connection, total_issues: usize) -> Result<(), String> {
    let ts = now_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute_batch(
        "DELETE FROM comments; DELETE FROM issue_labels; DELETE FROM issue_relations; DELETE FROM agent_runs; DELETE FROM issues; DELETE FROM milestones; DELETE FROM projects;",
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE workspaces SET next_issue_num = ?1 WHERE id = 'ws-default'",
        params![(total_issues + 1) as i64],
    )
    .map_err(|e| e.to_string())?;

    let projects = [
        ("proj-cd", "CD", "CommandDesk", "#5E6AD2"),
        ("proj-sp", "SP", "SignalProof Core", "#10B981"),
        ("proj-ob", "OB", "Autonomous Outbound", "#F59E0B"),
        ("proj-qa", "QA", "Overnight Runner", "#06B6D4"),
    ];
    let mut milestone_ids = Vec::new();
    let base_date = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
    for (p_idx, (pid, key, name, color)) in projects.iter().enumerate() {
        tx.execute(
            "INSERT INTO projects (id, workspace_id, key, name, description, color, status, sort_order, created_at, updated_at)
             VALUES (?1, 'ws-default', ?2, ?3, 'Stress benchmark project', ?4, 'active', ?5, ?6, ?6)",
            params![pid, key, name, color, (p_idx + 1) as i64, ts],
        )
        .map_err(|e| e.to_string())?;
        for s in 1..=2 {
            let ms_id = format!("ms-{}-{}", key.to_lowercase(), s);
            let start = base_date + Duration::days(((s - 1) * 14) as i64);
            let target = start + Duration::days(13);
            let status = if s == 1 { "active" } else { "planned" };
            tx.execute(
                "INSERT INTO milestones (id, project_id, sprint_number, name, start_date, target_date, status, description, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, '', ?8, ?8)",
                params![ms_id, pid, s as i64, format!("Sprint {s}"), start.format("%Y-%m-%d").to_string(), target.format("%Y-%m-%d").to_string(), status, ts],
            )
            .map_err(|e| e.to_string())?;
            milestone_ids.push((pid.to_string(), ms_id));
        }
    }

    let states = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "canceled"];
    let mut stmt = tx
        .prepare(
            "INSERT INTO issues (id, identifier, project_id, milestone_id, parent_id, title, description_md, state, priority, needs_user_input, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, NULL, ?5, 'Stress seeded issue for 1,000-row benchmark.', ?6, ?7, ?8, ?9, ?10, ?10)",
        )
        .map_err(|e| e.to_string())?;
    for i in 1..=total_issues {
        let (pid, ms_id) = &milestone_ids[(i - 1) % milestone_ids.len()];
        let state = states[i % states.len()];
        let needs_input = if state == "blocked" && i % 2 == 0 { 1 } else { 0 };
        stmt.execute(params![
            format!("stress-{i}"),
            format!("CD-{i}"),
            pid,
            ms_id,
            format!("Automated benchmark task #{i} for pipeline verification"),
            state,
            (i % 5) as i64,
            needs_input,
            i as f64,
            ts
        ])
        .map_err(|e| e.to_string())?;
    }
    drop(stmt);
    tx.commit().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_wal_and_seeds_sprint_1() {
        let dir = std::env::temp_dir().join(format!("cd_test_{}", uuid::Uuid::new_v4()));
        let db = AppDatabase::open_at(&dir.join("test.db")).unwrap();
        db.with_conn(|conn| {
            let mode: String = conn
                .query_row("PRAGMA journal_mode", [], |r| r.get(0))
                .map_err(|e| e.to_string())?;
            assert_eq!(mode.to_lowercase(), "wal");
            let sprint: (String, String, String) = conn
                .query_row(
                    "SELECT start_date, target_date, status FROM milestones WHERE id = 'ms-sprint-1'",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .map_err(|e| e.to_string())?;
            assert_eq!(sprint, ("2026-11-30".into(), "2026-12-13".into(), "active".into()));
            Ok(())
        })
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
