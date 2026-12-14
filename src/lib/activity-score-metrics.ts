import {
  disciplinePeriodFromDate,
  disciplinePeriodRange,
} from "./discipline-period";
import { resolveIndicatorDataSource } from "./kpi-score-templates";
import type { KpiActivity, KpiScoreIndicator } from "./types";

const STOPWORDS = new Set([
  "harian",
  "mingguan",
  "bulanan",
  "berhasil",
  "server",
  "yang",
  "dari",
  "untuk",
  "dengan",
  "atau",
  "dan",
  "the",
  "kpi",
  "proses",
  "sesuai",
  "jadwal",
  "tepat",
  "waktu",
  "keamanan",
  "update",
]);

/** Sinonim judul kegiatan → token indikator (backup, patch, …) */
const TOKEN_SYNONYMS: Record<string, string[]> = {
  backup: ["backup", "cadangan", "bkp"],
  patch: ["patch", "hotfix", "patching"],
};

export type ActivityScoreMetrics = {
  total: number;
  done: number;
  inProgress: number;
  planned: number;
  /** Rata-rata progress × 100 (Selesai 100, Berjalan 50) */
  achievementPercent: number | null;
};

export function isActivitySourcedIndicator(
  indicator: KpiScoreIndicator,
): boolean {
  return (
    resolveIndicatorDataSource(indicator.metricType, indicator.config) ===
    "activity"
  );
}

export function activityProgressOf(status: string): number {
  if (status === "done") return 1;
  if (status === "in_progress") return 0.5;
  return 0;
}

export function activityInScorePeriod(
  activityDate: string | null,
  createdAt: string,
  periodLabel: string,
): boolean {
  const { start, end } = disciplinePeriodRange(periodLabel);
  const d = activityDate || createdAt.slice(0, 10);
  return d >= start && d <= end;
}

function indicatorSearchTerms(indicator: KpiScoreIndicator): string[] {
  const tokens = indicator.name
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
  const terms = new Set<string>();
  for (const token of tokens) {
    const aliases = TOKEN_SYNONYMS[token] ?? [token];
    for (const alias of aliases) terms.add(alias);
  }
  return [...terms];
}

function ruleIdentity(indicator: KpiScoreIndicator): string {
  const code = indicator.config.code?.trim().toLowerCase();
  return code || indicator.name.trim().toLowerCase();
}

/** Salinan aturan yang sama untuk jabatan berbeda di satu departemen. */
export function sameDepartmentScoreRule(
  a: KpiScoreIndicator,
  b: KpiScoreIndicator,
): boolean {
  if (a.departmentId !== b.departmentId) return false;
  if (a.kpiFunctionId !== b.kpiFunctionId) return false;
  return ruleIdentity(a) === ruleIdentity(b);
}

function preferDepartmentScoreRule(
  next: KpiScoreIndicator,
  current: KpiScoreIndicator,
): boolean {
  const nextWide = !next.jabatanId;
  const currentWide = !current.jabatanId;
  if (nextWide !== currentWide) return nextWide;
  return next.name.length < current.name.length;
}

/** Satu baris per aturan departemen. Salinan per jabatan tidak diulang. */
export function uniqueDepartmentScoreRules(
  indicators: KpiScoreIndicator[],
): KpiScoreIndicator[] {
  const best = new Map<string, KpiScoreIndicator>();
  for (const indicator of indicators) {
    const key = `${indicator.kpiFunctionId}|${ruleIdentity(indicator)}`;
    const current = best.get(key);
    if (!current || preferDepartmentScoreRule(indicator, current)) {
      best.set(key, indicator);
    }
  }
  return [...best.values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "id"),
  );
}

export function activityMatchesIndicator(
  activity: KpiActivity,
  indicator: KpiScoreIndicator,
  rules?: KpiScoreIndicator[],
): boolean {
  if (activity.scoreIndicatorId) {
    if (activity.departmentId !== indicator.departmentId) return false;
    if (activity.scoreIndicatorId === indicator.id) return true;
    const linked = rules?.find((item) => item.id === activity.scoreIndicatorId);
    return Boolean(linked && sameDepartmentScoreRule(linked, indicator));
  }
  if (!isActivitySourcedIndicator(indicator)) return false;
  if (activity.kpiFunctionId !== indicator.kpiFunctionId) return false;
  const terms = indicatorSearchTerms(indicator);
  if (terms.length === 0) return true;
  const hay = `${activity.title} ${activity.description}`.toLowerCase();
  return terms.some((term) => hay.includes(term));
}

