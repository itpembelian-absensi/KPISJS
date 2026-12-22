/** Penilaian KPI berbasis bobot pekerjaan. */

export const WORK_CATEGORIES = ["Proyek", "Non proyek"] as const;

export type WorkCategory = (typeof WORK_CATEGORIES)[number];

/** Pekerjaan yang sifatnya project selalu memakai bobot terbesar. */
export const PROJECT_WORK_CATEGORY = "Proyek";
export const NON_PROJECT_WORK_CATEGORY = "Non proyek";
export const PROJECT_DIFFICULTY_LEVEL = "sangat_sulit";
export const NON_PROJECT_DIFFICULTY_LEVEL = "menengah";

/** Kategori lama sebelum pilihan disederhanakan menjadi Proyek / Non proyek. */
const LEGACY_NON_PROJECT_CATEGORIES = new Set([
  "Administrasi",
  "Operasional",
  "Pelaporan",
  "Koordinasi",
  "Lainnya",
]);

export const DIFFICULTY_LEVELS = [
  {
    id: "sangat_mudah",
    label: "Sangat mudah",
    factor: 1,
    example: "Administrasi rutin",
  },
  {
    id: "mudah",
    label: "Mudah",
    factor: 1.2,
    example: "Pekerjaan operasional harian",
  },
  {
    id: "menengah",
    label: "Menengah",
    factor: 1.5,
    example: "Pekerjaan yang membutuhkan koordinasi",
  },
  {
    id: "sulit",
    label: "Sulit",
    factor: 2,
    example: "Proyek lintas divisi",
  },
  {
    id: "sangat_sulit",
    label: "Sangat sulit",
    factor: 2.5,
    example: "Proyek besar dan kompleks",
  },
] as const;

export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number]["id"];

export const DELAY_CAUSES = [
  {
    id: "employee_fault",
    label: "Kelalaian karyawan",
    penaltyFactor: 1,
    treatment: "Pengurangan nilai",
  },
  {
    id: "poor_planning",
    label: "Perencanaan buruk",
    penaltyFactor: 1,
    treatment: "Pengurangan nilai",
  },
  {
    id: "poor_coordination",
    label: "Kurang koordinasi",
    penaltyFactor: 1,
    treatment: "Pengurangan nilai",
  },
  {
    id: "waiting_management",
    label: "Menunggu keputusan manajemen",
    penaltyFactor: 0.25,
    treatment: "Tidak dibebankan sepenuhnya kepada karyawan",
  },
  {
    id: "vendor_material",
    label: "Material terlambat dari vendor",
    penaltyFactor: 0.5,
    treatment: "Disesuaikan dengan kondisi",
  },
  {
    id: "instruction_change",
    label: "Perubahan instruksi perusahaan",
    penaltyFactor: 0,
    treatment: "Jadwal disesuaikan",
  },
] as const;

export type DelayCause = (typeof DELAY_CAUSES)[number]["id"];

export const WORK_KPI_COMPONENTS = [
  {
    id: "hasil",
    label: "Hasil dan penyelesaian pekerjaan",
    weightPercent: 30,
  },
  {
    id: "kesulitan",
    label: "Tingkat kesulitan pekerjaan",
    weightPercent: 20,
  },
  {
    id: "waktu",
    label: "Ketepatan waktu",
    weightPercent: 20,
  },
  {
    id: "produktivitas",
    label: "Produktivitas dan volume pekerjaan",
    weightPercent: 15,
  },
  {
    id: "kualitas",
    label: "Kualitas hasil pekerjaan",
    weightPercent: 15,
  },
] as const;

export type WorkKpiComponentId = (typeof WORK_KPI_COMPONENTS)[number]["id"];

/** Poin beban = faktor kesulitan × 10. Target volume satu periode. */
export const WORK_POINT_SCALE = 10;
export const WORK_PERIOD_POINT_TARGET = 100;
/** Pengurangan ketepatan waktu per hari terlambat, sebelum faktor penyebab. */
export const LATE_POINTS_PER_DAY = 6;

export type WorkAssessmentFields = {
  workCategory: string;
  difficultyLevel: string;
  dueDate: string;
  completedDate: string;
  delayCause: string;
  qualityScore: number | null;
};

export type WorkKpiJob = {
  id: string;
  title: string;
  kind: "activity" | "project" | "meeting";
  status: string;
  workCategory: string;
  difficultyLevel: string;
  /** Project yang ditautkan pada bahasan notulen. */
  projectId?: string | null;
  dueDate: string | null;
  completedDate: string | null;
  delayCause: string;
  qualityScore: number | null;
  progressPercent?: number;
};

