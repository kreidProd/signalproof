export type Vertical = 'ecommerce' | 'health_wellness';

export interface RevenueSummary {
  setup497Count: number;
  monitor249Count: number;
  agency499Count: number;
  mrrUsd: number;
  netCashUsd: number;
  reinvestTierName: string;
  nextTierName: string | null;
  nextTierTargetUsd: number;
}

export interface SystemHealth {
  queuedJobs: number;
  runningJobs: number;
  sidecarRamMb: number;
  sidecarMaxRamMb: number;
  bounceRatePct: number;
  bounceBreakerTripped: boolean;
}

export interface PipelineFunnel {
  harvested: number;
  scanned: number;
  gradeA: number;
  enriched: number;
  synced: number;
}

export interface AgentEventRow {
  id: string;
  agentName: string;
  severity: 'info' | 'warn' | 'critical';
  eventType: string;
  message: string;
  createdAt: string;
}

export interface OpsState {
  revenue: RevenueSummary;
  health: SystemHealth;
  funnel: PipelineFunnel;
  events: AgentEventRow[];
}

export interface PortalDomainRow {
  id: string;
  domain: string;
  platform: 'shopify' | 'woocommerce' | 'magento' | 'bigcommerce' | 'custom' | 'unknown';
  pciMerchantManaged: boolean;
  grade: 'A' | 'B' | 'Clean';
  postOptOutTrackerCount: number;
  lastCheckedAt: string;
  fixPackPdfUrl: string | null;
  pciCsvUrl: string | null;
  proofOfFixUrl: string | null;
}

export interface PortalState {
  agencyName: string;
  maxDomains: number;
  domains: PortalDomainRow[];
}

export type AgentKind = 'build' | 'revenue';

export type AgentStatus = 'running' | 'idle' | 'blocked' | 'completed' | 'failed' | 'paused';

export interface AgentRun {
  agentName: string;
  agentKind: AgentKind;
  status: AgentStatus;
  currentTask: string;
  currentStep: string | null;
  progressPct: number;
  repoOrDomain: string | null;
  sessionId: string | null;
  errorMessage: string | null;
  lastHeartbeatAt: string;
}

export interface AgentControl {
  agentName: string;
  paused: boolean;
  resetBounceBreaker?: boolean;
}

export interface RevenueLedgerEntry {
  id: string;
  stripeEventId: string;
  sku: string;
  amountUsd: number;
  status: string;
  customerEmail: string | null;
  domain: string | null;
  createdAt: string;
}

export interface StripeBreakdown {
  mrrUsd: number;
  setup497CashUsd: number;
  trialPipelineCount: number;
  trialPipelineUsd: number;
  refundsFailedUsd: number;
  lastSyncedAt: string | null;
}

export interface OpsDashboardData {
  ops: OpsState;
  agents: AgentRun[];
  controls: Record<string, AgentControl>;
  stripe: StripeBreakdown;
  ledger: RevenueLedgerEntry[];
}
