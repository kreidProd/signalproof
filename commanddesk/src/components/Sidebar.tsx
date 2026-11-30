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
        className={`group flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] transition-colors ${
          isProjectActive ? 'bg-[#1D1F24] text-[#F7F8F8]' : 'text-[#8A8F98] hover:bg-[#1D1F24]/70 hover:text-[#F7F8F8]'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex h-4 w-4 items-center justify-center rounded text-[#8A8F98] hover:text-[#F7F8F8]"
          aria-label={expanded ? `Collapse ${project.name}` : `Expand ${project.name}`}
        >
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={() => onSelectNav(projectNav)}
          className="flex flex-1 items-center gap-2 truncate text-left"
        >
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: project.color || '#5E6AD2' }} />
          <span className="truncate font-medium">{project.name}</span>
        </button>
      </div>

      {expanded && milestones.length > 0 && (
        <div className="ml-4 space-y-0.5 border-l border-white/[0.06] pl-2">
          {milestones.map((ms) => {
            const msNav: NavFilter = `milestone:${ms.id}`;
            const active = activeNav === msNav;
            return (
              <button
                key={ms.id}
                type="button"
                onClick={() => onSelectNav(msNav)}
                className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[12px] transition-colors ${
                  active ? 'bg-[#1D1F24] text-[#F7F8F8]' : 'text-[#8A8F98] hover:bg-[#1D1F24]/70 hover:text-[#F7F8F8]'
                }`}
              >
                <ProgressRing pct={ms.completion_pct} size={14} />
                <span className="flex-1 truncate">{ms.name}</span>
                {ms.status === 'active' && (
                  <span className="rounded bg-[#5E6AD2]/20 px-1 py-0.5 text-[10px] font-medium tracking-wide text-[#A3ACEF]">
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
    <aside className="flex h-full w-[232px] shrink-0 flex-col border-r border-white/[0.06] bg-[#101113] select-none">
      <div className="flex h-11 items-center justify-between border-b border-white/[0.06] px-3">
        <div className="flex items-center gap-2 truncate">
          <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#5E6AD2] text-[11px] font-semibold text-[#F7F8F8]">
            {workspace?.issue_prefix?.slice(0, 1) || 'S'}
          </div>
          <span className="truncate text-[13px] font-semibold text-[#F7F8F8]">
            {workspace?.name || 'CommandDesk'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setActiveModal('quick_create')}
          className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.06] bg-[#16171A] text-[#8A8F98] hover:text-[#F7F8F8]"
          title="New Issue (C)"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-2.5 space-y-4">
        <div className="space-y-0.5">
          {SMART_VIEWS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => setActiveNav(item.id)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors ${
                  active ? 'bg-[#1D1F24] text-[#F7F8F8] font-medium' : 'text-[#8A8F98] hover:bg-[#1D1F24]/70 hover:text-[#F7F8F8]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1 truncate text-left">{item.label}</span>
                {item.id === 'needs_input' && (
                  <span
                    data-testid="badge-needs-input"
                    className={`rounded-full px-1.5 py-0.2 text-[11px] font-medium ${
                      needsInputCount > 0 ? 'bg-[#5E6AD2]/25 text-[#F7F8F8]' : 'bg-white/[0.06] text-[#8A8F98]'
                    }`}
                  >
                    {needsInputCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-2">
            <span className="text-[11px] font-medium tracking-wider text-[#8A8F98] uppercase">Projects</span>
            <button
              type="button"
              data-testid="btn-new-milestone"
              onClick={() => setActiveModal('new_milestone')}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#8A8F98] hover:bg-[#1D1F24] hover:text-[#F7F8F8]"
            >
              <Plus className="h-3 w-3" />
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
