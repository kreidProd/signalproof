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
  RebootApprovalsPayload,
  RebootCooPayload,
  RebootCroPayload,
  RebootOverviewPayload,
  RebootSopsPayload,
  SopCheckpointCard,
  SopGateItem,
  TelemetryPayload,
  TriageResult,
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

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function resolveHttpUrl(path: string): string {
  if (isTauriRuntime() && path.startsWith('/')) {
    return `http://127.0.0.1:4141${path}`;
  }
  return path;
}

async function httpRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(resolveHttpUrl(path), {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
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
};

export function subscribeEvents(onSync: () => void): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => undefined;
  }
  const url = isTauriRuntime() ? 'http://127.0.0.1:4141/api/events' : '/api/events';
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
