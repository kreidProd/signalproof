import { useState } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import type { AgentControl, AgentKind, AgentRun, AgentStatus } from '../types';

type AgentFilter = 'all' | AgentKind;

interface Props {
  agents: AgentRun[];
  controls: Record<string, AgentControl>;
  onTogglePause: (agentName: string, paused: boolean) => void;
  onResetBounceBreaker: (agentName: string) => void;
}

const STATUS_BADGE_STYLES: Record<AgentStatus, string> = {
  running: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  idle: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
  blocked: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  completed: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  failed: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  paused: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
};

function formatHeartbeat(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface AgentCardProps {
  agent: AgentRun;
  paused: boolean;
  onSelect: () => void;
  onTogglePause: () => void;
  onResetBounceBreaker: () => void;
}

function AgentCard({ agent, paused, onSelect, onTogglePause, onResetBounceBreaker }: AgentCardProps) {
  const effectiveStatus: AgentStatus = paused ? 'paused' : agent.status;
  const pct = Math.max(0, Math.min(100, agent.progressPct));
  const badgeStyle = STATUS_BADGE_STYLES[effectiveStatus] ?? STATUS_BADGE_STYLES.idle;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button
          type="button"
          onClick={onSelect}
          className="text-left focus:outline-none"
          aria-label={`Inspect ${agent.agentName}`}
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white">{agent.agentName}</span>
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium uppercase text-slate-300">
              {agent.agentKind}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-200">{agent.currentTask}</p>
        </button>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${badgeStyle}`}>
          {effectiveStatus}
        </span>
      </div>

      {agent.currentStep && (
        <p className="mt-2 truncate text-xs text-slate-400">Step: {agent.currentStep}</p>
      )}

      <div className="mt-3">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>{agent.repoOrDomain ?? 'local'}</span>
          <span>{pct}% · {formatHeartbeat(agent.lastHeartbeatAt)}</span>
        </div>
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onTogglePause}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          {paused ? <Play className="h-3.5 w-3.5 text-emerald-400" /> : <Pause className="h-3.5 w-3.5 text-amber-400" />}
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button
          type="button"
          onClick={onResetBounceBreaker}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Bounce Breaker
        </button>
      </div>
    </div>
  );
}

export function LiveAgentsPanel({ agents, controls, onTogglePause, onResetBounceBreaker }: Props) {
  const [filter, setFilter] = useState<AgentFilter>('all');
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const visibleAgents = filter === 'all' ? agents : agents.filter((a) => a.agentKind === filter);
  const selectedAgent = agents.find((a) => a.agentName === selectedName) ?? null;

  const tabs: { id: AgentFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'build', label: 'Build' },
    { id: 'revenue', label: 'Revenue' },
  ];

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">Live Agents</h2>
        <div className="flex gap-1.5 rounded-lg bg-slate-950 p-1" role="tablist" aria-label="Agent filter">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                filter === tab.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {visibleAgents.map((agent) => {
          const paused = controls[agent.agentName]?.paused ?? agent.status === 'paused';
          return (
            <AgentCard
              key={agent.agentName}
              agent={agent}
              paused={paused}
              onSelect={() => setSelectedName(agent.agentName)}
              onTogglePause={() => onTogglePause(agent.agentName, !paused)}
              onResetBounceBreaker={() => onResetBounceBreaker(agent.agentName)}
            />
          );
        })}
      </div>

      {selectedAgent && (
        <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950 p-4" role="dialog" aria-label="Agent details">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">{selectedAgent.agentName} · Detail Drawer</h3>
            <button
              type="button"
              onClick={() => setSelectedName(null)}
              aria-label="Close agent detail"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-slate-400">Current Step</dt>
              <dd className="text-slate-200">{selectedAgent.currentStep ?? 'None'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Session ID</dt>
              <dd className="font-mono text-slate-200">{selectedAgent.sessionId ?? 'N/A'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Repo / Domain</dt>
              <dd className="text-slate-200">{selectedAgent.repoOrDomain ?? 'N/A'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Error Message</dt>
              <dd className={selectedAgent.errorMessage ? 'text-rose-400' : 'text-slate-300'}>
                {selectedAgent.errorMessage ?? 'No errors reported'}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}
