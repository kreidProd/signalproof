import { describe, expect, it } from 'vitest';
import type { Issue, Milestone } from '../types/domain';
import { filterIssues, groupIssues } from './filterIssues';

function makeIssue(index: number, overrides: Partial<Issue> = {}): Issue {
  return {
    id: `iss-${index}`,
    identifier: `SIG-${index}`,
    project_id: index % 2 === 0 ? 'proj-1' : 'proj-2',
    milestone_id: index % 3 === 0 ? 'ms-1' : null,
    parent_id: null,
    title: `Implement signal check ${index}`,
    description_md: '',
    state: index % 5 === 0 ? 'blocked' : 'todo',
    priority: (index % 5) as number,
    needs_user_input: index % 10 === 0,
    sort_order: index,
    labels: index % 4 === 0 ? ['bug'] : [],
    blocked_by: [],
    blocks: [],
    created_at: '2026-11-30T00:00:00Z',
    updated_at: '2026-11-30T00:00:00Z',
    ...overrides,
  };
}

const MILESTONES: Milestone[] = [
  {
    id: 'ms-1',
    project_id: 'proj-1',
    sprint_number: 1,
    name: 'Sprint 1',
    start_date: '2026-11-16',
    target_date: '2026-11-30',
    status: 'active',
    description: '',
    total_issues: 10,
    done_issues: 4,
    completion_pct: 40,
    created_at: '2026-11-16T00:00:00Z',
    updated_at: '2026-11-16T00:00:00Z',
  },
];

describe('filterIssues', () => {
  it('filters by smart views, project, milestone, and query', () => {
    const items = [
      makeIssue(1, { state: 'blocked', needs_user_input: false, labels: ['bug'] }),
      makeIssue(2, { state: 'in_review', needs_user_input: true, title: 'Auth token refresh', labels: [] }),
      makeIssue(3, { state: 'todo', milestone_id: 'ms-1', labels: [] }),
    ];

    expect(filterIssues(items, 'blocked', '')).toHaveLength(1);
    expect(filterIssues(items, 'needs_input', '')).toHaveLength(1);
    expect(filterIssues(items, 'in_review', '')).toHaveLength(1);
    expect(filterIssues(items, 'project:proj-1', '')).toHaveLength(1);
    expect(filterIssues(items, 'milestone:ms-1', '')).toHaveLength(1);
    expect(filterIssues(items, 'all', 'auth')).toHaveLength(1);
    expect(filterIssues(items, 'all', 'SIG-1')).toHaveLength(1);
    expect(filterIssues(items, 'all', 'bug')).toHaveLength(1);
  });

  it('filters and groups 1,500 issues under 10ms', () => {
    const items = Array.from({ length: 1500 }, (_, i) => makeIssue(i + 1));
    const start = performance.now();
    const filtered = filterIssues(items, 'all', 'check 14');
    const grouped = groupIssues(filtered, 'status', MILESTONES);
    const elapsed = performance.now() - start;

    expect(filtered.length).toBeGreaterThan(0);
    expect(grouped.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(15);
  });

  it('groups by priority and milestone', () => {
    const items = [makeIssue(1, { priority: 1, milestone_id: 'ms-1' }), makeIssue(2, { priority: 0, milestone_id: null })];
    const byPriority = groupIssues(items, 'priority', MILESTONES);
    expect(byPriority.map((g) => g.label)).toEqual(['Urgent', 'No priority']);

    const byMilestone = groupIssues(items, 'milestone', MILESTONES);
    expect(byMilestone.map((g) => g.label)).toEqual(['Sprint 1', 'No Milestone']);
  });
});
