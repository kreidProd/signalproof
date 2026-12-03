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

export type WorkspaceSlug = 'signalproof' | 'reboot-ops';

export type RebootTab =
  | 'overview'
  | 'client_profile'
  | 'onboarding_tracking'
  | 'ads_sop'
  | 'seo_sop'
  | 'coo'
  | 'cro'
  | 'intel'
  | 'ml_optimizer'
  | 'moneyball'
  | 'approvals'
  | 'component_sheet';

export interface IntelLesson {
  id: string;
  client_key: string;
  scope: string;
  lesson: string;
  decision_it_changes: string;
  outcome: string;
  created_at: string;
}

export interface IntelResearchJob {
  id: string;
  client_key: string;
  kind: string;
  status: string;
  due_at: string;
  gaps: string;
  created_at: string;
}

export interface IntelHypothesis {
  id: string;
  client_key: string;
  niche: string;
  statement: string;
  caveat: string;
  strength: string;
  status: string;
  observed_at: string;
}

export interface NotificationRule {
  trigger_key: string;
  seat: string;
  name: string;
  level: string;
  frequency: string;
  enabled: boolean;
}

export interface RebootIntelPayload {
  mode: 'live' | 'local_fallback' | string;
  working_lessons: IntelLesson[];
  not_working_lessons: IntelLesson[];
  research_jobs: IntelResearchJob[];
  hypotheses: IntelHypothesis[];
  notification_rules: NotificationRule[];
}

export interface RooferMonteCarlo {
  client_key: string;
  trials: number;
  p10_inspections: number;
  p50_inspections: number;
  p90_inspections: number;
  p10_spend_usd: number;
  p50_spend_usd: number;
  p90_spend_usd: number;
  p50_cpi_usd: number | null;
  hit_goal_prob_pct: number;
  risk_band: string;
}

export interface CroMonteCarlo {
  trials: number;
  p10_closed: number;
  p50_closed: number;
  p90_closed: number;
  p10_mrr_usd: number;
  p50_mrr_usd: number;
  p90_mrr_usd: number;
  p50_setup_fees_usd: number;
  hit_target_prob_pct: number;
}

export interface RebootClientRow {
  client_id: string;
  display_name: string;
  market: string | null;
  active: boolean;
  goal_target: number | null;
  goal_window: string | null;
  inspections: number | null;
  expected_inspections: number | null;
  pace_pct: number | null;
  spend: number | null;
  leads: number | null;
  showed: number | null;
  signed: number | null;
  cost_per_inspection: number | null;
  crm_source: string | null;
  health: string;
  next_action: string;
  storm_enabled: boolean;
  monte_carlo: RooferMonteCarlo;
}

export interface RebootOverviewKpis {
  active_clients: number;
  total_clients: number;
  total_spend_usd: number | null;
  total_leads: number | null;
  total_inspections: number | null;
  total_signed: number | null;
  avg_cpi_usd: number | null;
  pending_approvals: number;
  open_incidents: number;
  cro_book_rate_pct: number | null;
  cro_mrr_p50_usd: number;
}

export interface RebootOverviewPayload {
  mode: 'live' | 'local_fallback';
  synced_at: string;
  kpis: RebootOverviewKpis;
  clients: RebootClientRow[];
  cro_forecast: CroMonteCarlo;
}

export interface SopCheckItem {
  name: string;
  status: string;
  detail: string;
}

export interface SopPacket {
  summary?: string;
  hard_stop_reason?: string;
  checks?: SopCheckItem[];
}

export interface SopGateItem {
  id: string;
  client_key: string;
  sop_kind: 'ads' | 'seo';
  stage_key: string;
  stage_order: number;
  title: string;
  status: 'locked' | 'ready_readonly' | 'running_readonly' | 'awaiting_gate' | 'approved' | 'blocked';
  hard_stop_reason: string;
  packet: SopPacket;
  decided_by: string | null;
  decided_at: string | null;
  updated_at: string;
}

