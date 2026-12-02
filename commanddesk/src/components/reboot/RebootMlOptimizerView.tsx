import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, Play, RefreshCw, Save, Square } from 'lucide-react';
import { api } from '../../lib/api';
import { useCommandStore } from '../../store/useCommandStore';
import type {
  BqDiagnosticsPayload,
  MlKeywordProjectionsPayload,
  MlReportSummary,
  MlRunState,
  MlSimulationPayload,
  MlStatusPayload,
  MlWeights,
} from '../../types/domain';
import { BigQueryDiagnosticsCard } from './BigQueryDiagnosticsCard';
import { LoadingState } from '@/components/ui';
import { KpiCard, ModePill, MonteCarloBar, SectionHeader, formatUsd } from './RebootPrimitives';
import { clampWeight, computeTrainingReadinessPct, weightsEqual } from './mlHelpers';

const STAGES = [
  { id: 1, label: 'Search Terms' },
  { id: 2, label: 'Arc CRM' },
  { id: 3, label: 'Colab GPU' },
  { id: 4, label: 'Dry-Run Diff' },
];

const RUN_BADGE: Record<string, { bg: string; fg: string; label: string }> = {
  idle: { bg: 'var(--cd-hover)', fg: 'var(--cd-muted)', label: 'Idle' },
  running: { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)', label: 'Running' },
  succeeded: { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)', label: 'Succeeded' },
  failed: { bg: 'var(--cd-red-bg, rgba(239,68,68,0.12))', fg: 'var(--cd-red-fg, #EF4444)', label: 'Failed' },
  stopped: { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)', label: 'Stopped' },
};

const OFFLOAD_LINKS = [
  { label: 'Arc ML Ops', href: 'https://app.rebootmedia.us/admin/ml-ops' },
  { label: 'Google Ads', href: 'https://ads.google.com/aw/overview' },
  {
    label: 'Supabase ops',
    href: 'https://supabase.com/dashboard/project/fqlgfmuiedrdowxnvcjv/editor',
  },
  { label: 'Google Colab', href: 'https://colab.research.google.com/' },
  {
    label: 'Fulfillment Repo',
    href: 'https://github.com/Reboot-Media/reboot-automation-hub',
  },
];

function MlOffloadLinksBar() {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] px-4 py-2.5">
      <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--cd-muted)]">
        Offload / Open In
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {OFFLOAD_LINKS.map((link) => (
          <a
            key={link.label}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-2.5 text-[11.5px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
          >
            {link.label}
            <ExternalLink className="h-3 w-3 text-[var(--cd-muted)]" />
          </a>
        ))}
      </div>
    </div>
  );
}

