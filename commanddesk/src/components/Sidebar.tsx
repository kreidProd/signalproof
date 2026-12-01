import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Eye,
  Inbox,
  Layers,
  Plus,
  Search,
  SquarePen,
} from 'lucide-react';
import type { NavFilter } from '../lib/filterIssues';
import { useCommandStore } from '../store/useCommandStore';
import type { Milestone, Project } from '../types/domain';
import { ProgressRing } from './IssueStatusIcon';

interface SmartNavItem {
  id: NavFilter;
  testId: string;
  label: string;
  icon: typeof Layers;
}

const SMART_VIEWS: SmartNavItem[] = [
  { id: 'all', testId: 'nav-all', label: 'All Issues', icon: Layers },
  { id: 'needs_input', testId: 'nav-needs-input', label: 'Needs Input', icon: Inbox },
  { id: 'blocked', testId: 'nav-blocked', label: 'Blocked', icon: AlertCircle },
  { id: 'in_review', testId: 'nav-in-review', label: 'In Review', icon: Eye },
  { id: 'timeline', testId: 'nav-timeline', label: 'Milestones', icon: CalendarRange },
  { id: 'command_center', testId: 'nav-command-center', label: 'Agent Command', icon: Activity },
];

interface ProjectTreeItemProps {
  project: Project;
  milestones: Milestone[];
  activeNav: NavFilter;
  onSelectNav: (nav: NavFilter) => void;
}

function ProjectTreeItem({ project, milestones, activeNav, onSelectNav }: ProjectTreeItemProps) {
  const [expanded, setExpanded] = useState(true);
  const projectNav: NavFilter = `project:${project.id}`;
  const isProjectActive = activeNav === projectNav;

  return (
    <div className="space-y-0.5">
      <div
        className={`group flex h-8.5 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors ${
          isProjectActive
            ? 'bg-[#1B1D23] text-[#F7F8F8] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
            : 'text-[#8A8F98] hover:bg-[#181A20] hover:text-[#F7F8F8]'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex h-5 w-5 items-center justify-center rounded text-[#8A8F98] hover:text-[#F7F8F8]"
          aria-label={expanded ? `Collapse ${project.name}` : `Expand ${project.name}`}
        >
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => onSelectNav(projectNav)}
          className="flex flex-1 items-center gap-2 truncate text-left"
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: project.color || '#5E6AD2' }} />
          <span className="truncate font-medium">{project.name}</span>
        </button>
      </div>

      {expanded && milestones.length > 0 && (
        <div className="ml-4 space-y-0.5 border-l border-white/[0.06] pl-2.5">
          {milestones.map((ms) => {
            const msNav: NavFilter = `milestone:${ms.id}`;
            const active = activeNav === msNav;
            return (
              <button
                key={ms.id}
                type="button"
                onClick={() => onSelectNav(msNav)}
                className={`flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[12.5px] transition-colors ${
                  active
                    ? 'bg-[#1B1D23] text-[#F7F8F8] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-[#8A8F98] hover:bg-[#181A20] hover:text-[#F7F8F8]'
                }`}
              >
                <ProgressRing pct={ms.completion_pct} size={14} />
                <span className="flex-1 truncate">{ms.name}</span>
                {ms.status === 'active' && (
                  <span className="rounded bg-[#1E223D] px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-[#B8C0FF]">
                    ACTIVE
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  const workspace = useCommandStore((s) => s.workspace);
  const projects = useCommandStore((s) => s.projects);
  const milestones = useCommandStore((s) => s.milestones);
  const issues = useCommandStore((s) => s.issues);
  const activeNav = useCommandStore((s) => s.activeNav);
  const setActiveNav = useCommandStore((s) => s.setActiveNav);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);

  const needsInputCount = issues.reduce((acc, iss) => (iss.needs_user_input ? acc + 1 : acc), 0);

  return (
    <aside className="flex h-full w-[252px] shrink-0 flex-col border-r border-white/[0.07] bg-[#101113] select-none">
      <div className="flex h-14 items-center gap-2.5 px-3.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#4E59C4] text-[12px] font-semibold text-[#F7F8F8] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
          {workspace?.issue_prefix?.slice(0, 1) || 'C'}
        </div>
        <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[#F7F8F8]">
          {workspace?.name || 'CommandDesk'}
        </span>
      </div>

      <div className="flex items-center gap-2 px-3 pb-3 border-b border-white/[0.06]">
        <button
          type="button"
          onClick={() => setActiveModal('quick_create')}
          className="cd-btn-secondary flex flex-1 items-center justify-between gap-2"
          title="New Issue (C)"
        >
          <span className="flex items-center gap-2">
            <SquarePen className="h-3.5 w-3.5 text-[#9EA3AE]" />
            <span>New issue</span>
          </span>
          <kbd className="rounded bg-[#101113] px-1.5 py-0.5 text-[11px] text-[#8A8F98]">C</kbd>
        </button>
        <button
          type="button"
          onClick={() => setActiveModal('palette')}
          className="cd-btn-secondary flex !px-0 w-9 items-center justify-center"
          title="Command Palette (Cmd+K)"
          aria-label="Open command palette"
        >
          <Search className="h-4 w-4 text-[#9EA3AE]" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        <div className="space-y-1">
          {SMART_VIEWS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => setActiveNav(item.id)}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-[13.5px] transition-colors ${
                  active
                    ? 'bg-[#1B1D23] text-[#F7F8F8] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]'
                    : 'text-[#8A8F98] hover:bg-[#181A20] hover:text-[#F7F8F8]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate text-left">{item.label}</span>
                {item.id === 'needs_input' && (
                  <span
                    data-testid="badge-needs-input"
                    className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${
                      needsInputCount > 0 ? 'bg-[#1E223D] text-[#F7F8F8]' : 'bg-[#1D1F24] text-[#9EA3AE]'
                    }`}
                  >
                    {needsInputCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold tracking-wider text-[#8A8F98] uppercase">Projects</span>
            <button
              type="button"
              data-testid="btn-new-milestone"
              onClick={() => setActiveModal('new_milestone')}
              className="flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#16171A] px-2.5 text-[12px] font-medium text-[#D0D4DC] hover:bg-[#1E2026] hover:text-[#F7F8F8]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Sprint</span>
            </button>
          </div>
          <div className="space-y-1">
            {projects.map((proj) => (
              <ProjectTreeItem
                key={proj.id}
                project={proj}
                milestones={milestones.filter((m) => m.project_id === proj.id)}
                activeNav={activeNav}
                onSelectNav={setActiveNav}
              />
            ))}
          </div>
        </div>
      </nav>
    </aside>
  );
}