export interface SopRunItem {
  id: string;
  client_key: string;
  sop_kind: 'ads' | 'seo';
  stage_key: string;
  mode: string;
  status: string;
  summary: string;
  created_at: string;
}

export interface SopCheckpointCard {
  id: string;
  client_key: string;
  sop_kind: 'ads' | 'seo';
  checkpoint_key: string;
  checkpoint_order: number;
  label: string;
  target_date: string;
  captured: boolean;
  measures_captured: number;
  measures_total: number;
  metrics: Record<string, string>;
  updated_at: string;
}

export interface ScorecardRow {
  measure: string;
  day_0: string;
  day_14: string;
  day_30: string;
  day_60: string;
  day_90: string;
  goal: string;
}

export interface RebootSopsPayload {
  gates: SopGateItem[];
  recent_runs: SopRunItem[];
  checkpoints: SopCheckpointCard[];
  scorecard: ScorecardRow[];
}

export interface RebootAgent {
  key: string;
  name: string;
  side: string;
  pod: string;
  role: string;
  mode: string;
  model: string | null;
}

export interface RebootHeartbeat {
  job: string;
  expected_every: string;
  last_run_at: string | null;
  last_ok_at: string | null;
  last_status: string;
  is_incident: boolean;
}

export interface RebootChangeLog {
  id: string;
  client_key: string;
  kind: string;
  origin: string;
  verdict: string | null;
  success_score: number | null;
  effective_date: string | null;
  actor: string | null;
}

export interface RebootStormClient {
  client_key: string;
  display_name: string;
  enabled: boolean;
  auto_apply: boolean;
  counties: string[];
  budget_multiplier: number | null;
}

export interface RebootCooPayload {
  mode: 'live' | 'local_fallback';
  synced_at: string;
  agents: RebootAgent[];
  heartbeats: RebootHeartbeat[];
  change_log: RebootChangeLog[];
  storm_clients: RebootStormClient[];
  open_incidents: number;
}

export interface CroFunnelMetrics {
  connects: number;
  booked: number;
  showed: number;
  closed: number;
  book_rate_pct: number;
  show_rate_pct: number;
  close_rate_pct: number;
}

export interface CroStageCount {
  stage: string;
  count: number;
  total_value_usd: number;
}

export interface RebootCroPayload {
  mode: 'live' | 'local_fallback';
  synced_at: string;
  funnel: CroFunnelMetrics;
  over_1m_count: number;
  under_1m_count: number;
  active_pipeline_usd: number;
  stage_counts: CroStageCount[];
  monte_carlo: CroMonteCarlo;
}

export interface RebootApprovalItem {
  id: string;
  client_key: string;
  kind: string;
  action_hash: string;
  status: string;
  ui_state: 'Needs Kendall' | 'Approved' | 'Declined' | 'Stale' | 'Applied';
  confidence: number | null;
  explanation: string;
  predicted_impact: string | null;
  requested_by: string | null;
  decided_by: string | null;
  decided_at: string | null;
  expires_at: string | null;
  decline_reason: string | null;
  action_preview: string;
}

export interface RebootAgentRunItem {
  id: string;
  agent_key: string;
  client_key: string | null;
  mode: string;
  status: string;
  job: string | null;
  created_at: string;
  finished_at: string | null;
  summary: string;
}

export interface RebootApprovalsPayload {
  mode: 'live' | 'local_fallback';
  synced_at: string;
  approvals: RebootApprovalItem[];
  agent_runs: RebootAgentRunItem[];
}

export interface CompletenessItem {
  key: string;
  label: string;
  category: string;
  present: boolean;
  value: string | null;
  action_hint: string;
}

export interface OnboardingTaskItem {
  task_key: string;
  owner: string;
  status: string;
  waiting_on: string | null;
}

export interface HealthAudit {
  overall_status: 'Healthy' | 'Needs Attention' | 'At Risk' | string;
  have_count: number;
  missing_count: number;
  behind_targets: string[];
  on_target: string[];
  missing_items: string[];
}

export interface ClientChatMessage {
  id: string;
  client_key: string;
  role: 'user' | 'assistant' | string;
  body_md: string;
  created_at: string;
}

