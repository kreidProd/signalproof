import { invoke } from '@tauri-apps/api/core';
import type {
  BootstrapPayload,
  ClientChatMessage,
  ClientProfilePayload,
  Comment,
  Issue,
  IssueDetail,
  IssueState,
  Killswitches,
  Milestone,
  MilestoneStatus,
  MlKeywordProjectionsPayload,
  BqDiagnosticsPayload,
  MlRunState,
  MlSimulationPayload,
  MlStatusPayload,
  MlWeights,
  RebootIntelPayload,
  NotificationRule,
  RebootApprovalsPayload,
  RebootCooPayload,
  RebootCroPayload,
  RebootOverviewPayload,
  RebootSopsPayload,
  SopCheckpointCard,
  SopGateItem,
  TelemetryPayload,
  TriageResult,
  VpsJobsPayload,
  VpsLogsPayload,
  VpsTriggerResult,
} from '../types/domain';

export interface CreateIssueInput {
  project_id: string;
  milestone_id?: string | null;
  parent_id?: string | null;
  title: string;
  description_md?: string;
  state?: IssueState;
  priority?: number;
  needs_user_input?: boolean;
  labels?: string[];
  blocked_by?: string[];
}

export interface UpdateIssueInput {
  title?: string;
  description_md?: string;
  state?: IssueState;
  priority?: number;
  needs_user_input?: boolean;
  milestone_id?: string | null;
  parent_id?: string | null;
  labels?: string[];
  blocked_by?: string[];
  sort_order?: number;
}

export interface CreateMilestoneInput {
  project_id: string;
  name: string;
  start_date: string;
  target_date: string;
  status?: MilestoneStatus;
  description?: string;
}

export interface UpdateMilestoneInput {
  name?: string;
  start_date?: string;
  target_date?: string;
  status?: MilestoneStatus;
  description?: string;
}

const API_TOKEN_KEY = 'commanddesk_api_token';
const REMOTE_URL_KEY = 'commanddesk_remote_url';

export class UnauthorizedError extends Error {
  constructor() {
    super('Unauthorized');
    this.name = 'UnauthorizedError';
  }
}