export type WorkKpiComponentScore = {
  id: WorkKpiComponentId;
  label: string;
  weightPercent: number;
  score: number | null;
  note: string;
};

export type WorkKpiResult = {
  jobs: number;
  points: number;
  components: WorkKpiComponentScore[];
  overall: number | null;
  weightUsed: number;
  unclassified: number;
};

const CATEGORY_SET = new Set<string>(WORK_CATEGORIES);
const DIFFICULTY_SET = new Set<string>(DIFFICULTY_LEVELS.map((item) => item.id));
const DELAY_SET = new Set<string>(DELAY_CAUSES.map((item) => item.id));

export function normalizeWorkCategory(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (CATEGORY_SET.has(text)) return text;
  if (LEGACY_NON_PROJECT_CATEGORIES.has(text)) return NON_PROJECT_WORK_CATEGORY;
  return "";
}

export function normalizeDifficultyLevel(
  value: string | null | undefined,
): string {
  const text = String(value ?? "").trim();
  return DIFFICULTY_SET.has(text) ? text : "";
}

export function normalizeDelayCause(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  return DELAY_SET.has(text) ? text : "";
}

export function normalizeIsoDate(value: string | null | undefined): string {
  const text = String(value ?? "").trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

export function normalizeQualityScore(
  value: number | string | null | undefined,
): number | null {
  if (value == null || value === "") return null;
  const score = Number(value);
  if (!Number.isFinite(score)) return null;
  return Math.max(0, Math.min(100, Math.round(score * 10) / 10));
}

export function isProjectNature(job: {
  kind?: string | null;
  workCategory?: string | null;
  projectId?: string | null;
}): boolean {
  if (job.kind === "project") return true;
  if (normalizeWorkCategory(job.workCategory) === PROJECT_WORK_CATEGORY) {
    return true;
  }
  return Boolean(String(job.projectId ?? "").trim());
}

export function resolvedDifficultyLevel(job: {
  kind?: string | null;
  workCategory?: string | null;
  difficultyLevel?: string | null;
}): string {
  if (isProjectNature(job)) return PROJECT_DIFFICULTY_LEVEL;
  return normalizeDifficultyLevel(job.difficultyLevel);
}

export function difficultyFactor(level: string | null | undefined): number {
  const found = DIFFICULTY_LEVELS.find((item) => item.id === level);
  return found?.factor ?? 1.5;
}

export function jobDifficultyFactor(job: {
  kind?: string | null;
  workCategory?: string | null;
  difficultyLevel?: string | null;
}): number {
  return difficultyFactor(resolvedDifficultyLevel(job) || job.difficultyLevel);
}

export function difficultyLabel(level: string | null | undefined): string {
  const found = DIFFICULTY_LEVELS.find((item) => item.id === level);
  return found ? `${found.label} (${found.factor.toLocaleString("id-ID")})` : "Belum diisi";
}

export function delayCauseLabel(cause: string | null | undefined): string {
  return DELAY_CAUSES.find((item) => item.id === cause)?.label ?? "";
}

export function difficultyFromPriority(priority: string | null | undefined): string {
  const text = String(priority ?? "").trim().toLowerCase();
  if (text === "rendah") return "mudah";
  if (text === "sedang") return "menengah";
  if (text === "tinggi") return "sulit";
  return "menengah";
}

export function difficultyLocked(
  status: string | null | undefined,
  difficultyLevel: string | null | undefined,
): boolean {
  return Boolean(normalizeDifficultyLevel(difficultyLevel)) && status !== "planned";
}

export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.round((end - start) / 86_400_000);
}

export function jobProgress(job: WorkKpiJob): number {
  if (job.status === "cancelled") return 0;
  if (job.status === "done") return 1;
  if (job.kind === "project") {
    if (job.status === "planned") return 0;
    const progress = Number(job.progressPercent ?? 0);
    if (Number.isFinite(progress) && progress > 0) {
      return Math.max(0, Math.min(1, progress / 100));
    }
    return job.status === "active" || job.status === "on_hold" ? 0.5 : 0;
  }
  if (job.status === "in_progress") return 0.5;
  return 0;
}

export function jobPoints(job: WorkKpiJob): number {
  return (
    Math.round(jobDifficultyFactor(job) * WORK_POINT_SCALE * jobProgress(job) * 10) /
    10
  );
}

