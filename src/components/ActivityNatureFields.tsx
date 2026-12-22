"use client";

import { useEffect, useState } from "react";
import {
  NON_PROJECT_WORK_CATEGORY,
  PROJECT_WORK_CATEGORY,
  normalizeWorkCategory,
} from "@/lib/work-kpi";

export function ActivityNatureFields({
  workCategory,
  projectId,
  projects,
  onProjectChange,
}: {
  workCategory?: string;
  projectId?: string | null;
  projects: Array<{ id: string; code: string; title: string }>;
  onProjectChange?: (projectId: string) => void;
}) {
  const initialCategory = projectId
    ? PROJECT_WORK_CATEGORY
    : normalizeWorkCategory(workCategory);
  const [category, setCategory] = useState(initialCategory);
  const [selectedProjectId, setSelectedProjectId] = useState(projectId ?? "");
  const isProject = category === PROJECT_WORK_CATEGORY;

  useEffect(() => {
    onProjectChange?.(isProject ? selectedProjectId : "");
  }, [isProject, selectedProjectId, onProjectChange]);

  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg-elevated/60 p-3">
      <p className="text-xs font-medium text-ink">Jenis pekerjaan</p>
      <p className="text-[11px] text-ink-muted">
        Pilih Proyek atau Non proyek. Jika Proyek, data penilaian diambil dari
        project yang sudah ada.
      </p>
      <label className="text-sm">
        <span className="text-xs text-ink-muted">Kategori</span>
        <select
          name="workCategory"
          required
          value={category}
          onChange={(event) => {
            const next = event.target.value;
            setCategory(next);
            if (next !== PROJECT_WORK_CATEGORY) setSelectedProjectId("");
          }}
          className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
        >
          <option value="">Pilih kategori</option>
          <option value={PROJECT_WORK_CATEGORY}>{PROJECT_WORK_CATEGORY}</option>
          <option value={NON_PROJECT_WORK_CATEGORY}>
            {NON_PROJECT_WORK_CATEGORY}
          </option>
        </select>
      </label>
      {isProject ? (
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Project</span>
          <select
            name="projectId"
            required
            value={selectedProjectId}
            onChange={(event) => setSelectedProjectId(event.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
          >
            <option value="">Pilih project</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.code} — {project.title}
              </option>
            ))}
          </select>
          {projects.length === 0 ? (
            <p className="mt-1 text-[11px] text-ink-muted">
              Belum ada project di departemen ini. Tambah dulu di tab Project.
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-ink-muted">
              Target selesai, bobot, keterlambatan, kualitas, aturan skor,
              company, dan karyawan terlibat mengikuti data project yang dipilih.
            </p>
          )}
        </label>
      ) : (
        <input type="hidden" name="projectId" value="" />
      )}
    </div>
  );
}
