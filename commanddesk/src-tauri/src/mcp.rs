use serde_json::{json, Value};

use crate::db::AppDatabase;
use crate::models::{
    AddCommentInput, LogAgentRunInput, SaveIssueInput, SaveMilestoneInput, SaveProjectInput,
};
use crate::repo::{self, IssueFilter};
use crate::triage;

pub struct McpOutcome {
    pub response: Option<Value>,
    pub mutated: bool,
}

const DIRECT_TOOLS: &[&str] = &[
    "list_projects",
    "save_project",
    "list_milestones",
    "save_milestone",
    "list_issues",
    "get_issue",
    "save_issue",
    "add_comment",
    "auto_triage_user_input",
    "log_agent_run",
];

pub fn handle_jsonrpc(db: &AppDatabase, req: Value) -> McpOutcome {
    let id = req.get("id").cloned();
    let method = req
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    if method == "notifications/initialized" || (id.is_none() && method.starts_with("notifications/"))
    {
        return McpOutcome {
            response: None,
            mutated: false,
        };
    }

    let (resp, mutated) = match route_method(db, &method, params) {
        Ok((val, m)) => (jsonrpc_ok(id, val), m),
        Err((code, msg)) => (jsonrpc_err(id, code, msg), false),
    };
    McpOutcome {
        response: Some(resp),
        mutated,
    }
}

fn route_method(
    db: &AppDatabase,
    method: &str,
    params: Value,
) -> Result<(Value, bool), (i64, String)> {
    match method {
        "initialize" => Ok((initialize_result(), false)),
        "ping" => Ok((json!({}), false)),
        "tools/list" => Ok((json!({ "tools": tool_definitions() }), false)),
        "tools/call" => handle_tools_call(db, params),
        m if DIRECT_TOOLS.contains(&m) => Ok(execute_tool_wrapped(db, m, params)),
        _ => Err((-32601, format!("method not found: {method}"))),
    }
}

fn initialize_result() -> Value {
    json!({
        "protocolVersion": "2024-11-05",
        "capabilities": { "tools": {} },
        "serverInfo": {
            "name": "commanddesk-mcp",
            "version": "0.1.0"
        }
    })
}

fn handle_tools_call(
    db: &AppDatabase,
    params: Value,
) -> Result<(Value, bool), (i64, String)> {
    let name = params
        .get("name")
        .and_then(Value::as_str)
        .ok_or((-32602, "missing tool name".to_string()))?;
    if !DIRECT_TOOLS.contains(&name) {
        return Err((-32601, format!("unknown tool: {name}")));
    }
    let args = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    Ok(execute_tool_wrapped(db, name, args))
}

fn execute_tool_wrapped(db: &AppDatabase, name: &str, args: Value) -> (Value, bool) {
    match dispatch_tool(db, name, args) {
        Ok((val, mutated)) => {
            let text = serde_json::to_string_pretty(&val).unwrap_or_else(|_| "{}".to_string());
            let payload = json!({
                "content": [{ "type": "text", "text": text }],
                "structuredContent": val,
                "isError": false
            });
            (payload, mutated)
        }
        Err(err) => {
            let payload = json!({
                "content": [{ "type": "text", "text": err }],
                "isError": true
            });
            (payload, false)
        }
    }
}

fn dispatch_tool(db: &AppDatabase, name: &str, args: Value) -> Result<(Value, bool), String> {
    match name {
        "list_projects" => Ok((to_val(repo::list_projects(db)?)?, false)),
        "save_project" => {
            let input: SaveProjectInput = from_val(args)?;
            Ok((to_val(repo::save_project(db, &input)?)?, true))
        }
        "list_milestones" => {
            let pid = args.get("project_id").and_then(Value::as_str);
            Ok((to_val(repo::list_milestones(db, pid)?)?, false))
        }
        "save_milestone" => {
            let input: SaveMilestoneInput = from_val(args)?;
            Ok((to_val(repo::save_milestone(db, &input)?)?, true))
        }
        "list_issues" => {
            let filter: IssueFilter = from_val(args)?;
            Ok((to_val(repo::list_issues(db, &filter)?)?, false))
        }
        "get_issue" => {
            let id = args
                .get("id")
                .or_else(|| args.get("identifier"))
                .and_then(Value::as_str)
                .ok_or_else(|| "missing id or identifier".to_string())?;
            Ok((to_val(repo::get_issue(db, id)?)?, false))
        }
        "save_issue" => {
            let input: SaveIssueInput = from_val(args)?;
            Ok((to_val(repo::save_issue(db, &input)?)?, true))
        }
        "add_comment" => {
            let input: AddCommentInput = from_val(args)?;
            Ok((to_val(repo::add_comment(db, &input)?)?, true))
        }
        "auto_triage_user_input" => {
            Ok((to_val(triage::auto_triage_user_input(db)?)?, true))
        }
        "log_agent_run" => {
            let input: LogAgentRunInput = from_val(args)?;
            Ok((to_val(repo::log_agent_run(db, &input)?)?, true))
        }
        _ => Err(format!("unknown tool: {name}")),
    }
}

