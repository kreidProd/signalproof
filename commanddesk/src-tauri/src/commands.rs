use tauri::State;

use crate::db::AppDatabase;
use crate::import::{self, ImportResult, LinearBundle};
use crate::models::{
    AddCommentInput, AgentRun, BootstrapPayload, Comment, Issue, IssueDetail, KillswitchInput,
    Killswitches, Label, LogAgentRunInput, Milestone, Project, SaveIssueInput, SaveMilestoneInput,
    SaveProjectInput, TelemetryPayload, TriageResult,
};
use crate::repo::{self, IssueFilter};
use crate::{telemetry, triage};

#[tauri::command]
pub fn get_bootstrap(db: State<'_, AppDatabase>) -> Result<BootstrapPayload, String> {
    repo::get_bootstrap(&db)
}

#[tauri::command]
pub fn list_projects(db: State<'_, AppDatabase>) -> Result<Vec<Project>, String> {
    repo::list_projects(&db)
}

#[tauri::command]
pub fn save_project(
    db: State<'_, AppDatabase>,
    input: SaveProjectInput,
) -> Result<Project, String> {
    repo::save_project(&db, &input)
}

#[tauri::command]
pub fn list_milestones(
    db: State<'_, AppDatabase>,
    project_id: Option<String>,
) -> Result<Vec<Milestone>, String> {
    repo::list_milestones(&db, project_id.as_deref())
}

#[tauri::command]
pub fn save_milestone(
    db: State<'_, AppDatabase>,
    input: SaveMilestoneInput,
) -> Result<Milestone, String> {
    repo::save_milestone(&db, &input)
}

#[tauri::command]
pub fn list_labels(db: State<'_, AppDatabase>) -> Result<Vec<Label>, String> {
    repo::list_labels(&db)
}

#[tauri::command]
pub fn list_issues(
    db: State<'_, AppDatabase>,
    filter: Option<IssueFilter>,
) -> Result<Vec<Issue>, String> {
    repo::list_issues(&db, &filter.unwrap_or_default())
}

#[tauri::command]
pub fn get_issue(db: State<'_, AppDatabase>, id: String) -> Result<IssueDetail, String> {
    repo::get_issue(&db, &id)
}

#[tauri::command]
pub fn save_issue(db: State<'_, AppDatabase>, input: SaveIssueInput) -> Result<Issue, String> {
    repo::save_issue(&db, &input)
}

#[tauri::command]
pub fn add_comment(
    db: State<'_, AppDatabase>,
    input: AddCommentInput,
) -> Result<Comment, String> {
    repo::add_comment(&db, &input)
}

#[tauri::command]
pub fn auto_triage_user_input(db: State<'_, AppDatabase>) -> Result<TriageResult, String> {
    triage::auto_triage_user_input(&db)
}

#[tauri::command]
pub fn list_agent_runs(db: State<'_, AppDatabase>) -> Result<Vec<AgentRun>, String> {
    repo::list_agent_runs(&db, 50)
}

#[tauri::command]
pub fn log_agent_run(
    db: State<'_, AppDatabase>,
    input: LogAgentRunInput,
) -> Result<AgentRun, String> {
    repo::log_agent_run(&db, &input)
}

#[tauri::command]
pub async fn get_telemetry(db: State<'_, AppDatabase>) -> Result<TelemetryPayload, String> {
    telemetry::get_telemetry(&db).await
}

#[tauri::command]
pub fn update_killswitches(
    db: State<'_, AppDatabase>,
    input: KillswitchInput,
) -> Result<Killswitches, String> {
    repo::update_killswitches(&db, &input)
}

#[tauri::command]
pub fn import_linear_bundle(
    db: State<'_, AppDatabase>,
    bundle: LinearBundle,
) -> Result<ImportResult, String> {
    import::import_linear_bundle(&db, &bundle)
}