export interface AdsRsaItem {
  campaign: string;
  ad_group: string;
  status: string;
  ad_strength: string;
  h1_only_compliant: boolean;
  display_url?: string;
  descriptions?: string[];
  headlines: { text: string; pinned: string | null }[];
}

export interface AdsKeywordItem {
  keyword: string;
  match_type: string;
  status: string;
  quality_score: number | null;
  impressions: number;
  clicks: number;
  ctr_pct: number;
  cost_usd: number;
  conversions: number;
  cpa_usd: number | null;
}

export interface AdsDetailPayload {
  connected: boolean;
  customer_id: string | null;
  status_note: string;
  rsas: AdsRsaItem[];
  keywords: AdsKeywordItem[];
}

export interface Ga4Payload {
  connected: boolean;
  property_id: string | null;
  status_note: string;
  sessions_30d: number | null;
  users_30d: number | null;
  conversions_30d: number | null;
  engagement_rate_pct: number | null;
  top_pages: string[];
}

export interface ClarityPayload {
  connected: boolean;
  project_id: string | null;
  status_note: string;
  sessions_3d: number | null;
  dead_click_pct: number | null;
  rage_click_pct: number | null;
  quickback_pct: number | null;
  scroll_depth_pct: number | null;
}

export interface BingPayload {
  connected: boolean;
  site_url: string | null;
  status_note: string;
  clicks_7d: number | null;
  impressions_7d: number | null;
  indexed_pages: number | null;
}

export interface ClientActionItem {
  id: string;
  lane: string;
  title: string;
  detail: string;
  status: string;
}

export interface ClientOpsLanes {
  coo_doing: ClientActionItem[];
  cro_doing: ClientActionItem[];
  needs_me: ClientActionItem[];
  autonomous_no_me: ClientActionItem[];
  blocked: ClientActionItem[];
}

export interface ClientProfilePayload {
  mode: 'live' | 'local_fallback';
  client: RebootClientRow;
  completeness: CompletenessItem[];
  onboarding_tasks: OnboardingTaskItem[];
  health_audit: HealthAudit;
  ops_lanes: ClientOpsLanes;
  ads_checkpoints: SopCheckpointCard[];
  seo_checkpoints: SopCheckpointCard[];
  ads_gates: SopGateItem[];
  seo_gates: SopGateItem[];
  ads_detail: AdsDetailPayload;
  ga4: Ga4Payload;
  clarity: ClarityPayload;
  bing: BingPayload;
  chat_history: ClientChatMessage[];
}

export interface MlWeights {
  target_net_margin: number;
  weekly_budget_cap: number;
  min_waste_spend: number;
  gamma: number;
  risk_aversion: number;
  min_cluster_size: number;
  lookback_days: number;
  model_backend: 'lightgbm' | 'xgboost' | string;
  colab_gpu: 'T4' | 'L4' | string;
}

export interface MlRunState {
  run_id: string;
  org_id: string | null;
  status: 'idle' | 'running' | 'succeeded' | 'failed' | 'stopped' | string;
  mode: string;
  stage: number;
  stage_label: string;
  started_at: string | null;
  finished_at: string | null;
  exit_code: number | null;
  log_lines: string[];
}

export interface MlOrgAccount {
  org_id: string;
  client_id: string;
  google_ads_customer_id: string;
  is_active: boolean;
  weights: MlWeights;
}

export interface MlReportSummary {
  id: string;
  org_id: string;
  run_date: string;
  lookback_days: number;
  approval_status: string;
  applied_at: string | null;
  backend: string;
  close_roc_auc: number;
  profit_mae_usd: number;
  scored_leads: number;
  waste_clusters: number;
  bid_shifts: number;
  market_allocations: number;
  report_markdown: string;
}

export interface MlTrainingProgress {
  search_term_rows: number;
  total_leads: number;
  closed_jobs: number;
  min_leads_for_gbdt: number;
  min_closed_for_gbdt: number;
  gbdt_ready: boolean;
}

