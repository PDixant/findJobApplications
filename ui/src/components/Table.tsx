import { useEffect, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Icon, Skeleton } from "./bits";
import { n } from "../format";
import { loadPrefs, savePrefs } from "../queries";

/** How many rows a page holds: 20 is the least. */
export const PAGE_SIZES = [20, 50, 100] as const;

/** The page size you last picked, kept between visits and shared by every paged list. */
export function usePageSize(): [number, (size: number) => void] {
  const [size, setSize] = useState(() => {
    const saved = Number(loadPrefs("paging", { size: 20 }).size);
    return (PAGE_SIZES as readonly number[]).includes(saved) ? saved : 20;
  });
  return [size, (s: number) => { setSize(s); savePrefs("paging", { size: s }); }];
}

/** Previous and next, where you are, and how many rows a page shows. */
export function Pager({ page, pages, total, size, onPage, onSize }: {
  page: number; pages: number; total: number; size: number; onPage: (page: number) => void; onSize: (size: number) => void;
}) {
  if (total <= PAGE_SIZES[0]) return null;
  const first = (page - 1) * size + 1;
  const last = Math.min(total, page * size);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="num pager-range">{n(first)} to {n(last)} of {n(total)}</span>
      <span className="pager-steps">
        <button className="button small" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <span className="num">Page {n(page)} of {n(pages)}</span>
        <button className="button small" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
      <span className="pager-size">
        <span id="per-page">Per page</span>
        <span className="segmented" role="group" aria-labelledby="per-page">
          {PAGE_SIZES.map((s) => (
            <button key={s} aria-pressed={size === s} onClick={() => onSize(s)}>{s}</button>
          ))}
        </span>
      </span>
    </nav>
  );
}

type Props<T> = {
  data: T[];
  columns: ColumnDef<T, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  rowKey: (row: T) => string;
  selected?: string | null;
  onOpen?: (row: T) => void;
  initialSort?: SortingState;
  rowClass?: (row: T) => string;
  sortable?: boolean;
  flexColumn?: string; // takes the width left over; every other column keeps its size
  label: string;
  paged?: boolean; // show the rows a page at a time, with a pager below
};

/** Numbers right-aligned in tabular figures: set meta: { num: true } on the column. */
const isNum = (meta: unknown) => Boolean((meta as { num?: boolean } | undefined)?.num);

/** A crisp, sortable table on the paper. A row opens its details (click, or Enter on a focused row). */
export function Table<T>({
  data, columns, rowKey, selected, onOpen, initialSort = [], rowClass, sortable = true, flexColumn = "title", label, paged = false,
}: Props<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSort);
  const [size, setSize] = usePageSize();
  const [pageIndex, setPageIndex] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const table = useReactTable({
    data,
    columns,
    state: { sorting, pagination: { pageIndex, pageSize: paged ? size : Math.max(1, data.length) } },
    onSortingChange: (s) => { setSorting(s); setPageIndex(0); },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: sortable ? getSortedRowModel() : undefined,
    getPaginationRowModel: paged ? getPaginationRowModel() : undefined,
    manualPagination: !paged,
    autoResetPageIndex: false,
    manualSorting: !sortable,
    getRowId: (row) => rowKey(row),
  });
  const pages = Math.max(1, Math.ceil(data.length / size));

  // A new set of rows (a filter or a search changed) starts again at page 1; an edit to a row doesn't move you.
  const count = data.length;
  useEffect(() => { setPageIndex(0); }, [count]);
  // A job opened from a link or a notification: turn to the page it's on.
  useEffect(() => {
    if (!paged || !selected) return;
    const at = table.getSortedRowModel().rows.findIndex((r) => r.id === selected);
    if (at >= 0) setPageIndex(Math.floor(at / size));
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const turn = (page: number) => {
    setPageIndex(page - 1);
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  return (
    <>
    <div className="table-wrap" ref={top}>
      <table className="data" aria-label={label}>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((h) => {
                const can = sortable && h.column.getCanSort();
                const dir = h.column.getIsSorted();
                return (
                  <th key={h.id} className={`col-${h.column.id} ${isNum(h.column.columnDef.meta) ? "num-col" : ""}`}
                    style={{ width: h.column.id === flexColumn ? undefined : `${h.column.getSize()}px` }}
                    aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}>
                    {can ? (
                      <button className="th-sort" data-dir={dir || undefined} onClick={h.column.getToggleSortingHandler()}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {dir && <Icon name={dir === "asc" ? "up" : "down"} size={12} />}
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id} className={`${row.id === selected ? "is-selected" : ""} ${rowClass ? rowClass(row.original) : ""}`}
              tabIndex={onOpen ? 0 : undefined}
              aria-selected={onOpen ? row.id === selected : undefined}
              onClick={(e) => {
                // links open the posting; the inline controls edit in place
                if ((e.target as HTMLElement).closest("a, select, input, textarea, button")) return;
                onOpen?.(row.original);
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" && onOpen) onOpen(row.original);
              }}>
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className={`col-${cell.column.id} ${isNum(cell.column.columnDef.meta) ? "num-col" : ""}`}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {paged && (
      <Pager page={Math.min(pageIndex + 1, pages)} pages={pages} total={data.length} size={size} onPage={turn}
        onSize={(s) => { setSize(s); setPageIndex(0); }} />
    )}
    </>
  );
}

/** The table's shape while it loads. */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div style={{ display: "grid", gap: 24, paddingTop: 16 }} aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={40} />)}
    </div>
  );
}
