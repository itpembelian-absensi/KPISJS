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
  /** Rata-rata progress × 100 (Selesai tepat waktu 100, lewat target 75, Berjalan 50) */
  achievementPercent: number | null;
}

/** Nilai kegiatan selesai yang melewati target selesai. */
export const ACTIVITY_LATE_DONE_PERCENT = 75;

export const ACTIVITY_SCORE_SCALE_LABEL =
  "Selesai tepat waktu 100% · Selesai lewat target 75% · Berjalan 50% · Lainnya 0%";

function isoDay(value: string | null | undefined): string {
  const day = (value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
};

export function isActivitySourcedIndicator(
  indicator: KpiScoreIndicator,
): boolean {
  return (
    resolveIndicatorDataSource(indicator.metricType, indicator.config) ===
    "activity"
  );
}

export function activityProgressOf(
  activity:
    | string
    | Pick<KpiActivity, "status" | "dueDate" | "completedDate" | "activityDate">,
): number {
  const status = typeof activity === "string" ? activity : activity.status;
  if (status === "in_progress") return 0.5;
  if (status !== "done") return 0;
  if (typeof activity === "string") return 1;
  const due = isoDay(activity.dueDate);
  if (!due) return 1;
  const finished = isoDay(activity.completedDate) || isoDay(activity.activityDate);
  if (finished && finished > due) return ACTIVITY_LATE_DONE_PERCENT / 100;
  return 1;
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

const SUGGEST_STOPWORDS = new Set([
  ...STOPWORDS,
  "target",
  "bukti",
  "semua",
  "lebih",
  "jam",
  "kerja",
  "hari",
  "pertama",
  "terakhir",
  "kondisi",
  "terbaru",
  "masalah",
  "sama",
  "diberikan",
  "tanpa",
  "pada",
  "oleh",
  "akan",
  "sudah",
  "belum",
  "tidak",
  "ada",
  "ini",
  "itu",
  "rencana",
  "judul",
  "detail",
  "deskripsi",
  "kegiatan",
  "activity",
  "divisi",
  "pemohon",
  "sebelum",
  "paling",
  "lambat",
  "karena",
  "atas",
  "tim",
  "kategori",
  "dikerjakan",
  "bersama",
  "siap",
  "baru",
  "keluar",
  "masuk",
  "dicabut",
  "menerima",
  "menyerahkan",
  "tercatat",
  "terdokumentasi",
  "pengecekan",
  "sukses",
  "uji",
  "bulanan",
  "selesai",
  "tugas",
  "it",
]);

const SUGGEST_GROUPS = [
  ["backup", "cadangan", "restore", "bkp"],
  ["cctv"],
  ["tiket", "ticket", "helpdesk"],
  ["sla"],
  ["repeat", "ulang"],
  [
    "proyek",
    "project",
    "erp",
    "website",
    "aplikasi",
    "dashboard",
    "integrasi",
    "milestone",
  ],
  ["uat", "signoff", "golive"],
  ["maintenance", "perawatan", "maintain"],
  ["aset", "asset", "inventaris", "hardware"],
  ["onboarding", "offboarding"],
  ["improvement", "inovasi", "digitalisasi", "otomatisasi"],
  ["uptime", "downtime"],
  ["sop"],
  ["akses", "approval"],
  ["insiden", "security"],
  ["kepuasan", "satisfaction"],
  ["respons", "response", "respon"],
];

function suggestTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/sign-off/g, "signoff")
    .replace(/go-live/g, "golive")
    .split(/[^a-z0-9]+/i)
    .filter((token) => token.length >= 3 && !SUGGEST_STOPWORDS.has(token));
}

function suggestGroupHits(queryTokens: string[], hayTokens: string[]): number {
  const query = new Set(queryTokens);
  const hay = new Set(hayTokens);
  let hits = 0;
  for (const group of SUGGEST_GROUPS) {
    if (group.some((item) => query.has(item)) && group.some((item) => hay.has(item))) {
      hits += 1;
    }
  }
  return hits;
}

function scoreRuleSuggestion(
  query: string,
  indicator: KpiScoreIndicator,
): number {
  const queryTokens = suggestTokens(query);
  if (queryTokens.length === 0) return 0;
  const nameTokens = suggestTokens(indicator.name);
  const descTokens = suggestTokens(indicator.description || "");
  const querySet = new Set(queryTokens);
  const nameSet = new Set(nameTokens);
  let nameHits = 0;
  for (const token of nameSet) {
    if (querySet.has(token)) nameHits += 1;
  }
  let descHits = 0;
  for (const token of new Set(descTokens)) {
    if (querySet.has(token) && !nameSet.has(token)) descHits += 1;
  }
  const phrase = query.toLowerCase().trim();
  const phraseHit =
    phrase.length >= 8 && indicator.name.toLowerCase().includes(phrase) ? 1 : 0;
  return (
    nameHits * 10 +
    descHits * 3 +
    suggestGroupHits(queryTokens, [...nameTokens, ...descTokens]) * 8 +
    phraseHit * 20
  );
}

