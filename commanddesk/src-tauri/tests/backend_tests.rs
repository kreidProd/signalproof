use std::path::PathBuf;

use commanddesk_lib::db::AppDatabase;
use commanddesk_lib::import::{self, LinearBundle};
use commanddesk_lib::models::{
    AddCommentInput, KillswitchInput, SaveIssueInput, SaveMilestoneInput,
};
use commanddesk_lib::repo::{self, IssueFilter};
use commanddesk_lib::{mcp, telemetry, triage};
use serde_json::json;

struct TempDb {
    dir: PathBuf,
    db: AppDatabase,
}

impl TempDb {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("cd_int_{}", uuid::Uuid::new_v4()));
        let db = AppDatabase::open_at(&dir.join("test.db")).expect("open temp db");
        Self { dir, db }
    }
}

impl Drop for TempDb {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[tokio::test]
async fn api_crud_and_triage() {
    let tmp = TempDb::new();
    let db = &tmp.db;

    let boot = repo::get_bootstrap(db).unwrap();
    assert_eq!(boot.workspace.issue_prefix, "CD");
    assert_eq!(boot.issues.len(), 6);

    let ms = repo::save_milestone(
        db,
        &SaveMilestoneInput {
            id: None,
            project_id: "proj-cd".into(),
            sprint_number: Some(2),
            name: "Sprint 2".into(),
            start_date: "2026-12-01".into(),
            target_date: None,
            status: None,
            description: None,
        },
    )
    .unwrap();
    assert_eq!(ms.target_date, "2026-12-15");

    let iss7 = repo::save_issue(
        db,
        &SaveIssueInput {
            id: None,
            identifier: None,
            project_id: Some("proj-cd".into()),
            milestone_id: Some(ms.id.clone()),
            parent_id: None,
            title: Some("Approve production Stripe webhook".into()),
            description_md: None,
            state: None,
            priority: Some(1),
            needs_user_input: Some(true),
            sort_order: None,
            labels: None,
            blocked_by: None,
            blocks: None,
        },
    )
    .unwrap();
    assert_eq!(iss7.identifier, "CD-7");
    assert_eq!(iss7.state, "blocked");
    assert!(iss7.labels.iter().any(|l| l == "user input"));

    let iss8 = repo::save_issue(
        db,
        &SaveIssueInput {
            id: None,
            identifier: None,
            project_id: Some("proj-cd".into()),
            milestone_id: None,
            parent_id: None,
            title: Some("Deploy billing worker".into()),
            description_md: None,
            state: Some("todo".into()),
            priority: Some(2),
            needs_user_input: None,
            sort_order: None,
            labels: None,
            blocked_by: Some(vec!["CD-7".into()]),
            blocks: None,
        },
    )
    .unwrap();
    assert_eq!(iss8.identifier, "CD-8");

    let triage_res = triage::auto_triage_user_input(db).unwrap();
    assert!(triage_res.moved_to_blocked.iter().any(|v| v == "CD-8"));
    assert!(triage_res.moved_to_in_review.iter().any(|v| v == "CD-5"));

    let cmt = repo::add_comment(
        db,
        &AddCommentInput {
            issue_id: "CD-7".into(),
            author: Some("Agent".into()),
            body_md: "Waiting on Stripe secret".into(),
        },
    )
    .unwrap();
    assert_eq!(cmt.author, "Agent");

    let detail = repo::get_issue(db, "CD-7").unwrap();
    assert_eq!(detail.comments.len(), 1);

    let ks = repo::update_killswitches(
        db,
        &KillswitchInput {
            scanner_paused: Some(true),
            outbound_paused: None,
        },
    )
    .unwrap();
    assert!(ks.scanner_paused);
    assert!(!ks.outbound_paused);

    let telem = telemetry::get_telemetry(db).await.unwrap();
    assert_eq!(telem.mode, "local_fallback");
    assert_eq!(telem.stripe_mrr_usd, 640.0);
    assert!(telem.killswitches.scanner_paused);

    let bundle: LinearBundle = serde_json::from_value(json!({
        "projects": [{ "key": "MAI", "name": "SignalProof" }],
        "issues": [
            { "identifier": "MAI-124", "project_key": "MAI", "title": "Root epic", "state": "In Progress" },
            { "identifier": "MAI-125", "project_key": "MAI", "title": "Child task", "parent_identifier": "MAI-124", "blocked_by": ["MAI-124"] }
        ]
    }))
    .unwrap();
    let import_res = import::import_linear_bundle(db, &bundle).unwrap();
    assert_eq!(import_res.issues_upserted, 2);
    assert_eq!(import_res.relations_upserted, 1);

    let mai_issues = repo::list_issues(
        db,
        &IssueFilter {
            search: Some("MAI-125".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(mai_issues.len(), 1);
    assert_eq!(mai_issues[0].blocked_by.len(), 1);
}

#[test]
fn mcp_jsonrpc_roundtrip() {
    let tmp = TempDb::new();

    let init = mcp::handle_jsonrpc(
        &tmp.db,
        json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }),
    );
    assert!(!init.mutated);
    assert_eq!(
        init.response.unwrap()["result"]["serverInfo"]["name"],
        "commanddesk-mcp"
    );

    let notif = mcp::handle_jsonrpc(
        &tmp.db,
        json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
    );
    assert!(notif.response.is_none());

    let tools = mcp::handle_jsonrpc(
        &tmp.db,
        json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }),
    );
    assert_eq!(
        tools.response.unwrap()["result"]["tools"]
            .as_array()
            .unwrap()
            .len(),
        10
    );

    let created = mcp::handle_jsonrpc(
        &tmp.db,
        json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "save_issue",
                "arguments": {
                    "title": "Verify MCP roundtrip",
                    "labels": ["user input"]
                }
            }
        }),
    );
    assert!(created.mutated);
    let created_resp = created.response.unwrap();
    assert_eq!(created_resp["result"]["isError"], false);
    assert_eq!(
        created_resp["result"]["structuredContent"]["state"],
        "blocked"
    );

    let direct_run = mcp::handle_jsonrpc(
        &tmp.db,
        json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "log_agent_run",
            "params": {
                "runner_name": "overnight-runner",
                "iteration": 1,
                "status": "passed",
                "tests_passed": 12,
                "tests_failed": 0,
                "duration_ms": 420,
                "summary": "All checks green"
            }
        }),
    );
    assert!(direct_run.mutated);
    assert_eq!(
        direct_run.response.unwrap()["result"]["structuredContent"]["runner_name"],
        "overnight-runner"
    );

    let list_proj = mcp::handle_jsonrpc(
        &tmp.db,
        json!({ "jsonrpc": "2.0", "id": 5, "method": "list_projects", "params": {} }),
    );
    assert!(!list_proj.mutated);
    let proj_resp = list_proj.response.unwrap();
    assert_eq!(proj_resp["result"]["isError"], false);
    assert!(!proj_resp["result"]["structuredContent"]
        .as_array()
        .unwrap()
        .is_empty());
}
