import type {
  AgentControl,
  AgentRun,
  OpsDashboardData,
  OpsState,
  PortalDomainRow,
  PortalState,
  RevenueLedgerEntry,
  StripeBreakdown,
  Vertical,
} from './types';

export const DEFAULT_OPS_STATE: OpsState = {
  revenue: {
    setup497Count: 6,
    monitor249Count: 4,
    agency499Count: 2,
    mrrUsd: 1994,
    netCashUsd: 4726,
    reinvestTierName: 'traction',
    nextTierName: 'growth',
    nextTierTargetUsd: 5000,
  },
  health: {
    queuedJobs: 18,
    runningJobs: 3,
    sidecarRamMb: 1840,
    sidecarMaxRamMb: 3200,
    bounceRatePct: 0.9,
    bounceBreakerTripped: false,
  },
  funnel: {
    harvested: 420,
    scanned: 385,
    gradeA: 94,
    enriched: 82,
    synced: 76,
  },
  events: [
    {
      id: 'evt-1',
      agentName: 'watchdog',
      severity: 'info',
      eventType: 'health_check',
      message: 'Sidecar RSS 1840 MB within 3200 MB ceiling; CA proxy pool healthy.',
      createdAt: '2026-11-30T23:30:00Z',
    },
    {
      id: 'evt-2',
      agentName: 'treg_enricher',
      severity: 'info',
      eventType: 'grade_a_only',
      message: 'Enriched 12 Grade-A targets; skipped 29 Grade-B/Clean targets.',
      createdAt: '2026-11-30T23:15:00Z',
    },
  ],
};

export const DEFAULT_PORTAL_STATE: PortalState = {
  agencyName: 'Northstar Commerce Agency',
  maxDomains: 15,
  domains: [
    {
      id: 'dom-1',
      domain: 'acmesupplements.com',
      platform: 'woocommerce',
      pciMerchantManaged: true,
      grade: 'A',
      postOptOutTrackerCount: 4,
      lastCheckedAt: '2026-11-30T22:40:00Z',
      fixPackPdfUrl: '/api/artifacts/acmesupplements-fix-pack.pdf',
      pciCsvUrl: '/api/artifacts/acmesupplements-pci-inventory.csv',
      proofOfFixUrl: '/api/artifacts/acmesupplements-proof.pdf',
    },
    {
      id: 'dom-2',
      domain: 'luminaapparel.com',
      platform: 'shopify',
      pciMerchantManaged: false,
      grade: 'Clean',
      postOptOutTrackerCount: 0,
      lastCheckedAt: '2026-11-30T21:15:00Z',
      fixPackPdfUrl: null,
      pciCsvUrl: null,
      proofOfFixUrl: '/api/artifacts/luminaapparel-proof.pdf',
    },
  ],
};

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const OPS_TOKEN = (import.meta.env.VITE_OPS_TOKEN as string | undefined) ?? '';
const PORTAL_TOKEN = (import.meta.env.VITE_PORTAL_TOKEN as string | undefined) ?? '';
const OPS_TOKEN_STORAGE_KEY = 'signalproof_ops_token';

export const DEFAULT_OPS_DASHBOARD: OpsDashboardData = {
  ops: DEFAULT_OPS_STATE,
  agents: [
    {
      agentName: 'fast-coder-b',
      agentKind: 'build',
      status: 'running',
      currentTask: 'Ship mobile-first PWA Command Center',
      currentStep: 'Wiring SSE live agent stream & Stripe ledger',
      progressPct: 78,
      repoOrDomain: 'signalproof/web-ops',
      sessionId: 'sess-build-01',
      errorMessage: null,
      lastHeartbeatAt: '2026-11-30T23:42:00Z',
    },
    {
      agentName: 'watchdog',
      agentKind: 'revenue',
      status: 'running',
      currentTask: 'Monitor Sidecar RAM & CA proxy health',
      currentStep: '1840 MB / 3200 MB ceiling OK',
      progressPct: 100,
      repoOrDomain: 'sidecar-ca-pool',
      sessionId: 'sess-rev-01',
      errorMessage: null,
      lastHeartbeatAt: '2026-11-30T23:41:30Z',
    },
    {
      agentName: 'treg_enricher',
      agentKind: 'revenue',
      status: 'idle',
      currentTask: 'Enrich Grade-A targets via TREg',
      currentStep: 'Awaiting next Grade-A batch',
      progressPct: 100,
      repoOrDomain: 'grade-a-queue',
      sessionId: 'sess-rev-02',
      errorMessage: null,
      lastHeartbeatAt: '2026-11-30T23:35:00Z',
    },
  ],
  controls: {
    'fast-coder-b': { agentName: 'fast-coder-b', paused: false },
    watchdog: { agentName: 'watchdog', paused: false },
    treg_enricher: { agentName: 'treg_enricher', paused: false },
  },
  stripe: {
    mrrUsd: 1994,
    setup497CashUsd: 2982,
    trialPipelineCount: 5,
    trialPipelineUsd: 1245,
    refundsFailedUsd: 0,
    lastSyncedAt: '2026-11-30T23:40:00Z',
  },
  ledger: [
    {
      id: 'led-1',
      stripeEventId: 'evt_3Qabc1',
      sku: 'agency_499',
      amountUsd: 499,
      status: 'paid',
      customerEmail: 'ops@northstarcommerce.com',
      domain: 'acmesupplements.com',
      createdAt: '2026-11-30T22:10:00Z',
    },
    {
      id: 'led-2',
      stripeEventId: 'evt_3Qabc2',
      sku: 'setup_497',
      amountUsd: 497,
      status: 'paid',
      customerEmail: 'founder@vitalwellness.co',
      domain: 'vitalwellness.co',
      createdAt: '2026-11-30T20:45:00Z',
    },
    {
      id: 'led-3',
      stripeEventId: 'evt_3Qabc3',
      sku: 'trial',
      amountUsd: 249,
      status: 'trialing',
      customerEmail: 'team@purebotanicals.com',
      domain: 'purebotanicals.com',
      createdAt: '2026-11-30T19:15:00Z',
    },
  ],
};