function canSuggestScoreRule(indicator: KpiScoreIndicator): boolean {
  const source = resolveIndicatorDataSource(
    indicator.metricType,
    indicator.config,
  );
  return source !== "attendance" && source !== "wa_report" && source !== "meeting";
}

function sameSuggestedScoreRule(
  a: KpiScoreIndicator,
  b: KpiScoreIndicator,
): boolean {
  if (a.name.trim().toLowerCase() === b.name.trim().toLowerCase()) return true;
  const left = suggestTokens(a.name)[0];
  const right = suggestTokens(b.name)[0];
  return Boolean(left && right && left === right && left.length >= 6);
}

function preferSuggestedScoreRule(
  next: KpiScoreIndicator,
  current: KpiScoreIndicator,
  jabatanId?: string | null,
): boolean {
  if (jabatanId) {
    const nextOwn = next.jabatanId === jabatanId;
    const currentOwn = current.jabatanId === jabatanId;
    if (nextOwn !== currentOwn) return nextOwn;
  }
  return preferDepartmentScoreRule(next, current);
}

/** Pilih aturan skor dari judul dan deskripsi. Kosong jika tidak ada yang cukup jelas. */
export function suggestScoreRuleFromText(
  text: string,
  indicators: KpiScoreIndicator[],
  jabatanId?: string | null,
): KpiScoreIndicator | null {
  const query = text.trim();
  if (!query) return null;
  const ranked = uniqueDepartmentScoreRules(
    indicators.filter((indicator) => indicator.active && canSuggestScoreRule(indicator)),
  )
    .map((indicator) => ({
      indicator,
      score: scoreRuleSuggestion(query, indicator),
    }))
    .filter((row) => row.score >= 10)
    .sort((a, b) => b.score - a.score || a.indicator.sortOrder - b.indicator.sortOrder);
  const top = ranked[0];
  if (!top) return null;
  const ties = ranked.filter((row) => row.score === top.score);
  if (ties.some((row) => !sameSuggestedScoreRule(row.indicator, top.indicator))) {
    return null;
  }
  return ties.reduce(
    (best, row) =>
      preferSuggestedScoreRule(row.indicator, best, jabatanId) ? row.indicator : best,
    top.indicator,
  );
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

/** Satu baris per nama aturan departemen. Salinan per jabatan tidak diulang. */
export function uniqueDepartmentScoreRules(
  indicators: KpiScoreIndicator[],
): KpiScoreIndicator[] {
  const best = new Map<string, KpiScoreIndicator>();
  for (const indicator of indicators) {
    const key = `${indicator.departmentId}|${indicator.name.trim().toLowerCase()}`;
    const current = best.get(key);
    if (!current || preferDepartmentScoreRule(indicator, current)) {
      best.set(key, indicator);
    }
  }
  return [...best.values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "id"),
  );
}

export function activityCollaboratorIds(activity: KpiActivity): string[] {
  return Array.isArray(activity.collaboratorStaffIds)
    ? activity.collaboratorStaffIds.filter(Boolean)
    : [];
}

export function activityCreditsStaff(
  activity: KpiActivity,
  staffId: string,
): boolean {
  if (!staffId) return false;
  if (activity.assigneeStaffId === staffId) return true;
  return activityCollaboratorIds(activity).includes(staffId);
}

/** Kegiatan dept lain dihitung ke skor karyawan kolaborator di dept-nya sendiri. */
export function activityAsStaffScoreView(
  activity: KpiActivity,
  staffDepartmentId: string,
): KpiActivity {
  if (activity.departmentId === staffDepartmentId) return activity;
  return {
    ...activity,
    departmentId: staffDepartmentId,
    scoreIndicatorId: null,
    kpiFunctionId: null,
    collaborationScore: true,
  };
}

export function activitiesForStaffScore(
  activities: KpiActivity[],
  opts: {
    staffId: string;
    departmentId: string;
    periodLabel?: string | null;
    adminStaffIds?: Iterable<string> | null;
  },
): KpiActivity[] {
  const adminSet = new Set(opts.adminStaffIds ?? []);
  if (adminSet.has(opts.staffId)) return [];
  return activities
    .filter((activity) => {
      if (activity.status === "cancelled") return false;
      if (!activityCreditsStaff(activity, opts.staffId)) return false;
      if (
        opts.periodLabel &&
        !activityInScorePeriod(
          activity.activityDate,
          activity.createdAt,
          opts.periodLabel,
        )
      ) {
        return false;
      }
      return true;
    })
    .map((activity) => activityAsStaffScoreView(activity, opts.departmentId));
}

type ScoreFunctionRef = { id: string; name: string };