export function filterActivitiesForScoreMetrics(
  activities: KpiActivity[],
  opts: {
    departmentId?: string | null;
    periodLabel?: string | null;
    assigneeStaffId?: string | null;
    adminStaffIds?: Iterable<string> | null;
  },
): KpiActivity[] {
  const adminSet = new Set(opts.adminStaffIds ?? []);
  return activities.filter((a) => {
    if (a.status === "cancelled") return false;
    if (opts.departmentId && a.departmentId !== opts.departmentId) {
      return false;
    }
    if (a.assigneeStaffId && adminSet.has(a.assigneeStaffId)) return false;
    if (opts.assigneeStaffId) {
      if (a.assigneeStaffId !== opts.assigneeStaffId) return false;
    }
    if (opts.periodLabel) {
      if (
        !activityInScorePeriod(a.activityDate, a.createdAt, opts.periodLabel)
      ) {
        return false;
      }
    }
    return true;
  });
}

export function computeActivityScoreMetrics(
  activities: KpiActivity[],
): ActivityScoreMetrics {
  const list = activities.filter((a) => a.status !== "cancelled");
  if (list.length === 0) {
    return {
      total: 0,
      done: 0,
      inProgress: 0,
      planned: 0,
      achievementPercent: null,
    };
  }
  const sum = list.reduce((s, a) => s + activityProgressOf(a.status), 0);
  return {
    total: list.length,
    done: list.filter((a) => a.status === "done").length,
    inProgress: list.filter((a) => a.status === "in_progress").length,
    planned: list.filter((a) => a.status === "planned").length,
    achievementPercent: Math.round((sum / list.length) * 1000) / 10,
  };
}

/**
 * Petakan indikator sumber kegiatan → capaian otomatis.
 * Matching: fungsi KPI yang sama + kata kunci judul (backup/cadangan, patch, …).
 * Jika nama indikator tidak punya kata kunci, semua kegiatan fungsi itu dipakai.
 */
/** Ubah persen selesai kegiatan menjadi angka capaian sesuai satuan indikator. */
function achievementToIndicatorActual(
  indicator: KpiScoreIndicator,
  percent: number,
): number {
  const pct = Math.max(0, Math.min(100, percent));
  if (indicator.metricType === "ratio" && indicator.config.rule === "kejadian") {
    if (pct >= 100) return 0;
    if (pct >= 70) return 1;
    if (pct >= 40) return 2;
    return 3;
  }
  if (indicator.metricType === "ratio") {
    const target = indicator.config.defaultTarget;
    if (target != null && target > 0) {
      return Math.round((pct / 100) * target * 1000) / 1000;
    }
  }
  return Math.round(pct * 10) / 10;
}

export function activityActualValueForIndicator(
  indicator: KpiScoreIndicator,
  activities: KpiActivity[],
  rules?: KpiScoreIndicator[],
): number | null {
  const matched = activities.filter((a) =>
    activityMatchesIndicator(a, indicator, rules),
  );
  const explicit = matched.some((activity) => Boolean(activity.scoreIndicatorId));
  if (!explicit && !isActivitySourcedIndicator(indicator)) return null;
  const metrics = computeActivityScoreMetrics(matched);
  if (metrics.achievementPercent == null) return null;
  if (explicit) {
    return achievementToIndicatorActual(indicator, metrics.achievementPercent);
  }
  return metrics.achievementPercent;
}

export function activityPeriodLabels(activities: KpiActivity[]): string[] {
  const set = new Set<string>();
  for (const a of activities) {
    const d = a.activityDate || a.createdAt.slice(0, 10);
    const ym = disciplinePeriodFromDate(d);
    if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
  }
  return [...set].sort().reverse();
}

export function activityMetricItemsForIndicators(
  indicators: KpiScoreIndicator[],
  activities: KpiActivity[],
): Array<{ indicatorId: string; actualValue: number; notes: string }> {
  const items: Array<{
    indicatorId: string;
    actualValue: number;
    notes: string;
  }> = [];
  for (const ind of indicators) {
    const matched = activities.filter((a) =>
      activityMatchesIndicator(a, ind, indicators),
    );
    const explicit = matched.some((activity) => Boolean(activity.scoreIndicatorId));
    if (!explicit && !isActivitySourcedIndicator(ind)) continue;
    const value = activityActualValueForIndicator(ind, activities, indicators);
    if (value == null) continue;
    const metrics = computeActivityScoreMetrics(matched);
    items.push({
      indicatorId: ind.id,
      actualValue: value,
      notes: explicit
        ? `Auto dari kegiatan tertaut · ${metrics.done}/${metrics.total} selesai · ${metrics.inProgress} berjalan`
        : `Auto dari kegiatan · ${metrics.done}/${metrics.total} selesai · ${metrics.inProgress} berjalan`,
    });
  }
  return items;
}
