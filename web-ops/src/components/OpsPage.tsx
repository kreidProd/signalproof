import { useEffect, useState, type FormEvent } from 'react';
import {
  DEFAULT_OPS_DASHBOARD,
  connectOpsStream,
  enqueueTarget,
  fetchOpsDashboard,
  sendAgentControl,
  triggerStripeSync,
} from '../api';
import type { AgentRun, OpsDashboardData, Vertical } from '../types';
import { LiveAgentsPanel } from './LiveAgentsPanel';
import { OpsRevenueCards } from './OpsRevenueCards';
import { OpsTelemetryRow } from './OpsTelemetryRow';
import { StripeLedgerPanel } from './StripeLedgerPanel';

function mergeAgentHeartbeat(prev: AgentRun[], incoming: AgentRun): AgentRun[] {
  const exists = prev.some((a) => a.agentName === incoming.agentName);
  if (!exists) return [incoming, ...prev];
  return prev.map((a) => (a.agentName === incoming.agentName ? { ...a, ...incoming } : a));
}

export function OpsPage() {
  const [dashboard, setDashboard] = useState<OpsDashboardData>(DEFAULT_OPS_DASHBOARD);
  const [domain, setDomain] = useState('');
  const [vertical, setVertical] = useState<Vertical>('ecommerce');
  const [enqueueMsg, setEnqueueMsg] = useState<string | null>(null);
  const [syncingStripe, setSyncingStripe] = useState(false);
  const [sseActive, setSseActive] = useState(false);

  useEffect(() => {
    void fetchOpsDashboard().then(setDashboard);
    if (typeof EventSource !== 'undefined') {
      setSseActive(true);
    }
    const disconnect = connectOpsStream((evt) => {
      if (evt.type === 'agent_heartbeat' && evt.data && typeof evt.data === 'object') {
        const hb = evt.data as AgentRun;
        setDashboard((prev) => ({ ...prev, agents: mergeAgentHeartbeat(prev.agents, hb) }));
      } else if (evt.type === 'ops_update' || evt.type === 'stripe_sync') {
        void fetchOpsDashboard().then(setDashboard);
      }
    });
    return disconnect;
  }, []);

  async function handleEnqueue(e: FormEvent) {
    e.preventDefault();
    const cleaned = domain.trim().toLowerCase();
    if (!cleaned) return;
    const ok = await enqueueTarget(cleaned, vertical);
    if (ok) {
      setEnqueueMsg(`Queued ${cleaned} (${vertical}) for scan.`);
      setDomain('');
      setDashboard((prev) => ({
        ...prev,
        ops: {
          ...prev.ops,
          health: { ...prev.ops.health, queuedJobs: prev.ops.health.queuedJobs + 1 },
        },
      }));
    }
  }

  async function handleTogglePause(agentName: string, paused: boolean) {
    const res = await sendAgentControl(agentName, { paused });
    if (!res) return;
    setDashboard((prev) => ({
      ...prev,
      controls: { ...prev.controls, [agentName]: res },
    }));
  }

  async function handleResetBounceBreaker(agentName: string) {
    await sendAgentControl(agentName, { resetBounceBreaker: true });
    setDashboard((prev) => ({
      ...prev,
      ops: {
        ...prev.ops,
        health: { ...prev.ops.health, bounceBreakerTripped: false },
      },
    }));
  }

  async function handleSyncStripe() {
    setSyncingStripe(true);
    try {
      const res = await triggerStripeSync();
      setDashboard((prev) => ({
        ...prev,
        stripe: { ...prev.stripe, lastSyncedAt: res.lastSyncedAt },
      }));
    } finally {
      setSyncingStripe(false);
    }
  }

  const state = dashboard.ops;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Founder Command Center</h1>
          <p className="text-sm text-slate-400">
            Observed-behavior pipeline, live agents, Sidecar RAM, and Stripe telemetry.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
            sseActive
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-slate-700 bg-slate-900 text-slate-400'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${sseActive ? 'bg-emerald-400' : 'bg-slate-500'}`} />
          {sseActive ? 'Live SSE' : 'Offline Fallback'}
        </span>
      </div>

      <OpsRevenueCards revenue={state.revenue} />
      <OpsTelemetryRow revenue={state.revenue} health={state.health} funnel={state.funnel} />

      <LiveAgentsPanel
        agents={dashboard.agents}
        controls={dashboard.controls}
        onTogglePause={handleTogglePause}
        onResetBounceBreaker={handleResetBounceBreaker}
      />

      <StripeLedgerPanel
        stripe={dashboard.stripe}
        ledger={dashboard.ledger}
        syncing={syncingStripe}
        onSyncStripe={handleSyncStripe}
      />

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">Enqueue Target</h2>
        <form onSubmit={handleEnqueue} className="mt-3 flex flex-wrap gap-3">
          <input
            type="text"
            aria-label="Target domain"
            placeholder="example-store.com"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            className="min-w-64 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
          />
          <select
            aria-label="Target vertical"
            value={vertical}
            onChange={(e) => setVertical(e.target.value as Vertical)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            <option value="ecommerce">Ecommerce</option>
            <option value="health_wellness">Health & Wellness</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
          >
            Enqueue Scan
          </button>
        </form>
        {enqueueMsg && <p className="mt-2 text-xs text-emerald-400">{enqueueMsg}</p>}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70">
        <div className="border-b border-slate-800 px-4 py-3 text-sm font-semibold uppercase tracking-wider text-slate-300">
          Watchdog & Agent Events
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-950/60 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-4 py-2.5">Agent</th>
              <th className="px-4 py-2.5">Severity</th>
              <th className="px-4 py-2.5">Type</th>
              <th className="px-4 py-2.5">Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {state.events.map((evt) => (
              <tr key={evt.id}>
                <td className="px-4 py-2.5 font-medium text-white">{evt.agentName}</td>
                <td className="px-4 py-2.5 text-slate-300">{evt.severity}</td>
                <td className="px-4 py-2.5 text-slate-400">{evt.eventType}</td>
                <td className="px-4 py-2.5 text-slate-300">{evt.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
