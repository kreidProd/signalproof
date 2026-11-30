import type { IssueState } from '../types/domain';

interface StatusIconProps {
  state: IssueState;
  size?: number;
}

export function IssueStatusIcon({ state, size = 14 }: StatusIconProps) {
  if (state === 'done') {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <circle cx="7" cy="7" r="6" fill="#5E6AD2" />
        <path d="M4.3 7.1L6.1 8.9L9.8 5.2" stroke="#F7F8F8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (state === 'canceled') {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <circle cx="7" cy="7" r="5.5" stroke="#8A8F98" strokeWidth="1.3" />
        <path d="M5 5L9 9M9 5L5 9" stroke="#8A8F98" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }
  if (state === 'blocked') {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <circle cx="7" cy="7" r="5.5" stroke="#E5484D" strokeWidth="1.4" />
        <path d="M4.5 7H9.5" stroke="#E5484D" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (state === 'in_progress') {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <circle cx="7" cy="7" r="5.5" stroke="#F2C94C" strokeWidth="1.4" />
        <path d="M7 3A4 4 0 0 0 7 11Z" fill="#F2C94C" />
      </svg>
    );
  }
  if (state === 'in_review') {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <circle cx="7" cy="7" r="5.5" stroke="#26B5CE" strokeWidth="1.4" />
        <circle cx="7" cy="7" r="2.5" fill="#26B5CE" />
      </svg>
    );
  }
  if (state === 'todo') {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <circle cx="7" cy="7" r="5.5" stroke="#E2E4E9" strokeWidth="1.3" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
      <circle cx="7" cy="7" r="5.5" stroke="#8A8F98" strokeWidth="1.3" strokeDasharray="2.2 2.2" />
    </svg>
  );
}

interface PriorityIconProps {
  priority: number;
  size?: number;
}

const BARS_BY_PRIORITY: Record<number, number> = { 2: 3, 3: 2, 4: 1 };

export function PriorityIcon({ priority, size = 14 }: PriorityIconProps) {
  if (priority === 1) {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <rect x="1.5" y="1.5" width="11" height="11" rx="2.5" fill="#E5484D" fillOpacity="0.18" stroke="#E5484D" strokeWidth="1.1" />
        <path d="M7 4V7.5M7 9.75V10" stroke="#E5484D" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (priority === 0) {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
        <path d="M2.5 7H4.5M6 7H8M9.5 7H11.5" stroke="#8A8F98" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  const activeBars = BARS_BY_PRIORITY[priority] ?? 1;
  const barSpecs = [
    { x: 2, y: 8, h: 4, min: 1 },
    { x: 6, y: 5.5, h: 6.5, min: 2 },
    { x: 10, y: 3, h: 9, min: 3 },
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
      {barSpecs.map((b) => (
        <rect
          key={b.x}
          x={b.x}
          y={b.y}
          width="2"
          height={b.h}
          rx="0.6"
          fill={activeBars >= b.min ? '#F7F8F8' : '#8A8F98'}
          fillOpacity={activeBars >= b.min ? 1 : 0.35}
        />
      ))}
    </svg>
  );
}

interface ProgressRingProps {
  pct: number;
  size?: number;
}

export function ProgressRing({ pct, size = 14 }: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = 5.2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" className="shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="7" cy="7" r={r} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1.6" />
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke="#5E6AD2"
        strokeWidth="1.6"
        strokeDasharray={c}
        strokeDashoffset={offset}
        strokeLinecap="round"
      />
    </svg>
  );
}
