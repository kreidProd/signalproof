import { Check, Circle, Lock, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCommandStore } from '../../store/useCommandStore';
import type { SopGateItem } from '../../types/domain';
import { CheckpointStrip } from './CheckpointStrip';
import { NeedsKendallBell, SopGateStepper, TrackingTickBar } from './RebootPrimitives';
import { ScorecardTable } from './ScorecardTable';

const PILL_MAP: Record<string, { label: string; border: string; fg: string }> = {
  approved: { label: 'Done', border: 'var(--cd-emerald-fg)', fg: 'var(--cd-emerald-fg)' },
  awaiting_gate: { label: 'Your check', border: 'var(--cd-amber-fg)', fg: 'var(--cd-amber-fg)' },
  ready_readonly: { label: 'In progress', border: 'var(--cd-indigo-fg)', fg: 'var(--cd-indigo-fg)' },
  running_readonly: { label: 'Running', border: 'var(--cd-cyan-fg)', fg: 'var(--cd-cyan-fg)' },
  locked: { label: 'Planned', border: 'var(--cd-border)', fg: 'var(--cd-muted)' },
  blocked: { label: 'Blocked', border: '#EF4444', fg: '#EF4444' },
};

const DUE_LABELS: Record<string, string> = {
  trigger_gate: 'Day 0',
  phase_1_intake: 'Day 0',
  phase_2_plan: 'Day 1–2',
  phase_3_build: 'Day 3–5',
  phase_4_launch: 'Day 7',
  stage_0_access: 'Day 0',
  stage_1_kw_map: 'Day 1–2',
  stage_2_gbp: 'Day 3',
  stage_3_website: 'Day 4–5',
  stage_4_citations: 'Day 7',
  stage_5_run: 'Ongoing',
};

function StageStatusIcon({ status }: { status: SopGateItem['status'] }) {
  if (status === 'approved') {
    return <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
  }
  if (status === 'locked') {
    return <Lock className="h-3.5 w-3.5 text-[var(--cd-muted)]" />;
  }
  return <Circle className="h-3.5 w-3.5 text-[var(--cd-muted)]" />;
}

