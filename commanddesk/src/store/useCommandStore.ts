import { create } from 'zustand';
import {
  api,
  notifyNeedsInput,
  UnauthorizedError,
  type CreateIssueInput,
  type CreateMilestoneInput,
  type UpdateIssueInput,
} from '../lib/api';
import type { GroupByMode, NavFilter } from '../lib/filterIssues';
import type {
  AgentRun,
  ClientProfilePayload,
  Issue,
  IssueDetail,
  Killswitches,
  Label,
  Milestone,
  Project,
  RebootIntelPayload,
  RebootApprovalsPayload,
  RebootCooPayload,
  RebootCroPayload,
  RebootOverviewPayload,
  RebootSopsPayload,
  RebootTab,
  TelemetryPayload,
  Workspace,
  WorkspaceSlug,
} from '../types/domain';

export type ViewMode = 'list' | 'board';
export type ThemeMode = 'light' | 'dark';
export type ActiveModal =
  | null
  | 'palette'
  | 'quick_create'
  | 'status_picker'
  | 'priority_picker'
  | 'label_picker'
  | 'new_milestone';

const VIEW_MODE_STORAGE_KEY = 'commanddesk.viewMode';
const THEME_STORAGE_KEY = 'commanddesk_theme';
const WORKSPACE_STORAGE_KEY = 'commanddesk.workspace';

function readInitialWorkspace(): WorkspaceSlug {
  try {
    const saved = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (saved === 'reboot-ops' || saved === 'signalproof') return saved;
  } catch {
    // Ignore storage errors.
  }
  if (typeof window !== 'undefined' && window.location.hostname === 'ops.rebootmedia.us') {
    return 'reboot-ops';
  }
  return 'signalproof';
}

function persistWorkspace(slug: WorkspaceSlug): void {
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, slug);
  } catch {
    // Ignore storage errors.
  }
}

function applyThemeDom(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

function readInitialTheme(): ThemeMode {
  let theme: ThemeMode = 'light';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch {
    // Ignore storage errors.
  }
  applyThemeDom(theme);
  return theme;
}

function persistTheme(theme: ThemeMode): void {
  applyThemeDom(theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors.
  }
}

function readInitialViewMode(): ViewMode {
  try {
    const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === 'list' || saved === 'board') return saved;
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return 'list';
}

function persistViewMode(mode: ViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors.
  }
}

function countNeedsInput(issues: Issue[]): number {
  let total = 0;
  for (let i = 0; i < issues.length; i += 1) {
    if (issues[i].needs_user_input) total += 1;
  }
  return total;
}

export interface CommandStoreState {
  workspace: Workspace | null;
  projects: Project[];
  milestones: Milestone[];
  labels: Label[];
  issues: Issue[];
  agentRuns: AgentRun[];
  telemetry: TelemetryPayload | null;
  activeIssueDetail: IssueDetail | null;

  activeNav: NavFilter;
  viewMode: ViewMode;
  theme: ThemeMode;
  groupBy: GroupByMode;
  filterQuery: string;
  selectedIssueId: string | null;
  drawerIssueId: string | null;
  activeModal: ActiveModal;
  toastMessage: string | null;
  loading: boolean;
  errorMessage: string | null;
  authRequired: boolean;
  mobileNavOpen: boolean;

  setAuthRequired: (required: boolean) => void;
  setMobileNavOpen: (open: boolean) => void;

  activeWorkspaceSlug: WorkspaceSlug;
  rebootTab: RebootTab;
  rebootOverview: RebootOverviewPayload | null;
  rebootSops: RebootSopsPayload | null;
  rebootCoo: RebootCooPayload | null;
  rebootCro: RebootCroPayload | null;
  rebootIntel: RebootIntelPayload | null;
  rebootApprovals: RebootApprovalsPayload | null;
  rebootLoading: boolean;
  selectedRebootClient: string | null;
  clientProfile: ClientProfilePayload | null;
  clientProfileCache: Record<string, ClientProfilePayload>;
  clientProfileLoading: boolean;

