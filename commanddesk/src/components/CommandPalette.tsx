import { useState } from 'react';
import { Command } from 'cmdk';
import { X } from 'lucide-react';
import { PRIORITY_LABELS, STATE_LABELS, STATE_ORDER } from '../lib/filterIssues';
import { useCommandStore } from '../store/useCommandStore';
import type { IssueState } from '../types/domain';
import { IssueStatusIcon, PriorityIcon } from './IssueStatusIcon';

function PaletteModal() {
  const setActiveModal = useCommandStore((s) => s.setActiveModal);
  const setActiveNav = useCommandStore((s) => s.setActiveNav);
  const setViewMode = useCommandStore((s) => s.setViewMode);
  const openDrawer = useCommandStore((s) => s.openDrawer);
  const runAutoTriage = useCommandStore((s) => s.runAutoTriage);
  const issues = useCommandStore((s) => s.issues);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[14vh] px-4">
      <div
        data-testid="command-palette"
        className="w-full max-w-[540px] overflow-hidden rounded-lg border border-white/[0.08] bg-[#16171A] shadow-2xl"
      >
        <Command label="Command Palette">
          <div className="border-b border-white/[0.06] px-3 py-2">
            <Command.Input
              data-testid="command-palette-input"
              autoFocus
              placeholder="Type a command or search issues..."
              className="w-full bg-transparent text-[13px] text-[#F7F8F8] placeholder-[#8A8F98] outline-none"
            />
          </div>
          <Command.List className="max-h-[340px] overflow-y-auto p-1.5 text-[13px]">
            <Command.Empty className="px-3 py-6 text-center text-[12px] text-[#8A8F98]">
              No matching commands or issues.
            </Command.Empty>

            <Command.Group heading="Actions" className="px-2 py-1 text-[11px] font-medium text-[#8A8F98]">
              <Command.Item
                onSelect={() => setActiveModal('quick_create')}
                className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                <span>Create new issue</span>
                <kbd className="rounded bg-[#101113] px-1.5 py-0.5 text-[11px] text-[#8A8F98]">C</kbd>
              </Command.Item>
              <Command.Item
                onSelect={() => setActiveModal('new_milestone')}
                className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                <span>Create 2-week milestone</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setActiveModal(null);
                  void runAutoTriage();
                }}
                className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                <span>Run Auto-Triage</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setViewMode('list');
                  setActiveModal(null);
                }}
                className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                <span>Switch to List view</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setViewMode('board');
                  setActiveModal(null);
                }}
                className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                <span>Switch to Board view</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Navigation" className="px-2 py-1 text-[11px] font-medium text-[#8A8F98]">
              <Command.Item
                onSelect={() => {
                  setActiveNav('all');
                  setActiveModal(null);
                }}
                className="cursor-pointer rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                Go to All Issues
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setActiveNav('needs_input');
                  setActiveModal(null);
                }}
                className="cursor-pointer rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                Go to Needs Input
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setActiveNav('timeline');
                  setActiveModal(null);
                }}
                className="cursor-pointer rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                Go to Milestones Timeline
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setActiveNav('command_center');
                  setActiveModal(null);
                }}
                className="cursor-pointer rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
              >
                Go to Agent Command Center
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Issues" className="px-2 py-1 text-[11px] font-medium text-[#8A8F98]">
              {issues.slice(0, 30).map((iss) => (
                <Command.Item
                  key={iss.id}
                  value={`${iss.identifier} ${iss.title}`}
                  onSelect={() => {
                    setActiveModal(null);
                    void openDrawer(iss.id);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[#F7F8F8] aria-selected:bg-[#1D1F24]"
                >
                  <IssueStatusIcon state={iss.state} size={13} />
                  <span className="font-mono text-[11px] text-[#8A8F98]">{iss.identifier}</span>
                  <span className="truncate">{iss.title}</span>
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}

function QuickCreateModal() {
  const projects = useCommandStore((s) => s.projects);
  const milestones = useCommandStore((s) => s.milestones);
  const createIssue = useCommandStore((s) => s.createIssue);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);

  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [milestoneId, setMilestoneId] = useState('');
  const [state, setState] = useState<IssueState>('todo');
  const [priority, setPriority] = useState(2);

  const resolvedProjectId = projectId || projects[0]?.id || '';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !resolvedProjectId) return;
    await createIssue({
      project_id: resolvedProjectId,
      milestone_id: milestoneId || null,
      title: title.trim(),
      state,
      priority,
    });
    setActiveModal(null);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[14vh] px-4">
      <form
        data-testid="quick-create-modal"
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-[480px] space-y-3 rounded-lg border border-white/[0.08] bg-[#16171A] p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-[#F7F8F8]">New Issue</span>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded p-1 text-[#8A8F98] hover:text-[#F7F8F8]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          data-testid="quick-create-title-input"
          type="text"
          required
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Issue title"
          className="h-9 w-full rounded border border-white/[0.06] bg-[#101113] px-3 text-[14px] text-[#F7F8F8] placeholder-[#8A8F98] outline-none focus:border-[#5E6AD2]"
        />

        <div className="grid grid-cols-2 gap-2">
          <select
            value={resolvedProjectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="h-8 rounded border border-white/[0.06] bg-[#101113] px-2 text-[12px] text-[#F7F8F8] outline-none"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={milestoneId}
            onChange={(e) => setMilestoneId(e.target.value)}
            className="h-8 rounded border border-white/[0.06] bg-[#101113] px-2 text-[12px] text-[#F7F8F8] outline-none"
          >
            <option value="">No Milestone</option>
            {milestones.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <select
            value={state}
            onChange={(e) => setState(e.target.value as IssueState)}
            className="h-8 rounded border border-white/[0.06] bg-[#101113] px-2 text-[12px] text-[#F7F8F8] outline-none"
          >
            {STATE_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATE_LABELS[s]}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value))}
            className="h-8 rounded border border-white/[0.06] bg-[#101113] px-2 text-[12px] text-[#F7F8F8] outline-none"
          >
            {[0, 1, 2, 3, 4].map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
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
            data-testid="quick-create-submit-btn"
            type="submit"
            className="h-8 rounded bg-[#5E6AD2] px-3 text-[12px] font-medium text-[#F7F8F8] hover:bg-[#6C77DC]"
          >
            Create Issue
          </button>
        </div>
      </form>
    </div>
  );
}

function IssuePickers() {
  const activeModal = useCommandStore((s) => s.activeModal);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);
  const selectedIssueId = useCommandStore((s) => s.selectedIssueId);
  const drawerIssueId = useCommandStore((s) => s.drawerIssueId);
  const issues = useCommandStore((s) => s.issues);
  const labels = useCommandStore((s) => s.labels);
  const updateIssueOptimistic = useCommandStore((s) => s.updateIssueOptimistic);

  const targetId = drawerIssueId ?? selectedIssueId;
  const targetIssue = targetId ? issues.find((i) => i.id === targetId) : undefined;
  if (!targetIssue) return null;

  if (activeModal === 'status_picker') {
    return (
      <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[18vh] px-4">
        <div
          data-testid="status-picker"
          className="w-full max-w-[280px] rounded-lg border border-white/[0.08] bg-[#16171A] p-1.5 shadow-2xl"
        >
          <div className="px-2 py-1 text-[11px] font-medium text-[#8A8F98]">
            Set Status · {targetIssue.identifier}
          </div>
          {STATE_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              data-testid={`status-opt-${s}`}
              onClick={() => {
                void updateIssueOptimistic(targetIssue.id, { state: s });
                setActiveModal(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] text-[#F7F8F8] hover:bg-[#1D1F24]"
            >
              <IssueStatusIcon state={s} />
              <span>{STATE_LABELS[s]}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (activeModal === 'priority_picker') {
    return (
      <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[18vh] px-4">
        <div
          data-testid="priority-picker"
          className="w-full max-w-[280px] rounded-lg border border-white/[0.08] bg-[#16171A] p-1.5 shadow-2xl"
        >
          <div className="px-2 py-1 text-[11px] font-medium text-[#8A8F98]">
            Set Priority · {targetIssue.identifier}
          </div>
          {[1, 2, 3, 4, 0].map((p) => (
            <button
              key={p}
              type="button"
              data-testid={`priority-opt-${p}`}
              onClick={() => {
                void updateIssueOptimistic(targetIssue.id, { priority: p });
                setActiveModal(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] text-[#F7F8F8] hover:bg-[#1D1F24]"
            >
              <PriorityIcon priority={p} />
              <span>{PRIORITY_LABELS[p]}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (activeModal === 'label_picker') {
    return (
      <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[18vh] px-4">
        <div
          data-testid="label-picker"
          className="w-full max-w-[280px] rounded-lg border border-white/[0.08] bg-[#16171A] p-1.5 shadow-2xl"
        >
          <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-[#8A8F98]">
            <span>Toggle Labels · {targetIssue.identifier}</span>
            <button type="button" onClick={() => setActiveModal(null)} className="text-[#8A8F98] hover:text-[#F7F8F8]">
              Done
            </button>
          </div>
          {labels.map((lbl) => {
            const active = targetIssue.labels.includes(lbl.id) || targetIssue.labels.includes(lbl.name);
            return (
              <button
                key={lbl.id}
                type="button"
                onClick={() => {
                  const next = active
                    ? targetIssue.labels.filter((l) => l !== lbl.id && l !== lbl.name)
                    : [...targetIssue.labels, lbl.id];
                  void updateIssueOptimistic(targetIssue.id, { labels: next });
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] text-[#F7F8F8] hover:bg-[#1D1F24]"
              >
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: lbl.color }} />
                  <span>{lbl.name}</span>
                </span>
                {active && <span className="text-[11px] text-[#5E6AD2]">Active</span>}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return null;
}

export function CommandPalette() {
  const activeModal = useCommandStore((s) => s.activeModal);

  if (activeModal === 'palette') return <PaletteModal />;
  if (activeModal === 'quick_create') return <QuickCreateModal />;
  if (activeModal === 'status_picker' || activeModal === 'priority_picker' || activeModal === 'label_picker') {
    return <IssuePickers />;
  }
  return null;
}
