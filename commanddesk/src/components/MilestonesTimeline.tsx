import { useMemo, useState } from 'react';
import { Calendar, Plus, X } from 'lucide-react';
import { addDaysIso, computeCompletionPct, formatShortDate, todayIsoUtc } from '../lib/milestoneDates';
import { useCommandStore } from '../store/useCommandStore';
import type { Issue, Milestone } from '../types/domain';
import { ProgressRing } from './IssueStatusIcon';

interface SprintBreakdown {
  done: number;
  inProgress: number;
  blocked: number;
  remaining: number;
  total: number;
  pct: number;
}

function computeSprintBreakdown(ms: Milestone, issues: Issue[]): SprintBreakdown {
  const scoped = issues.filter((i) => i.milestone_id === ms.id);
  if (scoped.length === 0) {
    return {
      done: ms.done_issues,
      inProgress: 0,
      blocked: 0,
      remaining: Math.max(0, ms.total_issues - ms.done_issues),
      total: ms.total_issues,
      pct: ms.completion_pct,
    };
  }
  let done = 0;
  let inProgress = 0;
  let blocked = 0;
  for (const iss of scoped) {
    if (iss.state === 'done' || iss.state === 'canceled') done += 1;
    else if (iss.state === 'blocked') blocked += 1;
    else if (iss.state === 'in_progress' || iss.state === 'in_review') inProgress += 1;
  }
  const total = scoped.length;
  const remaining = Math.max(0, total - done - inProgress - blocked);
  return { done, inProgress, blocked, remaining, total, pct: computeCompletionPct(total, done) };
}

export function NewMilestoneModal() {
  const activeModal = useCommandStore((s) => s.activeModal);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);
  const projects = useCommandStore((s) => s.projects);
  const createMilestone = useCommandStore((s) => s.createMilestone);

  const initialStart = useMemo(() => todayIsoUtc(), []);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(initialStart);
  const [targetDate, setTargetDate] = useState(() => addDaysIso(initialStart, 14));
  const [targetEdited, setTargetEdited] = useState(false);

  if (activeModal !== 'new_milestone') return null;

  const resolvedProjectId = projectId || projects[0]?.id || '';

  function handleStartChange(nextStart: string) {
    setStartDate(nextStart);
    if (!targetEdited) {
      setTargetDate(addDaysIso(nextStart, 14));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !resolvedProjectId) return;
    await createMilestone({
      project_id: resolvedProjectId,
      name: name.trim(),
      start_date: startDate,
      target_date: targetDate,
      status: 'active',
    });
    setName('');
    setTargetEdited(false);
    setActiveModal(null);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form
        data-testid="milestone-modal"
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-[420px] space-y-4 rounded-lg border border-white/[0.08] bg-[#16171A] p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#F7F8F8]">New 2-Week Milestone</h2>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded p-1 text-[#8A8F98] hover:text-[#F7F8F8]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-[12px] text-[#8A8F98]">Project</span>
            <select
              value={resolvedProjectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="h-8 w-full rounded border border-white/[0.06] bg-[#101113] px-2.5 text-[13px] text-[#F7F8F8] outline-none focus:border-[#5E6AD2]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[12px] text-[#8A8F98]">Milestone Name</span>
            <input
              data-testid="milestone-name-input"
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Sprint 4: Scanner Hardening"
              className="h-8 w-full rounded border border-white/[0.06] bg-[#101113] px-2.5 text-[13px] text-[#F7F8F8] placeholder-[#8A8F98] outline-none focus:border-[#5E6AD2]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[12px] text-[#8A8F98]">Start Date</span>
              <input
                data-testid="milestone-start-input"
                type="date"
                value={startDate}
                onChange={(e) => handleStartChange(e.target.value)}
                className="h-8 w-full rounded border border-white/[0.06] bg-[#101113] px-2.5 text-[13px] text-[#F7F8F8] outline-none focus:border-[#5E6AD2]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-[#8A8F98]">Target Date (+14d)</span>
              <input
                data-testid="milestone-target-input"
                type="date"
                value={targetDate}
                onChange={(e) => {
                  setTargetEdited(true);
                  setTargetDate(e.target.value);
                }}
                className="h-8 w-full rounded border border-white/[0.06] bg-[#101113] px-2.5 text-[13px] text-[#F7F8F8] outline-none focus:border-[#5E6AD2]"
              />
            </label>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="h-8 rounded border border-white/[0.06] px-3 text-[12px] text-[#8A8F98] hover:text-[#F7F8F8]"
          >
            Cancel
          </button>
          <button
            data-testid="milestone-submit-btn"
            type="submit"
            className="h-8 rounded bg-[#5E6AD2] px-3 text-[12px] font-medium text-[#F7F8F8] hover:bg-[#6C77DC]"
          >
            Create Milestone
          </button>
        </div>
      </form>
    </div>
  );
}

export function MilestonesTimeline() {
  const milestones = useCommandStore((s) => s.milestones);
  const projects = useCommandStore((s) => s.projects);
  const issues = useCommandStore((s) => s.issues);
  const setActiveNav = useCommandStore((s) => s.setActiveNav);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);

  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.name);
    return map;
  }, [projects]);

  return (
    <div data-testid="milestones-timeline" className="flex-1 overflow-y-auto bg-[#08090A] p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[16px] font-semibold text-[#F7F8F8]">2-Week Sprint Milestones</h1>
            <p className="text-[12px] text-[#8A8F98]">Track sprint velocity, blocked work, and target dates.</p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal('new_milestone')}
            className="flex h-8 items-center gap-1.5 rounded-md bg-[#5E6AD2] px-3 text-[12px] font-medium text-[#F7F8F8] hover:bg-[#6C77DC]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Milestone</span>
          </button>
        </div>

        <div className="space-y-3">
          {milestones.map((ms) => {
            const stats = computeSprintBreakdown(ms, issues);
            const total = Math.max(1, stats.total);
            return (
              <div
                key={ms.id}
                onClick={() => setActiveNav(`milestone:${ms.id}`)}
                className="cursor-pointer space-y-3 rounded-lg border border-white/[0.06] bg-[#16171A] p-4 transition-colors hover:border-white/[0.14]"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <ProgressRing pct={stats.pct} size={16} />
                    <span className="text-[14px] font-semibold text-[#F7F8F8]">{ms.name}</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-[#8A8F98]">
                      {projectNames.get(ms.project_id) ?? 'Project'}
                    </span>
                    {ms.status === 'active' && (
                      <span className="rounded bg-[#5E6AD2]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#A3ACEF]">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px] text-[#8A8F98]">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>
                      {formatShortDate(ms.start_date)} – {formatShortDate(ms.target_date)}
                    </span>
                  </div>
                </div>

                <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div style={{ width: `${(stats.done / total) * 100}%` }} className="bg-[#5E6AD2]" />
                  <div style={{ width: `${(stats.inProgress / total) * 100}%` }} className="bg-[#F2C94C]" />
                  <div style={{ width: `${(stats.blocked / total) * 100}%` }} className="bg-[#E5484D]" />
                </div>

                <div className="flex items-center justify-between text-[12px] text-[#8A8F98]">
                  <span>
                    {stats.done}/{stats.total} completed ({stats.pct}%)
                  </span>
                  <span>
                    {stats.inProgress} active · {stats.blocked} blocked · {stats.remaining} todo
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