  setWorkspaceSlug: (slug: WorkspaceSlug) => void;
  setRebootTab: (tab: RebootTab) => void;
  selectRebootClient: (clientKey: string, tab?: RebootTab) => void;
  loadRebootData: () => Promise<void>;
  toggleNotificationRule: (triggerKey: string, enabled: boolean) => Promise<void>;
  loadClientProfile: (clientKey: string) => Promise<void>;
  sendClientChat: (clientKey: string, message: string) => Promise<void>;
  runSopReadonly: (clientKey: string, sopKind: 'ads' | 'seo', stageKey: string) => Promise<void>;
  decideSopGate: (
    clientKey: string,
    sopKind: 'ads' | 'seo',
    stageKey: string,
    verdict: 'approve' | 'block',
  ) => Promise<void>;
  captureSopCheckpoint: (
    clientKey: string,
    sopKind: 'ads' | 'seo',
    checkpointKey: string,
  ) => Promise<void>;
  decideRebootApproval: (
    approvalId: string,
    actionHash: string,
    verdict: 'approve' | 'decline',
    reason?: string,
  ) => Promise<void>;

  setActiveNav: (nav: NavFilter) => void;
  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  toggleTheme: () => void;
  setGroupBy: (groupBy: GroupByMode) => void;
  setFilterQuery: (query: string) => void;
  setSelectedIssueId: (id: string | null) => void;
  openDrawer: (id: string) => Promise<void>;
  closeDrawer: () => void;
  setActiveModal: (modal: ActiveModal) => void;
  showToast: (message: string | null) => void;

  loadBootstrap: (silent?: boolean) => Promise<void>;
  loadTelemetry: () => Promise<void>;
  createIssue: (input: CreateIssueInput) => Promise<Issue | null>;
  updateIssueOptimistic: (issueId: string, patch: UpdateIssueInput) => Promise<void>;
  addComment: (issueId: string, bodyMd: string) => Promise<void>;
  createMilestone: (input: CreateMilestoneInput) => Promise<Milestone | null>;
  runAutoTriage: () => Promise<void>;
  toggleKillswitch: (patch: Partial<Killswitches>) => Promise<void>;
}

async function refreshCoupledState(get: () => CommandStoreState): Promise<void> {
  await get().loadRebootData();
  const activeId = get().clientProfile?.client.client_id ?? get().selectedRebootClient;
  if (activeId) void get().loadClientProfile(activeId);
}

