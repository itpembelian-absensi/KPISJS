"use client";

import { useState } from "react";
import {
  DELAY_CAUSES,
  DIFFICULTY_LEVELS,
  PROJECT_DIFFICULTY_LEVEL,
  PROJECT_WORK_CATEGORY,
  WORK_CATEGORIES,
  difficultyLocked,
  normalizeWorkCategory,
} from "@/lib/work-kpi";

export function JobAssessmentFields({
  workCategory,
  difficultyLevel,
  dueDate,
  completedDate,
  delayCause,
  qualityScore,
  status,
  dueDateName = "dueDate",
  showDueDate = true,
  forceProject = false,
}: {
  workCategory?: string;
  difficultyLevel?: string;
  dueDate?: string;
  completedDate?: string;
  delayCause?: string;
  qualityScore?: number | null;
  status?: string;
  dueDateName?: string;
  showDueDate?: boolean;
  /** Project selalu kategori Proyek dan bobot terbesar. */
  forceProject?: boolean;
}) {
  const initialCategory = forceProject
    ? PROJECT_WORK_CATEGORY
    : normalizeWorkCategory(workCategory);
  const [category, setCategory] = useState(initialCategory);
  const [level, setLevel] = useState(
    forceProject || initialCategory === PROJECT_WORK_CATEGORY
      ? PROJECT_DIFFICULTY_LEVEL
      : (difficultyLevel ?? ""),
  );
  const projectNature = forceProject || category === PROJECT_WORK_CATEGORY;
  const locked =
    projectNature || difficultyLocked(status, difficultyLevel || level);

  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg-elevated/60 p-3">
      <p className="text-xs font-medium text-ink">
        Kategori dan bobot kesulitan
      </p>
      <p className="text-[11px] text-ink-muted">
        {projectNature
          ? "Pekerjaan yang sifatnya project memakai bobot terbesar, 2,5."
          : "Tingkat kesulitan ditetapkan sebelum pekerjaan dimulai. Setelah pekerjaan berjalan, bobot tidak bisa diubah."}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Kategori</span>
          <select
            name="workCategory"
            required
            value={category}
            disabled={forceProject}
            onChange={(event) => {
              const next = event.target.value;
              setCategory(next);
              if (next === PROJECT_WORK_CATEGORY) {
                setLevel(PROJECT_DIFFICULTY_LEVEL);
              }
            }}
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 disabled:opacity-70"
          >
            <option value="">Pilih kategori</option>
            {WORK_CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          {forceProject ? (
            <input type="hidden" name="workCategory" value={PROJECT_WORK_CATEGORY} />
          ) : null}
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Tingkat kesulitan</span>
          <select
            name="difficultyLevel"
            required
            value={projectNature ? PROJECT_DIFFICULTY_LEVEL : level}
            disabled={locked}
            onChange={(event) => setLevel(event.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 disabled:opacity-70"
          >
            <option value="">Pilih tingkat</option>
            {DIFFICULTY_LEVELS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} · {item.factor.toLocaleString("id-ID")} · {item.example}
              </option>
            ))}
          </select>
          {locked ? (
            <input
              type="hidden"
              name="difficultyLevel"
              value={projectNature ? PROJECT_DIFFICULTY_LEVEL : level}
            />
          ) : null}
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {showDueDate ? (
          <label className="text-sm">
            <span className="text-xs text-ink-muted">Target selesai</span>
            <input
              name={dueDateName}
              type="date"
              required
              defaultValue={dueDate ?? ""}
              className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
            />
          </label>
        ) : (
          <p className="self-end text-[11px] text-ink-muted">
            Target selesai memakai tanggal selesai project.
          </p>
        )}
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Tanggal selesai aktual</span>
          <input
            name="completedDate"
            type="date"
            defaultValue={completedDate ?? ""}
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
          />
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Penyebab keterlambatan</span>
          <select
            name="delayCause"
            defaultValue={delayCause ?? ""}
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
          >
            <option value="">Tidak terlambat / belum diisi</option>
            {DELAY_CAUSES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Kualitas hasil (0–100)</span>
          <input
            name="qualityScore"
            type="number"
            min={0}
            max={100}
            step={1}
            defaultValue={qualityScore ?? ""}
            placeholder="Diisi setelah selesai"
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
          />
        </label>
      </div>
    </div>
  );
}