export function getStoredApiToken(): string {
  try {
    return localStorage.getItem(API_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setStoredApiToken(token: string): void {
  try {
    localStorage.setItem(API_TOKEN_KEY, token);
  } catch {
    // Ignore storage errors.
  }
}

function getBaseUrl(): string {
  try {
    const remote = localStorage.getItem(REMOTE_URL_KEY)?.trim().replace(/\/+$/, '');
    if (remote) return remote;
  } catch {
    // Ignore storage errors.
  }
  return isTauriRuntime() ? 'http://127.0.0.1:4141' : '';
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function resolveHttpUrl(path: string): string {
  const base = getBaseUrl();
  if (base && path.startsWith('/')) {
    return `${base}${path}`;
  }
  return path;
}

async function httpRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredApiToken().trim();
  const authHeader: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const res = await fetch(resolveHttpUrl(path), {
    headers: { 'Content-Type': 'application/json', ...authHeader, ...(init?.headers ?? {}) },
    ...init,
  });
  if (res.status === 401) {
    throw new UnauthorizedError();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `HTTP ${res.status} on ${path}`);
  }
  return (await res.json()) as T;
}

async function transport<T>(
  tauriCmd: string,
  tauriArgs: Record<string, unknown>,
  httpPath: string,
  httpInit?: RequestInit,
): Promise<T> {
  if (isTauriRuntime()) {
    return invoke<T>(tauriCmd, tauriArgs);
  }
  return httpRequest<T>(httpPath, httpInit);
}

export const api = {
  bootstrap(): Promise<BootstrapPayload> {
    return transport('get_bootstrap', {}, '/api/bootstrap');
  },

  getIssueDetail(issueId: string): Promise<IssueDetail> {
    return transport('get_issue', { id: issueId }, `/api/issues/${encodeURIComponent(issueId)}`);
  },

  createIssue(input: CreateIssueInput): Promise<Issue> {
    return transport('save_issue', { input }, '/api/issues', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateIssue(issueId: string, patch: UpdateIssueInput): Promise<Issue> {
    return transport(
      'save_issue',
      { input: { id: issueId, ...patch } },
      `/api/issues/${encodeURIComponent(issueId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    );
  },

  addComment(issueId: string, bodyMd: string, author = 'kendall'): Promise<Comment> {
    return transport(
      'add_comment',
      { input: { issue_id: issueId, body_md: bodyMd, author } },
      `/api/issues/${encodeURIComponent(issueId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ body_md: bodyMd, author }),
      },
    );
  },

  createMilestone(input: CreateMilestoneInput): Promise<Milestone> {
    return transport('save_milestone', { input }, '/api/milestones', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateMilestone(milestoneId: string, patch: UpdateMilestoneInput): Promise<Milestone> {
    return transport(
      'save_milestone',
      { input: { id: milestoneId, ...patch } },
      '/api/milestones',
      {
        method: 'POST',
        body: JSON.stringify({ id: milestoneId, ...patch }),
      },
    );
  },

  autoTriage(): Promise<TriageResult> {
    return transport('auto_triage_user_input', {}, '/api/triage/auto', { method: 'POST' });
  },

  getTelemetry(): Promise<TelemetryPayload> {
    return transport('get_telemetry', {}, '/api/ops/telemetry');
  },

  setKillswitches(patch: Partial<Killswitches>): Promise<Killswitches> {
    return transport('update_killswitches', { input: patch }, '/api/ops/killswitch', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
  },

  getRebootOverview(): Promise<RebootOverviewPayload> {
    return httpRequest('/api/reboot/overview');
  },

  getRebootSops(): Promise<RebootSopsPayload> {
    return httpRequest('/api/reboot/sops');
  },

  runSopReadonly(input: {
    client_key: string;
    sop_kind: 'ads' | 'seo';
    stage_key: string;
  }): Promise<SopGateItem> {
    return httpRequest('/api/reboot/sops/run-readonly', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  decideSopGate(input: {
    client_key: string;
    sop_kind: 'ads' | 'seo';
    stage_key: string;
    verdict: 'approve' | 'block';
    note?: string;
  }): Promise<SopGateItem> {
    return httpRequest('/api/reboot/sops/gate-decide', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  captureSopCheckpoint(input: {
    client_key: string;
    sop_kind: 'ads' | 'seo';
    checkpoint_key: string;
  }): Promise<SopCheckpointCard> {
    return httpRequest('/api/reboot/sops/capture-checkpoint', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getRebootCoo(): Promise<RebootCooPayload> {
    return httpRequest('/api/reboot/coo');
  },

  getRebootCro(): Promise<RebootCroPayload> {
    return httpRequest('/api/reboot/cro');
  },

  getRebootIntel(): Promise<RebootIntelPayload> {
    return httpRequest('/api/reboot/intel');
  },

  toggleNotificationRule(triggerKey: string, enabled: boolean): Promise<NotificationRule> {
    return httpRequest(`/api/reboot/notification-rules/${encodeURIComponent(triggerKey)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  getRebootApprovals(): Promise<RebootApprovalsPayload> {
    return httpRequest('/api/reboot/approvals');
  },

  decideRebootApproval(
    approvalId: string,
    input: { action_hash: string; verdict: 'approve' | 'decline'; reason?: string },
  ): Promise<{ id: string; status: string; ui_state: string; decided_at: string; mode: string }> {
    return httpRequest(`/api/reboot/approvals/${encodeURIComponent(approvalId)}/decide`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getRebootClientProfile(clientKey: string): Promise<ClientProfilePayload> {
    return httpRequest(`/api/reboot/clients/${encodeURIComponent(clientKey)}/profile`);
  },

  sendClientChat(clientKey: string, message: string): Promise<ClientChatMessage[]> {
    return httpRequest(`/api/reboot/clients/${encodeURIComponent(clientKey)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
  },

  updateRebootClientConfig(
    clientKey: string,
    field: string,
    value: string,
  ): Promise<{ ok: boolean; mode: string; field: string; value: string }> {
    return httpRequest(`/api/reboot/clients/${encodeURIComponent(clientKey)}/config`, {
      method: 'POST',
      body: JSON.stringify({ field, value }),
    });
  },

  getGbpQueue(clientKey: string): Promise<
    Array<{
      id: string;
      client_id: string;
      external_job_id: string | null;
      job_type: string | null;
      what_we_found: string | null;
      photo_urls: string[];
      gbp_post_status: string | null;
      created_at: string | null;
    }>
  > {
    return httpRequest(`/api/reboot/clients/${encodeURIComponent(clientKey)}/gbp-queue`);
  },

  enqueueGbpPost(
    clientKey: string,
    input: {
      post_copy: string;
      cta_type: string;
      photo_base64?: string;
      photo_filename?: string;
      photo_content_type?: string;
      photo_url?: string;
    },
  ): Promise<{
    id: string;
    client_id: string;
    external_job_id: string | null;
    job_type: string | null;
    what_we_found: string | null;
    photo_urls: string[];
    gbp_post_status: string | null;
    created_at: string | null;
  }> {
    return httpRequest(`/api/reboot/clients/${encodeURIComponent(clientKey)}/gbp-queue`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  fetchRebootMlStatus(orgId?: string): Promise<MlStatusPayload> {
    const q = orgId ? `?org_id=${encodeURIComponent(orgId)}` : '';
    return httpRequest(`/api/reboot/ml/status${q}`);
  },

  saveRebootMlWeights(orgId: string, weights: MlWeights): Promise<MlWeights> {
    return httpRequest('/api/reboot/ml/weights', {
      method: 'POST',
      body: JSON.stringify({ org_id: orgId, weights }),
    });
  },

  startRebootMlRun(
    orgId: string,
    mode: 'full' | 'sync_only' | 'dry_run_only' = 'full',
  ): Promise<MlRunState> {
    return httpRequest('/api/reboot/ml/run', {
      method: 'POST',
      body: JSON.stringify({ org_id: orgId, mode }),
    });
  },

  stopRebootMlRun(): Promise<MlRunState> {
    return httpRequest('/api/reboot/ml/stop', { method: 'POST' });
  },

  applyRebootMlReport(orgId: string): Promise<MlRunState> {
    return httpRequest('/api/reboot/ml/apply', {
      method: 'POST',
      body: JSON.stringify({ org_id: orgId }),
    });
  },

  runRebootMlSimulation(
    orgId: string,
    scenario: string,
    weights: MlWeights,
    trials = 10000,
  ): Promise<MlSimulationPayload> {
    return httpRequest('/api/reboot/ml/simulate', {
      method: 'POST',
      body: JSON.stringify({ org_id: orgId, scenario, weights, trials }),
    });
  },

  fetchRebootMlKeywords(orgId: string): Promise<MlKeywordProjectionsPayload> {
    return httpRequest(`/api/reboot/ml/keywords?org_id=${encodeURIComponent(orgId)}`);
  },

  fetchRebootMlBigQuery(): Promise<BqDiagnosticsPayload> {
    return httpRequest('/api/reboot/ml/bigquery');
  },

  fetchRebootVpsJobs(): Promise<VpsJobsPayload> {
    return httpRequest('/api/reboot/vps/jobs');
  },

  triggerRebootVpsJob(unit: string): Promise<VpsTriggerResult> {
    return httpRequest(`/api/reboot/vps/jobs/${encodeURIComponent(unit)}/trigger`, {
      method: 'POST',
    });
  },

  fetchRebootVpsJobLogs(unit: string, lines = 40): Promise<VpsLogsPayload> {
    return httpRequest(
      `/api/reboot/vps/jobs/${encodeURIComponent(unit)}/logs?lines=${encodeURIComponent(String(lines))}`,
    );
  },
};

export function subscribeEvents(onSync: () => void): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => undefined;
  }
  const token = getStoredApiToken().trim();
  const baseUrl = resolveHttpUrl('/api/events');
  const url = token ? `${baseUrl}?token=${encodeURIComponent(token)}` : baseUrl;
  const es = new EventSource(url);
  const handler = () => onSync();
  es.addEventListener('sync', handler);
  es.onmessage = handler;
  es.onerror = () => {
    // EventSource handles automatic reconnects silently.
  };
  return () => {
    es.removeEventListener('sync', handler);
    es.close();
  };
}

export async function notifyNeedsInput(count: number): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const mod = await import('@tauri-apps/plugin-notification');
    let granted = await mod.isPermissionGranted();
    if (!granted) {
      const perm = await mod.requestPermission();
      granted = perm === 'granted';
    }
    if (granted) {
      mod.sendNotification({
        title: 'CommandDesk: Needs Input',
        body: `${count} issue${count === 1 ? '' : 's'} waiting for your decision.`,
      });
    }
  } catch {
    // Notification plugin unavailable or permission denied; fail silently.
  }
}
