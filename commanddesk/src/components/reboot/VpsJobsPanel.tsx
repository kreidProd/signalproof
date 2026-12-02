import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui';
import { classifyError, labels, t } from '@/config/labels';
import { api } from '../../lib/api';
import type { VpsJobsPayload } from '../../types/domain';

function formatShortTs(raw: string): string {
  if (!raw || raw === '-') return '-';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function stateBadgeStyle(active: string, result: string) {
  const failed = active === 'failed' || (result !== 'success' && result !== 'unknown');
  if (active === 'activating') {
    return { backgroundColor: 'var(--cd-amber-bg)', color: 'var(--cd-amber-fg)' };
  }
  if (failed) {
    return { backgroundColor: 'rgba(239,68,68,0.12)', color: '#EF4444' };
  }
  return { backgroundColor: 'var(--cd-emerald-bg)', color: 'var(--cd-emerald-fg)' };
}

export function VpsJobsPanel() {
  const [payload, setPayload] = useState<VpsJobsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [triggeringUnit, setTriggeringUnit] = useState<string | null>(null);
  const [logUnit, setLogUnit] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.fetchRebootVpsJobs();
      setPayload(data);
    } catch (err) {
      const c = classifyError(err);
      setNotice(`[${c.code}] ${c.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const handleTrigger = async (service: string) => {
    setTriggeringUnit(service);
    setNotice(null);
    try {
      const res = await api.triggerRebootVpsJob(service);
      setNotice(`${res.unit}: ${res.message}`);
      await loadJobs();
    } catch (err) {
      const c = classifyError(err);
      setNotice(`[${c.code}] ${service}: ${c.message}`);
    } finally {
      setTriggeringUnit(null);
    }
  };

  const handleViewLogs = async (service: string) => {
    setLogUnit(service);
    setLogsLoading(true);
    try {
      const res = await api.fetchRebootVpsJobLogs(service, 40);
      setLogLines(res.lines);
    } catch (err) {
      const c = classifyError(err);
      setLogLines([`[${c.code}] ${c.message}`]);
    } finally {
      setLogsLoading(false);
    }
  };

  return (
    <div
      data-testid="vps-jobs-panel"
      className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
            {t.vps.title}
          </h2>
          <p className="text-[11.5px] text-[var(--cd-muted)]">
            {t.vps.subPrefix} {payload?.host ?? 'reboot-ops-vm'}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadJobs()}
          disabled={loading}
          className="rounded-md border border-[var(--cd-border)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-50"
        >
          {loading ? 'Refreshing...' : t.actions.refresh}
        </button>
      </div>

      {notice && (
        <div className="mt-2.5 rounded-md border border-[var(--cd-border)] bg-[var(--cd-hover)] px-3 py-1.5 text-[11.5px] text-[var(--cd-text)]">
          {notice}
        </div>
      )}

      {payload && !payload.available ? (
        <p className="mt-3 text-[12px] text-[var(--cd-muted)]">
          {t.vps.unavailablePrefix} <code>reboot-ops-vm</code>.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-[var(--cd-border)] text-[11px] text-[var(--cd-muted)]">
                <th className="py-2 pr-3">Service</th>
                <th className="py-2 pr-3">Next Run</th>
                <th className="py-2 pr-3">Last Run</th>
                <th className="py-2 pr-3">State / Result</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(payload?.jobs ?? []).map((job) => (
                <tr key={job.service} className="h-11 border-b border-[var(--cd-border)] last:border-b-0">
                  <td className="py-2 pr-3 font-mono font-medium text-[var(--cd-text)]">
                    {job.service}
                  </td>
                  <td className="py-2 pr-3 tabular-nums text-[var(--cd-muted)]">
                    {formatShortTs(job.next_run)}
                  </td>
                  <td className="py-2 pr-3 tabular-nums text-[var(--cd-muted)]">
                    {formatShortTs(job.last_run)}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className="rounded px-2 py-0.5 text-[11px] font-semibold"
                      style={stateBadgeStyle(job.active_state, job.result)}
                    >
                      {job.active_state} / {job.result}
                    </span>
                  </td>
                  <td className="py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleTrigger(job.service)}
                        disabled={triggeringUnit === job.service}
                        className="rounded border border-[var(--cd-border)] px-2 py-0.5 text-[11px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-50"
                      >
                        {triggeringUnit === job.service ? t.vps.starting : t.vps.runNow}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleViewLogs(job.service)}
                        className="rounded border border-[var(--cd-border)] px-2 py-0.5 text-[11px] font-medium text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]"
                      >
                        {t.vps.logs}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {logUnit && (
        <div className="mt-4 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] p-3">
          <div className="flex items-center justify-between gap-2 pb-2">
            <span className="font-mono text-[11.5px] font-semibold text-[var(--cd-text)]">
              journalctl -u {logUnit} (last 40 lines)
            </span>
            <button
              type="button"
              onClick={() => setLogUnit(null)}
              className="text-[11px] text-[var(--cd-muted)] hover:text-[var(--cd-text)]"
            >
              {t.vps.close}
            </button>
          </div>
          <pre className="max-h-56 overflow-auto font-mono text-[11px] leading-relaxed text-[var(--cd-muted)]">
            {logsLoading ? (
              <LoadingState labelKey="vpsLogs" variant="inline" size="sm" />
            ) : logLines.length ? (
              logLines.join('\n')
            ) : (
              labels.empty.vpsLogs
            )}
          </pre>
        </div>
      )}
    </div>
  );
}
