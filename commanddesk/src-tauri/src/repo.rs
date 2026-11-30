use std::collections::{HashMap, HashSet};

use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use uuid::Uuid;

use crate::db::{now_iso, AppDatabase};
use crate::models::{
    AddCommentInput, AgentRun, BootstrapPayload, Comment, Issue, IssueDetail, KillswitchInput,
    Killswitches, Label, LogAgentRunInput, Milestone, Project, SaveIssueInput, SaveMilestoneInput,
    SaveProjectInput, Workspace,
};

#[derive(Debug, Clone, Default, Deserialize)]
pub struct IssueFilter {
    pub project_id: Option<String>,
    pub state: Option<String>,
    pub milestone_id: Option<String>,
    pub search: Option<String>,
}

pub fn get_bootstrap(db: &AppDatabase) -> Result<BootstrapPayload, String> {
    let workspace = get_workspace(db)?;
    let projects = list_projects(db)?;
    let milestones = list_milestones(db, None)?;
    let labels = list_labels(db)?;
    let issues = list_issues(db, &IssueFilter::default())?;
    let agent_runs = list_agent_runs(db, 50)?;
    Ok(BootstrapPayload {
        workspace,
        projects,
        milestones,
        labels,
        issues,
        agent_runs,
    })
}

pub fn get_workspace(db: &AppDatabase) -> Result<Workspace, String> {
    db.with_conn(|conn| query_workspace(conn))
}

pub fn query_workspace(conn: &Connection) -> Result<Workspace, String> {
    conn.query_row(
        "SELECT id, slug, name, issue_prefix, next_issue_num, scanner_paused, outbound_paused, created_at
         FROM workspaces ORDER BY CASE WHEN id = 'ws-default' THEN 0 ELSE 1 END LIMIT 1",
        [],
        |row| {
            Ok(Workspace {
                id: row.get(0)?,
                slug: row.get(1)?,
                name: row.get(2)?,
                issue_prefix: row.get(3)?,
                next_issue_num: row.get(4)?,
                scanner_paused: row.get::<_, i64>(5)? != 0,
                outbound_paused: row.get::<_, i64>(6)? != 0,
                created_at: row.get(7)?,
            })
        },
    )
    .map_err(|e| format!("failed to load workspace: {e}"))
}

pub fn get_killswitches(db: &AppDatabase) -> Result<Killswitches, String> {
    let ws = get_workspace(db)?;
    Ok(Killswitches {
        scanner_paused: ws.scanner_paused,
        outbound_paused: ws.outbound_paused,
    })
}

pub fn update_killswitches(
    db: &AppDatabase,
    input: &KillswitchInput,
) -> Result<Killswitches, String> {
    db.with_conn(|conn| {
        let ws = query_workspace(conn)?;
        let scanner = input.scanner_paused.unwrap_or(ws.scanner_paused);
        let outbound = input.outbound_paused.unwrap_or(ws.outbound_paused);
        conn.execute(
            "UPDATE workspaces SET scanner_paused = ?1, outbound_paused = ?2 WHERE id = ?3",
            params![i64::from(scanner), i64::from(outbound), ws.id],
        )
        .map_err(|e| format!("failed to update killswitches: {e}"))?;
        Ok(Killswitches {
            scanner_paused: scanner,
            outbound_paused: outbound,
        })
    })
}

pub fn list_projects(db: &AppDatabase) -> Result<Vec<Project>, String> {
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare(
                "SELECT id, workspace_id, key, name, description, color, status, sort_order, created_at, updated_at
                 FROM projects ORDER BY sort_order ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], map_project_row)
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    })
}

fn map_project_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        key: row.get(2)?,
        name: row.get(3)?,
        description: row.get(4)?,
        color: row.get(5)?,
        status: row.get(6)?,
        sort_order: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

pub fn save_project(db: &AppDatabase, input: &SaveProjectInput) -> Result<Project, String> {
    db.with_conn(|conn| save_project_conn(conn, input))
}