fn from_val<T: serde::de::DeserializeOwned>(val: Value) -> Result<T, String> {
    let normalized = if val.is_null() { json!({}) } else { val };
    serde_json::from_value(normalized).map_err(|e| format!("invalid arguments: {e}"))
}

fn to_val<T: serde::Serialize>(v: T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

fn jsonrpc_ok(id: Option<Value>, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id.unwrap_or(Value::Null),
        "result": result
    })
}

fn jsonrpc_err(id: Option<Value>, code: i64, message: String) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id.unwrap_or(Value::Null),
        "error": { "code": code, "message": message }
    })
}

fn tool_definitions() -> Vec<Value> {
    vec![
        tool_def("list_projects", "List all projects in CommandDesk", json!({ "type": "object", "properties": {} })),
        tool_def("save_project", "Create or update a project", json!({
            "type": "object",
            "required": ["name"],
            "properties": {
                "id": { "type": "string" },
                "key": { "type": "string" },
                "name": { "type": "string" },
                "description": { "type": "string" },
                "color": { "type": "string" },
                "status": { "type": "string" },
                "sort_order": { "type": "integer" }
            }
        })),
        tool_def("list_milestones", "List milestones with computed issue progress", json!({
            "type": "object",
            "properties": { "project_id": { "type": "string" } }
        })),
        tool_def("save_milestone", "Create or update a sprint milestone (defaults target_date to start_date + 14 days)", json!({
            "type": "object",
            "required": ["project_id", "name", "start_date"],
            "properties": {
                "id": { "type": "string" },
                "project_id": { "type": "string" },
                "sprint_number": { "type": "integer" },
                "name": { "type": "string" },
                "start_date": { "type": "string" },
                "target_date": { "type": "string" },
                "status": { "type": "string" },
                "description": { "type": "string" }
            }
        })),
        tool_def("list_issues", "List issues with optional filters", json!({
            "type": "object",
            "properties": {
                "project_id": { "type": "string" },
                "state": { "type": "string" },
                "milestone_id": { "type": "string" },
                "search": { "type": "string" }
            }
        })),
        tool_def("get_issue", "Get full issue details, comments, and sub-issues by UUID or identifier", json!({
            "type": "object",
            "properties": {
                "id": { "type": "string" },
                "identifier": { "type": "string" }
            }
        })),
        tool_def("save_issue", "Create or update an issue with labels, user-input blocking, and relations", json!({
            "type": "object",
            "properties": {
                "id": { "type": "string" },
                "identifier": { "type": "string" },
                "project_id": { "type": "string" },
                "milestone_id": { "type": "string" },
                "parent_id": { "type": "string" },
                "title": { "type": "string" },
                "description_md": { "type": "string" },
                "state": { "type": "string" },
                "priority": { "type": "integer" },
                "needs_user_input": { "type": "boolean" },
                "sort_order": { "type": "number" },
                "labels": { "type": "array", "items": { "type": "string" } },
                "blocked_by": { "type": "array", "items": { "type": "string" } },
                "blocks": { "type": "array", "items": { "type": "string" } }
            }
        })),
        tool_def("add_comment", "Add a markdown comment to an issue", json!({
            "type": "object",
            "required": ["issue_id", "body_md"],
            "properties": {
                "issue_id": { "type": "string" },
                "author": { "type": "string" },
                "body_md": { "type": "string" }
            }
        })),
        tool_def("auto_triage_user_input", "Propagate user-input blockers and move unblocked unfinished issues to in_review", json!({
            "type": "object",
            "properties": {}
        })),
        tool_def("log_agent_run", "Record an autonomous runner iteration in SQLite", json!({
            "type": "object",
            "required": ["runner_name", "iteration", "status", "tests_passed", "tests_failed", "duration_ms", "summary"],
            "properties": {
                "runner_name": { "type": "string" },
                "iteration": { "type": "integer" },
                "status": { "type": "string" },
                "tests_passed": { "type": "integer" },
                "tests_failed": { "type": "integer" },
                "visual_score": { "type": "number" },
                "duration_ms": { "type": "integer" },
                "summary": { "type": "string" },
                "issue_id": { "type": "string" }
            }
        })),
    ]
}

fn tool_def(name: &str, description: &str, input_schema: Value) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": input_schema
    })
}
