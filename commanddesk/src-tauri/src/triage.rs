use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection};

use crate::db::{now_iso, AppDatabase};
use crate::models::TriageResult;

struct UnfinishedIssue {
    identifier: String,
    state: String,
    needs_user_input: bool,
}

pub fn auto_triage_user_input(db: &AppDatabase) -> Result<TriageResult, String> {
    db.with_conn(|conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let unfinished = load_unfinished_issues(&tx)?;
        let label_ids = load_user_input_labeled(&tx)?;
        let mut blocked_ids = seed_blocked_ids(&tx, &unfinished, &label_ids)?;
        let edges = load_blocker_edges(&tx)?;
        propagate_blocked(&mut blocked_ids, &unfinished, &edges);
        let result = apply_triage_updates(&tx, &unfinished, &blocked_ids)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(result)
    })
}

fn load_unfinished_issues(
    conn: &Connection,
) -> Result<HashMap<String, UnfinishedIssue>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, identifier, state, needs_user_input FROM issues
             WHERE state NOT IN ('done', 'canceled') ORDER BY sort_order ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                UnfinishedIssue {
                    identifier: r.get(1)?,
                    state: r.get(2)?,
                    needs_user_input: r.get::<_, i64>(3)? != 0,
                },
            ))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<HashMap<_, _>, _>>()
        .map_err(|e| e.to_string())
}

fn load_user_input_labeled(conn: &Connection) -> Result<HashSet<String>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT il.issue_id FROM issue_labels il
             JOIN labels l ON l.id = il.label_id
             WHERE LOWER(l.name) = 'user input'",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<HashSet<_>, _>>()
        .map_err(|e| e.to_string())
}