export interface MlStatusPayload {
  mode: 'live' | 'local_fallback' | string;
  accounts: MlOrgAccount[];
  selected_org_id: string;
  weights: MlWeights;
  progress: MlTrainingProgress;
  reports: MlReportSummary[];
  run_state: MlRunState;
}

export interface MarketSimResult {
  market_geo: string;
  current_weekly_spend_usd: number;
  simulated_weekly_spend_usd: number;
  delta_usd: number;
  p10_net_profit_usd: number;
  p50_net_profit_usd: number;
  p90_net_profit_usd: number;
  expected_net_profit_usd: number;
  prob_profitable_pct: number;
  verdict: 'Working' | 'Watch' | 'Not Working' | string;
}

export interface ScenarioComparisonRow {
  scenario: string;
  label: string;
  total_spend_usd: number;
  p10_net_profit_usd: number;
  p50_net_profit_usd: number;
  p90_net_profit_usd: number;
  expected_net_profit_usd: number;
  prob_profitable_pct: number;
}

export interface MlSimulationPayload {
  scenario: string;
  scenario_label: string;
  trials: number;
  elapsed_ms: number;
  total_spend_usd: number;
  p10_net_profit_usd: number;
  p50_net_profit_usd: number;
  p90_net_profit_usd: number;
  expected_net_profit_usd: number;
  prob_profitable_pct: number;
  markets: MarketSimResult[];
  comparisons: ScenarioComparisonRow[];
}

export interface KeywordProjectionRow {
  search_term: string;
  campaign_name: string;
  market_geo: string;
  clicks: number;
  spend_usd: number;
  crm_leads: number;
  closed_jobs: number;
  net_profit_usd: number;
  projected_30d_spend_usd: number;
  projected_30d_profit_usd: number;
  verdict: 'Working' | 'Watch' | 'Wasting' | string;
}

export interface ChannelTotalityRow {
  channel: string;
  leads: number;
  won_or_completed: number;
  revenue_usd: number;
  share_pct: number;
}

export interface MlKeywordProjectionsPayload {
  org_id: string;
  total_terms: number;
  working_count: number;
  watch_count: number;
  wasting_count: number;
  keywords: KeywordProjectionRow[];
  channels: ChannelTotalityRow[];
}

export interface BqImpressionShareRow {
  customer_id: string;
  campaign_id: string;
  campaign_name: string;
  campaign_status: string;
  spend_usd: number;
  avg_search_is: number | null;
  avg_lost_is_budget: number | null;
  avg_lost_is_rank: number | null;
  avg_search_top_is: number | null;
  avg_search_abs_top_is: number | null;
  scaling_diagnosis: string;
  synced_at: string;
}

export interface BqZipEquityRow {
  customer_id: string;
  campaign_id: string;
  geo_target_resource: string;
  location_type: string;
  impressions: number;
  clicks: number;
  spend_usd: number;
  conversions: number;
  avg_zip_home_value_usd: number | null;
  avg_zip_home_upper_quartile_usd: number | null;
  avg_zip_mortgaged_units: number | null;
  synced_at: string;
}

export interface BqPaidOrganicRow {
  query_norm: string;
  paid_clicks: number;
  paid_spend_usd: number;
  paid_conversions: number;
  organic_clicks: number;
  organic_impressions: number;
  avg_organic_pos: number | null;
  cross_channel_action: string;
  synced_at: string;
}

export interface BqDiagnosticsPayload {
  impression_share: BqImpressionShareRow[];
  zip_equity: BqZipEquityRow[];
  paid_organic: BqPaidOrganicRow[];
  last_synced_at: string | null;
}

export interface VpsJobStatus {
  unit: string;
  service: string;
  next_run: string;
  last_run: string;
  active_state: string;
  sub_state: string;
  result: string;
}

export interface VpsJobsPayload {
  host: string;
  available: boolean;
  synced_at: string;
  jobs: VpsJobStatus[];
}

export interface VpsTriggerResult {
  unit: string;
  ok: boolean;
  message: string;
}

export interface VpsLogsPayload {
  unit: string;
  lines: string[];
}