export const useCommandStore = create<CommandStoreState>((set, get) => ({
  workspace: null,
  projects: [],
  milestones: [],
  labels: [],
  issues: [],
  agentRuns: [],
  telemetry: null,
  activeIssueDetail: null,

  activeNav: 'all',
  viewMode: readInitialViewMode(),
  theme: readInitialTheme(),
  groupBy: 'status',
  filterQuery: '',
  selectedIssueId: null,
  drawerIssueId: null,
  activeModal: null,
  toastMessage: null,
  loading: true,
  errorMessage: null,
  authRequired: false,
  mobileNavOpen: false,

  setAuthRequired: (required) => set({ authRequired: required }),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),

  activeWorkspaceSlug: readInitialWorkspace(),
  rebootTab: 'overview',
  rebootOverview: null,
  rebootSops: null,
  rebootCoo: null,
  rebootCro: null,
  rebootIntel: null,
  rebootApprovals: null,
  rebootLoading: false,
  selectedRebootClient: null,
  clientProfile: null,
  clientProfileCache: {},
  clientProfileLoading: false,

  setWorkspaceSlug: (slug) => {
    persistWorkspace(slug);
    set({ activeWorkspaceSlug: slug, mobileNavOpen: false });
    if (slug === 'reboot-ops') {
      void get().loadRebootData();
    }
  },
  setRebootTab: (tab) => set({ rebootTab: tab, mobileNavOpen: false }),
  selectRebootClient: (clientKey, tab) => {
    set((state) => ({
      selectedRebootClient: clientKey,
      rebootTab: tab ?? state.rebootTab,
    }));
    if (tab === 'client_profile') {
      void get().loadClientProfile(clientKey);
    }
  },
  loadClientProfile: async (clientKey) => {
    const cached = get().clientProfileCache[clientKey];
    if (cached) {
      set({ clientProfile: cached, clientProfileLoading: false });
    } else {
      set({ clientProfileLoading: true });
    }
    try {
      const profile = await api.getRebootClientProfile(clientKey);
      set((state) => ({
        clientProfile: profile,
        clientProfileCache: { ...state.clientProfileCache, [clientKey]: profile },
        clientProfileLoading: false,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load client profile';
      set({ clientProfileLoading: false, toastMessage: msg });
    }
  },
  sendClientChat: async (clientKey, message) => {
    try {
      const chatHistory = await api.sendClientChat(clientKey, message);
      set((state) => {
        const updated = state.clientProfile
          ? { ...state.clientProfile, chat_history: chatHistory }
          : null;
        return {
          clientProfile: updated,
          clientProfileCache: updated
            ? { ...state.clientProfileCache, [clientKey]: updated }
            : state.clientProfileCache,
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chat send failed';
      set({ toastMessage: msg });
    }
  },
  loadRebootData: async () => {
    set({ rebootLoading: true });
    try {
      const [overview, sops, coo, cro, intel, approvals] = await Promise.all([
        api.getRebootOverview(),
        api.getRebootSops(),
        api.getRebootCoo(),
        api.getRebootCro(),
        api.getRebootIntel(),
        api.getRebootApprovals(),
      ]);
      set({
        rebootOverview: overview,
        rebootSops: sops,
        rebootCoo: coo,
        rebootCro: cro,
        rebootIntel: intel,
        rebootApprovals: approvals,
        rebootLoading: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load Reboot Ops';
      set({ rebootLoading: false, toastMessage: msg });
    }
  },
  toggleNotificationRule: async (triggerKey, enabled) => {
    try {
      const updated = await api.toggleNotificationRule(triggerKey, enabled);
      set((state) => {
        if (!state.rebootIntel) return { toastMessage: `${updated.name}: ${enabled ? 'Enabled' : 'Muted'}` };
        const rules = state.rebootIntel.notification_rules.map((r) =>
          r.trigger_key === triggerKey ? updated : r,
        );
        return {
          rebootIntel: { ...state.rebootIntel, notification_rules: rules },
          toastMessage: `${updated.name}: ${enabled ? 'Enabled' : 'Muted'}`,
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update rule';
      set({ toastMessage: msg });
    }
  },
  runSopReadonly: async (clientKey, sopKind, stageKey) => {
    try {
      await api.runSopReadonly({ client_key: clientKey, sop_kind: sopKind, stage_key: stageKey });
      await refreshCoupledState(get);
      set({ toastMessage: `Read-only check ready at gate (${stageKey})` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SOP read-only run failed';
      set({ toastMessage: msg });
    }
  },
  decideSopGate: async (clientKey, sopKind, stageKey, verdict) => {
    try {
      await api.decideSopGate({ client_key: clientKey, sop_kind: sopKind, stage_key: stageKey, verdict });
      await refreshCoupledState(get);
      set({
        toastMessage: verdict === 'approve' ? `Approved gate ${stageKey}` : `Held gate ${stageKey}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SOP gate update failed';
      set({ toastMessage: msg });
    }
  },
  captureSopCheckpoint: async (clientKey, sopKind, checkpointKey) => {
    try {
      await api.captureSopCheckpoint({
        client_key: clientKey,
        sop_kind: sopKind,
        checkpoint_key: checkpointKey,
      });
      await refreshCoupledState(get);
      set({ toastMessage: `Captured ${checkpointKey} snapshot` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkpoint capture failed';
      set({ toastMessage: msg });
    }
  },
  decideRebootApproval: async (approvalId, actionHash, verdict, reason) => {
    try {
      await api.decideRebootApproval(approvalId, { action_hash: actionHash, verdict, reason });
      await refreshCoupledState(get);
      set({
        toastMessage: verdict === 'approve' ? 'Approval recorded' : 'Proposal declined',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Approval decision failed';
      set({ toastMessage: msg });
    }
  },

  setActiveNav: (nav) => set({ activeNav: nav, mobileNavOpen: false }),
  setViewMode: (mode) => {
    persistViewMode(mode);
    set({ viewMode: mode });
  },
  toggleViewMode: () => {
    const next: ViewMode = get().viewMode === 'list' ? 'board' : 'list';
    persistViewMode(next);
    set({ viewMode: next });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
    persistTheme(next);
    set({ theme: next });
  },
  setGroupBy: (groupBy) => set({ groupBy }),
  setFilterQuery: (filterQuery) => set({ filterQuery }),
  setSelectedIssueId: (selectedIssueId) => set({ selectedIssueId }),

  openDrawer: async (id) => {
    set({ drawerIssueId: id, selectedIssueId: id });
    try {
      const detail = await api.getIssueDetail(id);
      if (get().drawerIssueId === id) {
        set({ activeIssueDetail: detail });
      }
    } catch {
      // Fallback to local issue snapshot if detail fetch fails.
    }
  },

  closeDrawer: () => set({ drawerIssueId: null, activeIssueDetail: null }),
  setActiveModal: (activeModal) => set({ activeModal }),
  showToast: (toastMessage) => set({ toastMessage }),

  loadBootstrap: async (silent = false) => {
    if (!silent) set({ loading: true, errorMessage: null });
    try {
      const prevNeedsInput = countNeedsInput(get().issues);
      const hadIssues = get().issues.length > 0;
      const data = await api.bootstrap();
      const nextNeedsInput = countNeedsInput(data.issues);
      if (hadIssues && nextNeedsInput > prevNeedsInput) {
        void notifyNeedsInput(nextNeedsInput);
      }
      set({
        workspace: data.workspace,
        projects: data.projects,
        milestones: data.milestones,
        labels: data.labels,
        issues: data.issues,
        agentRuns: data.agent_runs,
        loading: false,
        errorMessage: null,
      });
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        set({ authRequired: true, loading: false });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Failed to load workspace';
      set({ loading: false, errorMessage: msg });
    }
  },

  loadTelemetry: async () => {
    try {
      const telemetry = await api.getTelemetry();
      set({ telemetry, agentRuns: telemetry.agent_runs });
    } catch {
      // Telemetry failures should not crash the UI.
    }
  },

  createIssue: async (input) => {
    try {
      const created = await api.createIssue(input);
      set((state) => ({
        issues: [created, ...state.issues],
        selectedIssueId: created.id,
        toastMessage: `Created ${created.identifier}`,
      }));
      return created;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create issue';
      set({ toastMessage: msg });
      return null;
    }
  },

  updateIssueOptimistic: async (issueId, patch) => {
    const prevIssues = get().issues;
    const prevDetail = get().activeIssueDetail;
    const nowIso = new Date().toISOString();

    set({
      issues: prevIssues.map((iss) =>
        iss.id === issueId ? { ...iss, ...patch, updated_at: nowIso } : iss,
      ),
      activeIssueDetail:
        prevDetail && prevDetail.issue.id === issueId
          ? { ...prevDetail, issue: { ...prevDetail.issue, ...patch, updated_at: nowIso } }
          : prevDetail,
    });

    try {
      const updated = await api.updateIssue(issueId, patch);
      set((state) => ({
        issues: state.issues.map((iss) => (iss.id === issueId ? updated : iss)),
        activeIssueDetail:
          state.activeIssueDetail && state.activeIssueDetail.issue.id === issueId
            ? { ...state.activeIssueDetail, issue: updated }
            : state.activeIssueDetail,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed';
      set({ issues: prevIssues, activeIssueDetail: prevDetail, toastMessage: msg });
    }
  },

  addComment: async (issueId, bodyMd) => {
    try {
      const comment = await api.addComment(issueId, bodyMd);
      set((state) => {
        if (!state.activeIssueDetail || state.activeIssueDetail.issue.id !== issueId) {
          return state;
        }
        return {
          activeIssueDetail: {
            ...state.activeIssueDetail,
            comments: [...state.activeIssueDetail.comments, comment],
          },
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to add comment';
      set({ toastMessage: msg });
    }
  },

  createMilestone: async (input) => {
    try {
      const created = await api.createMilestone(input);
      set((state) => ({
        milestones: [...state.milestones, created],
        toastMessage: `Created milestone ${created.name}`,
      }));
      return created;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create milestone';
      set({ toastMessage: msg });
      return null;
    }
  },

  runAutoTriage: async () => {
    try {
      const res = await api.autoTriage();
      await get().loadBootstrap(true);
      set({ toastMessage: `Auto-triage updated ${res.total_updated} issue(s)` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Auto-triage failed';
      set({ toastMessage: msg });
    }
  },

  toggleKillswitch: async (patch) => {
    const prevTelemetry = get().telemetry;
    if (prevTelemetry) {
      set({
        telemetry: {
          ...prevTelemetry,
          killswitches: { ...prevTelemetry.killswitches, ...patch },
        },
      });
    }
    try {
      const updated = await api.setKillswitches(patch);
      set((state) => ({
        telemetry: state.telemetry ? { ...state.telemetry, killswitches: updated } : null,
        workspace: state.workspace ? { ...state.workspace, ...updated } : null,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Killswitch update failed';
      set({ telemetry: prevTelemetry, toastMessage: msg });
    }
  },
}));
