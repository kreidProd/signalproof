import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { X } from 'lucide-react';
import { PRIORITY_LABELS, STATE_LABELS, STATE_ORDER } from '../lib/filterIssues';
import { useCommandStore } from '../store/useCommandStore';
import type { Comment, Issue, IssueState, Label, Milestone } from '../types/domain';
import { IssueStatusIcon, PriorityIcon } from './IssueStatusIcon';

interface DrawerRelationsProps {
  issue: Issue;
  allIssues: Issue[];
  subIssues: Issue[];
  onOpenIssue: (id: string) => void;
}

function DrawerRelations({ issue, allIssues, subIssues, onOpenIssue }: DrawerRelationsProps) {
  const parent = issue.parent_id ? allIssues.find((i) => i.id === issue.parent_id) : undefined;
  const blockers = issue.blocked_by
    .map((id) => allIssues.find((i) => i.id === id || i.identifier === id))
    .filter((i): i is Issue => Boolean(i));

  if (!parent && blockers.length === 0 && subIssues.length === 0) return null;

  return (
    <div className="space-y-3 border-t border-white/[0.06] pt-3">
      {parent && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#8A8F98]">Parent Epic</span>
          <button
            type="button"
            onClick={() => onOpenIssue(parent.id)}
            className="flex w-full items-center gap-2 rounded border border-white/[0.06] bg-[#101113] px-2.5 py-1.5 text-left text-[12px] text-[#F7F8F8] hover:border-white/[0.14]"
          >
            <span className="font-mono text-[#8A8F98]">{parent.identifier}</span>
            <span className="truncate">{parent.title}</span>
          </button>
        </div>
      )}

      {blockers.length > 0 && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#8A8F98]">Blocked By</span>
          <div className="flex flex-wrap gap-1.5">
            {blockers.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onOpenIssue(b.id)}
                className="flex items-center gap-1.5 rounded-full border border-[#E5484D]/40 bg-[#E5484D]/10 px-2.5 py-0.5 text-[11px] text-[#F7F8F8]"
              >
                <span className="font-mono">{b.identifier}</span>
                <span className="max-w-[140px] truncate">{b.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {subIssues.length > 0 && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#8A8F98]">
            Sub-issues ({subIssues.length})
          </span>
          <div className="space-y-1">
            {subIssues.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => onOpenIssue(sub.id)}
                className="flex w-full items-center gap-2 rounded border border-white/[0.06] bg-[#101113] px-2.5 py-1.5 text-left text-[12px] text-[#F7F8F8] hover:border-white/[0.14]"
              >
                <IssueStatusIcon state={sub.state} size={13} />
                <span className="font-mono text-[#8A8F98]">{sub.identifier}</span>
                <span className="truncate">{sub.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface DrawerPropertiesProps {
  issue: Issue;
  milestones: Milestone[];
  labels: Label[];
  onPatch: (patch: Partial<Issue>) => void;
}

function DrawerProperties({ issue, milestones, labels, onPatch }: DrawerPropertiesProps) {
  function toggleLabel(labelId: string) {
    const exists = issue.labels.includes(labelId);
    const next = exists ? issue.labels.filter((l) => l !== labelId) : [...issue.labels, labelId];
    onPatch({ labels: next });
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="space-y-1">
          <span className="text-[11px] text-[#8A8F98]">State</span>
          <select
            data-testid="drawer-state-select"
            value={issue.state}
            onChange={(e) => onPatch({ state: e.target.value as IssueState })}
            className="h-8 w-full rounded border border-white/[0.06] bg-[#101113] px-2 text-[12px] text-[#F7F8F8] outline-none focus:border-[#5E6AD2]"
          >
            {STATE_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8A8F98]">Priority</span>
          <div className="flex items-center gap-1.5 rounded border border-white/[0.06] bg-[#101113] px-2">
            <PriorityIcon priority={issue.priority} size={13} />
            <select
              data-testid="drawer-priority-select"
              value={issue.priority}
              onChange={(e) => onPatch({ priority: Number(e.target.value) })}
              className="h-8 w-full bg-transparent text-[12px] text-[#F7F8F8] outline-none"
            >
              {[0, 1, 2, 3, 4].map((p) => (
                <option key={p} value={p} className="bg-[#101113]">
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </div>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[#8A8F98]">Milestone</span>
          <select
            value={issue.milestone_id ?? ''}
            onChange={(e) => onPatch({ milestone_id: e.target.value || null })}
            className="h-8 w-full rounded border border-white/[0.06] bg-[#101113] px-2 text-[12px] text-[#F7F8F8] outline-none focus:border-[#5E6AD2]"
          >
            <option value="">No Milestone</option>
            {milestones.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-end">
          <button
            type="button"
            data-testid="drawer-needs-input-toggle"
            onClick={() => onPatch({ needs_user_input: !issue.needs_user_input })}
            className={`h-9 w-full rounded-lg border px-3 text-[12.5px] font-medium transition-colors ${
              issue.needs_user_input
                ? 'border-[#5E6AD2] bg-[#1E223D] text-[#F7F8F8]'
                : 'border-white/[0.08] bg-[#101113] text-[#8A8F98] hover:text-[#F7F8F8]'
            }`}
          >
            {issue.needs_user_input ? 'Needs Input: ON' : 'Needs Input: OFF'}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="text-[11px] text-[#8A8F98]">Labels</span>
        <div className="flex flex-wrap gap-1.5">
          {labels.map((lbl) => {
            const active = issue.labels.includes(lbl.id) || issue.labels.includes(lbl.name);
            return (
              <button
                key={lbl.id}
                type="button"
                onClick={() => toggleLabel(lbl.id)}
                className={`flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12px] transition-colors ${
                  active
                    ? 'border-[#5E6AD2] bg-[#1E223D] text-[#F7F8F8]'
                    : 'border-white/[0.08] bg-[#101113] text-[#8A8F98] hover:text-[#F7F8F8]'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: lbl.color }} />
                <span>{lbl.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

function DrawerComments({
  comments,
  onAddComment,
}: {
  comments: Comment[];
  onAddComment: (body: string) => Promise<void>;
}) {
  const [commentDraft, setCommentDraft] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!commentDraft.trim()) return;
    const text = commentDraft.trim();
    setCommentDraft('');
    await onAddComment(text);
  }

  return (
    <div className="space-y-2 border-t border-white/[0.06] pt-3">
      <span className="text-[11px] font-medium uppercase tracking-wider text-[#8A8F98]">
        Comments ({comments.length})
      </span>
      <div className="space-y-2">
        {comments.map((c) => (
          <div key={c.id} className="rounded border border-white/[0.06] bg-[#101113] p-2.5 text-[12px]">
            <div className="mb-1 flex items-center justify-between text-[#8A8F98]">
              <span className="font-medium text-[#F7F8F8]">{c.author}</span>
              <span>{c.created_at.slice(0, 10)}</span>
            </div>
            <div className="text-[#F7F8F8]">
              <Markdown remarkPlugins={[remarkGfm]}>{c.body_md}</Markdown>
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex gap-2">
        <input
          data-testid="drawer-comment-input"
          type="text"
          value={commentDraft}
          onChange={(e) => setCommentDraft(e.target.value)}
          placeholder="Leave a comment..."
          className="h-8 flex-1 rounded border border-white/[0.06] bg-[#101113] px-2.5 text-[12px] text-[#F7F8F8] placeholder-[#8A8F98] outline-none focus:border-[#5E6AD2]"
        />
        <button
          data-testid="drawer-comment-submit"
          type="submit"
          className="h-8 rounded bg-[#5E6AD2] px-3 text-[12px] font-medium text-[#F7F8F8] hover:bg-[#6C77DC]"
        >
          Send
        </button>
      </form>
    </div>
  );
}

function DrawerDescription({
  value,
  onChange,
  onCommit,
}: {
  value: string;
  onChange: (next: string) => void;
  onCommit: () => void;
}) {
  const [tab, setTab] = useState<'write' | 'preview'>('write');

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#8A8F98]">Description</span>
        <div className="flex gap-1 rounded border border-white/[0.06] bg-[#101113] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setTab('write')}
            className={`rounded px-2 py-0.5 ${tab === 'write' ? 'bg-[#1D1F24] text-[#F7F8F8]' : 'text-[#8A8F98]'}`}
          >
            Write
          </button>
          <button
            type="button"
            onClick={() => setTab('preview')}
            className={`rounded px-2 py-0.5 ${tab === 'preview' ? 'bg-[#1D1F24] text-[#F7F8F8]' : 'text-[#8A8F98]'}`}
          >
            Preview
          </button>
        </div>
      </div>

      {tab === 'write' ? (
        <textarea
          rows={5}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onCommit}
          placeholder="Add description in Markdown..."
          className="w-full rounded border border-white/[0.06] bg-[#101113] p-2.5 text-[13px] text-[#F7F8F8] placeholder-[#8A8F98] outline-none focus:border-[#5E6AD2]"
        />
      ) : (
        <div className="prose prose-invert min-h-[100px] max-w-none rounded border border-white/[0.06] bg-[#101113] p-2.5 text-[13px] text-[#F7F8F8]">
          {value ? <Markdown remarkPlugins={[remarkGfm]}>{value}</Markdown> : <span className="text-[#8A8F98]">Nothing to preview.</span>}
        </div>
      )}
    </div>
  );
}

export function IssueDrawer() {
  const drawerIssueId = useCommandStore((s) => s.drawerIssueId);
  const issues = useCommandStore((s) => s.issues);
  const milestones = useCommandStore((s) => s.milestones);
  const labels = useCommandStore((s) => s.labels);
  const activeIssueDetail = useCommandStore((s) => s.activeIssueDetail);
  const closeDrawer = useCommandStore((s) => s.closeDrawer);
  const openDrawer = useCommandStore((s) => s.openDrawer);
  const updateIssueOptimistic = useCommandStore((s) => s.updateIssueOptimistic);
  const addComment = useCommandStore((s) => s.addComment);

  const issue = issues.find((i) => i.id === drawerIssueId) ?? null;

  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');

  useEffect(() => {
    if (issue) {
      setTitleDraft(issue.title);
      setDescDraft(issue.description_md);
    }
  }, [issue?.id]);

  if (!issue) return null;

  const detailMatches = activeIssueDetail?.issue.id === issue.id;
  const subIssues = detailMatches
    ? activeIssueDetail.sub_issues
    : issues.filter((i) => i.parent_id === issue.id);
  const comments = detailMatches ? activeIssueDetail.comments : [];

  return (
    <aside
      data-testid="issue-drawer"
      className="flex h-full w-[520px] max-w-[92vw] shrink-0 flex-col border-l border-[var(--cd-border)] bg-[var(--cd-surface)]"
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--cd-border)] px-5">
        <div className="flex items-center gap-2">
          <IssueStatusIcon state={issue.state} />
          <span className="font-mono text-[12.5px] font-medium text-[var(--cd-muted)]">{issue.identifier}</span>
        </div>
        <button
          type="button"
          data-testid="drawer-close-btn"
          onClick={closeDrawer}
          className="rounded-lg p-1.5 text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]"
          aria-label="Close drawer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        <input
          data-testid="drawer-title-input"
          type="text"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            if (titleDraft.trim() && titleDraft !== issue.title) {
              void updateIssueOptimistic(issue.id, { title: titleDraft.trim() });
            }
          }}
          className="w-full rounded-lg bg-transparent text-[17px] font-semibold text-[var(--cd-text)] outline-none focus:bg-[var(--cd-subtle)] focus:px-2.5 focus:py-1.5"
        />

        <DrawerProperties
          issue={issue}
          milestones={milestones}
          labels={labels}
          onPatch={(patch) => void updateIssueOptimistic(issue.id, patch)}
        />

        <DrawerDescription
          value={descDraft}
          onChange={setDescDraft}
          onCommit={() => {
            if (descDraft !== issue.description_md) {
              void updateIssueOptimistic(issue.id, { description_md: descDraft });
            }
          }}
        />

        <DrawerRelations
          issue={issue}
          allIssues={issues}
          subIssues={subIssues}
          onOpenIssue={(id) => void openDrawer(id)}
        />

        <DrawerComments
          comments={comments}
          onAddComment={(body) => addComment(issue.id, body)}
        />
      </div>
    </aside>
  );
}