function StageTableRow({
  gate,
  onRunReadonly,
  onDecide,
}: {
  gate: SopGateItem;
  onRunReadonly: () => void;
  onDecide: (verdict: 'approve' | 'block') => void;
}) {
  const pill = PILL_MAP[gate.status] ?? PILL_MAP.locked;
  const checks = gate.packet?.checks ?? [];
  const canRun = gate.status === 'ready_readonly' || gate.status === 'blocked';
  const canDecide = gate.status === 'awaiting_gate';
  const due = DUE_LABELS[gate.stage_key] ?? 'Planned';

  return (
    <tr
      data-testid={`sop-stage-${gate.stage_key}`}
      className="border-b border-[var(--cd-border)] last:border-b-0 align-top hover:bg-[var(--cd-hover)]"
    >
      <td className="w-9 py-3 pl-4 pr-1 pt-3.5">
        <StageStatusIcon status={gate.status} />
      </td>
      <td className="py-3 pr-4">
        <div className="text-[13px] font-medium text-[var(--cd-text)]">{gate.title}</div>
        <div className="mt-0.5 text-[11.5px] text-[var(--cd-muted)]">
          Hard stop: {gate.hard_stop_reason}
        </div>
        {checks.length > 0 && (
          <div className="mt-2 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-hover)] px-3 py-2 space-y-1">
            {checks.map((chk) => (
              <div key={chk.name} className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="font-medium text-[var(--cd-text)]">{chk.name}</span>
                <span className="text-[var(--cd-muted)]">{chk.detail}</span>
              </div>
            ))}
          </div>
        )}
      </td>
      <td className="w-24 whitespace-nowrap py-3 pr-3 font-mono text-[12px] text-[var(--cd-muted)]">
        {due}
      </td>
      <td className="w-56 py-3 pr-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ borderColor: pill.border, color: pill.fg }}
          >
            {pill.label}
          </span>
          {canRun && (
            <button
              type="button"
              data-testid={`sop-run-${gate.stage_key}`}
              onClick={onRunReadonly}
              className="cd-btn-primary inline-flex items-center gap-1 !h-7 !px-2.5 text-[11.5px]"
            >
              <Play className="h-3 w-3" />
              Run Read-Only
            </button>
          )}
          {canDecide && (
            <>
              <button
                type="button"
                data-testid={`sop-approve-${gate.stage_key}`}
                onClick={() => onDecide('approve')}
                className="cd-btn-primary !h-7 !px-2.5 text-[11.5px]"
              >
                Approve Gate
              </button>
              <button
                type="button"
                onClick={() => onDecide('block')}
                className="cd-btn-secondary !h-7 !px-2 text-[11.5px]"
              >
                Hold
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

function SopHeader({
  clientName,
  market,
  sopKind,
  capturedCount,
  checkpointTotal,
  approvedCount,
  gateTotal,
  clients,
  activeClient,
  onSelectClient,
}: {
  clientName: string;
  market: string;
  sopKind: 'ads' | 'seo';
  capturedCount: number;
  checkpointTotal: number;
  approvedCount: number;
  gateTotal: number;
  clients: { client_id: string; display_name: string }[];
  activeClient: string;
  onSelectClient: (id: string) => void;
}) {
  const sopLabel = sopKind === 'ads' ? 'GOOGLE ADS SOP' : 'SEO / GEO SOP';
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--cd-border)] pb-4">
      <div className="max-w-3xl space-y-1.5">
        <div className="text-[11px] font-semibold tracking-wider text-[var(--cd-muted)] uppercase">
          {clientName} · {market} · {sopLabel}
        </div>
        <p className="text-[14px] leading-relaxed text-[var(--cd-text)]">
          At <strong className="font-mono tabular-nums">{capturedCount}</strong> of{' '}
          <strong className="font-mono tabular-nums">{checkpointTotal}</strong> checkpoints captured,{' '}
          <strong className="font-mono tabular-nums">{approvedCount}</strong> of{' '}
          <strong className="font-mono tabular-nums">{gateTotal}</strong> SOP gates are confirmed live.
          Read-only checks auto-run; every live Ads, GBP, or site publish hard-stops for your approval.
        </p>
      </div>

      <select
        aria-label="Select Roofer Client"
        value={activeClient}
        onChange={(e) => onSelectClient(e.target.value)}
        className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 py-1.5 text-[12.5px] text-[var(--cd-text)]"
      >
        {clients.map((c) => (
          <option key={c.client_id} value={c.client_id}>
            {c.display_name}
          </option>
        ))}
      </select>
    </div>
  );
}

function WorkByPhaseTable({
  sopKind,
  gates,
  approvedCount,
  onRunReadonly,
  onDecide,
}: {
  sopKind: 'ads' | 'seo';
  gates: SopGateItem[];
  approvedCount: number;
  onRunReadonly: (stageKey: string) => void;
  onDecide: (stageKey: string, verdict: 'approve' | 'block') => void;
}) {
  const heading =
    sopKind === 'ads'
      ? 'Phase 1–4 · Google Ads Signature to Launch'
      : 'Phase 1–5 · SEO & GEO Build and Check-ins';

  return (
    <section className="space-y-2.5" data-testid="work-by-phase-table">
      <div>
        <h2 className="text-[15px] font-semibold text-[var(--cd-text)]">Work by phase</h2>
        <p className="text-[12px] text-[var(--cd-muted)]">
          A task gets a check only after its read-only packet is reviewed and approved at the gate.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)]">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[var(--cd-border)] text-[11.5px] font-medium text-[var(--cd-muted)]">
              <th className="w-9 py-2.5 pl-4 pr-1" aria-label="Done" />
              <th className="py-2.5 pr-4">Task</th>
              <th className="w-24 py-2.5 pr-3">Due</th>
              <th className="w-56 py-2.5 pr-4">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-[var(--cd-border)] bg-[var(--cd-hover)]">
              <td colSpan={4} className="px-4 py-2.5">
                <div className="text-[12.5px] font-semibold text-[var(--cd-text)]">{heading}</div>
                <div className="text-[11px] text-[var(--cd-muted)]">
                  {approvedCount} of {gates.length} done
                </div>
              </td>
            </tr>
            {gates.map((gate) => (
              <StageTableRow
                key={gate.id}
                gate={gate}
                onRunReadonly={() => onRunReadonly(gate.stage_key)}
                onDecide={(verdict) => onDecide(gate.stage_key, verdict)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function deriveSopViewData(
  clients: { client_id: string; display_name: string; market: string | null }[],
  selectedRebootClient: string | null,
  sops: { gates: SopGateItem[]; checkpoints: import('../../types/domain').SopCheckpointCard[]; scorecard: import('../../types/domain').ScorecardRow[] } | null,
  sopKind: 'ads' | 'seo',
) {
  const firstClient = clients[0];
  const activeClient = selectedRebootClient ?? firstClient?.client_id ?? 'sns-roofing';
  const clientRow = clients.find((c) => c.client_id === activeClient);
  const allGates = sops ? sops.gates : [];
  const allCheckpoints = sops ? sops.checkpoints : [];
  const gates = allGates.filter((g) => g.client_key === activeClient && g.sop_kind === sopKind);
  const checkpoints = allCheckpoints.filter((c) => c.client_key === activeClient && c.sop_kind === sopKind);
  return {
    activeClient,
    clientName: clientRow ? clientRow.display_name : activeClient,
    market: clientRow && clientRow.market ? clientRow.market : 'TX',
    gates,
    checkpoints,
    approvedCount: gates.filter((g) => g.status === 'approved').length,
    capturedCount: checkpoints.filter((c) => c.captured).length,
    scorecard: sops ? sops.scorecard : [],
  };
}

function deriveSopProgress(gates: SopGateItem[], approvedCount: number) {
  const fallback = [
    { label: 'Account & Pixel', status: 'pending' as const },
    { label: 'CallRail Whisper', status: 'pending' as const },
    { label: 'Proof Gate', status: 'pending' as const },
    { label: 'Live Launch', status: 'pending' as const },
  ];
  const steps =
    gates.length > 0
      ? gates.slice(0, 4).map((g) => ({
          label: g.title,
          status:
            g.status === 'approved'
              ? ('done' as const)
              : g.status === 'awaiting_gate' || g.status === 'ready_readonly' || g.status === 'running_readonly'
                ? ('current' as const)
                : ('pending' as const),
        }))
      : fallback;
  const total = gates.length || 4;
  const pct = gates.length > 0 ? Math.round((approvedCount / gates.length) * 100) : 0;
  return {
    steps,
    uptime: `${approvedCount}/${total} gates cleared (${pct}%)`,
    inactiveFrom: approvedCount >= total && gates.length > 0 ? undefined : Math.max(2, Math.round((pct / 100) * 48)),
  };
}

export function RebootSopView({ sopKind }: { sopKind: 'ads' | 'seo' }) {
  const overview = useCommandStore((s) => s.rebootOverview);
  const sops = useCommandStore((s) => s.rebootSops);
  const selectedRebootClient = useCommandStore((s) => s.selectedRebootClient);
  const selectRebootClient = useCommandStore((s) => s.selectRebootClient);
  const runSopReadonly = useCommandStore((s) => s.runSopReadonly);
  const decideSopGate = useCommandStore((s) => s.decideSopGate);
  const captureSopCheckpoint = useCommandStore((s) => s.captureSopCheckpoint);
  const clients = overview ? overview.clients : [];
  const [selectedCheckpoint, setSelectedCheckpoint] = useState('day_0');

  useEffect(() => {
    if (!selectedRebootClient && clients.length > 0) {
      selectRebootClient(clients[0].client_id);
    }
  }, [clients, selectedRebootClient, selectRebootClient]);

  const v = deriveSopProgress(
    clients.length ? deriveSopViewData(clients, selectedRebootClient, sops, sopKind).gates : [],
    clients.length ? deriveSopViewData(clients, selectedRebootClient, sops, sopKind).approvedCount : 0,
  );
  const viewData = deriveSopViewData(clients, selectedRebootClient, sops, sopKind);

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-16 md:p-6 md:pb-16 space-y-6" data-testid={`reboot-sop-${sopKind}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1">
          <SopHeader
            clientName={viewData.clientName}
            market={viewData.market}
            sopKind={sopKind}
            capturedCount={viewData.capturedCount}
            checkpointTotal={viewData.checkpoints.length || 5}
            approvedCount={viewData.approvedCount}
            gateTotal={viewData.gates.length}
            clients={clients}
            activeClient={viewData.activeClient}
            onSelectClient={(id) => selectRebootClient(id)}
          />
        </div>
        <NeedsKendallBell />
      </div>

      <div className="divide-y divide-[var(--cd-border)] overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)]">
        <div className="p-4">
          <SopGateStepper steps={v.steps} />
        </div>
        <div className="p-4">
          <TrackingTickBar
            label="SOP Gate Progress"
            uptime={v.uptime}
            inactiveFrom={v.inactiveFrom}
            dips={[]}
          />
        </div>
      </div>

      <CheckpointStrip
        checkpoints={viewData.checkpoints}
        selectedKey={selectedCheckpoint}
        onSelect={setSelectedCheckpoint}
        onCapture={(cpKey) => void captureSopCheckpoint(viewData.activeClient, sopKind, cpKey)}
      />

      <WorkByPhaseTable
        sopKind={sopKind}
        gates={viewData.gates}
        approvedCount={viewData.approvedCount}
        onRunReadonly={(stageKey) => void runSopReadonly(viewData.activeClient, sopKind, stageKey)}
        onDecide={(stageKey, verdict) => void decideSopGate(viewData.activeClient, sopKind, stageKey, verdict)}
      />

      <ScorecardTable rows={viewData.scorecard} />
    </div>
  );
}