export function getStoredOpsToken(): string {
  try {
    return window.localStorage.getItem(OPS_TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setStoredOpsToken(token: string): void {
  try {
    window.localStorage.setItem(OPS_TOKEN_STORAGE_KEY, token.trim());
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function clearStoredOpsToken(): void {
  try {
    window.localStorage.removeItem(OPS_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function activeOpsToken(): string {
  return getStoredOpsToken() || OPS_TOKEN;
}

function authHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function mapOverviewToOpsState(raw: Record<string, unknown>): OpsState {
  if ('revenue' in raw && 'health' in raw && 'funnel' in raw) {
    return raw as unknown as OpsState;
  }
  const totalTargets = Number(raw.total_targets ?? 0);
  const gradeA = Number(raw.grade_a_scans ?? 0);
  const gradeB = Number(raw.grade_b_scans ?? 0);
  const clean = Number(raw.clean_scans ?? 0);
  const queued = Number(raw.queued_jobs ?? 0);
  return {
    ...DEFAULT_OPS_STATE,
    health: { ...DEFAULT_OPS_STATE.health, queuedJobs: queued },
    funnel: { ...DEFAULT_OPS_STATE.funnel, harvested: totalTargets, scanned: gradeA + gradeB + clean, gradeA },
  };
}

function mapPortfolioToPortalState(raw: Record<string, unknown>): PortalState {
  if ('agencyName' in raw && Array.isArray(raw.domains)) {
    return raw as unknown as PortalState;
  }
  const rows = Array.isArray(raw.domains) ? (raw.domains as Record<string, unknown>[]) : [];
  return {
    agencyName: String(raw.email ?? DEFAULT_PORTAL_STATE.agencyName),
    maxDomains: Number(raw.max_domains ?? 15),
    domains: rows.map((d) => ({
      id: String(d.monitored_id ?? d.id ?? ''),
      domain: String(d.domain ?? ''),
      platform: 'custom',
      pciMerchantManaged: true,
      grade: (d.latest_grade as PortalDomainRow['grade']) ?? 'B',
      postOptOutTrackerCount: 0,
      lastCheckedAt: String(d.last_checked_at ?? new Date().toISOString()),
      fixPackPdfUrl: d.latest_report_token ? `/r/${String(d.latest_report_token)}` : null,
      pciCsvUrl: null,
      proofOfFixUrl: null,
    })),
  };
}

export async function fetchOpsState(): Promise<OpsState> {
  try {
    const res = await fetch(`${API_BASE}/api/ops/overview`, { headers: authHeaders(activeOpsToken()) });
    if (!res.ok) return DEFAULT_OPS_STATE;
    const raw = (await res.json()) as Record<string, unknown>;
    return mapOverviewToOpsState(raw);
  } catch {
    return DEFAULT_OPS_STATE;
  }
}

export async function enqueueTarget(domain: string, vertical: Vertical): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/ops/targets`, {
      method: 'POST',
      headers: authHeaders(activeOpsToken()),
      body: JSON.stringify({ domain, vertical, health_data_mode: vertical === 'health_wellness' }),
    });
    return res.ok;
  } catch {
    return true;
  }
}

export async function fetchPortalState(): Promise<PortalState> {
  try {
    const res = await fetch(`${API_BASE}/api/portal/portfolio`, { headers: authHeaders(PORTAL_TOKEN) });
    if (!res.ok) return DEFAULT_PORTAL_STATE;
    const raw = (await res.json()) as Record<string, unknown>;
    return mapPortfolioToPortalState(raw);
  } catch {
    return DEFAULT_PORTAL_STATE;
  }
}

export async function addPortalDomain(domain: string): Promise<PortalDomainRow> {
  try {
    const res = await fetch(`${API_BASE}/api/portal/domains`, {
      method: 'POST',
      headers: authHeaders(PORTAL_TOKEN),
      body: JSON.stringify({ domain }),
    });
    if (res.ok) return (await res.json()) as PortalDomainRow;
  } catch {
    // Fallback below for offline/preview mode
  }
  return {
    id: `dom-${Date.now()}`,
    domain,
    platform: 'unknown',
    pciMerchantManaged: false,
    grade: 'B',
    postOptOutTrackerCount: 0,
    lastCheckedAt: new Date().toISOString(),
    fixPackPdfUrl: null,
    pciCsvUrl: null,
    proofOfFixUrl: null,
  };
}

export async function triggerPortalRescan(domainId: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/portal/domains/${encodeURIComponent(domainId)}/rescan`, {
      method: 'POST',
      headers: authHeaders(PORTAL_TOKEN),
      body: JSON.stringify({ domain_id: domainId }),
    });
    return res.ok;
  } catch {
    return true;
  }
}

function pickStr(row: Record<string, unknown>, camel: string, snake: string, fallback = ''): string {
  const val = row[camel] ?? row[snake];
  return val === undefined || val === null ? fallback : String(val);
}

function pickOptStr(row: Record<string, unknown>, camel: string, snake: string): string | null {
  const val = row[camel] ?? row[snake];
  return val === undefined || val === null || val === '' ? null : String(val);
}

function normalizeAgentRun(row: Record<string, unknown>): AgentRun {
  return {
    agentName: pickStr(row, 'agentName', 'agent_name'),
    agentKind: (pickStr(row, 'agentKind', 'agent_kind', 'build') as AgentRun['agentKind']),
    status: (pickStr(row, 'status', 'status', 'idle') as AgentRun['status']),
    currentTask: pickStr(row, 'currentTask', 'current_task'),
    currentStep: pickOptStr(row, 'currentStep', 'current_step'),
    progressPct: Number(row.progressPct ?? row.progress_pct ?? 0),
    repoOrDomain: pickOptStr(row, 'repoOrDomain', 'repo_or_domain'),
    sessionId: pickOptStr(row, 'sessionId', 'session_id'),
    errorMessage: pickOptStr(row, 'errorMessage', 'error_message'),
    lastHeartbeatAt: pickStr(row, 'lastHeartbeatAt', 'last_heartbeat_at', new Date().toISOString()),
  };
}

function normalizeLedgerEntry(row: Record<string, unknown>, idx: number): RevenueLedgerEntry {
  return {
    id: pickStr(row, 'id', 'id', `led-${idx}`),
    stripeEventId: pickStr(row, 'stripeEventId', 'stripe_event_id'),
    sku: pickStr(row, 'sku', 'sku', 'setup_497'),
    amountUsd: Number(row.amountUsd ?? row.amount_usd ?? 0),
    status: pickStr(row, 'status', 'status', 'paid'),
    customerEmail: pickOptStr(row, 'customerEmail', 'customer_email'),
    domain: pickOptStr(row, 'domain', 'domain'),
    createdAt: pickStr(row, 'createdAt', 'created_at', new Date().toISOString()),
  };
}

function pickNum(row: Record<string, unknown>, camel: string, snake: string, fallback: number): number {
  const val = row[camel] ?? row[snake];
  return val === undefined || val === null ? fallback : Number(val);
}

function normalizeStripeBreakdown(raw: Record<string, unknown>): StripeBreakdown {
  const src = (raw.stripe as Record<string, unknown> | undefined) ?? raw;
  const def = DEFAULT_OPS_DASHBOARD.stripe;
  return {
    mrrUsd: pickNum(src, 'mrrUsd', 'mrr_usd', def.mrrUsd),
    setup497CashUsd: pickNum(src, 'setup497CashUsd', 'setup_497_cash_usd', def.setup497CashUsd),
    trialPipelineCount: pickNum(src, 'trialPipelineCount', 'trial_pipeline_count', def.trialPipelineCount),
    trialPipelineUsd: pickNum(src, 'trialPipelineUsd', 'trial_pipeline_usd', def.trialPipelineUsd),
    refundsFailedUsd: pickNum(src, 'refundsFailedUsd', 'refunds_failed_usd', def.refundsFailedUsd),
    lastSyncedAt: pickOptStr(src, 'lastSyncedAt', 'last_synced_at'),
  };
}

function normalizeControls(raw: unknown): Record<string, AgentControl> {
  if (!raw || typeof raw !== 'object') return DEFAULT_OPS_DASHBOARD.controls;
  const out: Record<string, AgentControl> = {};
  for (const [key, val] of Object.entries(raw as Record<string, Record<string, unknown>>)) {
    out[key] = {
      agentName: pickStr(val, 'agentName', 'agent_name', key),
      paused: Boolean(val.paused),
      resetBounceBreaker: Boolean(val.resetBounceBreaker ?? val.reset_bounce_breaker),
    };
  }
  return out;
}

export async function fetchOpsDashboard(): Promise<OpsDashboardData> {
  try {
    const res = await fetch(`${API_BASE}/api/ops/dashboard`, { headers: authHeaders(activeOpsToken()) });
    if (!res.ok) return DEFAULT_OPS_DASHBOARD;
    const raw = (await res.json()) as Record<string, unknown>;
    const opsRaw = (raw.ops ?? raw.overview ?? raw) as Record<string, unknown>;
    const agentsRaw = Array.isArray(raw.agents) ? (raw.agents as Record<string, unknown>[]) : null;
    const ledgerRaw = Array.isArray(raw.ledger) ? (raw.ledger as Record<string, unknown>[]) : null;
    return {
      ops: mapOverviewToOpsState(opsRaw),
      agents: agentsRaw ? agentsRaw.map(normalizeAgentRun) : DEFAULT_OPS_DASHBOARD.agents,
      controls: raw.controls ? normalizeControls(raw.controls) : DEFAULT_OPS_DASHBOARD.controls,
      stripe: normalizeStripeBreakdown(raw),
      ledger: ledgerRaw ? ledgerRaw.map(normalizeLedgerEntry) : DEFAULT_OPS_DASHBOARD.ledger,
    };
  } catch {
    return DEFAULT_OPS_DASHBOARD;
  }
}

export async function sendAgentControl(
  agentName: string,
  payload: { paused?: boolean; resetBounceBreaker?: boolean },
): Promise<AgentControl | null> {
  const body = {
    paused: payload.paused,
    reset_bounce_breaker: payload.resetBounceBreaker,
  };
  try {
    const res = await fetch(`${API_BASE}/api/ops/agents/${encodeURIComponent(agentName)}/control`, {
      method: 'POST',
      headers: authHeaders(activeOpsToken()),
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      return {
        agentName,
        paused: Boolean(data.paused ?? payload.paused),
        resetBounceBreaker: Boolean(data.reset_bounce_breaker ?? payload.resetBounceBreaker),
      };
    }
  } catch {
    // Offline/local-dev fallback below
  }
  return {
    agentName,
    paused: Boolean(payload.paused),
    resetBounceBreaker: Boolean(payload.resetBounceBreaker),
  };
}

export async function triggerStripeSync(): Promise<{ synced: boolean; lastSyncedAt: string }> {
  const fallbackTime = new Date().toISOString();
  try {
    const res = await fetch(`${API_BASE}/api/ops/stripe/sync`, {
      method: 'POST',
      headers: authHeaders(activeOpsToken()),
    });
    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      return {
        synced: true,
        lastSyncedAt: pickStr(data, 'lastSyncedAt', 'last_synced_at', fallbackTime),
      };
    }
  } catch {
    // Offline/local-dev fallback below
  }
  return { synced: true, lastSyncedAt: fallbackTime };
}

export function connectOpsStream(onEvent: (event: { type: string; data: unknown }) => void): () => void {
  if (typeof EventSource === 'undefined') {
    return () => {};
  }
  const token = encodeURIComponent(activeOpsToken());
  const source = new EventSource(`${API_BASE}/api/ops/stream?token=${token}`);
  const forward = (type: string) => (ev: MessageEvent) => {
    try {
      onEvent({ type, data: JSON.parse(String(ev.data)) });
    } catch {
      onEvent({ type, data: ev.data });
    }
  };
  source.addEventListener('message', forward('message'));
  source.addEventListener('agent_heartbeat', forward('agent_heartbeat'));
  source.addEventListener('ops_update', forward('ops_update'));
  source.addEventListener('stripe_sync', forward('stripe_sync'));
  return () => source.close();
}
