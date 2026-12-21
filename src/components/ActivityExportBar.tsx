"use client";

import type { ActivityExportProgress } from "@/lib/activity-report";

export function ActivityExportBar({
  departmentId,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  progress,
  onAdd,
}: {
  departmentId: string;
  dateFrom: string;
  dateTo: string;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  progress: ActivityExportProgress;
  onAdd: () => void;
}) {
  const rangeReady = Boolean(dateFrom && dateTo && dateFrom <= dateTo);
  const exportHref = (format: "xlsx" | "pdf") => {
    const q = new URLSearchParams({
      format,
      departmentId,
      from: dateFrom,
      to: dateTo,
      progress,
    });
    return `/api/kpi/activities/export?${q.toString()}`;
  };

  return (
    <div className="flex flex-col gap-2 print:hidden sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      <div className="flex flex-wrap gap-2">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Dari tanggal</span>
          <input
            type="date"
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 text-sm sm:w-44"
            value={dateFrom}
            onChange={(e) => onDateFromChange(e.target.value)}
          />
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Sampai tanggal</span>
          <input
            type="date"
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 text-sm sm:w-44"
            value={dateTo}
            onChange={(e) => onDateToChange(e.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!rangeReady}
          className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          Cetak
        </button>
        {rangeReady ? (
          <>
            <a
              href={exportHref("xlsx")}
              className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white"
            >
              Export Excel
            </a>
            <a
              href={exportHref("pdf")}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium"
            >
              Export PDF
            </a>
          </>
        ) : (
          <>
            <span className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white opacity-50">
              Export Excel
            </span>
            <span className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium opacity-50">
              Export PDF
            </span>
          </>
        )}
        <button
          type="button"
          onClick={onAdd}
          className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white"
        >
          Tambah kegiatan
        </button>
      </div>
    </div>
  );
}
