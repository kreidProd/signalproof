export type IssueState =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'blocked'
  | 'done'
  | 'canceled';

export type MilestoneStatus = 'planned' | 'active' | 'completed';

export interface Workspace {
  id: string;
  slug: string;
  name: string;
  issue_prefix: string;
  next_issue_num: number;
  scanner_paused: boolean;
  outbound_paused: boolean;
  created_at: string;
}

export interface Project {
  id: string;
  workspace_id: string;
  key: string;
  name: string;
  description: string;
  color: string;
  status: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: string;
  project_id: string;
  sprint_number: number;
  name: string;
  start_date: string;
  target_date: string;
  status: MilestoneStatus;
  description: string;
  total_issues: number;
  done_issues: number;
  completion_pct: number;
  created_at: string;
  updated_at: string;
}

export interface Label {
  id: string;
  workspace_id: string;
  name: string;
  color: string;
  created_at: string;
}

export interface Issue {
  id: string;
  identifier: string;
  project_id: string;
  milestone_id: string | null;
  parent_id: string | null;
  title: string;
  description_md: string;
  state: IssueState;
  priority: number;
  needs_user_input: boolean;
  sort_order: number;
  labels: string[];
  blocked_by: string[];
  blocks: string[];
  created_at: string;
  updated_at: string;
}

export interface Comment {
  id: string;
  issue_id: string;
  author: string;
  body_md: string;
  created_at: string;
}

export interface IssueDetail {
  issue: Issue;
  comments: Comment[];
  sub_issues: Issue[];
}

export interface AgentRun {
  id: string;
  runner_name: string;
  iteration: number;
  status: string;
  tests_passed: number;
  tests_failed: number;
  visual_score: number | null;
  duration_ms: number;
  summary: string;
  issue_id: string | null;
  created_at: string;
}

export interface BootstrapPayload {
  workspace: Workspace;
  projects: Project[];
  milestones: Milestone[];
  labels: Label[];
  issues: Issue[];
  agent_runs: AgentRun[];
}

export interface ReinvestmentHeadroom {
  available_usd: number;
  monthly_burn_usd: number;
  safe_cap_usd: number;
  utilization_pct: number;
}

export interface Killswitches {
  scanner_paused: boolean;
  outbound_paused: boolean;
}

export interface WatchdogEvent {
  id: string;
  severity: 'ok' | 'warn' | 'critical';
  component: string;
  message: string;
  created_at: string;
}

export interface TelemetryPayload {
  mode: 'live' | 'local_fallback';
  stripe_mrr_usd: number;
  month1_net_usd: number;
  month1_target_usd: number;
  active_monitored_domains: number;
  daily_scans: number;
  grade_a_hit_rate_pct: number;
  inbox_bounce_rate_pct: number;
  reinvestment_headroom: ReinvestmentHeadroom;
  killswitches: Killswitches;
  watchdog_events: WatchdogEvent[];
  agent_runs: AgentRun[];
}

export interface TriageResult {
  moved_to_blocked: string[];
  moved_to_in_review: string[];
  total_updated: number;
}
