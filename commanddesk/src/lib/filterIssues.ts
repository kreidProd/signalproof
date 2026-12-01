import type { Issue, IssueState, Label, Milestone } from '../types/domain';

export type NavFilter =
  | 'all'
  | 'needs_input'
  | 'blocked'
  | 'in_review'
  | 'timeline'
  | 'command_center'
  | `project:${string}`
  | `milestone:${string}`;

export type GroupByMode = 'status' | 'milestone' | 'priority';

export interface IssueGroup {
  key: string;
  label: string;
  issues: Issue[];
}

export const STATE_ORDER: IssueState[] = [
  'in_progress',
  'in_review',
  'todo',
  'blocked',
  'backlog',
  'done',
  'canceled',
];

export const STATE_LABELS: Record<IssueState, string> = {
  backlog: 'Backlog',
  todo: 'Todo',
  in_progress: 'In Progress',
  in_review: 'In Review',
  blocked: 'Blocked',
  done: 'Done',
  canceled: 'Canceled',
};

export const PRIORITY_ORDER = [1, 2, 3, 4, 0] as const;

export const PRIORITY_LABELS: Record<number, string> = {
  0: 'No priority',
  1: 'Urgent',
  2: 'High',
  3: 'Medium',
  4: 'Low',
};

function matchesNav(issue: Issue, nav: NavFilter): boolean {
  if (nav === 'needs_input') return issue.needs_user_input;
  if (nav === 'blocked') return issue.state === 'blocked';
  if (nav === 'in_review') return issue.state === 'in_review';
  if (nav.startsWith('project:')) return issue.project_id === nav.slice(8);
  if (nav.startsWith('milestone:')) return issue.milestone_id === nav.slice(10);
  return true;
}

function matchesQuery(issue: Issue, q: string, labelNames?: Map<string, string>): boolean {
  if (issue.identifier.toLowerCase().includes(q)) return true;
  if (issue.title.toLowerCase().includes(q)) return true;
  for (let i = 0; i < issue.labels.length; i += 1) {
    const raw = issue.labels[i];
    const resolved = labelNames?.get(raw) ?? raw;
    if (resolved.toLowerCase().includes(q)) return true;
  }
  return false;
}

export function filterIssues(
  issues: Issue[],
  nav: NavFilter,
  query: string,
  labels?: Label[],
): Issue[] {
  const q = query.trim().toLowerCase();
  let labelNames: Map<string, string> | undefined;
  if (q && labels && labels.length > 0) {
    labelNames = new Map<string, string>();
    for (let i = 0; i < labels.length; i += 1) {
      labelNames.set(labels[i].id, labels[i].name);
    }
  }

  const out: Issue[] = [];
  for (let i = 0; i < issues.length; i += 1) {
    const issue = issues[i];
    if (!matchesNav(issue, nav)) continue;
    if (q && !matchesQuery(issue, q, labelNames)) continue;
    out.push(issue);
  }
  return out;
}

function groupByStatus(issues: Issue[]): IssueGroup[] {
  const buckets = new Map<IssueState, Issue[]>();
  for (const state of STATE_ORDER) buckets.set(state, []);
  for (let i = 0; i < issues.length; i += 1) {
    const issue = issues[i];
    const list = buckets.get(issue.state);
    if (list) list.push(issue);
  }
  const groups: IssueGroup[] = [];
  for (const state of STATE_ORDER) {
    const list = buckets.get(state) ?? [];
    if (list.length > 0) {
      groups.push({ key: state, label: STATE_LABELS[state], issues: list });
    }
  }
  return groups;
}

function groupByPriority(issues: Issue[]): IssueGroup[] {
  const buckets = new Map<number, Issue[]>();
  for (const p of PRIORITY_ORDER) buckets.set(p, []);
  for (let i = 0; i < issues.length; i += 1) {
    const issue = issues[i];
    const bucket = buckets.get(issue.priority) ?? buckets.get(0)!;
    bucket.push(issue);
  }
  const groups: IssueGroup[] = [];
  for (const p of PRIORITY_ORDER) {
    const list = buckets.get(p) ?? [];
    if (list.length > 0) {
      groups.push({ key: String(p), label: PRIORITY_LABELS[p] ?? 'No priority', issues: list });
    }
  }
  return groups;
}

function groupByMilestone(issues: Issue[], milestones: Milestone[]): IssueGroup[] {
  const buckets = new Map<string, Issue[]>();
  const orderedIds: string[] = [];
  const names = new Map<string, string>();
  for (const m of milestones) {
    orderedIds.push(m.id);
    names.set(m.id, m.name);
    buckets.set(m.id, []);
  }
  const noneList: Issue[] = [];
  for (let i = 0; i < issues.length; i += 1) {
    const issue = issues[i];
    const list = issue.milestone_id ? buckets.get(issue.milestone_id) : undefined;
    if (list) list.push(issue);
    else noneList.push(issue);
  }
  const groups: IssueGroup[] = [];
  for (const id of orderedIds) {
    const list = buckets.get(id) ?? [];
    if (list.length > 0) {
      groups.push({ key: id, label: names.get(id) ?? id, issues: list });
    }
  }
  if (noneList.length > 0) {
    groups.push({ key: '__none__', label: 'No Milestone', issues: noneList });
  }
  return groups;
}

export function groupIssues(
  issues: Issue[],
  groupBy: GroupByMode,
  milestones: Milestone[],
): IssueGroup[] {
  if (groupBy === 'priority') return groupByPriority(issues);
  if (groupBy === 'milestone') return groupByMilestone(issues, milestones);
  return groupByStatus(issues);
}