pub fn save_project_conn(conn: &Connection, input: &SaveProjectInput) -> Result<Project, String> {
    let ts = now_iso();
    let existing = find_project_by_id_or_key(conn, input.id.as_deref(), input.key.as_deref())?;
    if let Some(cur) = existing {
        return update_project_conn(conn, &cur, input, &ts);
    }
    insert_project_conn(conn, input, &ts)
}

fn find_project_by_id_or_key(
    conn: &Connection,
    id: Option<&str>,
    key: Option<&str>,
) -> Result<Option<Project>, String> {
    if let Some(pid) = id {
        let found = conn
            .query_row(
                "SELECT id, workspace_id, key, name, description, color, status, sort_order, created_at, updated_at
                 FROM projects WHERE id = ?1",
                params![pid],
                map_project_row,
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if found.is_some() {
            return Ok(found);
        }
    }
    if let Some(pkey) = key {
        return conn
            .query_row(
                "SELECT id, workspace_id, key, name, description, color, status, sort_order, created_at, updated_at
                 FROM projects WHERE key = ?1",
                params![pkey],
                map_project_row,
            )
            .optional()
            .map_err(|e| e.to_string());
    }
    Ok(None)
}

fn update_project_conn(
    conn: &Connection,
    cur: &Project,
    input: &SaveProjectInput,
    ts: &str,
) -> Result<Project, String> {
    let key = input.key.clone().unwrap_or_else(|| cur.key.clone());
    let description = input
        .description
        .clone()
        .unwrap_or_else(|| cur.description.clone());
    let color = input.color.clone().unwrap_or_else(|| cur.color.clone());
    let status = input.status.clone().unwrap_or_else(|| cur.status.clone());
    let sort_order = input.sort_order.unwrap_or(cur.sort_order);
    conn.execute(
        "UPDATE projects SET key = ?1, name = ?2, description = ?3, color = ?4, status = ?5, sort_order = ?6, updated_at = ?7
         WHERE id = ?8",
        params![key, input.name, description, color, status, sort_order, ts, cur.id],
    )
    .map_err(|e| format!("failed to update project: {e}"))?;
    find_project_by_id_or_key(conn, Some(&cur.id), None)?
        .ok_or_else(|| "project missing after update".to_string())
}

fn insert_project_conn(
    conn: &Connection,
    input: &SaveProjectInput,
    ts: &str,
) -> Result<Project, String> {
    let ws = query_workspace(conn)?;
    let id = input
        .id
        .clone()
        .unwrap_or_else(|| format!("proj-{}", Uuid::new_v4()));
    let key = input
        .key
        .clone()
        .unwrap_or_else(|| derive_project_key(&input.name));
    let description = input.description.clone().unwrap_or_default();
    let color = input.color.clone().unwrap_or_else(|| "#5E6AD2".to_string());
    let status = input.status.clone().unwrap_or_else(|| "active".to_string());
    let sort_order = input.sort_order.unwrap_or(0);
    conn.execute(
        "INSERT INTO projects (id, workspace_id, key, name, description, color, status, sort_order, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![id, ws.id, key, input.name, description, color, status, sort_order, ts],
    )
    .map_err(|e| format!("failed to insert project: {e}"))?;
    find_project_by_id_or_key(conn, Some(&id), None)?
        .ok_or_else(|| "project missing after insert".to_string())
}

fn derive_project_key(name: &str) -> String {
    let letters: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(4)
        .collect::<String>()
        .to_uppercase();
    if letters.is_empty() {
        "PRJ".to_string()
    } else {
        letters
    }
}

pub fn list_milestones(
    db: &AppDatabase,
    project_id: Option<&str>,
) -> Result<Vec<Milestone>, String> {
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare(
                "SELECT m.id, m.project_id, m.sprint_number, m.name, m.start_date, m.target_date,
                        m.status, m.description, m.created_at, m.updated_at,
                        COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.state != 'canceled' THEN 1 ELSE 0 END), 0),
                        COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.state = 'done' THEN 1 ELSE 0 END), 0)
                 FROM milestones m
                 LEFT JOIN issues i ON i.milestone_id = m.id
                 WHERE (?1 IS NULL OR m.project_id = ?1)
                 GROUP BY m.id
                 ORDER BY m.sprint_number ASC, m.start_date ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![project_id], map_milestone_row)
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    })
}

