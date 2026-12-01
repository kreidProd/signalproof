import type { ScorecardRow } from '../../types/domain';

export function ScorecardTable({ rows }: { rows: ScorecardRow[] }) {
  return (
    <section className="space-y-2.5" data-testid="scorecard-table">
      <div>
        <h2 className="text-[15px] font-semibold text-[var(--cd-text)]">Scorecard</h2>
        <p className="text-[12px] text-[var(--cd-muted)]">
          Eight core visibility and conversion measures tracked across every checkpoint through Day 90.
        </p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)]">
        <table className="w-full border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[var(--cd-border)] text-[11.5px] font-medium text-[var(--cd-muted)]">
              <th className="px-4 py-2.5">Measure</th>
              <th className="px-3 py-2.5">Day 0</th>
              <th className="px-3 py-2.5">Day 14</th>
              <th className="px-3 py-2.5">Day 30</th>
              <th className="px-3 py-2.5">Day 60</th>
              <th className="px-3 py-2.5">Day 90</th>
              <th className="px-4 py-2.5">Day 90 goal</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.measure}
                className="h-10.5 border-b border-[var(--cd-border)] last:border-b-0 hover:bg-[var(--cd-hover)]"
              >
                <td className="px-4 py-2 font-medium text-[var(--cd-text)]">{r.measure}</td>
                <td className="px-3 py-2 font-mono tabular-nums text-[var(--cd-text)]">{r.day_0}</td>
                <td className="px-3 py-2 font-mono tabular-nums text-[var(--cd-muted)]">{r.day_14}</td>
                <td className="px-3 py-2 font-mono tabular-nums text-[var(--cd-muted)]">{r.day_30}</td>
                <td className="px-3 py-2 font-mono tabular-nums text-[var(--cd-muted)]">{r.day_60}</td>
                <td className="px-3 py-2 font-mono tabular-nums text-[var(--cd-muted)]">{r.day_90}</td>
                <td className="px-4 py-2 font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                  {r.goal}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
