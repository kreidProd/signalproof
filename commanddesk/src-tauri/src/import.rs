use std::collections::HashMap;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{now_iso, AppDatabase};
use crate::models::{SaveIssueInput, SaveMilestoneInput, SaveProjectInput};
use crate::repo::{ensure_label_conn, resolve_issue_id, save_issue_tx, save_milestone_conn, save_project_conn};

#[derive(Debug, Clone, Default, Deserialize)]
pub struct LinearBundle {
    #[serde(default)]
    pub projects: Vec<LinearProject>,
    #[serde(default)]
    pub milestones: Vec<LinearMilestone>,
    #[serde(default)]
    pub labels: Vec<LinearLabel>,
    #[serde(default)]
    pub issues: Vec<LinearIssue>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LinearProject {
    pub id: Option<String>,
    pub key: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub color: Option<String>,
    pub status: Option<String>,
    pub sort_order: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LinearMilestone {
    pub id: Option<String>,
    pub project_id: Option<String>,
    pub project_key: Option<String>,
    pub sprint_number: Option<i64>,
    pub name: String,
    pub start_date: Option<String>,
    pub target_date: Option<String>,
    pub status: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LinearLabel {
    pub name: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LinearIssue {
    pub id: Option<String>,
    pub identifier: String,
    pub project_id: Option<String>,
    pub project_key: Option<String>,
    pub milestone_id: Option<String>,
    pub parent_id: Option<String>,
    pub parent_identifier: Option<String>,
    pub title: String,
    #[serde(alias = "description")]
    pub description_md: Option<String>,
    pub state: Option<String>,
    pub priority: Option<i64>,
    pub needs_user_input: Option<bool>,
    pub sort_order: Option<f64>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub blocked_by: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportResult {
    pub projects_upserted: usize,
    pub milestones_upserted: usize,
    pub labels_upserted: usize,
    pub issues_upserted: usize,
    pub relations_upserted: usize,
}

pub fn import_linear_bundle(
    db: &AppDatabase,
    bundle: &LinearBundle,
) -> Result<ImportResult, String> {
    db.with_conn(|conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let ts = now_iso();
        let proj_map = upsert_projects(&tx, &bundle.projects)?;
        let ms_count = upsert_milestones(&tx, &bundle.milestones, &proj_map)?;
        let lbl_count = upsert_labels(&tx, &bundle.labels, &ts)?;
        let issues_count = upsert_issues(&tx, &bundle.issues, &proj_map)?;
        let rel_count = link_parents_and_blockers(&tx, &bundle.issues, &ts)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(ImportResult {
            projects_upserted: bundle.projects.len(),
            milestones_upserted: ms_count,
            labels_upserted: lbl_count,
            issues_upserted: issues_count,
            relations_upserted: rel_count,
        })
    })
}

fn upsert_projects(
    conn: &Connection,
    projects: &[LinearProject],
) -> Result<HashMap<String, String>, String> {
    let mut key_to_id = HashMap::new();
    for p in projects {
        let saved = save_project_conn(
            conn,
            &SaveProjectInput {
                id: p.id.clone(),
                key: p.key.clone(),
                name: p.name.clone(),
                description: p.description.clone(),
                color: p.color.clone(),
                status: p.status.clone(),
                sort_order: p.sort_order,
            },
        )?;
        key_to_id.insert(saved.key.clone(), saved.id.clone());
        key_to_id.insert(saved.id.clone(), saved.id);
    }
    Ok(key_to_id)
}

fn upsert_milestones(
    conn: &Connection,
    milestones: &[LinearMilestone],
    proj_map: &HashMap<String, String>,
) -> Result<usize, String> {
    for (idx, m) in milestones.iter().enumerate() {
        let project_id = resolve_project_id(
            m.project_id.as_deref(),
            m.project_key.as_deref(),
            proj_map,
        );
        let start_date = m
            .start_date
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "2026-11-30".to_string());
        save_milestone_conn(
            conn,
            &SaveMilestoneInput {
                id: m.id.clone(),
                project_id,
                sprint_number: m.sprint_number.or(Some((idx + 1) as i64)),
                name: m.name.clone(),
                start_date,
                target_date: m.target_date.clone(),
                status: m.status.clone(),
                description: m.description.clone(),
            },
        )?;
    }
    Ok(milestones.len())
}

fn resolve_project_id(
    project_id: Option<&str>,
    project_key: Option<&str>,
    proj_map: &HashMap<String, String>,
) -> String {
    if let Some(pid) = project_id {
        if let Some(mapped) = proj_map.get(pid) {
            return mapped.clone();
        }
        return pid.to_string();
    }
    if let Some(pkey) = project_key {
        if let Some(mapped) = proj_map.get(pkey) {
            return mapped.clone();
        }
    }
    "proj-cd".to_string()
}

fn upsert_labels(conn: &Connection, labels: &[LinearLabel], ts: &str) -> Result<usize, String> {
    for l in labels {
        ensure_label_conn(conn, &l.name, l.color.as_deref(), ts)?;
    }
    Ok(labels.len())
}

fn upsert_issues(
    conn: &Connection,
    issues: &[LinearIssue],
    proj_map: &HashMap<String, String>,
) -> Result<usize, String> {
    for iss in issues {
        let project_id = resolve_project_id(
            iss.project_id.as_deref(),
            iss.project_key.as_deref(),
            proj_map,
        );
        let state = normalize_state(iss.state.as_deref());
        let input = SaveIssueInput {
            id: iss.id.clone(),
            identifier: Some(iss.identifier.clone()),
            project_id: Some(project_id),
            milestone_id: iss.milestone_id.clone(),
            parent_id: None,
            title: Some(iss.title.clone()),
            description_md: iss.description_md.clone(),
            state: Some(state),
            priority: iss.priority,
            needs_user_input: iss.needs_user_input,
            sort_order: iss.sort_order,
            labels: Some(iss.labels.clone()),
            blocked_by: None,
            blocks: None,
        };
        save_issue_tx(conn, &input)?;
    }
    Ok(issues.len())
}

fn link_parents_and_blockers(
    conn: &Connection,
    issues: &[LinearIssue],
    ts: &str,
) -> Result<usize, String> {
    let mut relations_count = 0;
    for iss in issues {
        let Some(issue_id) = resolve_issue_id(conn, &iss.identifier)? else {
            continue;
        };
        let parent_ref = iss
            .parent_id
            .as_deref()
            .or(iss.parent_identifier.as_deref());
        if let Some(pref) = parent_ref {
            if let Some(pid) = resolve_issue_id(conn, pref)? {
                conn.execute(
                    "UPDATE issues SET parent_id = ?1 WHERE id = ?2",
                    params![pid, issue_id],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        for blocker_ref in &iss.blocked_by {
            if let Some(bid) = resolve_issue_id(conn, blocker_ref)? {
                if bid != issue_id {
                    let rel_id = format!("rel-{}", Uuid::new_v4());
                    conn.execute(
                        "INSERT OR IGNORE INTO issue_relations (id, issue_id, related_issue_id, relation_type, created_at)
                         VALUES (?1, ?2, ?3, 'blocked_by', ?4)",
                        params![rel_id, issue_id, bid, ts],
                    )
                    .map_err(|e| e.to_string())?;
                    relations_count += 1;
                }
            }
        }
    }
    Ok(relations_count)
}

fn normalize_state(raw: Option<&str>) -> String {
    let s = raw.unwrap_or("todo").trim().to_lowercase();
    match s.as_str() {
        "backlog" => "backlog",
        "todo" | "unstarted" => "todo",
        "in_progress" | "in progress" | "started" => "in_progress",
        "in_review" | "in review" | "review" => "in_review",
        "blocked" => "blocked",
        "done" | "completed" => "done",
        "canceled" | "cancelled" => "canceled",
        _ => "todo",
    }
    .to_string()
}