fn map_milestone_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Milestone> {
    let total: i64 = row.get(10)?;
    let done: i64 = row.get(11)?;
    let completion_pct = if total > 0 {
        (done as f64 / total as f64) * 100.0
    } else {
        0.0
    };
    Ok(Milestone {
        id: row.get(0)?,
        project_id: row.get(1)?,
        sprint_number: row.get(2)?,
        name: row.get(3)?,
        start_date: row.get(4)?,
        target_date: row.get(5)?,
        status: row.get(6)?,
        description: row.get(7)?,
        total_issues: total,
        done_issues: done,
        completion_pct,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

pub fn save_milestone(db: &AppDatabase, input: &SaveMilestoneInput) -> Result<Milestone, String> {
    db.with_conn(|conn| save_milestone_conn(conn, input))
}

pub fn save_milestone_conn(
    conn: &Connection,
    input: &SaveMilestoneInput,
) -> Result<Milestone, String> {
    let ts = now_iso();
    let target_date = resolve_target_date(&input.start_date, input.target_date.as_deref())?;
    let existing_id = match input.id.as_deref() {
        Some(id) => get_milestone_by_id(conn, id)?.map(|m| m.id),
        None => None,
    };
    let id = if let Some(eid) = existing_id {
        let cur = get_milestone_by_id(conn, &eid)?.ok_or("milestone missing")?;
        let sprint = input.sprint_number.unwrap_or(cur.sprint_number);
        let status = input.status.clone().unwrap_or(cur.status);
        let desc = input.description.clone().unwrap_or(cur.description);
        conn.execute(
            "UPDATE milestones SET project_id = ?1, sprint_number = ?2, name = ?3, start_date = ?4,
             target_date = ?5, status = ?6, description = ?7, updated_at = ?8 WHERE id = ?9",
            params![
                input.project_id,
                sprint,
                input.name,
                input.start_date,
                target_date,
                status,
                desc,
                ts,
                eid
            ],
        )
        .map_err(|e| format!("failed to update milestone: {e}"))?;
        eid
    } else {
        let new_id = input
            .id
            .clone()
            .unwrap_or_else(|| format!("ms-{}", Uuid::new_v4()));
        let sprint = input.sprint_number.unwrap_or(1);
        let status = input
            .status
            .clone()
            .unwrap_or_else(|| "planned".to_string());
        let desc = input.description.clone().unwrap_or_default();
        conn.execute(
            "INSERT INTO milestones (id, project_id, sprint_number, name, start_date, target_date, status, description, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
            params![new_id, input.project_id, sprint, input.name, input.start_date, target_date, status, desc, ts],
        )
        .map_err(|e| format!("failed to insert milestone: {e}"))?;
        new_id
    };
    get_milestone_by_id(conn, &id)?.ok_or_else(|| "milestone missing after save".to_string())
}

pub fn resolve_target_date(start_date: &str, target: Option<&str>) -> Result<String, String> {
    if let Some(t) = target {
        let trimmed = t.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    let parsed = NaiveDate::parse_from_str(start_date.trim(), "%Y-%m-%d")
        .map_err(|e| format!("invalid start_date '{start_date}': {e}"))?;
    Ok((parsed + Duration::days(14))
        .format("%Y-%m-%d")
        .to_string())
}

fn get_milestone_by_id(conn: &Connection, id: &str) -> Result<Option<Milestone>, String> {
    conn.query_row(
        "SELECT m.id, m.project_id, m.sprint_number, m.name, m.start_date, m.target_date,
                m.status, m.description, m.created_at, m.updated_at,
                COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.state != 'canceled' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.state = 'done' THEN 1 ELSE 0 END), 0)
         FROM milestones m
         LEFT JOIN issues i ON i.milestone_id = m.id
         WHERE m.id = ?1
         GROUP BY m.id",
        params![id],
        map_milestone_row,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn list_labels(db: &AppDatabase) -> Result<Vec<Label>, String> {
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare("SELECT id, workspace_id, name, color, created_at FROM labels ORDER BY name ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(Label {
                    id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    name: row.get(2)?,
                    color: row.get(3)?,
                    created_at: row.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    })
}

pub fn ensure_label_conn(
    conn: &Connection,
    name: &str,
    color: Option<&str>,
    ts: &str,
) -> Result<String, String> {
    let trimmed = name.trim();
    if let Some(id) = conn
        .query_row(
            "SELECT id FROM labels WHERE LOWER(name) = LOWER(?1)",
            params![trimmed],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
    {
        return Ok(id);
    }
    let ws = query_workspace(conn)?;
    let id = format!("lbl-{}", Uuid::new_v4());
    let col = color.unwrap_or("#64748B");
    conn.execute(
        "INSERT INTO labels (id, workspace_id, name, color, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, ws.id, trimmed, col, ts],
    )
    .map_err(|e| format!("failed to insert label: {e}"))?;
    Ok(id)
}

pub fn list_issues(db: &AppDatabase, filter: &IssueFilter) -> Result<Vec<Issue>, String> {
    db.with_conn(|conn| query_issues_conn(conn, filter))
}

fn query_issues_conn(conn: &Connection, filter: &IssueFilter) -> Result<Vec<Issue>, String> {
    let search_like = filter
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", s.to_lowercase()));
    let mut stmt = conn
        .prepare(
            "SELECT id, identifier, project_id, milestone_id, parent_id, title, description_md,
                    state, priority, needs_user_input, sort_order, created_at, updated_at
             FROM issues
             WHERE (?1 IS NULL OR project_id = ?1)
               AND (?2 IS NULL OR state = ?2)
               AND (?3 IS NULL OR milestone_id = ?3)
               AND (?4 IS NULL OR LOWER(title) LIKE ?4 OR LOWER(identifier) LIKE ?4 OR LOWER(description_md) LIKE ?4)
             ORDER BY sort_order ASC, created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(
            params![filter.project_id, filter.state, filter.milestone_id, search_like],
            map_issue_base_row,
        )
        .map_err(|e| e.to_string())?;
    let mut issues: Vec<Issue> = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    hydrate_issues_relations(conn, &mut issues)?;
    Ok(issues)
}

fn map_issue_base_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Issue> {
    Ok(Issue {
        id: row.get(0)?,
        identifier: row.get(1)?,
        project_id: row.get(2)?,
        milestone_id: row.get(3)?,
        parent_id: row.get(4)?,
        title: row.get(5)?,
        description_md: row.get(6)?,
        state: row.get(7)?,
        priority: row.get(8)?,
        needs_user_input: row.get::<_, i64>(9)? != 0,
        sort_order: row.get(10)?,
        labels: Vec::new(),
        blocked_by: Vec::new(),
        blocks: Vec::new(),
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

fn hydrate_issues_relations(conn: &Connection, issues: &mut [Issue]) -> Result<(), String> {
    if issues.is_empty() {
        return Ok(());
    }
    let labels_map = load_issue_labels_map(conn)?;
    let (blocked_by_map, blocks_map) = load_issue_relations_maps(conn)?;
    for issue in issues.iter_mut() {
        if let Some(lbls) = labels_map.get(&issue.id) {
            issue.labels = lbls.clone();
        }
        if let Some(bb) = blocked_by_map.get(&issue.id) {
            issue.blocked_by = bb.clone();
        }
        if let Some(bl) = blocks_map.get(&issue.id) {
            issue.blocks = bl.clone();
        }
    }
    Ok(())
}

fn load_issue_labels_map(conn: &Connection) -> Result<HashMap<String, Vec<String>>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT il.issue_id, l.name FROM issue_labels il
             JOIN labels l ON l.id = il.label_id ORDER BY l.name ASC",
        )
        .map_err(|e| e.to_string())?;
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (iid, name) = row.map_err(|e| e.to_string())?;
        map.entry(iid).or_default().push(name);
    }
    Ok(map)
}

type RelationMaps = (HashMap<String, Vec<String>>, HashMap<String, Vec<String>>);

fn load_issue_relations_maps(conn: &Connection) -> Result<RelationMaps, String> {
    let mut stmt = conn
        .prepare("SELECT issue_id, related_issue_id, relation_type FROM issue_relations")
        .map_err(|e| e.to_string())?;
    let mut blocked_by: HashMap<String, Vec<String>> = HashMap::new();
    let mut blocks: HashMap<String, Vec<String>> = HashMap::new();
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (src, dst, rel) = row.map_err(|e| e.to_string())?;
        if rel == "blocked_by" {
            push_unique(&mut blocked_by, src.clone(), dst.clone());
            push_unique(&mut blocks, dst, src);
        } else if rel == "blocks" {
            push_unique(&mut blocks, src.clone(), dst.clone());
            push_unique(&mut blocked_by, dst, src);
        }
    }
    Ok((blocked_by, blocks))
}

fn push_unique(map: &mut HashMap<String, Vec<String>>, key: String, val: String) {
    let entry = map.entry(key).or_default();
    if !entry.contains(&val) {
        entry.push(val);
    }
}

pub fn get_issue(db: &AppDatabase, id_or_ident: &str) -> Result<IssueDetail, String> {
    db.with_conn(|conn| {
        let issue = fetch_single_issue(conn, id_or_ident)?
            .ok_or_else(|| format!("issue '{id_or_ident}' not found"))?;
        let comments = load_comments_conn(conn, &issue.id)?;
        let sub_issues = load_sub_issues_conn(conn, &issue.id)?;
        Ok(IssueDetail {
            issue,
            comments,
            sub_issues,
        })
    })
}

pub fn fetch_single_issue(conn: &Connection, id_or_ident: &str) -> Result<Option<Issue>, String> {
    let found = conn
        .query_row(
            "SELECT id, identifier, project_id, milestone_id, parent_id, title, description_md,
                    state, priority, needs_user_input, sort_order, created_at, updated_at
             FROM issues WHERE id = ?1 OR LOWER(identifier) = LOWER(?1)",
            params![id_or_ident],
            map_issue_base_row,
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(mut issue) = found else {
        return Ok(None);
    };
    let mut slice = [issue];
    hydrate_issues_relations(conn, &mut slice)?;
    issue = slice.into_iter().next().unwrap();
    Ok(Some(issue))
}

fn load_comments_conn(conn: &Connection, issue_id: &str) -> Result<Vec<Comment>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, issue_id, author, body_md, created_at FROM comments
             WHERE issue_id = ?1 ORDER BY created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![issue_id], |r| {
            Ok(Comment {
                id: r.get(0)?,
                issue_id: r.get(1)?,
                author: r.get(2)?,
                body_md: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

fn load_sub_issues_conn(conn: &Connection, parent_id: &str) -> Result<Vec<Issue>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, identifier, project_id, milestone_id, parent_id, title, description_md,
                    state, priority, needs_user_input, sort_order, created_at, updated_at
             FROM issues WHERE parent_id = ?1 ORDER BY sort_order ASC, created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![parent_id], map_issue_base_row)
        .map_err(|e| e.to_string())?;
    let mut subs: Vec<Issue> = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    hydrate_issues_relations(conn, &mut subs)?;
    Ok(subs)
}

pub fn resolve_issue_id(conn: &Connection, id_or_ident: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT id FROM issues WHERE id = ?1 OR LOWER(identifier) = LOWER(?1)",
        params![id_or_ident.trim()],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn save_issue(db: &AppDatabase, input: &SaveIssueInput) -> Result<Issue, String> {
    db.with_conn(|conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let saved_id = save_issue_tx(&tx, input)?;
        tx.commit().map_err(|e| e.to_string())?;
        fetch_single_issue(conn, &saved_id)?
            .ok_or_else(|| "issue missing after save".to_string())
    })
}

pub fn save_issue_tx(conn: &Connection, input: &SaveIssueInput) -> Result<String, String> {
    let ts = now_iso();
    let existing = find_existing_issue(conn, input)?;
    let issue_id = match &existing {
        Some(cur) => update_issue_fields(conn, cur, input, &ts)?,
        None => insert_issue_fields(conn, input, &ts)?,
    };
    sync_issue_labels_and_user_input(conn, &issue_id, input, &ts)?;
    sync_issue_relations_tx(conn, &issue_id, input, &ts)?;
    Ok(issue_id)
}

fn find_existing_issue(
    conn: &Connection,
    input: &SaveIssueInput,
) -> Result<Option<Issue>, String> {
    if let Some(id) = input.id.as_deref() {
        if let Some(found) = fetch_single_issue(conn, id)? {
            return Ok(Some(found));
        }
    }
    if let Some(ident) = input.identifier.as_deref() {
        if let Some(found) = fetch_single_issue(conn, ident)? {
            return Ok(Some(found));
        }
    }
    Ok(None)
}

fn allocate_identifier(conn: &Connection) -> Result<(String, i64), String> {
    let ws = query_workspace(conn)?;
    let num = ws.next_issue_num;
    conn.execute(
        "UPDATE workspaces SET next_issue_num = ?1 WHERE id = ?2",
        params![num + 1, ws.id],
    )
    .map_err(|e| format!("failed to allocate issue number: {e}"))?;
    Ok((format!("{}-{}", ws.issue_prefix, num), num))
}

fn insert_issue_fields(
    conn: &Connection,
    input: &SaveIssueInput,
    ts: &str,
) -> Result<String, String> {
    let id = input
        .id
        .clone()
        .unwrap_or_else(|| format!("iss-{}", Uuid::new_v4()));
    let (identifier, num) = match input.identifier.as_deref().filter(|s| !s.trim().is_empty()) {
        Some(ident) => (ident.trim().to_string(), 0),
        None => allocate_identifier(conn)?,
    };
    let project_id = input
        .project_id
        .clone()
        .unwrap_or_else(|| "proj-cd".to_string());
    let parent_id = resolve_optional_issue_ref(conn, input.parent_id.as_deref())?;
    let title = input
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "title is required when creating an issue".to_string())?;
    let desc = input.description_md.clone().unwrap_or_default();
    let state = input.state.clone().unwrap_or_else(|| "todo".to_string());
    let priority = input.priority.unwrap_or(0);
    let needs_input = input.needs_user_input.unwrap_or(false);
    let sort_order = input.sort_order.unwrap_or(num as f64);

    conn.execute(
        "INSERT INTO issues (id, identifier, project_id, milestone_id, parent_id, title, description_md,
         state, priority, needs_user_input, sort_order, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)",
        params![
            id,
            identifier,
            project_id,
            input.milestone_id,
            parent_id,
            title,
            desc,
            state,
            priority,
            i64::from(needs_input),
            sort_order,
            ts
        ],
    )
    .map_err(|e| format!("failed to insert issue: {e}"))?;
    Ok(id)
}

fn update_issue_fields(
    conn: &Connection,
    cur: &Issue,
    input: &SaveIssueInput,
    ts: &str,
) -> Result<String, String> {
    let project_id = input
        .project_id
        .clone()
        .unwrap_or_else(|| cur.project_id.clone());
    let milestone_id = match &input.milestone_id {
        Some(m) if m.is_empty() => None,
        Some(m) => Some(m.clone()),
        None => cur.milestone_id.clone(),
    };
    let parent_id = match &input.parent_id {
        Some(p) if p.is_empty() => None,
        Some(p) => resolve_issue_id(conn, p)?,
        None => cur.parent_id.clone(),
    };
    let title = input.title.clone().unwrap_or_else(|| cur.title.clone());
    let desc = input
        .description_md
        .clone()
        .unwrap_or_else(|| cur.description_md.clone());
    let state = input.state.clone().unwrap_or_else(|| cur.state.clone());
    let priority = input.priority.unwrap_or(cur.priority);
    let needs_input = input.needs_user_input.unwrap_or(cur.needs_user_input);
    let sort_order = input.sort_order.unwrap_or(cur.sort_order);

    conn.execute(
        "UPDATE issues SET project_id = ?1, milestone_id = ?2, parent_id = ?3, title = ?4,
         description_md = ?5, state = ?6, priority = ?7, needs_user_input = ?8, sort_order = ?9, updated_at = ?10
         WHERE id = ?11",
        params![
            project_id,
            milestone_id,
            parent_id,
            title,
            desc,
            state,
            priority,
            i64::from(needs_input),
            sort_order,
            ts,
            cur.id
        ],
    )
    .map_err(|e| format!("failed to update issue: {e}"))?;
    Ok(cur.id.clone())
}

fn resolve_optional_issue_ref(
    conn: &Connection,
    ref_opt: Option<&str>,
) -> Result<Option<String>, String> {
    let Some(r) = ref_opt.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    resolve_issue_id(conn, r)
}

fn sync_issue_labels_and_user_input(
    conn: &Connection,
    issue_id: &str,
    input: &SaveIssueInput,
    ts: &str,
) -> Result<(), String> {
    if let Some(labels) = &input.labels {
        conn.execute(
            "DELETE FROM issue_labels WHERE issue_id = ?1",
            params![issue_id],
        )
        .map_err(|e| e.to_string())?;
        for name in labels {
            let trimmed = name.trim();
            if trimmed.is_empty() {
                continue;
            }
            let lbl_id = ensure_label_conn(conn, trimmed, None, ts)?;
            conn.execute(
                "INSERT OR IGNORE INTO issue_labels (issue_id, label_id) VALUES (?1, ?2)",
                params![issue_id, lbl_id],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    let has_user_input_label = input
        .labels
        .as_ref()
        .is_some_and(|v| v.iter().any(|l| l.trim().eq_ignore_ascii_case("user input")));
    let effective_needs_input = input.needs_user_input == Some(true) || has_user_input_label;

    if effective_needs_input {
        let lbl_id = ensure_label_conn(conn, "user input", Some("#F59E0B"), ts)?;
        conn.execute(
            "INSERT OR IGNORE INTO issue_labels (issue_id, label_id) VALUES (?1, ?2)",
            params![issue_id, lbl_id],
        )
        .map_err(|e| e.to_string())?;
        let keep_terminal = matches!(input.state.as_deref(), Some("done" | "canceled"));
        if keep_terminal {
            conn.execute(
                "UPDATE issues SET needs_user_input = 1 WHERE id = ?1",
                params![issue_id],
            )
            .map_err(|e| e.to_string())?;
        } else {
            conn.execute(
                "UPDATE issues SET needs_user_input = 1, state = 'blocked' WHERE id = ?1",
                params![issue_id],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn sync_issue_relations_tx(
    conn: &Connection,
    issue_id: &str,
    input: &SaveIssueInput,
    ts: &str,
) -> Result<(), String> {
    if let Some(blocked_by) = &input.blocked_by {
        conn.execute(
            "DELETE FROM issue_relations WHERE issue_id = ?1 AND relation_type = 'blocked_by'",
            params![issue_id],
        )
        .map_err(|e| e.to_string())?;
        insert_relation_refs(conn, issue_id, blocked_by, true, ts)?;
    }
    if let Some(blocks) = &input.blocks {
        conn.execute(
            "DELETE FROM issue_relations WHERE related_issue_id = ?1 AND relation_type = 'blocked_by'",
            params![issue_id],
        )
        .map_err(|e| e.to_string())?;
        insert_relation_refs(conn, issue_id, blocks, false, ts)?;
    }
    Ok(())
}

fn insert_relation_refs(
    conn: &Connection,
    issue_id: &str,
    refs: &[String],
    is_blocked_by: bool,
    ts: &str,
) -> Result<(), String> {
    let mut seen = HashSet::new();
    for r in refs {
        let Some(target_id) = resolve_issue_id(conn, r)? else {
            continue;
        };
        if target_id == issue_id || !seen.insert(target_id.clone()) {
            continue;
        }
        let (src, dst) = if is_blocked_by {
            (issue_id, target_id.as_str())
        } else {
            (target_id.as_str(), issue_id)
        };
        let rel_id = format!("rel-{}", Uuid::new_v4());
        conn.execute(
            "INSERT OR IGNORE INTO issue_relations (id, issue_id, related_issue_id, relation_type, created_at)
             VALUES (?1, ?2, ?3, 'blocked_by', ?4)",
            params![rel_id, src, dst, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn add_comment(db: &AppDatabase, input: &AddCommentInput) -> Result<Comment, String> {
    db.with_conn(|conn| {
        let issue_id = resolve_issue_id(conn, &input.issue_id)?
            .ok_or_else(|| format!("issue '{}' not found", input.issue_id))?;
        let id = format!("cmt-{}", Uuid::new_v4());
        let author = input
            .author
            .clone()
            .unwrap_or_else(|| "Kendall".to_string());
        let ts = now_iso();
        conn.execute(
            "INSERT INTO comments (id, issue_id, author, body_md, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, issue_id, author, input.body_md, ts],
        )
        .map_err(|e| format!("failed to add comment: {e}"))?;
        Ok(Comment {
            id,
            issue_id,
            author,
            body_md: input.body_md.clone(),
            created_at: ts,
        })
    })
}

pub fn list_agent_runs(db: &AppDatabase, limit: i64) -> Result<Vec<AgentRun>, String> {
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare(
                "SELECT id, runner_name, iteration, status, tests_passed, tests_failed,
                        visual_score, duration_ms, summary, issue_id, created_at
                 FROM agent_runs ORDER BY created_at DESC, rowid DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit], |r| {
                Ok(AgentRun {
                    id: r.get(0)?,
                    runner_name: r.get(1)?,
                    iteration: r.get(2)?,
                    status: r.get(3)?,
                    tests_passed: r.get(4)?,
                    tests_failed: r.get(5)?,
                    visual_score: r.get(6)?,
                    duration_ms: r.get(7)?,
                    summary: r.get(8)?,
                    issue_id: r.get(9)?,
                    created_at: r.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    })
}

pub fn log_agent_run(db: &AppDatabase, input: &LogAgentRunInput) -> Result<AgentRun, String> {
    db.with_conn(|conn| {
        let id = format!("run-{}", Uuid::new_v4());
        let ts = now_iso();
        let resolved_issue = resolve_optional_issue_ref(conn, input.issue_id.as_deref())?;
        conn.execute(
            "INSERT INTO agent_runs (id, runner_name, iteration, status, tests_passed, tests_failed,
             visual_score, duration_ms, summary, issue_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                id,
                input.runner_name,
                input.iteration,
                input.status,
                input.tests_passed,
                input.tests_failed,
                input.visual_score,
                input.duration_ms,
                input.summary,
                resolved_issue,
                ts
            ],
        )
        .map_err(|e| format!("failed to log agent run: {e}"))?;
        Ok(AgentRun {
            id,
            runner_name: input.runner_name.clone(),
            iteration: input.iteration,
            status: input.status.clone(),
            tests_passed: input.tests_passed,
            tests_failed: input.tests_failed,
            visual_score: input.visual_score,
            duration_ms: input.duration_ms,
            summary: input.summary.clone(),
            issue_id: resolved_issue,
            created_at: ts,
        })
    })
}
