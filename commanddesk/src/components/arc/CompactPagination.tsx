export function CompactPagination({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
}) {
  if (total <= pageSize) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  return (
    <div className="flex items-center justify-between border-t border-[var(--cd-border)] px-4 py-2 text-[12px] text-[var(--cd-muted)]">
      <span>
        Showing {start}–{end} of {total}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-40"
        >
          Prev
        </button>
        <span className="px-1 font-mono text-[11.5px] tabular-nums">
          {safePage}/{totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