fn seed_blocked_ids(
    conn: &Connection,
    unfinished: &HashMap<String, UnfinishedIssue>,
    labeled: &HashSet<String>,
) -> Result<HashSet<String>, String> {
    let mut blocked = HashSet::new();
    for (id, info) in unfinished {
        let has_label = labeled.contains(id);
        if info.needs_user_input || has_label {
            blocked.insert(id.clone());
            if !info.needs_user_input {
                conn.execute(
                    "UPDATE issues SET needs_user_input = 1 WHERE id = ?1",
                    params![id],
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(blocked)
}

fn load_blocker_edges(conn: &Connection) -> Result<HashMap<String, Vec<String>>, String> {
    let mut stmt = conn
        .prepare("SELECT issue_id, related_issue_id, relation_type FROM issue_relations")
        .map_err(|e| e.to_string())?;
    let mut edges: HashMap<String, Vec<String>> = HashMap::new();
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
            edges.entry(src).or_default().push(dst);
        } else if rel == "blocks" {
            edges.entry(dst).or_default().push(src);
        }
    }
    Ok(edges)
}

fn propagate_blocked(
    blocked: &mut HashSet<String>,
    unfinished: &HashMap<String, UnfinishedIssue>,
    edges: &HashMap<String, Vec<String>>,
) {
    loop {
        let mut added = false;
        for id in unfinished.keys() {
            if blocked.contains(id) {
                continue;
            }
            if is_blocked_by_any(id, blocked, unfinished, edges) {
                blocked.insert(id.clone());
                added = true;
            }
        }
        if !added {
            break;
        }
    }
}

fn is_blocked_by_any(
    id: &str,
    blocked: &HashSet<String>,
    unfinished: &HashMap<String, UnfinishedIssue>,
    edges: &HashMap<String, Vec<String>>,
) -> bool {
    let Some(blockers) = edges.get(id) else {
        return false;
    };
    blockers.iter().any(|b| {
        unfinished
            .get(b)
            .is_some_and(|info| blocked.contains(b) || info.state == "blocked")
    })
}

fn apply_triage_updates(
    conn: &Connection,
    unfinished: &HashMap<String, UnfinishedIssue>,
    blocked: &HashSet<String>,
) -> Result<TriageResult, String> {
    let ts = now_iso();
    let mut moved_to_blocked = Vec::new();
    let mut moved_to_in_review = Vec::new();

    for (id, info) in unfinished {
        let target = if blocked.contains(id) {
            "blocked"
        } else {
            "in_review"
        };
        if info.state == target {
            continue;
        }
        conn.execute(
            "UPDATE issues SET state = ?1, updated_at = ?2 WHERE id = ?3",
            params![target, ts, id],
        )
        .map_err(|e| e.to_string())?;
        if target == "blocked" {
            moved_to_blocked.push(info.identifier.clone());
        } else {
            moved_to_in_review.push(info.identifier.clone());
        }
    }
    moved_to_blocked.sort();
    moved_to_in_review.sort();
    let total_updated = moved_to_blocked.len() + moved_to_in_review.len();
    Ok(TriageResult {
        moved_to_blocked,
        moved_to_in_review,
        total_updated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::SaveIssueInput;
    use crate::repo;

    #[test]
    fn triage_transitive_blocks_and_related_edges() {
        let dir = std::env::temp_dir().join(format!("cd_triage_{}", uuid::Uuid::new_v4()));
        let db = AppDatabase::open_at(&dir.join("test.db")).unwrap();

        let root = repo::save_issue(
            &db,
            &SaveIssueInput {
                id: None,
                identifier: Some("CD-900".into()),
                project_id: Some("proj-cd".into()),
                milestone_id: None,
                parent_id: None,
                title: Some("Root blocker".into()),
                description_md: None,
                state: Some("blocked".into()),
                priority: Some(1),
                needs_user_input: Some(false),
                sort_order: None,
                labels: None,
                blocked_by: None,
                blocks: None,
            },
        )
        .unwrap();
        let mid = repo::save_issue(
            &db,
            &SaveIssueInput {
                id: None,
                identifier: Some("CD-901".into()),
                project_id: Some("proj-cd".into()),
                milestone_id: None,
                parent_id: None,
                title: Some("Mid hop".into()),
                description_md: None,
                state: Some("todo".into()),
                priority: Some(1),
                needs_user_input: Some(false),
                sort_order: None,
                labels: None,
                blocked_by: Some(vec![root.identifier.clone()]),
                blocks: None,
            },
        )
        .unwrap();
        let leaf = repo::save_issue(
            &db,
            &SaveIssueInput {
                id: None,
                identifier: Some("CD-902".into()),
                project_id: Some("proj-cd".into()),
                milestone_id: None,
                parent_id: None,
                title: Some("Leaf hop".into()),
                description_md: None,
                state: Some("todo".into()),
                priority: Some(1),
                needs_user_input: Some(false),
                sort_order: None,
                labels: None,
                blocked_by: Some(vec![mid.identifier.clone()]),
                blocks: None,
            },
        )
        .unwrap();
        let unrelated = repo::save_issue(
            &db,
            &SaveIssueInput {
                id: None,
                identifier: Some("CD-903".into()),
                project_id: Some("proj-cd".into()),
                milestone_id: None,
                parent_id: None,
                title: Some("Related only".into()),
                description_md: None,
                state: Some("todo".into()),
                priority: Some(1),
                needs_user_input: Some(false),
                sort_order: None,
                labels: None,
                blocked_by: None,
                blocks: None,
            },
        )
        .unwrap();
        let hop3 = repo::save_issue(
            &db,
            &SaveIssueInput {
                id: None,
                identifier: Some("CD-904".into()),
                project_id: Some("proj-cd".into()),
                milestone_id: None,
                parent_id: None,
                title: Some("Hop 3".into()),
                description_md: None,
                state: Some("todo".into()),
                priority: Some(1),
                needs_user_input: Some(false),
                sort_order: None,
                labels: None,
                blocked_by: Some(vec![leaf.identifier.clone()]),
                blocks: None,
            },
        )
        .unwrap();
        let hop4 = repo::save_issue(
            &db,
            &SaveIssueInput {
                id: None,
                identifier: Some("CD-905".into()),
                project_id: Some("proj-cd".into()),
                milestone_id: None,
                parent_id: None,
                title: Some("Hop 4".into()),
                description_md: None,
                state: Some("todo".into()),
                priority: Some(1),
                needs_user_input: Some(false),
                sort_order: None,
                labels: None,
                blocked_by: Some(vec![hop3.identifier.clone()]),
                blocks: None,
            },
        )
        .unwrap();
        let hop5 = repo::save_issue(
            &db,
            &SaveIssueInput {
                id: None,
                identifier: Some("CD-906".into()),
                project_id: Some("proj-cd".into()),
                milestone_id: None,
                parent_id: None,
                title: Some("Hop 5".into()),
                description_md: None,
                state: Some("todo".into()),
                priority: Some(1),
                needs_user_input: Some(false),
                sort_order: None,
                labels: None,
                blocked_by: Some(vec![hop4.identifier.clone()]),
                blocks: None,
            },
        )
        .unwrap();
        // Add 'related' edge from CD-900 to CD-903 (must NOT block CD-903) and 'blocks' edge from CD-900 to CD-901
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO issue_relations (id, issue_id, related_issue_id, relation_type, created_at) VALUES ('rel-t1', ?1, ?2, 'related', '2026-11-30T00:00:00Z')",
                params![root.id, unrelated.id],
            )
            .map_err(|e| e.to_string())?;
            conn.execute(
                "INSERT OR IGNORE INTO issue_relations (id, issue_id, related_issue_id, relation_type, created_at) VALUES ('rel-t2', ?1, ?2, 'blocks', '2026-11-30T00:00:00Z')",
                params![root.id, mid.id],
            )
            .map_err(|e| e.to_string())?;
            Ok(())
        })
        .unwrap();

        let res = auto_triage_user_input(&db).unwrap();
        assert!(res.moved_to_blocked.contains(&mid.identifier));
        assert!(res.moved_to_blocked.contains(&leaf.identifier));
        assert!(res.moved_to_blocked.contains(&hop3.identifier));
        assert!(res.moved_to_blocked.contains(&hop4.identifier));
        assert!(res.moved_to_blocked.contains(&hop5.identifier));
        assert!(res.moved_to_in_review.contains(&unrelated.identifier));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