function roundScore(value: number): number {
  return Math.round(value * 10) / 10;
}

function weightedAverage(
  rows: Array<{ weight: number; value: number }>,
): number | null {
  let sum = 0;
  let weight = 0;
  for (const row of rows) {
    if (row.weight <= 0) continue;
    sum += row.value * row.weight;
    weight += row.weight;
  }
  if (weight <= 0) return null;
  return roundScore(sum / weight);
}

function latenessDays(job: WorkKpiJob, today: string): number {
  const due = normalizeIsoDate(job.dueDate);
  if (!due) return 0;
  const done = job.status === "done";
  const finish = done
    ? normalizeIsoDate(job.completedDate) || today
    : today;
  if (!done && finish <= due) return 0;
  const late = daysBetween(due, finish);
  return late > 0 ? late : 0;
}

function delayPenaltyFactor(cause: string): number {
  const found = DELAY_CAUSES.find((item) => item.id === cause);
  return found?.penaltyFactor ?? 1;
}

export function timelinessScore(job: WorkKpiJob, today: string): number | null {
  const due = normalizeIsoDate(job.dueDate);
  if (!due) return null;
  const late = latenessDays(job, today);
  if (late <= 0) {
    if (job.status !== "done" && today <= due) return null;
    return 100;
  }
  const factor = delayPenaltyFactor(normalizeDelayCause(job.delayCause));
  return Math.max(0, roundScore(100 - late * LATE_POINTS_PER_DAY * factor));
}

export function difficultyScoreFromAverage(averageFactor: number): number {
  const clamped = Math.max(1, Math.min(2.5, averageFactor));
  return roundScore(60 + ((clamped - 1) / 1.5) * 40);
}

export function computeWorkKpi(
  jobs: WorkKpiJob[],
  today = new Date().toISOString().slice(0, 10),
): WorkKpiResult {
  const active = jobs.filter((job) => job.status !== "cancelled");
  const unclassified = active.filter(
    (job) => !resolvedDifficultyLevel(job),
  ).length;

  const hasil = weightedAverage(
    active.map((job) => ({
      weight: jobDifficultyFactor(job),
      value: jobProgress(job) * 100,
    })),
  );

  const factorRows = active.map((job) => jobDifficultyFactor(job));
  const averageFactor =
    factorRows.length > 0
      ? factorRows.reduce((sum, factor) => sum + factor, 0) / factorRows.length
      : null;
  const kesulitan =
    averageFactor == null ? null : difficultyScoreFromAverage(averageFactor);

  const waktu = weightedAverage(
    active.flatMap((job) => {
      const score = timelinessScore(job, today);
      if (score == null) return [];
      return [{ weight: jobDifficultyFactor(job), value: score }];
    }),
  );

  const points = roundScore(active.reduce((sum, job) => sum + jobPoints(job), 0));
  const produktivitas =
    active.length === 0
      ? null
      : Math.min(100, roundScore((points / WORK_PERIOD_POINT_TARGET) * 100));

  const kualitas = weightedAverage(
    active.flatMap((job) => {
      if (job.status !== "done" || job.qualityScore == null) return [];
      return [
        {
          weight: jobDifficultyFactor(job),
          value: job.qualityScore,
        },
      ];
    }),
  );

  const scores: Record<WorkKpiComponentId, { score: number | null; note: string }> = {
    hasil: {
      score: hasil,
      note: "Penyelesaian ditimbang faktor kesulitan. Selesai 100, berjalan sesuai progres.",
    },
    kesulitan: {
      score: kesulitan,
      note:
        averageFactor == null
          ? "Belum ada pekerjaan."
          : `Rata-rata faktor ${averageFactor.toLocaleString("id-ID", { maximumFractionDigits: 2 })}. Sangat mudah = 60, sangat sulit = 100.`,
    },
    waktu: {
      score: waktu,
      note: "Terlambat dipotong 6 poin per hari, dikali faktor penyebab. Pekerjaan yang belum jatuh tempo belum dihitung.",
    },
    produktivitas: {
      score: produktivitas,
      note: `${points.toLocaleString("id-ID")} poin dari target ${WORK_PERIOD_POINT_TARGET}. Poin = faktor × 10 × progres.`,
    },
    kualitas: {
      score: kualitas,
      note: "Rata-rata nilai kualitas pekerjaan selesai, ditimbang kesulitan.",
    },
  };

  const components = WORK_KPI_COMPONENTS.map((component) => ({
    id: component.id,
    label: component.label,
    weightPercent: component.weightPercent,
    score: scores[component.id].score,
    note: scores[component.id].note,
  }));

  let weighted = 0;
  let weightUsed = 0;
  for (const component of components) {
    if (component.score == null) continue;
    weighted += component.score * component.weightPercent;
    weightUsed += component.weightPercent;
  }

  return {
    jobs: active.length,
    points,
    components,
    overall: weightUsed > 0 ? roundScore(weighted / weightUsed) : null,
    weightUsed,
    unclassified,
  };
}

