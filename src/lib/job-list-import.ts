import { getDb } from "./db";
import {
  mapJobListProjectStatus,
  parseJobListWorkbook,
} from "./job-list";
import { resolveScoreRule } from "./activity-import";
import { uniqueDepartmentScoreRules } from "./activity-score-metrics";
import { listKpiProjects, upsertKpiProject } from "./kpi-ops";
import { listKpiScoreIndicators } from "./kpi-score-ops";
import { assessmentFromPriority } from "./work-kpi";
import { usesJobListTiming } from "./staff-timing";
import { getDepartment, listKpiFunctions, listStaff } from "./store";
import type { KpiProject } from "./types";

const MAX_BYTES = 5 * 1024 * 1024;

function norm(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function importProjectsFromJobList(
  buffer: Buffer,
  input: {
    departmentId: string;
    defaultOwnerStaffId?: string | null;
  },
): {
  projects: KpiProject[];
  skipped: number;
  warnings: string[];
  error?: string;
} {
  if (buffer.length > MAX_BYTES) {
    return {
      projects: [],
      skipped: 0,
      warnings: [],
      error: "File terlalu besar. Maksimal 5MB.",
    };
  }
  const department = getDepartment(input.departmentId);
  if (!department) {
    return {
      projects: [],
      skipped: 0,
      warnings: [],
      error: "Departemen tidak ditemukan",
    };
  }
  const parsed = parseJobListWorkbook(buffer);
  if (parsed.error) {
    return { projects: [], skipped: 0, warnings: [], error: parsed.error };
  }
  if (parsed.rows.length === 0) {
    return {
      projects: [],
      skipped: 0,
      warnings: [],
      error: "Tidak ada baris rencana kerja. Isi kolom Aktivitas / Tugas.",
    };
  }

  const staff = listStaff(true).filter((item) => item.departmentId === department.id);
  const named = parsed.personName
    ? staff.find((item) => {
        const name = item.name.toLowerCase();
        const needle = parsed.personName.toLowerCase();
        return name === needle || name.includes(needle) || needle.includes(name);
      }) ?? null
    : null;
  const owner =
    (named && usesJobListTiming(named) ? named : null) ??
    staff.find((item) => item.id === input.defaultOwnerStaffId) ??
    staff.find((item) => usesJobListTiming(item)) ??
    null;

  const existing = listKpiProjects(department.id);
  const functions = listKpiFunctions(true, department.id);
  const scoreRules = uniqueDepartmentScoreRules(
    listKpiScoreIndicators(department.id).filter((item) => item.active),
  );
  const warnings: string[] = [];
  const ready: Array<Parameters<typeof upsertKpiProject>[0]> = [];
  let skipped = 0;
  const seen = new Set<string>();

  for (const row of parsed.rows) {
    const date = row.date;
    const key = `${norm(row.title)}|${date ?? ""}|${row.startTime}|${row.endTime}`;
    const previous = existing.find(
      (item) =>
        norm(item.title) === norm(row.title) &&
        (item.startDate || "") === (date || "") &&
        item.startTime === row.startTime &&
        item.endTime === row.endTime,
    );
    if (previous || seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    const scoreRule = resolveScoreRule(
      scoreRules,
      functions,
      row.scoreRuleName,
      warnings,
    );
    ready.push({
      title: row.title,
      departmentId: department.id,
      description: row.notes,
      status: mapJobListProjectStatus(row.statusRaw),
      ownerStaffId: owner?.id ?? null,
      kpiFunctionId: scoreRule?.kpiFunctionId ?? null,
      scoreIndicatorId: scoreRule?.id ?? null,
      startDate: date,
      endDate: date,
      startTime: row.startTime,
      endTime: row.endTime,
      priority: row.priority,
      unit: row.unit,
      workCategory: "Proyek",
      difficultyLevel: "sangat_sulit",
      completedDate: assessmentFromPriority({
        dueDate: date,
        completedDate: date,
        status: mapJobListProjectStatus(row.statusRaw),
      }).completedDate,
      delayCause: "",
      qualityScore: null,
      progressPercent: mapJobListProjectStatus(row.statusRaw) === "done" ? 100 : 0,
    });
  }

  if (ready.length === 0) {
    return {
      projects: [],
      skipped,
      warnings: [],
      error: "Semua baris sudah ada, tidak ada rencana kerja baru.",
    };
  }

  try {
    const projects = getDb().transaction(() => {
      const saved: KpiProject[] = [];
      for (const row of ready) {
        const result = upsertKpiProject(row);
        if ("error" in result) throw new Error(result.error);
        saved.push(result);
      }
      return saved;
    })();
    return { projects, skipped, warnings };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal menyimpan project";
    return { projects: [], skipped, warnings: [], error: message };
  }
}
