"use client";

import { JOB_LIST_PRIORITIES } from "@/lib/staff-timing";

export function JobListTimingFields({
  startTime,
  endTime,
  priority,
  unit,
}: {
  startTime?: string;
  endTime?: string;
  priority?: string;
  unit?: string;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-brand/40 bg-brand-soft/30 p-3">
      <p className="text-xs font-medium text-brand-deep">From – To / jam kerja</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">From</span>
          <input
            name="startTime"
            type="time"
            defaultValue={startTime ?? ""}
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
          />
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">To</span>
          <input
            name="endTime"
            type="time"
            defaultValue={endTime ?? ""}
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Prioritas</span>
          <select
            name="priority"
            defaultValue={priority ?? ""}
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
          >
            <option value="">Pilih prioritas</option>
            {JOB_LIST_PRIORITIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Unit</span>
          <input
            name="unit"
            defaultValue={unit ?? ""}
            placeholder="Contoh: SJL / SJS"
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
          />
        </label>
      </div>
    </div>
  );
}