export function validateWorkAssessment(input: {
  workCategory: string;
  difficultyLevel: string;
  dueDate: string;
  completedDate: string;
  delayCause: string;
  status: string;
  today?: string;
}): string | null {
  if (!normalizeWorkCategory(input.workCategory)) {
    return "Kategori pekerjaan wajib dipilih";
  }
  if (!normalizeDifficultyLevel(input.difficultyLevel)) {
    return "Tingkat kesulitan wajib dipilih sebelum pekerjaan dimulai";
  }
  const due = normalizeIsoDate(input.dueDate);
  if (!due) return "Target selesai wajib diisi";
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const finish =
    input.status === "done"
      ? normalizeIsoDate(input.completedDate) || today
      : today;
  const late = input.status === "done" ? finish > due : today > due && input.status !== "cancelled";
  if (late && input.status !== "planned" && !normalizeDelayCause(input.delayCause)) {
    return "Penyebab keterlambatan wajib dipilih";
  }
  return null;
}

export function meetingItemWorkStatus(
  status: string,
): "planned" | "in_progress" | "done" {
  if (status === "done") return "done";
  if (status === "in_progress") return "in_progress";
  return "planned";
}

export function meetingItemCompletedDate(item: {
  status: string;
  updatedAt: string;
  sessions?: Array<{ status: string; sessionDate: string; hidden?: boolean }>;
}): string {
  if (item.status !== "done") return "";
  const dates = (item.sessions ?? [])
    .filter((session) => !session.hidden && session.status === "done")
    .map((session) => normalizeIsoDate(session.sessionDate))
    .filter(Boolean)
    .sort();
  return dates[0] || normalizeIsoDate(item.updatedAt);
}

export function assessmentFromPriority(input: {
  priority?: string | null;
  dueDate?: string | null;
  completedDate?: string | null;
  status?: string | null;
}): WorkAssessmentFields {
  const due = normalizeIsoDate(input.dueDate);
  const done = input.status === "done";
  return {
    workCategory: NON_PROJECT_WORK_CATEGORY,
    difficultyLevel: difficultyFromPriority(input.priority),
    dueDate: due,
    completedDate: done ? normalizeIsoDate(input.completedDate) || due : "",
    delayCause: "",
    qualityScore: null,
  };
}

export function assessmentFromProject(project: {
  endDate?: string | null;
  completedDate?: string | null;
  delayCause?: string | null;
  qualityScore?: number | null;
}): WorkAssessmentFields {
  return {
    workCategory: PROJECT_WORK_CATEGORY,
    difficultyLevel: PROJECT_DIFFICULTY_LEVEL,
    dueDate: normalizeIsoDate(project.endDate),
    completedDate: normalizeIsoDate(project.completedDate),
    delayCause: normalizeDelayCause(project.delayCause),
    qualityScore: normalizeQualityScore(project.qualityScore),
  };
}

export function assessmentForNonProject(input: {
  activityDate?: string | null;
  completedDate?: string | null;
  status?: string | null;
  priority?: string | null;
  difficultyLevel?: string | null;
  dueDate?: string | null;
  delayCause?: string | null;
  qualityScore?: number | null;
}): WorkAssessmentFields {
  const due =
    normalizeIsoDate(input.dueDate) || normalizeIsoDate(input.activityDate);
  const done = input.status === "done";
  return {
    workCategory: NON_PROJECT_WORK_CATEGORY,
    difficultyLevel:
      normalizeDifficultyLevel(input.difficultyLevel) ||
      (input.priority
        ? difficultyFromPriority(input.priority)
        : NON_PROJECT_DIFFICULTY_LEVEL),
    dueDate: due,
    completedDate: done
      ? normalizeIsoDate(input.completedDate) || due
      : normalizeIsoDate(input.completedDate),
    delayCause: normalizeDelayCause(input.delayCause),
    qualityScore: normalizeQualityScore(input.qualityScore),
  };
}