function collaborationScoreIndicator(indicator: KpiScoreIndicator): boolean {
  if (indicator.metricType === "attendance") return false;
  const source = resolveIndicatorDataSource(
    indicator.metricType,
    indicator.config,
  );
  return (
    source !== "attendance" &&
    source !== "ticket" &&
    source !== "wa_report" &&
    source !== "meeting"
  );
}

function collaborationKeywordMatch(
  activity: KpiActivity,
  indicator: KpiScoreIndicator,
): boolean {
  if (!collaborationScoreIndicator(indicator)) return false;
  if (activity.departmentId !== indicator.departmentId) return false;
  const terms = indicatorSearchTerms(indicator);
  if (terms.length === 0) return isActivitySourcedIndicator(indicator);
  const hay = `${activity.title} ${activity.description}`.toLowerCase();
  return terms.some((term) => hay.includes(term));
}

function jalinKerjaSamaFunctionIds(
  functions: ScoreFunctionRef[] | undefined,
): Set<string> {
  return new Set(
    (functions ?? [])
      .filter((fn) => /jalin\s*kerja\s*sama/i.test(fn.name))
      .map((fn) => fn.id),
  );
}

function collaborationFallbackIndicators(
  activity: KpiActivity,
  indicators: KpiScoreIndicator[],
  functions?: ScoreFunctionRef[],
): KpiScoreIndicator[] {
  const inDept = indicators.filter(
    (indicator) =>
      indicator.departmentId === activity.departmentId &&
      collaborationScoreIndicator(indicator),
  );
  const activitySourced = inDept.filter((indicator) =>
    isActivitySourcedIndicator(indicator),
  );
  if (activitySourced.length > 0) return activitySourced;
  const jalinIds = jalinKerjaSamaFunctionIds(functions);
  return inDept.filter((indicator) => jalinIds.has(indicator.kpiFunctionId));
}

export function activityMatchesIndicator(
  activity: KpiActivity,
  indicator: KpiScoreIndicator,
  rules?: KpiScoreIndicator[],
): boolean {
  if (activity.collaborationScore) {
    return collaborationKeywordMatch(activity, indicator);
  }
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

function activitiesMatchingIndicator(
  indicator: KpiScoreIndicator,
  activities: KpiActivity[],
  rules?: KpiScoreIndicator[],
  functions?: ScoreFunctionRef[],
): KpiActivity[] {
  const pool = rules ?? [];
  return activities.filter((activity) => {
    if (activityMatchesIndicator(activity, indicator, rules)) return true;
    if (!activity.collaborationScore) return false;
    if (activity.departmentId !== indicator.departmentId) return false;
    const keywordHit = pool.some((candidate) =>
      collaborationKeywordMatch(activity, candidate),
    );
    if (keywordHit) return false;
    return collaborationFallbackIndicators(activity, pool, functions).some(
      (candidate) => candidate.id === indicator.id,
    );
  });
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
      if (!activityCreditsStaff(a, opts.assigneeStaffId)) return false;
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
  const sum = list.reduce((s, a) => s + activityProgressOf(a), 0);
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
  functions?: ScoreFunctionRef[],
): number | null {
  const matched = activitiesMatchingIndicator(
    indicator,
    activities,
    rules,
    functions,
  );
  const explicit = matched.some((activity) => Boolean(activity.scoreIndicatorId));
  const collaboration = matched.some((activity) => activity.collaborationScore);
  if (
    !explicit &&
    !collaboration &&
    !isActivitySourcedIndicator(indicator)
  ) {
    return null;
  }
  const metrics = computeActivityScoreMetrics(matched);
  if (metrics.achievementPercent == null) return null;
  if (explicit || collaboration) {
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
  functions?: ScoreFunctionRef[],
): Array<{ indicatorId: string; actualValue: number; notes: string }> {
  const items: Array<{
    indicatorId: string;
    actualValue: number;
    notes: string;
  }> = [];
  for (const ind of indicators) {
    const matched = activitiesMatchingIndicator(
      ind,
      activities,
      indicators,
      functions,
    );
    const explicit = matched.some((activity) => Boolean(activity.scoreIndicatorId));
    const collaboration = matched.some((activity) => activity.collaborationScore);
    if (!explicit && !collaboration && !isActivitySourcedIndicator(ind)) continue;
    const value = activityActualValueForIndicator(
      ind,
      activities,
      indicators,
      functions,
    );
    if (value == null) continue;
    const metrics = computeActivityScoreMetrics(matched);
    items.push({
      indicatorId: ind.id,
      actualValue: value,
      notes: explicit
        ? `Auto dari kegiatan tertaut · ${metrics.done}/${metrics.total} selesai · ${metrics.inProgress} berjalan`
        : collaboration
          ? `Auto dari kerjasama kegiatan · ${metrics.done}/${metrics.total} selesai · ${metrics.inProgress} berjalan`
          : `Auto dari kegiatan · ${metrics.done}/${metrics.total} selesai · ${metrics.inProgress} berjalan`,
    });
  }
  return items;
}