function MlLiveRunPanel({
  runState,
  hasPendingReport,
  onStart,
  onApplyPending,
  onStop,
}: {
  runState: MlRunState;
  hasPendingReport: boolean;
  onStart: (mode: 'full' | 'sync_only' | 'dry_run_only') => void;
  onApplyPending: () => void;
  onStop: () => void;
}) {
  const [confirmApply, setConfirmApply] = useState(false);
  const isRunning = runState.status === 'running';
  const badge = RUN_BADGE[runState.status] ?? RUN_BADGE.idle;

  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2 w-2 rounded-full ${isRunning ? 'animate-pulse' : ''}`}
            style={{ backgroundColor: badge.fg }}
          />
          <h2 className="text-[14px] font-semibold text-[var(--cd-text)]">Live Pipeline Runner</h2>
          <span
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: badge.bg, color: badge.fg }}
          >
            {badge.label}
          </span>
          <span className="text-[12px] text-[var(--cd-muted)]">{runState.stage_label}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onStart('sync_only')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-45"
          >
            Sync Data
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onStart('dry_run_only')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-45"
          >
            Dry-Run Preview
          </button>
          {isRunning ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#EF4444] px-3 text-[12px] font-semibold text-white hover:opacity-90"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Run
            </button>
          ) : (
            <>
              {hasPendingReport ? (
                confirmApply ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmApply(false);
                      onApplyPending();
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#10B981] px-3 text-[12px] font-semibold text-white hover:opacity-90"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Confirm Apply?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmApply(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
                  >
                    Apply Pending Negatives
                  </button>
                )
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setConfirmApply(false);
                  onStart('full');
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--cd-text)] px-3 text-[12px] font-semibold text-[var(--cd-surface)] hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" />
                Run Full Pipeline (Colab)
              </button>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {STAGES.map((st) => {
          const active = runState.stage >= st.id;
          return (
            <div
              key={st.id}
              className={`rounded-lg border px-3 py-1.5 text-[11.5px] font-medium ${
                active
                  ? 'border-[var(--cd-text)] bg-[var(--cd-hover)] text-[var(--cd-text)]'
                  : 'border-[var(--cd-border)] text-[var(--cd-muted)]'
              }`}
            >
              {st.id}. {st.label}
            </div>
          );
        })}
      </div>

      <pre
        data-testid="ml-live-log"
        className="mt-3 max-h-56 overflow-y-auto rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--cd-text)]"
      >
        {runState.log_lines.length > 0
          ? runState.log_lines.join('\n')
          : 'No active run yet. Click "Run Full Pipeline (Colab)" to stream progress live.'}
      </pre>
    </div>
  );
}

function SliderField({
  label,
  valueLabel,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-medium text-[var(--cd-text)]">{label}</span>
        <span className="font-mono tabular-nums text-[var(--cd-muted)]">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(clampWeight(Number(e.target.value), min, max))}
        className="h-1.5 w-full cursor-pointer accent-[var(--cd-text)]"
      />
    </label>
  );
}

function MlWeightTunerCard({
  weights,
  dirty,
  saving,
  onChange,
  onSave,
}: {
  weights: MlWeights;
  dirty: boolean;
  saving: boolean;
  onChange: (next: MlWeights) => void;
  onSave: () => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--cd-border)] pb-3">
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--cd-text)]">
            Weights &amp; Guardrails
          </h2>
          <p className="text-[12px] text-[var(--cd-muted)]">
            Saved to <code className="font-mono">ops.ads_org_accounts.ml_config</code> and used on
            the next training run.
          </p>
        </div>
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={onSave}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--cd-text)] px-3 text-[12px] font-semibold text-[var(--cd-surface)] hover:opacity-90 disabled:opacity-40"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : dirty ? 'Save Weights' : 'Saved'}
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <SliderField
          label="Target Net Margin"
          valueLabel={`${Math.round(weights.target_net_margin * 100)}%`}
          value={weights.target_net_margin}
          min={0.1}
          max={0.6}
          step={0.01}
          onChange={(v) => onChange({ ...weights, target_net_margin: v })}
        />
        <SliderField
          label="Weekly Budget Cap"
          valueLabel={formatUsd(weights.weekly_budget_cap)}
          value={weights.weekly_budget_cap}
          min={200}
          max={10000}
          step={50}
          onChange={(v) => onChange({ ...weights, weekly_budget_cap: v })}
        />
        <SliderField
          label="Min Waste Spend"
          valueLabel={formatUsd(weights.min_waste_spend)}
          value={weights.min_waste_spend}
          min={20}
          max={500}
          step={10}
          onChange={(v) => onChange({ ...weights, min_waste_spend: v })}
        />
        <SliderField
          label="Diminishing Returns (γ)"
          valueLabel={weights.gamma.toFixed(2)}
          value={weights.gamma}
          min={0.4}
          max={0.95}
          step={0.01}
          onChange={(v) => onChange({ ...weights, gamma: v })}
        />
        <SliderField
          label="P10 Risk Aversion"
          valueLabel={weights.risk_aversion.toFixed(2)}
          value={weights.risk_aversion}
          min={0.0}
          max={0.8}
          step={0.05}
          onChange={(v) => onChange({ ...weights, risk_aversion: v })}
        />
        <SliderField
          label="Min Cluster Size"
          valueLabel={`${weights.min_cluster_size} terms`}
          value={weights.min_cluster_size}
          min={2}
          max={12}
          step={1}
          onChange={(v) => onChange({ ...weights, min_cluster_size: Math.round(v) })}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[var(--cd-border)] pt-3 text-[12px]">
        <label className="flex items-center gap-2">
          <span className="font-medium text-[var(--cd-text)]">Lookback:</span>
          <select
            value={weights.lookback_days}
            onChange={(e) => onChange({ ...weights, lookback_days: Number(e.target.value) })}
            className="h-8 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-2 text-[var(--cd-text)]"
          >
            <option value={14}>14 days</option>
            <option value={30}>30 days</option>
            <option value={60}>60 days</option>
            <option value={90}>90 days</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="font-medium text-[var(--cd-text)]">Backend:</span>
          <select
            value={weights.model_backend}
            onChange={(e) => onChange({ ...weights, model_backend: e.target.value })}
            className="h-8 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-2 text-[var(--cd-text)]"
          >
            <option value="lightgbm">LightGBM</option>
            <option value="xgboost">XGBoost</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="font-medium text-[var(--cd-text)]">Colab GPU:</span>
          <select
            value={weights.colab_gpu}
            onChange={(e) => onChange({ ...weights, colab_gpu: e.target.value })}
            className="h-8 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-2 text-[var(--cd-text)]"
          >
            <option value="T4">T4 (default)</option>
            <option value="L4">L4</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function MlHistoryTable({ reports }: { reports: MlReportSummary[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(reports[0]?.id ?? null);

  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)]">
      <div className="border-b border-[var(--cd-border)] px-4 py-3">
        <h2 className="text-[14px] font-semibold text-[var(--cd-text)]">
          Training &amp; Report History
        </h2>
      </div>
      {reports.length === 0 ? (
        <div className="px-4 py-6 text-[13px] text-[var(--cd-muted)]">
          No ML weekly reports generated yet.
        </div>
      ) : (
        <div className="divide-y divide-[var(--cd-border)]">
          {reports.map((r) => {
            const isOpen = expandedId === r.id;
            return (
              <div key={r.id}>
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : r.id)}
                  className="flex h-11 w-full items-center justify-between gap-4 px-4 text-left text-[13px] hover:bg-[var(--cd-hover)]"
                >
                  <span className="font-mono font-medium text-[var(--cd-text)]">{r.run_date}</span>
                  <span className="text-[var(--cd-muted)]">{r.backend}</span>
                  <span className="font-mono tabular-nums text-[var(--cd-text)]">
                    {r.scored_leads} leads
                  </span>
                  <span className="font-mono tabular-nums text-[var(--cd-text)]">
                    AUC {r.close_roc_auc.toFixed(2)}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--cd-text)]">
                    {r.waste_clusters} clusters
                  </span>
                  <span className="rounded-full bg-[var(--cd-hover)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--cd-text)]">
                    {r.approval_status}
                  </span>
                </button>
                {isOpen && r.report_markdown ? (
                  <pre className="max-h-64 overflow-y-auto border-t border-[var(--cd-border)] bg-[var(--cd-bg)] p-4 font-mono text-[11.5px] whitespace-pre-wrap text-[var(--cd-text)]">
                    {r.report_markdown}
                  </pre>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const SIM_SCENARIOS = [
  { key: 'baseline', label: 'Baseline' },
  { key: 'reallocate_optimal', label: 'Optimal Realloc' },
  { key: 'storm_surge', label: 'Storm Surge (+45%)' },
  { key: 'cpc_spike', label: 'CPC Spike (+30%)' },
  { key: 'margin_compression', label: 'Margin Shock (-20%)' },
  { key: 'scale_budget_2x', label: 'Scale 2x Budget' },
];

const VERDICT_STYLE: Record<string, { bg: string; fg: string }> = {
  Working: { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)' },
  Watch: { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)' },
  'Not Working': {
    bg: 'var(--cd-red-bg, rgba(239,68,68,0.12))',
    fg: 'var(--cd-red-fg, #EF4444)',
  },
};

function MlSimulationLab({
  scenario,
  sim,
  running,
  onSelectScenario,
  onRunOne,
  onCompareAll,
}: {
  scenario: string;
  sim: MlSimulationPayload | null;
  running: boolean;
  onSelectScenario: (key: string) => void;
  onRunOne: (key: string) => void;
  onCompareAll: () => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)] pb-3">
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--cd-text)]">
            Monte Carlo &amp; Stress-Test Lab (10,000 Trials)
          </h2>
          <p className="text-[12px] text-[var(--cd-muted)]">
            Uses your live slider weights to test which campaigns are working vs. losing money.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => onRunOne(scenario)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--cd-text)] px-3 text-[12px] font-semibold text-[var(--cd-surface)] hover:opacity-90 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Simulating...' : 'Run 10k Monte Carlo'}
          </button>
          <button
            type="button"
            disabled={running}
            onClick={onCompareAll}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-45"
          >
            Compare All 6 Scenarios
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {SIM_SCENARIOS.map((sc) => {
          const active = scenario === sc.key;
          return (
            <button
              key={sc.key}
              type="button"
              onClick={() => {
                onSelectScenario(sc.key);
                onRunOne(sc.key);
              }}
              className={`h-7 rounded-full px-3 text-[11.5px] font-medium transition-colors ${
                active
                  ? 'bg-[var(--cd-text)] text-[var(--cd-surface)]'
                  : 'border border-[var(--cd-border)] bg-[var(--cd-bg)] text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
              }`}
            >
              {sc.label}
            </button>
          );
        })}
      </div>

      {sim ? (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">Weekly Spend</div>
              <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--cd-text)]">
                {formatUsd(sim.total_spend_usd)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">P10 Downside</div>
              <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--cd-text)]">
                {formatUsd(sim.p10_net_profit_usd)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">P50 Median</div>
              <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--cd-text)]">
                {formatUsd(sim.p50_net_profit_usd)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">P90 Upside</div>
              <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--cd-text)]">
                {formatUsd(sim.p90_net_profit_usd)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">
                Win Prob ({sim.elapsed_ms} ms)
              </div>
              <div className="mt-1.5">
                <MonteCarloBar probPct={sim.prob_profitable_pct} band={sim.scenario_label} />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[var(--cd-border)]">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-[var(--cd-border)] bg-[var(--cd-bg)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
                <tr>
                  <th className="px-3 py-2">Market / Campaign</th>
                  <th className="px-3 py-2">Sim Spend</th>
                  <th className="px-3 py-2">P10</th>
                  <th className="px-3 py-2">Expected</th>
                  <th className="px-3 py-2">P90</th>
                  <th className="px-3 py-2">Win Prob</th>
                  <th className="px-3 py-2">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cd-border)]">
                {sim.markets.map((m) => {
                  const st = VERDICT_STYLE[m.verdict] ?? VERDICT_STYLE.Watch;
                  return (
                    <tr key={m.market_geo} className="h-11">
                      <td className="px-3 font-medium text-[var(--cd-text)]">{m.market_geo}</td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                        {formatUsd(m.simulated_weekly_spend_usd)}
                      </td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-muted)]">
                        {formatUsd(m.p10_net_profit_usd)}
                      </td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                        {formatUsd(m.expected_net_profit_usd)}
                      </td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-muted)]">
                        {formatUsd(m.p90_net_profit_usd)}
                      </td>
                      <td className="px-3">
                        <MonteCarloBar probPct={m.prob_profitable_pct} band="" />
                      </td>
                      <td className="px-3">
                        <span
                          className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: st.bg, color: st.fg }}
                        >
                          {m.verdict}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {sim.comparisons.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-[var(--cd-border)]">
              <table className="w-full text-left text-[12.5px]">
                <thead className="border-b border-[var(--cd-border)] bg-[var(--cd-bg)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
                  <tr>
                    <th className="px-3 py-2">Scenario Comparison</th>
                    <th className="px-3 py-2">Spend</th>
                    <th className="px-3 py-2">P10</th>
                    <th className="px-3 py-2">P50</th>
                    <th className="px-3 py-2">P90</th>
                    <th className="px-3 py-2">Win Prob</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--cd-border)]">
                  {sim.comparisons.map((c) => (
                    <tr key={c.scenario} className="h-11">
                      <td className="px-3 font-medium text-[var(--cd-text)]">{c.label}</td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                        {formatUsd(c.total_spend_usd)}
                      </td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-muted)]">
                        {formatUsd(c.p10_net_profit_usd)}
                      </td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                        {formatUsd(c.p50_net_profit_usd)}
                      </td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-muted)]">
                        {formatUsd(c.p90_net_profit_usd)}
                      </td>
                      <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                        {c.prob_profitable_pct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function msgFromErr(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function MlKpiGrid({ payload }: { payload: MlStatusPayload }) {
  const latest = payload.reports[0];
  const readiness = computeTrainingReadinessPct(payload.progress);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <KpiCard
        label="GBDT Training Readiness"
        value={`${readiness}%`}
        sub={`${payload.progress.total_leads}/${payload.progress.min_leads_for_gbdt} leads · ${payload.progress.closed_jobs}/${payload.progress.min_closed_for_gbdt} closed`}
      />
      <KpiCard
        label="Close Classifier ROC-AUC"
        value={latest ? latest.close_roc_auc.toFixed(2) : '—'}
        sub={latest ? latest.backend : 'No runs yet'}
      />
      <KpiCard
        label="Profit Regressor MAE"
        value={latest ? formatUsd(latest.profit_mae_usd) : '—'}
        sub={latest ? `${latest.waste_clusters} waste clusters` : 'Awaiting first run'}
      />
      <KpiCard
        label="Ops Attribution Volume"
        value={payload.progress.search_term_rows.toLocaleString()}
        sub={`${payload.progress.total_leads} CRM leads · ${payload.reports.length} reports`}
      />
    </div>
  );
}

const KW_VERDICT_STYLE: Record<string, { bg: string; fg: string }> = {
  Working: { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)' },
  Watch: { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)' },
  Wasting: {
    bg: 'var(--cd-red-bg, rgba(239,68,68,0.12))',
    fg: 'var(--cd-red-fg, #EF4444)',
  },
};

function MlKeywordProjectionsPanel({ data }: { data: MlKeywordProjectionsPayload | null }) {
  const [filter, setFilter] = useState<'All' | 'Working' | 'Watch' | 'Wasting'>('All');
  if (!data) return null;

  const filtered =
    filter === 'All' ? data.keywords : data.keywords.filter((k) => k.verdict === filter);

  return (
    <div className="space-y-4">
      {data.channels.length > 0 ? (
        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[var(--cd-text)]">
              Arc CRM Channel Totality (Google Ads · SEO / GEO · Direct)
            </h2>
            <span className="text-[11.5px] text-[var(--cd-muted)]">
              Live read-only from roofer-crm
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {data.channels.map((c) => (
              <div
                key={c.channel}
                className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3"
              >
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--cd-text)]">{c.channel}</span>
                  <span className="font-mono text-[11.5px] text-[var(--cd-muted)]">
                    {c.share_pct.toFixed(1)}%
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-[18px] font-semibold tabular-nums text-[var(--cd-text)]">
                  {c.leads} leads · {c.won_or_completed} won
                </div>
                <div className="mt-0.5 text-[11.5px] text-[var(--cd-muted)]">
                  Revenue {formatUsd(c.revenue_usd)}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)] pb-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--cd-text)]">
              Keyword Projections — What&apos;s Working vs. Wasting
            </h2>
            <p className="text-[12px] text-[var(--cd-muted)]">
              Top {data.total_terms} search terms from ops attribution ({data.working_count} working,{' '}
              {data.watch_count} watch, {data.wasting_count} wasting).
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['All', 'Working', 'Watch', 'Wasting'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`h-7 rounded-full px-3 text-[11.5px] font-medium ${
                  filter === tab
                    ? 'bg-[var(--cd-text)] text-[var(--cd-surface)]'
                    : 'border border-[var(--cd-border)] bg-[var(--cd-bg)] text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 max-h-80 overflow-y-auto rounded-lg border border-[var(--cd-border)]">
          <table className="w-full text-left text-[12.5px]">
            <thead className="sticky top-0 border-b border-[var(--cd-border)] bg-[var(--cd-bg)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
              <tr>
                <th className="px-3 py-2">Search Term</th>
                <th className="px-3 py-2">Market</th>
                <th className="px-3 py-2">Clicks</th>
                <th className="px-3 py-2">30d Spend</th>
                <th className="px-3 py-2">Leads / Won</th>
                <th className="px-3 py-2">30d Net Profit</th>
                <th className="px-3 py-2">Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cd-border)]">
              {filtered.slice(0, 30).map((k, idx) => {
                const st = KW_VERDICT_STYLE[k.verdict] ?? KW_VERDICT_STYLE.Watch;
                return (
                  <tr key={`${k.search_term}-${idx}`} className="h-10">
                    <td className="px-3 font-medium text-[var(--cd-text)]">{k.search_term}</td>
                    <td className="px-3 text-[var(--cd-muted)]">{k.market_geo}</td>
                    <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">{k.clicks}</td>
                    <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                      {formatUsd(k.projected_30d_spend_usd)}
                    </td>
                    <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                      {k.crm_leads} / {k.closed_jobs}
                    </td>
                    <td className="px-3 font-mono tabular-nums text-[var(--cd-text)]">
                      {formatUsd(k.projected_30d_profit_usd)}
                    </td>
                    <td className="px-3">
                      <span
                        className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: st.bg, color: st.fg }}
                      >
                        {k.verdict}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function mlHeaderCopy(mode: 'optimizer' | 'moneyball') {
  if (mode === 'moneyball') {
    return {
      title: 'Moneyball Projections — 10,000-Trial Monte Carlo & Keyword Odds',
      subtitle: 'Scenario stress-testing, market win probabilities, and keyword conversion projections.',
    };
  }
  return {
    title: 'ML Optimizer — Job-Margin & Waste Engine',
    subtitle: 'Live Colab GPU pipeline, cold-start training readiness, and hyperparameter guardrails.',
  };
}

export function RebootMlOptimizerView({ mode = 'optimizer' }: { mode?: 'optimizer' | 'moneyball' } = {}) {
  const headerCopy = mlHeaderCopy(mode);
  const showToast = useCommandStore((s) => s.showToast);
  const [payload, setPayload] = useState<MlStatusPayload | null>(null);
  const [draftWeights, setDraftWeights] = useState<MlWeights | null>(null);
  const [saving, setSaving] = useState(false);
  const [scenario, setScenario] = useState('baseline');
  const [simPayload, setSimPayload] = useState<MlSimulationPayload | null>(null);
  const [simRunning, setSimRunning] = useState(false);
  const [kwPayload, setKwPayload] = useState<MlKeywordProjectionsPayload | null>(null);
  const [bqPayload, setBqPayload] = useState<BqDiagnosticsPayload | null>(null);

  const runSim = useCallback(
    async (orgId: string, scKey: string, w: MlWeights) => {
      setSimRunning(true);
      try {
        const res = await api.runRebootMlSimulation(orgId, scKey, w, 10000);
        setSimPayload(res);
      } catch (err) {
        showToast(msgFromErr(err, 'Simulation failed'));
      } finally {
        setSimRunning(false);
      }
    },
    [showToast],
  );

  const load = useCallback(
    async (orgId?: string) => {
      const next = await api.fetchRebootMlStatus(orgId);
      setPayload(next);
      setDraftWeights((prev) => (prev ? prev : next.weights));
      void api.fetchRebootMlKeywords(next.selected_org_id).then(setKwPayload).catch(() => {});
      void api.fetchRebootMlBigQuery().then(setBqPayload).catch(() => {});
      setSimPayload((prev) => {
        if (!prev) {
          void runSim(next.selected_org_id, 'baseline', next.weights);
        }
        return prev;
      });
    },
    [runSim],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (payload?.run_state.status !== 'running') return undefined;
    const timer = window.setInterval(() => {
      void load(payload.selected_org_id);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [payload?.run_state.status, payload?.selected_org_id, load]);

  if (!payload || !draftWeights) {
    return <LoadingState labelKey="mlOptimizer" variant="page" size="md" />;
  }

  const latest = payload.reports[0];
  const dirty = !weightsEqual(draftWeights, payload.weights);

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await api.saveRebootMlWeights(payload.selected_org_id, draftWeights);
      setPayload((p) => (p ? { ...p, weights: saved } : p));
      setDraftWeights(saved);
      showToast('ML weights saved to ops.');
    } catch (err) {
      showToast(msgFromErr(err, 'Failed to save weights'));
    } finally {
      setSaving(false);
    }
  };

  const handleStart = async (mode: 'full' | 'sync_only' | 'dry_run_only') => {
    try {
      const runState = await api.startRebootMlRun(payload.selected_org_id, mode);
      setPayload((p) => (p ? { ...p, run_state: runState } : p));
    } catch (err) {
      showToast(msgFromErr(err, 'Failed to start ML run'));
    }
  };

  const handleStop = async () => {
    const runState = await api.stopRebootMlRun();
    setPayload((p) => (p ? { ...p, run_state: runState } : p));
    showToast('ML run stopped.');
  };

  const handleApplyPending = async () => {
    try {
      const runState = await api.applyRebootMlReport(payload.selected_org_id);
      setPayload((p) => (p ? { ...p, run_state: runState } : p));
      showToast('Applying pending negative keywords...');
    } catch (err) {
      showToast(msgFromErr(err, 'Failed to apply report'));
    }
  };

  const hasPendingReport =
    latest?.approval_status === 'pending_review' || latest?.approval_status === 'approved';

  return (
    <div className="space-y-5 p-6">
      <SectionHeader
        title={headerCopy.title}
        subtitle={headerCopy.subtitle}
        right={
          <>
            <ModePill mode={payload.mode} />
            <button
              type="button"
              onClick={() => void load(payload.selected_org_id)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </>
        }
      />

      <MlKpiGrid payload={payload} />

      <MlOffloadLinksBar />

      <MlLiveRunPanel
        runState={payload.run_state}
        hasPendingReport={hasPendingReport}
        onStart={(m) => void handleStart(m)}
        onApplyPending={() => void handleApplyPending()}
        onStop={() => void handleStop()}
      />

      <MlWeightTunerCard
        weights={draftWeights}
        dirty={dirty}
        saving={saving}
        onChange={setDraftWeights}
        onSave={() => void handleSave()}
      />

      <MlSimulationLab
        scenario={scenario}
        sim={simPayload}
        running={simRunning}
        onSelectScenario={setScenario}
        onRunOne={(scKey) => void runSim(payload.selected_org_id, scKey, draftWeights)}
        onCompareAll={() => void runSim(payload.selected_org_id, 'compare_all', draftWeights)}
      />

      <MlKeywordProjectionsPanel data={kwPayload} />

      <BigQueryDiagnosticsCard
        data={bqPayload}
        onRefresh={() => void api.fetchRebootMlBigQuery().then(setBqPayload).catch(() => {})}
      />

      <MlHistoryTable reports={payload.reports} />
    </div>
  );
}
