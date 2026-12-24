"use client";

import { FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ActivityPhotoSlider } from "@/components/ActivityPhotoSlider";
import { ActivityDocumentList } from "@/components/ActivityDocumentList";
import { ActivityExportBar } from "@/components/ActivityExportBar";
import { DailyReportForm } from "@/components/DailyReportForm";
import { ActivityNatureFields } from "@/components/ActivityNatureFields";
import { JobListTimingFields } from "@/components/JobListTimingFields";
import { WorkKpiScorePanel } from "@/components/WorkKpiScorePanel";
import { reportTitle, summarizeDailyReport } from "@/lib/daily-report";
import { hasActivityField } from "@/lib/activity-fields";
import { formatTimeRange, usesJobListTiming } from "@/lib/staff-timing";
import { WaReportWorkspace } from "@/components/WaReportWorkspace";
import {
  activityReportDate,
  activityReportPersonLabel,
  periodExportLabel,
  progressExportLabel,
} from "@/lib/activity-report";
import {
  activityCompanyName,
  activityDisplayTitle,
  activityRemarkText,
  composeActivityDescription,
} from "@/lib/work-report";
import {
  activitiesForStaffScore,
  activityActualValueForIndicator,
  activityInScorePeriod,
  isActivitySourcedIndicator,
  suggestScoreRuleFromText,
  uniqueDepartmentScoreRules,
} from "@/lib/activity-score-metrics";
import { isMeetingScheduleIndicator } from "@/lib/meeting-score";
import { isWorkReportIndicator } from "@/lib/work-report-score";
import {
  buildDisciplinePeriodOptions,
  disciplinePeriodFromDate,
  disciplinePeriodRange,
  formatDisciplinePeriodLabel,
} from "@/lib/discipline-period";
import {
  attendanceIndicatorActual,
  DAILY_REPORT_SCALE_LABEL,
  LATENESS_SCALE_LABEL,
  VIOLATION_SCALE_LABEL,
} from "@/lib/discipline-score";
import {
  computeFunctionScoreFromIndicators,
  computeIndicatorScore,
  indicatorsForStaffFunction,
  indicatorScoreCounts,
  jabatanOwnsScoreSheet,
} from "@/lib/kpi-score-compute";
import { formatScore, kpiGrade } from "@/lib/kpi-grade";
import {
  PROJECT_DIFFICULTY_LEVEL,
  PROJECT_WORK_CATEGORY,
  difficultyLabel,
  isProjectNature,
  meetingItemCompletedDate,
  meetingItemWorkStatus,
  resolvedDifficultyLevel,
  type WorkKpiJob,
} from "@/lib/work-kpi";
import { KpiAmbangPanel } from "@/components/KpiAmbangPanel";
import {
  groupKpiFunctions,
  majuContributionPoints,
  majuGroupsWeightedByItems,
  rollupMaju,
  type MajuGroup,
  type MajuWeightedScore,
} from "@/lib/kpi-maju";
import {
  METRIC_TYPE_LABEL,
  dataSourceBadgeLabel,
} from "@/lib/kpi-score-templates";
import {
  assigneeIdsForTicketScore,
  computeTicketScoreMetrics,
  filterTicketsForScoreMetrics,
  isTicketSourcedIndicator,
  ticketActualValueForIndicator,
  ticketPeriodLabels,
} from "@/lib/ticket-score-metrics";
import { buildFunctionScoreFormula } from "@/lib/score-formula";
import type {
  Agent,
  AttendancePeriodSummary,
  Department,
  ItMember,
  DailyReportDetail,
  KpiActivity,
  KpiActivityFrequency,
  KpiAssessment,
  KpiFunction,
  KpiIndicatorActual,
  KpiProject,
  KpiScoreIndicator,
  MeetingNote,
  KpiWaReport,
  MasterEntity,
  StaffMember,
  Ticket,
} from "@/lib/types";

type Tab = "project" | "kegiatan" | "lapor_wa" | "penilaian" | "kedisiplinan";
type DisciplineRow = AttendancePeriodSummary & { staff: StaffMember | null };

const ALL_TABS: Tab[] = [
  "project",
  "kegiatan",
  "lapor_wa",
  "kedisiplinan",
  "penilaian",
];
const STAFF_TABS: Tab[] = ["project", "kegiatan", "lapor_wa"];

function parseTab(
  raw: string | null,
  staffLimited: boolean,
): Tab | null {
  if (!raw) return null;
  const allowed = staffLimited ? STAFF_TABS : ALL_TABS;
  return allowed.includes(raw as Tab) ? (raw as Tab) : null;
}

const PROJECT_STATUS = {
  planned: "Direncanakan",
  active: "Berjalan",
  on_hold: "Ditunda",
  done: "Selesai",
  cancelled: "Batal",
} as const;

const ACTIVITY_STATUS = {
  planned: "Direncanakan",
  in_progress: "Berjalan",
  done: "Selesai",
  cancelled: "Batal",
} as const;

/** Form kegiatan: tanpa "Direncanakan" (khusus project / rencana kerja) */
const ACTIVITY_STATUS_FORM = {
  in_progress: "Berjalan",
  done: "Selesai",
  cancelled: "Batal",
} as const;

const ACTIVITY_FREQUENCY: Record<KpiActivityFrequency, string> = {
  daily: "Harian",
  weekly: "Mingguan",
  monthly: "Bulanan",
};

/** Label sumber skor di tabel Penilaian & Skor */
const SCORE_SOURCE_META = {
  tiket: {
    mode: "otomatis" as const,
    label: "Otomatis · Tiket",
    hint: "Job desk support — dihitung dari antrian tiket (SLA, response, satisfaction, repeat). Manager: agregat tiket tim.",
    className: "bg-ok/15 text-ok ring-1 ring-ok/25",
    formula: [
      "Skor fungsi = Σ (skor indikator × bobot) ÷ Σ bobot indikator yang terisi",
      "Staf: tiket yang dia handle. Manager / IT Manager: tiket yang di-handle anak buah (IT Staff) di dept yang sama",
      "Ticket selesai SLA: % tiket resolved/closed sesuai target SLA prioritas → skor skala",
      "Response User: % first response ≤ 30 menit → skor skala",
      "User Satisfaction: (rata-rata rating ÷ 5) × 100 → skor skala",
      "Non-repeat Issue: % tiket yang bukan repeat → skor skala",
      "Kontribusi total = skor fungsi × bobot fungsi ÷ 100",
    ],
  },
  tiket_tim: {
    mode: "otomatis" as const,
    label: "Otomatis · Tiket tim",
    hint: "Manager — skor support dari kinerja tiket anak buah (bukan tiket pribadi)",
    className: "bg-ok/15 text-ok ring-1 ring-ok/25",
    formula: [
      "Sama rumus tiket, sumber = agregat tiket assignee IT Staff di departemen manager",
      "Kontribusi total = skor fungsi × bobot fungsi ÷ 100",
    ],
  },
  indikator: {
    mode: "otomatis" as const,
    label: "Otomatis · Job desk",
    hint: "Dari capaian indikator Aturan Skor KPI (tersimpan / terhubung modul)",
    className: "bg-ok/15 text-ok ring-1 ring-ok/25",
    formula: [
      "Skor fungsi = Σ (skor indikator × bobot) ÷ Σ bobot indikator yang terisi",
      "scale_percent: % capaian vs target → bandingkan ke tabel skala (bands)",
      "scale_count: jumlah capaian vs target → skor skala",
      "weighted_leaf / attendance: nilai 0–100 langsung",
      "Sumber per indikator: manual, absensi, tiket, kegiatan, atau project",
      "Kontribusi total = skor fungsi × bobot fungsi ÷ 100",
    ],
  },
  absensi: {
    mode: "otomatis" as const,
    label: "Otomatis · Absensi",
    hint: "Dari impor absensi & kedisiplinan",
    className: "bg-ok/15 text-ok ring-1 ring-ok/25",
    formula: [
      "Skor fungsi = (kehadiran + keterlambatan + laporan harian + pelanggaran) ÷ 4",
      "Kehadiran 25%: (hari hadir ÷ hari kerja) × 100. 100% = skor 100",
      `Keterlambatan 25%: target 0 kali. ${LATENESS_SCALE_LABEL}`,
      `Laporan kerja harian 25%: Lapor WhatsApp, satu per tanggal kecuali hari libur. Target 100%. ${DAILY_REPORT_SCALE_LABEL}`,
      `Pelanggaran / SP 25%: diisi di Master Absensi. ${VIOLATION_SCALE_LABEL}`,
      "Kontribusi total = skor fungsi × bobot fungsi ÷ 100",
    ],
  },
  kegiatan: {
    mode: "otomatis" as const,
    label: "Otomatis · Kegiatan",
    hint: "Dari status kegiatan yang dilink ke fungsi (selesai tepat waktu 100%, selesai lewat target 75%, berjalan 50%)",
    className: "bg-brand-soft text-brand-deep ring-1 ring-brand/25",
    formula: [
      "Skor fungsi = rata-rata nilai kegiatan yang dilink ke fungsi",
      "Selesai tepat waktu = 100%",
      "Selesai lewat target = 75%",
      "Berjalan = 50%",
      "Lainnya / batal = 0% (PIC admin tidak dihitung)",
      "Kontribusi total = skor fungsi × bobot fungsi ÷ 100",
    ],
  },
  manual: {
    mode: "manual" as const,
    label: "Manual",
    hint: "Diisi lewat Input penilaian manual di bawah",
    className: "bg-warn/15 text-warn ring-1 ring-warn/30",
    formula: [
      "Skor fungsi = nilai yang diinput di form penilaian manual (0–100)",
      "Tidak dihitung dari tiket / kegiatan / absensi",
      "Kontribusi total = skor fungsi × bobot fungsi ÷ 100",
    ],
  },
} as const;

type ScoreSourceKey = keyof typeof SCORE_SOURCE_META;

/** Filter list: semua / pending (belum selesai) / selesai */
type ProgressFilter = "all" | "pending" | "done";

const PROGRESS_FILTERS: { id: ProgressFilter; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "pending", label: "Belum selesai" },
  { id: "done", label: "Selesai" },
];

function isActivityPending(status: KpiActivity["status"]) {
  return status === "planned" || status === "in_progress";
}

function isPendingReportTitle(title: string) {
  return /^pending\b/i.test(title.trim());
}

function activityReportTitle(title: string) {
  return activityDisplayTitle(title);
}

function activityRemark(description: string) {
  return activityRemarkText(description);
}

function companyOptions(entities: MasterEntity[], current: string) {
  const names = entities.map((item) => item.name);
  const selected = current.trim();
  if (
    selected &&
    !names.some((name) => name.toLowerCase() === selected.toLowerCase())
  ) {
    names.unshift(selected);
  }
  return names;
}

function printReportGroups(items: KpiActivity[]) {
  const natures: Array<{
    label: string;
    match: (item: KpiActivity) => boolean;
  }> = [
    { label: "Proyek", match: (item) => isProjectNature(item) },
    { label: "Non proyek", match: (item) => !isProjectNature(item) },
  ];
  const buckets: Array<{
    label: string;
    match: (status: KpiActivity["status"]) => boolean;
  }> = [
    {
      label: "Berjalan",
      match: (status) => status === "in_progress" || status === "planned",
    },
    { label: "Selesai", match: (status) => status === "done" },
    { label: "Batal", match: (status) => status === "cancelled" },
  ];
  return natures.flatMap((nature) =>
    buckets
      .map((bucket) => ({
        label: `${nature.label} · ${bucket.label}`,
        items: items
          .filter(
            (item) => nature.match(item) && bucket.match(item.status),
          )
          .sort((a, b) => {
            const dateA = a.activityDate || a.createdAt.slice(0, 10);
            const dateB = b.activityDate || b.createdAt.slice(0, 10);
            if (dateA !== dateB) return dateA.localeCompare(dateB);
            return (a.startTime || "99:99").localeCompare(b.startTime || "99:99");
          }),
      }))
      .filter((group) => group.items.length > 0),
  );
}

function printProjectGroups(items: KpiProject[]) {
  const buckets: Array<{
    label: string;
    match: (status: KpiProject["status"]) => boolean;
  }> = [
    {
      label: "Berjalan",
      match: (status) =>
        status === "active" || status === "planned" || status === "on_hold",
    },
    { label: "Selesai", match: (status) => status === "done" },
    { label: "Batal", match: (status) => status === "cancelled" },
  ];
  return buckets
    .map((bucket) => ({
      label: bucket.label,
      items: items.filter((item) => bucket.match(item.status)),
    }))
    .filter((group) => group.items.length > 0);
}

function localIsoDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function monthStartIsoDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}

function isProjectPending(status: KpiProject["status"]) {
  return (
    status === "planned" || status === "active" || status === "on_hold"
  );
}

function parseProgressFilter(raw: string | null): ProgressFilter {
  if (raw === "pending" || raw === "done" || raw === "all") return raw;
  return "all";
}

function formatIsoDateId(iso: string) {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function indicatorRuleText(ind: KpiScoreIndicator): string {
  const config = ind.config;
  if (config.notes) return config.notes;
  if (ind.metricType === "scale_count" && config.bands?.length) {
    return config.bands
      .map((band) => `${band.label || `≥${band.min}`} → ${band.score}`)
      .join(" · ");
  }
  if (ind.metricType === "scale_percent" && config.bandsPercent?.length) {
    return config.bandsPercent
      .map((band) => `${band.label || `≥${band.min}%`} → ${band.score}`)
      .join(" · ");
  }
  if (config.penalties?.length) {
    return config.penalties.map((item) => `${item.label} ${item.points}`).join(" · ");
  }
  if (config.rule === "kejadian") {
    return "0 kejadian = 100, 1 = 70, 2 = 40, 3 atau lebih = 0";
  }
  if (config.rule === "batas") {
    return "Di bawah atau sama dengan batas = 100. Di atas batas = batas ÷ realisasi × 100";
  }
  if (ind.metricType === "ratio") {
    return config.direction === "lower"
      ? "Makin kecil makin baik"
      : "Realisasi ÷ target × 100, maksimal 100";
  }
  return METRIC_TYPE_LABEL[ind.metricType];
}

/** Periode baku berjalan: tanggal 21 s/d 20 bulan berikutnya. */
function defaultDisciplineDates() {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return disciplinePeriodRange(disciplinePeriodFromDate(iso));
}

const COLLABORATOR_PAGE_SIZE = 8;
const ACTIVITY_LIST_PAGE_SIZE = 8;

function EmployeeNameField({
  canPick,
  value,
  display,
  options,
  onChange,
}: {
  canPick: boolean;
  value: string;
  display: string;
  options: StaffMember[];
  onChange: (staffId: string) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-ink-muted">Nama karyawan</span>
      {canPick ? (
        <select
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 text-sm"
        >
          <option value="">Pilih karyawan</option>
          {options.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name} ({member.employeeCode})
            </option>
          ))}
        </select>
      ) : (
        <input
          disabled
          tabIndex={-1}
          value={display}
          className="w-full cursor-not-allowed rounded-xl border border-line bg-bg-elevated px-3 py-2 text-sm text-ink-muted opacity-60"
        />
      )}
    </label>
  );
}

function sameStaffIds(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  return left.every((id, index) => id === right[index]);
}

function CollaboratorPicker({
  staff,
  departments,
  selectedIds,
  query,
  page,
  onQueryChange,
  onPageChange,
  onToggle,
  hint = "Jika ada kerjasama, kegiatan ini juga dihitung ke KPI karyawan yang dipilih. Bisa lebih dari 1 orang.",
  locked = false,
}: {
  staff: StaffMember[];
  departments: Department[];
  selectedIds: string[];
  query: string;
  page: number;
  onQueryChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onToggle: (staffId: string, checked: boolean) => void;
  hint?: string;
  locked?: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(staff.length / COLLABORATOR_PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * COLLABORATOR_PAGE_SIZE;
  const pageStaff = staff.slice(start, start + COLLABORATOR_PAGE_SIZE);

  return (
    <div className="space-y-2 rounded-xl border border-line bg-bg-elevated p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          Karyawan departemen lain yang terlibat
        </p>
        <span className="text-[11px] text-ink-muted">
          {selectedIds.length} dipilih
        </span>
      </div>
      <p className="text-[11px] text-ink-muted">{hint}</p>
      <input
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="Cari nama, NIK, atau departemen"
        className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm"
      />
      <div className="space-y-1.5 rounded-xl border border-line bg-surface px-3 py-2">
        {pageStaff.length === 0 ? (
          <p className="text-xs text-ink-muted">
            Tidak ada karyawan departemen lain.
          </p>
        ) : (
          pageStaff.map((person) => {
            const dept = departments.find(
              (item) => item.id === person.departmentId,
            );
            return (
              <label
                key={person.id}
                className="flex items-center gap-2 text-sm"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(person.id)}
                  disabled={locked}
                  onChange={(e) => onToggle(person.id, e.target.checked)}
                />
                <span>
                  {person.name}
                  {dept ? (
                    <span className="text-ink-muted"> · {dept.code}</span>
                  ) : null}
                </span>
              </label>
            );
          })
        )}
      </div>
      {totalPages > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-ink-muted">
            Halaman {currentPage} dari {totalPages}
            {" · "}
            {start + 1}–{Math.min(start + COLLABORATOR_PAGE_SIZE, staff.length)}{" "}
            dari {staff.length}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => onPageChange(currentPage - 1)}
              className="rounded-lg bg-brand px-2.5 py-1 text-sm font-medium text-white hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Halaman sebelumnya"
            >
              ‹
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => onPageChange(currentPage + 1)}
              className="rounded-lg bg-brand px-2.5 py-1 text-sm font-medium text-white hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Halaman berikutnya"
            >
              ›
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DepartmentKpiWorkspace({
  departments,
  allDepartments = departments,
  functions: initialFunctions,
  projects: initialProjects,
  activities: initialActivities,
  meetings = [],
  initialWaReports = [],
  assessments: initialAssessments,
  disciplineSummaries: initialDiscipline,
  scoreIndicators: initialIndicators = [],
  indicatorActuals: initialActuals = [],
  tickets: initialTickets = [],
  agents: initialAgents = [],
  itTeam: initialItTeam = [],
  staff,
  entities = [],
  defaultDepartmentId,
  companyName = "PT SAHABAT JAYA SUKSES",
  assessorName,
  sessionUser,
  staffLimited = false,
  managerStaffIds = [],
  adminStaffIds = [],
  assessmentUnrestricted = true,
  assessorHomeDepartmentId = null,
  assessmentExtraStaffIds = [],
  majuGroups,
  jabatanScoreMethods = {},
}: {
  departments: Department[];
  allDepartments?: Department[];
  functions: KpiFunction[];
  projects: KpiProject[];
  activities: KpiActivity[];
  meetings?: MeetingNote[];
  initialWaReports?: KpiWaReport[];
  assessments: KpiAssessment[];
  disciplineSummaries: DisciplineRow[];
  scoreIndicators?: KpiScoreIndicator[];
  indicatorActuals?: KpiIndicatorActual[];
  tickets?: Ticket[];
  agents?: Agent[];
  itTeam?: ItMember[];
  staff: StaffMember[];
  entities?: MasterEntity[];
  defaultDepartmentId: string;
  companyName?: string;
  assessorName: string;
  sessionUser?: {
    id: string;
    username?: string;
    name: string;
    role: string;
    departmentId: string | null;
    staffId?: string | null;
    departmentScope?: string[] | null;
    assessmentStaffIds?: string[] | null;
  };
  /** Staf: hanya project & kegiatan, dept terkunci */
  staffLimited?: boolean;
  /** staffId yang punya akun role manager (untuk label di form penilaian) */
  managerStaffIds?: string[];
  /** staffId akun admin — dikecualikan dari penilaian KPI */
  adminStaffIds?: string[];
  /** Admin/IT: boleh menilai siapa saja */
  assessmentUnrestricted?: boolean;
  /** Dept sendiri si penilai (manager/penilai) */
  assessorHomeDepartmentId?: string | null;
  /** Staf dept lain yang diizinkan dinilai */
  assessmentExtraStaffIds?: string[];
  majuGroups: MajuGroup[];
  jabatanScoreMethods?: Record<string, "" | "bobot" | "rata-rata">;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activityFormPushed = useRef(false);
  const [deptId, setDeptId] = useState(() => {
    const fromUrl = searchParams.get("dept");
    if (fromUrl && departments.some((department) => department.id === fromUrl)) {
      return fromUrl;
    }
    return defaultDepartmentId || departments[0]?.id || "";
  });
  const [tab, setTab] = useState<Tab>(() => {
    const fromUrl = parseTab(searchParams.get("tab"), staffLimited);
    if (fromUrl) return fromUrl;
    return "project";
  });
  const [activityFreq, setActivityFreq] =
    useState<KpiActivityFrequency>("daily");
  const [printedAt, setPrintedAt] = useState("");
  const [reportDateFrom, setReportDateFrom] = useState(() => monthStartIsoDate());
  const [reportDateTo, setReportDateTo] = useState(() => localIsoDate());
  const [reportStaffId, setReportStaffId] = useState("");
  const [deleteDay, setDeleteDay] = useState(() => localIsoDate());
  const [activityProgress, setActivityProgress] = useState<ProgressFilter>(() =>
    parseProgressFilter(searchParams.get("progress")),
  );
  const [projectProgress, setProjectProgress] = useState<ProgressFilter>(() =>
    parseProgressFilter(searchParams.get("projectProgress")),
  );
  const [projectImportNote, setProjectImportNote] = useState<string | null>(null);
  const [projects, setProjects] = useState(initialProjects);
  const [activities, setActivities] = useState(initialActivities);
  const [waReports, setWaReports] = useState(initialWaReports);
  const [targetWaActivityId, setTargetWaActivityId] = useState<string | null>(null);
  const [assessments, setAssessments] = useState(initialAssessments);
  const [discipline, setDiscipline] = useState(initialDiscipline);
  const initialDisciplineRange = defaultDisciplineDates();
  const [disciplineFrom, setDisciplineFrom] = useState(
    initialDisciplineRange.start,
  );
  const [disciplineTo, setDisciplineTo] = useState(initialDisciplineRange.end);
  const [disciplineRangeRows, setDisciplineRangeRows] = useState<
    DisciplineRow[] | null
  >(null);
  const [disciplineRangeLoading, setDisciplineRangeLoading] = useState(true);
  const [disciplineRangeError, setDisciplineRangeError] = useState<
    string | null
  >(null);
  const [scoreIndicators, setScoreIndicators] = useState(initialIndicators);
  const [indicatorActuals, setIndicatorActuals] = useState(initialActuals);
  /** Draft capaian: indicatorId → string input */
  const [actualDrafts, setActualDrafts] = useState<Record<string, string>>({});
  const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({});
  const [openSourceFormula, setOpenSourceFormula] =
    useState<ScoreSourceKey | null>(null);

  useEffect(() => {
    setScoreIndicators((prev) =>
      prev === initialIndicators ? prev : initialIndicators,
    );
  }, [initialIndicators]);
  useEffect(() => {
    setIndicatorActuals((prev) =>
      prev === initialActuals ? prev : initialActuals,
    );
  }, [initialActuals]);
  useEffect(() => {
    setWaReports(initialWaReports);
  }, [initialWaReports]);
  const [error, setError] = useState<string | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [assessMessage, setAssessMessage] = useState<string | null>(null);
  const [recalcMessage, setRecalcMessage] = useState<string | null>(null);
  const [recalculating, setRecalculating] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Filter skor: all = departemen, atau id staf */
  const [scoreStaffId, setScoreStaffId] = useState<string>("all");
  const [scorePeriod, setScorePeriod] = useState<string>("all");
  /** Target penilaian manual (boleh beda dari filter skor / dept workspace) */
  const [assessDeptId, setAssessDeptId] = useState(
    defaultDepartmentId || departments[0]?.id || "",
  );
  const [assessStaffId, setAssessStaffId] = useState("");
  const [assessFormKey, setAssessFormKey] = useState(0);
  const [editingAssessment, setEditingAssessment] =
    useState<KpiAssessment | null>(null);
  const [editingActivity, setEditingActivity] = useState<KpiActivity | null>(
    null,
  );
  const [activityReportSection, setActivityReportSection] = useState<
    "daily" | "pending"
  >("daily");
  const [scoreIndicatorId, setScoreIndicatorId] = useState("");
  const [projectScoreIndicatorId, setProjectScoreIndicatorId] = useState("");
  const [activityTitleDraft, setActivityTitleDraft] = useState("");
  const [activityDescriptionDraft, setActivityDescriptionDraft] = useState("");
  const [projectTitleDraft, setProjectTitleDraft] = useState("");
  const [projectDescriptionDraft, setProjectDescriptionDraft] = useState("");
  const [activityScoreAuto, setActivityScoreAuto] = useState(false);
  const [projectScoreAuto, setProjectScoreAuto] = useState(false);
  const activityScoreManual = useRef(false);
  const projectScoreManual = useRef(false);
  const activityDraftKey = useRef("");
  const projectDraftKey = useRef("");
  const [projectDepartmentId, setProjectDepartmentId] = useState(deptId);
  const [collaboratorStaffIds, setCollaboratorStaffIds] = useState<string[]>(
    [],
  );
  const [activityProjectId, setActivityProjectId] = useState("");
  const [activityCompany, setActivityCompany] = useState("");
  const [collaboratorQuery, setCollaboratorQuery] = useState("");
  const [collaboratorPage, setCollaboratorPage] = useState(1);
  const [activityListPage, setActivityListPage] = useState(1);
  const [projectCollaboratorStaffIds, setProjectCollaboratorStaffIds] =
    useState<string[]>([]);
  const [projectCollaboratorQuery, setProjectCollaboratorQuery] = useState("");
  const [projectCollaboratorPage, setProjectCollaboratorPage] = useState(1);
  const canPickEmployeeName = sessionUser?.role === "admin";
  const [activityOwnerPick, setActivityOwnerPick] = useState("");
  const [projectOwnerPick, setProjectOwnerPick] = useState("");
  const [scoreRuleOpen, setScoreRuleOpen] = useState<"activity" | "project" | null>(
    null,
  );
  const [scoreRuleQuery, setScoreRuleQuery] = useState("");
  /** null = tertutup. functionId kosong = semua fungsi departemen ini. */
  const [ruleView, setRuleView] = useState<{ functionId: string | null } | null>(
    null,
  );
  const [editingProject, setEditingProject] = useState<KpiProject | null>(null);
  const [viewingProject, setViewingProject] = useState<KpiProject | null>(null);
  const [pendingPhotos, setPendingPhotos] = useState<File[]>([]);
  const [pendingPreview, setPendingPreview] = useState<string[]>([]);
  const [pendingDocs, setPendingDocs] = useState<File[]>([]);

  useEffect(() => {
    const fromUrl = parseTab(searchParams.get("tab"), staffLimited);
    if (fromUrl) setTab(fromUrl);
    setActivityProgress(parseProgressFilter(searchParams.get("progress")));
    setProjectProgress(parseProgressFilter(searchParams.get("projectProgress")));
    const deptFromUrl = searchParams.get("dept");
    if (
      deptFromUrl &&
      departments.some((department) => department.id === deptFromUrl)
    ) {
      setDeptId(deptFromUrl);
    }
  }, [searchParams, staffLimited, departments]);

  function withDept(params: URLSearchParams) {
    if (deptId) params.set("dept", deptId);
    return params;
  }

  const activityFormOpen =
    tab === "kegiatan" && searchParams.get("isi") === "1";

  useEffect(() => {
    if (searchParams.get("isi") !== "1") {
      activityFormPushed.current = false;
      return;
    }
    const editId = searchParams.get("edit");
    if (!editId) {
      setEditingActivity(null);
      return;
    }
    const found = activities.find((item) => item.id === editId) ?? null;
    if (found) setEditingActivity(found);
  }, [searchParams, activities]);

  useEffect(() => {
    setPrintedAt(
      new Date().toLocaleString("id-ID", {
        dateStyle: "long",
        timeStyle: "short",
      }),
    );
  }, []);

  useEffect(() => {
    setActivityListPage(1);
  }, [deptId, reportDateFrom, reportDateTo, activityProgress, reportStaffId]);

  useEffect(() => {
    setReportStaffId("");
  }, [deptId]);

  useEffect(() => {
    setAssessDeptId(deptId);
    setAssessStaffId("");
  }, [deptId]);

  useEffect(() => {
    setActivityReportSection(
      editingActivity && isPendingReportTitle(editingActivity.title)
        ? "pending"
        : "daily",
    );
    setActivityProjectId(editingActivity?.projectId ?? "");
    const linkedProject = editingActivity?.projectId
      ? projects.find((project) => project.id === editingActivity.projectId)
      : null;
    setScoreIndicatorId(
      linkedProject
        ? (linkedProject.scoreIndicatorId ?? "")
        : (editingActivity?.scoreIndicatorId ?? ""),
    );
    const activityDeptCode = departments.find((item) => item.id === deptId)?.code;
    const nextActivityDraftKey = `${deptId}:${editingActivity?.id ?? "new"}`;
    if (activityDraftKey.current !== nextActivityDraftKey) {
      activityDraftKey.current = nextActivityDraftKey;
      setActivityTitleDraft(
        editingActivity
          ? activityDeptCode === "IT"
            ? activityReportTitle(editingActivity.title)
            : editingActivity.title
          : "",
      );
      setActivityDescriptionDraft(
        editingActivity
          ? activityDeptCode === "IT"
            ? activityRemarkText(editingActivity.description)
            : editingActivity.description
          : "",
      );
      activityScoreManual.current = Boolean(
        linkedProject || editingActivity?.scoreIndicatorId,
      );
      setActivityScoreAuto(false);
    }
    setCollaboratorStaffIds(
      linkedProject
        ? (linkedProject.collaboratorStaffIds ?? [])
        : (editingActivity?.collaboratorStaffIds ?? []),
    );
    setActivityCompany(
      linkedProject
        ? activityCompanyName(linkedProject.description)
        : activityCompanyName(editingActivity?.description ?? ""),
    );
    setCollaboratorQuery("");
    setCollaboratorPage(1);
    setScoreRuleOpen(null);
    setScoreRuleQuery("");
    setRuleView(null);
  }, [deptId, editingActivity, projects, departments]);

  const applyActivityProject = useCallback(
    (nextProjectId: string) => {
      const wasLinked = Boolean(activityProjectId);
      setActivityProjectId(nextProjectId);
      if (!nextProjectId) {
        if (!wasLinked && !editingActivity?.projectId) return;
        const fallback = editingActivity?.projectId
          ? []
          : (editingActivity?.collaboratorStaffIds ?? []);
        setCollaboratorStaffIds((prev) =>
          sameStaffIds(prev, fallback) ? prev : fallback,
        );
        setScoreIndicatorId(
          editingActivity?.projectId
            ? ""
            : (editingActivity?.scoreIndicatorId ?? ""),
        );
        activityScoreManual.current = Boolean(
          !editingActivity?.projectId && editingActivity?.scoreIndicatorId,
        );
        setActivityScoreAuto(false);
        setActivityCompany(
          editingActivity?.projectId
            ? ""
            : activityCompanyName(editingActivity?.description ?? ""),
        );
        return;
      }
      const project = projects.find((item) => item.id === nextProjectId);
      const next = project?.collaboratorStaffIds ?? [];
      setCollaboratorStaffIds((prev) =>
        sameStaffIds(prev, next) ? prev : [...next],
      );
      setScoreIndicatorId(project?.scoreIndicatorId ?? "");
      activityScoreManual.current = true;
      setActivityScoreAuto(false);
      setActivityCompany(activityCompanyName(project?.description ?? ""));
    },
    [activityProjectId, editingActivity, projects],
  );

  useEffect(() => {
    setProjectCollaboratorStaffIds(editingProject?.collaboratorStaffIds ?? []);
    setProjectCollaboratorQuery("");
    setProjectCollaboratorPage(1);
    const nextDepartmentId = editingProject?.departmentId || deptId;
    setProjectDepartmentId(nextDepartmentId);
    setProjectScoreIndicatorId(editingProject?.scoreIndicatorId ?? "");
    const projectDeptCode = departments.find(
      (item) => item.id === nextDepartmentId,
    )?.code;
    const nextProjectDraftKey = `${deptId}:${editingProject?.id ?? "new"}`;
    if (projectDraftKey.current !== nextProjectDraftKey) {
      projectDraftKey.current = nextProjectDraftKey;
      setProjectTitleDraft(editingProject?.title ?? "");
      setProjectDescriptionDraft(
        editingProject
          ? projectDeptCode === "IT"
            ? activityRemarkText(editingProject.description)
            : editingProject.description
          : "",
      );
      projectScoreManual.current = Boolean(editingProject?.scoreIndicatorId);
      setProjectScoreAuto(false);
    }
  }, [deptId, editingProject, departments]);

  const functions = useMemo(
    () =>
      initialFunctions
        .filter((f) => f.departmentId === deptId && f.active)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [initialFunctions, deptId],
  );

  const deptProjects = projects.filter((p) => p.departmentId === deptId);
  const deptActivities = activities.filter((a) => a.departmentId === deptId);
  const datedActivities = deptActivities.filter((a) => {
    const date = activityReportDate(a);
    if (reportDateFrom && date < reportDateFrom) return false;
    if (reportDateTo && date > reportDateTo) return false;
    if (
      reportStaffId &&
      a.assigneeStaffId !== reportStaffId &&
      !(a.collaboratorStaffIds ?? []).includes(reportStaffId)
    ) {
      return false;
    }
    return true;
  });
  const filteredActivities = datedActivities.filter((a) => {
    if (activityProgress === "pending") return isActivityPending(a.status);
    if (activityProgress === "done") return a.status === "done";
    return true;
  });
  const filteredProjects = deptProjects.filter((p) => {
    if (projectProgress === "pending") return isProjectPending(p.status);
    if (projectProgress === "done") return p.status === "done";
    return true;
  });
  const printActivities = filteredActivities;
  const printUsesTiming = printActivities.some((activity) => {
    const owner = staff.find((member) => member.id === activity.assigneeStaffId);
    return (
      usesJobListTiming(owner) ||
      Boolean(formatTimeRange(activity.startTime, activity.endTime))
    );
  });
  const printProjectsUseTiming = filteredProjects.some((project) => {
    const owner = staff.find((member) => member.id === project.ownerStaffId);
    return (
      usesJobListTiming(owner) ||
      Boolean(formatTimeRange(project.startTime, project.endTime))
    );
  });
  const printEmployeeName = activityReportPersonLabel({
    activities: printActivities,
    staff,
    userName: sessionUser?.name || assessorName,
    staffId: sessionUser?.staffId,
  });
  const printUsername = sessionUser?.username || "—";
  const pendingActivityCount = datedActivities.filter((a) =>
    isActivityPending(a.status),
  ).length;
  const pendingProjectCount = deptProjects.filter((p) =>
    isProjectPending(p.status),
  ).length;
  const activityListDeptCode = departments.find((d) => d.id === deptId)?.code;
  const activityListOrdered =
    activityListDeptCode === "IT"
      ? [
          ...filteredActivities.filter(
            (item) => !isPendingReportTitle(item.title),
          ),
          ...filteredActivities.filter((item) =>
            isPendingReportTitle(item.title),
          ),
        ]
      : filteredActivities;
  const activityListPageCount = Math.max(
    1,
    Math.ceil(activityListOrdered.length / ACTIVITY_LIST_PAGE_SIZE),
  );
  const activityListCurrentPage = Math.min(
    activityListPage,
    activityListPageCount,
  );
  const activityListStart =
    (activityListCurrentPage - 1) * ACTIVITY_LIST_PAGE_SIZE;
  const pagedActivityIds = new Set(
    activityListOrdered
      .slice(activityListStart, activityListStart + ACTIVITY_LIST_PAGE_SIZE)
      .map((activity) => activity.id),
  );

  function openActivityForm(activity?: KpiActivity | null) {
    setEditingActivity(activity ?? null);
    setActivityFreq(activity?.frequency || "daily");
    clearPendingUploads();
    setError(null);
    const next = withDept(new URLSearchParams(searchParams.toString()));
    next.set("tab", "kegiatan");
    next.delete("freq");
    next.set("isi", "1");
    if (activity) next.set("edit", activity.id);
    else next.delete("edit");
    const href = `/kpi/departments?${next.toString()}`;
    if (searchParams.get("isi") === "1") {
      router.replace(href, { scroll: false });
    } else {
      activityFormPushed.current = true;
      router.push(href, { scroll: false });
    }
  }

  function closeActivityForm() {
    setEditingActivity(null);
    setScoreIndicatorId("");
    setActivityTitleDraft("");
    setActivityDescriptionDraft("");
    activityScoreManual.current = false;
    setActivityScoreAuto(false);
    activityDraftKey.current = "";
    setActivityProjectId("");
    setActivityCompany("");
    setCollaboratorStaffIds([]);
    setCollaboratorQuery("");
    setCollaboratorPage(1);
    clearPendingUploads();
    const next = withDept(new URLSearchParams(searchParams.toString()));
    next.set("tab", "kegiatan");
    next.delete("freq");
    next.delete("isi");
    next.delete("edit");
    if (activityProgress !== "all") next.set("progress", activityProgress);
    else next.delete("progress");
    if (activityFormPushed.current) {
      activityFormPushed.current = false;
      router.back();
      return;
    }
    router.replace(`/kpi/departments?${next.toString()}`, { scroll: false });
  }

  function goActivityProgress(filter: ProgressFilter) {
    setActivityProgress(filter);
    const next = withDept(new URLSearchParams(searchParams.toString()));
    next.set("tab", "kegiatan");
    next.delete("freq");
    next.delete("isi");
    next.delete("edit");
    if (filter === "all") next.delete("progress");
    else next.set("progress", filter);
    router.replace(`/kpi/departments?${next.toString()}`, { scroll: false });
  }

  function goProjectProgress(filter: ProgressFilter) {
    setProjectProgress(filter);
    const next = withDept(new URLSearchParams(searchParams.toString()));
    next.set("tab", "project");
    if (filter === "all") next.delete("projectProgress");
    else next.set("projectProgress", filter);
    router.replace(`/kpi/departments?${next.toString()}`, { scroll: false });
  }
  const deptAssessments = assessments.filter((a) => a.departmentId === deptId);
  const adminStaffSet = useMemo(
    () => new Set(adminStaffIds),
    [adminStaffIds],
  );
  const deptStaff = staff.filter((s) => s.departmentId === deptId && s.active);
  /** Staf yang ikut penilaian KPI (tanpa akun admin) */
  const kpiDeptStaff = useMemo(
    () => deptStaff.filter((s) => !adminStaffSet.has(s.id)),
    [deptStaff, adminStaffSet],
  );
  const assessFunctions = useMemo(
    () =>
      initialFunctions
        .filter((f) => f.departmentId === assessDeptId && f.active)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [initialFunctions, assessDeptId],
  );
  const assessmentExtraSet = useMemo(
    () => new Set(assessmentExtraStaffIds),
    [assessmentExtraStaffIds],
  );
  const assessDepartments = useMemo(() => {
    if (assessmentUnrestricted) return departments;
    const allowed = new Set<string>();
    if (assessorHomeDepartmentId) allowed.add(assessorHomeDepartmentId);
    for (const s of staff) {
      if (assessmentExtraSet.has(s.id)) allowed.add(s.departmentId);
    }
    return departments.filter((d) => allowed.has(d.id));
  }, [
    assessmentUnrestricted,
    departments,
    assessorHomeDepartmentId,
    staff,
    assessmentExtraSet,
  ]);
  const canAssessDeptAggregate =
    assessmentUnrestricted ||
    Boolean(
      assessorHomeDepartmentId && assessDeptId === assessorHomeDepartmentId,
    );
  const assessStaff = useMemo(() => {
    return staff.filter((s) => {
      if (!s.active || adminStaffSet.has(s.id)) return false;
      if (s.departmentId !== assessDeptId) return false;
      if (assessmentUnrestricted) return true;
      if (
        assessorHomeDepartmentId &&
        s.departmentId === assessorHomeDepartmentId
      ) {
        return true;
      }
      return assessmentExtraSet.has(s.id);
    });
  }, [
    staff,
    assessDeptId,
    adminStaffSet,
    assessmentUnrestricted,
    assessorHomeDepartmentId,
    assessmentExtraSet,
  ]);
  const managerStaffSet = useMemo(
    () => new Set(managerStaffIds),
    [managerStaffIds],
  );

  useEffect(() => {
    if (
      assessDepartments.length > 0 &&
      !assessDepartments.some((d) => d.id === assessDeptId)
    ) {
      const preferred =
        assessDepartments.find((d) => d.id === assessorHomeDepartmentId)?.id ||
        assessDepartments[0].id;
      setAssessDeptId(preferred);
      setAssessStaffId("");
    }
  }, [assessDepartments, assessDeptId, assessorHomeDepartmentId]);

  useEffect(() => {
    if (!canAssessDeptAggregate && !assessStaffId) {
      // keep empty until user picks; no auto-select
    } else if (
      assessStaffId &&
      !assessStaff.some((s) => s.id === assessStaffId)
    ) {
      setAssessStaffId("");
    }
  }, [canAssessDeptAggregate, assessStaffId, assessStaff]);

  const deptDiscipline = useMemo(
    () =>
      discipline.filter(
        (d) =>
          d.staff?.departmentId === deptId && !adminStaffSet.has(d.staffId),
      ),
    [discipline, deptId, adminStaffSet],
  );
  const hasDisciplineDates = Boolean(disciplineFrom && disciplineTo);
  const disciplineRangeActive =
    hasDisciplineDates && disciplineFrom <= disciplineTo;
  const shownDiscipline = useMemo(() => {
    if (hasDisciplineDates) {
      if (!disciplineRangeActive) return [];
      return (disciplineRangeRows ?? []).filter(
        (d) => !adminStaffSet.has(d.staffId),
      );
    }
    return deptDiscipline;
  }, [
    hasDisciplineDates,
    disciplineRangeActive,
    disciplineRangeRows,
    deptDiscipline,
    adminStaffSet,
  ]);

  useEffect(() => {
    if (tab !== "kedisiplinan") return;
    if (!disciplineFrom || !disciplineTo) {
      setDisciplineRangeRows(null);
      setDisciplineRangeError(null);
      setDisciplineRangeLoading(false);
      return;
    }
    if (disciplineFrom > disciplineTo) {
      setDisciplineRangeRows(null);
      setDisciplineRangeError(
        "Tanggal awal tidak boleh setelah tanggal akhir.",
      );
      setDisciplineRangeLoading(false);
      return;
    }

    const ac = new AbortController();
    setDisciplineRangeRows([]);
    setDisciplineRangeLoading(true);
    setDisciplineRangeError(null);
    const q = new URLSearchParams({
      departmentId: deptId,
      from: disciplineFrom,
      to: disciplineTo,
    });
    fetch(`/api/kpi/attendance?${q.toString()}`, { signal: ac.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Gagal memuat skor kedisiplinan");
        }
        setDisciplineRangeRows(
          (data.summaries || []) as DisciplineRow[],
        );
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setDisciplineRangeRows([]);
        setDisciplineRangeError(
          err instanceof Error ? err.message : "Gagal memuat skor kedisiplinan",
        );
      })
      .finally(() => {
        if (!ac.signal.aborted) setDisciplineRangeLoading(false);
      });

    return () => ac.abort();
  }, [tab, deptId, disciplineFrom, disciplineTo]);
  const weightTotal = functions.reduce((s, f) => s + f.weightPercent, 0);

  const deptIndicators = useMemo(
    () =>
      scoreIndicators
        .filter((i) => i.departmentId === deptId && i.active)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [scoreIndicators, deptId],
  );
  const deptActuals = useMemo(
    () => indicatorActuals.filter((a) => a.departmentId === deptId),
    [indicatorActuals, deptId],
  );
  const hasScoreRules = deptIndicators.length > 0;
  const jabatanNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const member of staff) {
      if (member.jabatanId && member.jabatanName) {
        names.set(member.jabatanId, member.jabatanName);
      }
    }
    return names;
  }, [staff]);

  function jabatanLabel(indicator: KpiScoreIndicator) {
    if (indicator.config.jabatanName) return indicator.config.jabatanName;
    if (!indicator.jabatanId) return "Semua jabatan";
    return jabatanNames.get(indicator.jabatanId) || "Jabatan tertentu";
  }

  function openRuleView(functionId: string | null) {
    setRuleView({ functionId });
  }

  function scoreRuleLabel(id: string) {
    const indicator =
      scoreIndicators.find((item) => item.id === id) ??
      deptIndicators.find((item) => item.id === id);
    if (!indicator) return "Aturan skor";
    const fn =
      initialFunctions.find((item) => item.id === indicator.kpiFunctionId) ??
      functions.find((item) => item.id === indicator.kpiFunctionId);
    const code = indicator.config.code ? `${indicator.config.code} · ` : "";
    return `${fn?.name ?? "Fungsi"} — ${code}${indicator.name}`;
  }

  const departmentScoreRules = deptIndicators.filter((indicator) =>
    functions.some((fn) => fn.id === indicator.kpiFunctionId),
  );
  const scoreRuleChoices = uniqueDepartmentScoreRules(departmentScoreRules)
    .sort((a, b) => {
      const left = functions.find((item) => item.id === a.kpiFunctionId);
      const right = functions.find((item) => item.id === b.kpiFunctionId);
      return (
        (left?.sortOrder ?? 0) - (right?.sortOrder ?? 0) ||
        a.sortOrder - b.sortOrder ||
        a.name.localeCompare(b.name, "id")
      );
    })
    .filter((indicator) => {
      const query = scoreRuleQuery.trim().toLowerCase();
      if (!query) return true;
      const fn = functions.find((item) => item.id === indicator.kpiFunctionId);
      return `${indicator.name} ${indicator.config.code ?? ""} ${fn?.name ?? ""}`
        .toLowerCase()
        .includes(query);
    },
  );
  const projectFunctions = initialFunctions
    .filter((item) => item.departmentId === projectDepartmentId && item.active)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const projectScoreRuleChoices = uniqueDepartmentScoreRules(
    scoreIndicators.filter(
      (indicator) =>
        indicator.departmentId === projectDepartmentId &&
        indicator.active &&
        projectFunctions.some((fn) => fn.id === indicator.kpiFunctionId),
    ),
  )
    .sort((a, b) => {
      const left = projectFunctions.find((item) => item.id === a.kpiFunctionId);
      const right = projectFunctions.find((item) => item.id === b.kpiFunctionId);
      return (
        (left?.sortOrder ?? 0) - (right?.sortOrder ?? 0) ||
        a.sortOrder - b.sortOrder ||
        a.name.localeCompare(b.name, "id")
      );
    })
    .filter((indicator) => {
      const query = scoreRuleQuery.trim().toLowerCase();
      if (!query) return true;
      const fn = projectFunctions.find((item) => item.id === indicator.kpiFunctionId);
      return `${indicator.name} ${indicator.config.code ?? ""} ${fn?.name ?? ""}`
        .toLowerCase()
        .includes(query);
    });
  const activeScoreRuleChoices =
    scoreRuleOpen === "project" ? projectScoreRuleChoices : scoreRuleChoices;
  const activeScoreRuleId =
    scoreRuleOpen === "project" ? projectScoreIndicatorId : scoreIndicatorId;
  const activeScoreRuleDept =
    scoreRuleOpen === "project"
      ? departments.find((item) => item.id === projectDepartmentId)
      : departments.find((item) => item.id === deptId);
  const activityScoreRules = uniqueDepartmentScoreRules(departmentScoreRules);
  const projectScoreRules = uniqueDepartmentScoreRules(
    scoreIndicators.filter(
      (indicator) =>
        indicator.departmentId === projectDepartmentId &&
        indicator.active &&
        projectFunctions.some((fn) => fn.id === indicator.kpiFunctionId),
    ),
  );

  /** Skor: indikator → penilaian manual → absensi / kegiatan */
  const autoScores = useMemo(() => {
    const progressOf = (status: string) => {
      if (status === "done") return 1;
      if (status === "in_progress") return 0.5;
      return 0;
    };
    const isDiscipline = (name: string) =>
      /kedisiplinan|kehadiran/i.test(name);

    const staffFilter = scoreStaffId !== "all" ? scoreStaffId : null;
    const staffById = new Map(staff.map((member) => [member.id, member]));
    const methodFor = (sid: string): "" | "bobot" | "rata-rata" => {
      const jabatanId = staffById.get(sid)?.jabatanId;
      if (!jabatanId) return "";
      return jabatanScoreMethods[jabatanId] ?? "";
    };

    let activeActs = staffFilter
      ? activitiesForStaffScore(activities, {
          staffId: staffFilter,
          departmentId: deptId,
          adminStaffIds: adminStaffSet,
        })
      : deptActivities.filter((a) => a.status !== "cancelled");
    if (!staffFilter) {
      activeActs = activeActs.filter(
        (a) => !a.assigneeStaffId || !adminStaffSet.has(a.assigneeStaffId),
      );
    }
    if (scorePeriod !== "all") {
      const [ys, ms] = scorePeriod.split("-").map(Number);
      let startY = ys;
      let startM = ms - 1;
      if (startM < 1) {
        startM = 12;
        startY -= 1;
      }
      const start = `${startY}-${String(startM).padStart(2, "0")}-21`;
      const end = `${ys}-${String(ms).padStart(2, "0")}-20`;
      activeActs = activeActs.filter((a) => {
        const d = a.activityDate || a.createdAt.slice(0, 10);
        return d >= start && d <= end;
      });
    }

    let discRows = deptDiscipline;
    if (staffFilter) {
      discRows = discRows.filter((d) => d.staffId === staffFilter);
    }
    if (scorePeriod !== "all") {
      discRows = discRows.filter((d) => d.periodLabel === scorePeriod);
    }

    const latestDiscPeriod =
      scorePeriod !== "all"
        ? scorePeriod
        : (discRows[0]?.periodLabel ?? null);
    const discForAvg = latestDiscPeriod
      ? discRows.filter((d) => d.periodLabel === latestDiscPeriod)
      : discRows;
    const disciplineAvg =
      discForAvg.length === 0
        ? null
        : Math.round(
            (discForAvg.reduce((s, d) => s + d.disciplineScore, 0) /
              discForAvg.length) *
              10,
          ) / 10;

    const selectedStaff = staffFilter
      ? kpiDeptStaff.find((s) => s.id === staffFilter) ?? null
      : null;

    const latestAssessPeriod = [...deptAssessments]
      .filter((a) =>
        staffFilter ? a.staffId === staffFilter || !a.staffId : true,
      )
      .map((a) => a.periodLabel)
      .sort()
      .reverse()[0] ?? null;

    const latestTicketPeriod = ticketPeriodLabels(initialTickets)[0] ?? null;
    const latestActualPeriod =
      [...deptActuals]
        .filter((a) => (staffFilter ? a.staffId === staffFilter : true))
        .map((a) => a.periodLabel)
        .sort()
        .reverse()[0] ?? null;

    const periodForRules =
      scorePeriod !== "all"
        ? scorePeriod
        : (
            [
              latestDiscPeriod,
              latestAssessPeriod,
              latestActualPeriod,
              latestTicketPeriod,
            ].filter(Boolean) as string[]
          )
            .sort()
            .reverse()[0] ?? null;

    const staffIdsForRules = staffFilter
      ? [staffFilter]
      : kpiDeptStaff.map((s) => s.id);

    type ScoreSource =
      | "tiket"
      | "tiket_tim"
      | "indikator"
      | "manual"
      | "absensi"
      | "kegiatan";

    const ticketMetricsForStaff = (sid: string | null) => {
      if (!periodForRules) return computeTicketScoreMetrics([]);
      if (sid == null) {
        return computeTicketScoreMetrics(
          filterTicketsForScoreMetrics(initialTickets, {
            periodYm: periodForRules,
            assigneeIds: null,
          }),
        );
      }
      const { assigneeIds } = assigneeIdsForTicketScore({
        staffId: sid,
        agents: initialAgents,
        staff,
        itTeam: initialItTeam,
        managerUserStaffIds: managerStaffIds,
      });
      return computeTicketScoreMetrics(
        filterTicketsForScoreMetrics(initialTickets, {
          periodYm: periodForRules,
          assigneeIds,
        }),
      );
    };

    const ticketScopeForStaff = (sid: string) =>
      assigneeIdsForTicketScore({
        staffId: sid,
        agents: initialAgents,
        staff,
        itTeam: initialItTeam,
        managerUserStaffIds: managerStaffIds,
      }).scope;

    const resolveActualForIndicator = (
      ind: (typeof deptIndicators)[number],
      actualMap: Map<string, (typeof deptActuals)[number]>,
      disc: DisciplineRow | undefined,
      ticketMetrics: ReturnType<typeof computeTicketScoreMetrics>,
      activityPool: typeof activeActs,
    ) => {
      if (ind.metricType === "attendance") {
        const fromDb = actualMap.get(ind.id);
        if (fromDb?.actualValue != null) {
          return {
            actualValue: fromDb.actualValue,
            targetOverride: fromDb.targetOverride,
          };
        }
        const fromPart = attendanceIndicatorActual(ind, disc);
        if (fromPart != null) return { actualValue: fromPart };
        return null;
      }

      if (isTicketSourcedIndicator(ind)) {
        const fromDb = actualMap.get(ind.id);
        if (fromDb?.actualValue != null) {
          return {
            actualValue: fromDb.actualValue,
            targetOverride: fromDb.targetOverride,
          };
        }
        const auto = ticketActualValueForIndicator(ind, ticketMetrics);
        if (auto != null) return { actualValue: auto };
        return null;
      }

      if (isActivitySourcedIndicator(ind)) {
        const auto = activityActualValueForIndicator(
          ind,
          activityPool,
          deptIndicators,
          functions,
        );
        if (auto != null) return { actualValue: auto };
        const fromDb = actualMap.get(ind.id);
        if (fromDb?.actualValue != null) {
          return {
            actualValue: fromDb.actualValue,
            targetOverride: fromDb.targetOverride,
          };
        }
        return null;
      }

      if (activityPool.some((activity) => activity.collaborationScore)) {
        const fromDb = actualMap.get(ind.id);
        if (fromDb?.actualValue != null) {
          return {
            actualValue: fromDb.actualValue,
            targetOverride: fromDb.targetOverride,
          };
        }
        const auto = activityActualValueForIndicator(
          ind,
          activityPool,
          deptIndicators,
          functions,
        );
        if (auto != null) return { actualValue: auto };
      }

      const a = actualMap.get(ind.id);
      if (!a || a.actualValue == null) return null;
      return {
        actualValue: a.actualValue,
        targetOverride: a.targetOverride,
      };
    };

    /** Ambil skor dari penilaian manual untuk satu fungsi */
    const resolveManualScore = (
      fnId: string,
    ): { score: number; detail: string } | null => {
      let list = deptAssessments.filter((a) => a.kpiFunctionId === fnId);
      if (scorePeriod !== "all") {
        list = list.filter((a) => a.periodLabel === scorePeriod);
      }
      if (!list.length) return null;

      const byUpdated = (a: (typeof list)[0], b: (typeof list)[0]) =>
        b.updatedAt.localeCompare(a.updatedAt);

      if (staffFilter) {
        const forStaff = list
          .filter((a) => a.staffId === staffFilter)
          .sort(byUpdated);
        if (forStaff.length) {
          const best = forStaff[0];
          return {
            score: best.score,
            detail: `penilaian manual · ${best.periodLabel}`,
          };
        }
        const deptLevel = list.filter((a) => !a.staffId).sort(byUpdated);
        if (deptLevel.length) {
          const best = deptLevel[0];
          return {
            score: best.score,
            detail: `penilaian manual (dept) · ${best.periodLabel}`,
          };
        }
        return null;
      }

      const periods = [...new Set(list.map((a) => a.periodLabel))]
        .sort()
        .reverse();
      const period = periods[0];
      const inPeriod = list.filter((a) => a.periodLabel === period);
      const deptLevel = inPeriod.filter((a) => !a.staffId).sort(byUpdated);
      if (deptLevel.length) {
        return {
          score: deptLevel[0].score,
          detail: `penilaian manual (dept) · ${period}`,
        };
      }
      const individuals = inPeriod.filter(
        (a) => a.staffId && !adminStaffSet.has(a.staffId),
      );
      if (!individuals.length) return null;
      const score =
        Math.round(
          (individuals.reduce((s, a) => s + a.score, 0) / individuals.length) *
            10,
        ) / 10;
      return {
        score,
        detail: `rata-rata ${individuals.length} penilaian manual · ${period}`,
      };
    };

    const rows = functions.map((fn) => {
      const selectedJabatanId = staffFilter
        ? staffById.get(staffFilter)?.jabatanId
        : null;
      const ownsSheet = staffFilter
        ? jabatanOwnsScoreSheet(deptIndicators, selectedJabatanId)
        : false;
      const fnIndicators = staffFilter
        ? indicatorsForStaffFunction(
            deptIndicators,
            fn.id,
            selectedJabatanId,
            ownsSheet,
          )
        : deptIndicators.filter((i) => i.kpiFunctionId === fn.id);
      const functionHasIndicators = deptIndicators.some(
        (i) => i.kpiFunctionId === fn.id,
      );
      if (staffFilter && functionHasIndicators && fnIndicators.length === 0) {
        return {
          id: fn.id,
          name: fn.name,
          focus: fn.focus,
          weight: fn.weightPercent,
          source: "indikator" as ScoreSource,
          total: 0,
          done: 0,
          inProgress: 0,
          planned: 0,
          percent: 0,
          score: null as number | null,
          detail: "bukan indikator jabatan ini",
        };
      }

      if (hasScoreRules && fnIndicators.length > 0 && periodForRules) {
        const scores: number[] = [];
        let filledTotal = 0;
        let rollupWeight = fn.weightPercent;
        let ticketCountUsed = 0;
        let activityCountUsed = 0;
        const usesTicket = fnIndicators.some((i) => isTicketSourcedIndicator(i));
        const usesActivity = fnIndicators.some((i) =>
          isActivitySourcedIndicator(i),
        );
        const periodActs = activeActs.filter((a) =>
          activityInScorePeriod(a.activityDate, a.createdAt, periodForRules),
        );

        for (const sid of staffIdsForRules) {
          const disc = deptDiscipline.find(
            (d) => d.staffId === sid && d.periodLabel === periodForRules,
          );
          const staffActuals = deptActuals.filter(
            (a) => a.staffId === sid && a.periodLabel === periodForRules,
          );
          const actualMap = new Map(
            staffActuals.map((a) => [a.indicatorId, a]),
          );
          const ticketMetrics = ticketMetricsForStaff(sid);
          ticketCountUsed = Math.max(ticketCountUsed, ticketMetrics.ticketCount);
          const activityPool = activitiesForStaffScore(activities, {
            staffId: sid,
            departmentId: deptId,
            periodLabel: periodForRules,
            adminStaffIds: adminStaffSet,
          });
          activityCountUsed = Math.max(activityCountUsed, activityPool.length);
          const sidJabatanId = staffById.get(sid)?.jabatanId;
          const result = computeFunctionScoreFromIndicators(
            fn.id,
            indicatorsForStaffFunction(
              deptIndicators,
              fn.id,
              sidJabatanId,
              jabatanOwnsScoreSheet(deptIndicators, sidJabatanId),
            ),
            (ind) =>
              resolveActualForIndicator(
                ind,
                actualMap,
                disc,
                ticketMetrics,
                activityPool,
              ),
            { scoreMethod: methodFor(sid) },
          );
          if (result.filledCount > 0) {
            scores.push(result.score);
            filledTotal += result.filledCount;
            if (staffFilter && methodFor(sid) === "bobot") {
              rollupWeight = result.weightUsed;
            }
          }
        }

        // Agregat dept: jika tidak ada staf handler, pakai tiket + kegiatan dept
        if (
          scores.length === 0 &&
          (usesTicket || usesActivity) &&
          !staffFilter
        ) {
          const deptMetrics = ticketMetricsForStaff(null);
          ticketCountUsed = deptMetrics.ticketCount;
          activityCountUsed = Math.max(activityCountUsed, periodActs.length);
          const result = computeFunctionScoreFromIndicators(
            fn.id,
            fnIndicators,
            (ind) =>
              resolveActualForIndicator(
                ind,
                new Map(),
                undefined,
                deptMetrics,
                periodActs,
              ),
          );
          if (result.filledCount > 0) {
            scores.push(result.score);
            filledTotal += result.filledCount;
          }
        }

        if (scores.length > 0) {
          const score =
            Math.round(
              (scores.reduce((s, v) => s + v, 0) / scores.length) * 10000,
            ) / 10000;
          const ticketHint =
            usesTicket && ticketCountUsed > 0
              ? ` · tiket ${ticketCountUsed}`
              : "";
          const activityHint =
            usesActivity && activityCountUsed > 0
              ? ` · kegiatan ${activityCountUsed}`
              : "";
          return {
            id: fn.id,
            name: fn.name,
            focus: fn.focus,
            weight: fn.weightPercent,
            rollupWeight,
            source: (usesTicket && ticketCountUsed > 0
              ? staffFilter && ticketScopeForStaff(staffFilter) === "team"
                ? "tiket_tim"
                : "tiket"
              : "indikator") as ScoreSource,
            total: filledTotal,
            done: scores.length,
            inProgress: 0,
            planned: 0,
            percent: score,
            score,
            detail: staffFilter
              ? `${fnIndicators.length} indikator · ${periodForRules}${
                  staffFilter && ticketScopeForStaff(staffFilter) === "team"
                    ? " · tiket tim"
                    : ticketHint
                }${activityHint}`
              : scores.length === 1 && usesTicket && !staffFilter
                ? `otomatis tiket · ${periodForRules}${ticketHint}${activityHint}`
                : `rata-rata ${scores.length} staf · ${periodForRules}${ticketHint}${activityHint}`,
          };
        }
      }

      const manual = resolveManualScore(fn.id);
      if (manual) {
        return {
          id: fn.id,
          name: fn.name,
          focus: fn.focus,
          weight: fn.weightPercent,
          source: "manual" as ScoreSource,
          total: 1,
          done: 1,
          inProgress: 0,
          planned: 0,
          percent: manual.score,
          score: manual.score,
          detail: manual.detail,
        };
      }

      if (
        periodForRules &&
        fnIndicators.some((ind) => ind.metricType === "ratio")
      ) {
        return {
          id: fn.id,
          name: fn.name,
          focus: fn.focus,
          weight: fn.weightPercent,
          source: "indikator" as ScoreSource,
          total: fnIndicators.length,
          done: 0,
          inProgress: 0,
          planned: 0,
          percent: 0,
          score: null as number | null,
          detail: "belum ada nilai, tidak dihitung",
        };
      }

      if (isDiscipline(fn.name)) {
        const score = disciplineAvg ?? 0;
        return {
          id: fn.id,
          name: fn.name,
          focus: fn.focus,
          weight: fn.weightPercent,
          source: "absensi" as ScoreSource,
          total: discForAvg.length,
          done: discForAvg.filter((d) => d.disciplineScore >= 80).length,
          inProgress: 0,
          planned: 0,
          percent: score,
          score,
          detail:
            discForAvg.length === 0
              ? "belum ada data absensi"
              : staffFilter
                ? `skor individu${latestDiscPeriod ? ` · ${latestDiscPeriod}` : ""}`
                : `rata-rata ${discForAvg.length} staf${
                    latestDiscPeriod ? ` · ${latestDiscPeriod}` : ""
                  }`,
        };
      }

      const list = activeActs.filter((a) => a.kpiFunctionId === fn.id);
      const sum = list.reduce((s, a) => s + progressOf(a.status), 0);
      const pct =
        list.length === 0 ? 0 : Math.round((sum / list.length) * 1000) / 10;
      return {
        id: fn.id,
        name: fn.name,
        focus: fn.focus,
        weight: fn.weightPercent,
        source: "kegiatan" as ScoreSource,
        total: list.length,
        done: list.filter((a) => a.status === "done").length,
        inProgress: list.filter((a) => a.status === "in_progress").length,
        planned: list.filter((a) => a.status === "planned").length,
        percent: pct,
        score: pct,
        detail:
          list.length === 0
            ? hasScoreRules
              ? "belum ada capaian indikator / penilaian manual"
              : "belum ada kegiatan"
            : `${list.filter((a) => a.status === "done").length} selesai · ${list.filter((a) => a.status === "in_progress").length} jalan · ${list.filter((a) => a.status === "planned").length} rencana`,
      };
    });

    const scoredRows = rows.filter(
      (row) => row.detail !== "bukan indikator jabatan ini",
    );
    const majuItems: MajuWeightedScore[] = scoredRows.map((r) => {
      const fn = functions.find((f) => f.id === r.id);
      const rollupWeight =
        "rollupWeight" in r && typeof r.rollupWeight === "number"
          ? r.rollupWeight
          : r.weight;
      return {
        groupCode: fn?.groupCode ?? "U",
        weightPercent: rollupWeight,
        score: r.score,
      };
    });
    const personBobot = Boolean(
      staffFilter && methodFor(staffFilter) === "bobot",
    );
    const rollupGroups = personBobot
      ? majuGroupsWeightedByItems(majuItems, majuGroups)
      : majuGroups;
    const maju = rollupMaju(majuItems, rollupGroups);
    const rowsWithContribution = scoredRows.map((r, index) => {
      const contribution = majuContributionPoints(
        majuItems[index],
        majuItems,
        rollupGroups,
      );
      const fn = functions.find((f) => f.id === r.id);
      const formula = fn
        ? buildFunctionScoreFormula({
            fn,
            indicators: deptIndicators,
            source: r.source,
            groups: majuGroups,
          })
        : { summary: "", lines: [] as string[] };
      return {
        ...r,
        groupCode: fn?.groupCode ?? "U",
        sortOrder: fn?.sortOrder ?? 0,
        contribution,
        formulaSummary: formula.summary,
        formulaLines: formula.lines,
      };
    });

    const overall = maju.overall ?? 0;

    return {
      rows: rowsWithContribution,
      groups: maju.groups,
      weightedScore: maju.overall,
      overallPercent: overall,
      weightUsed: maju.weightUsed,
      total: activeActs.length,
      done: activeActs.filter((a) => a.status === "done").length,
      disciplineAvg,
      selectedStaff,
      scopeLabel: selectedStaff
        ? selectedStaff.name
        : "Seluruh departemen",
      hasScoreRules,
      periodForRules,
    };
  }, [
    activities,
    deptActivities,
    deptId,
    functions,
    deptDiscipline,
    deptAssessments,
    kpiDeptStaff,
    scoreStaffId,
    scorePeriod,
    adminStaffSet,
    deptIndicators,
    deptActuals,
    hasScoreRules,
    initialTickets,
    initialAgents,
    staff,
    jabatanScoreMethods,
  ]);

  const scoreActivityInfo = useMemo(() => {
    const inPeriod = (activity: KpiActivity) =>
      scorePeriod === "all" ||
      activityInScorePeriod(
        activity.activityDate,
        activity.createdAt,
        scorePeriod,
      );
    const visible = (activity: KpiActivity) =>
      activity.status !== "cancelled" && inPeriod(activity);
    const deptStaffIds = new Set(kpiDeptStaff.map((member) => member.id));

    if (scoreStaffId !== "all") {
      return {
        own: activities.filter(
          (activity) =>
            visible(activity) && activity.assigneeStaffId === scoreStaffId,
        ),
        collab: activities.filter(
          (activity) =>
            visible(activity) &&
            (activity.collaboratorStaffIds ?? []).includes(scoreStaffId),
        ),
      };
    }

    return {
      own: deptActivities.filter(visible),
      collab: activities.filter(
        (activity) =>
          visible(activity) &&
          activity.departmentId !== deptId &&
          (activity.collaboratorStaffIds ?? []).some((id) =>
            deptStaffIds.has(id),
          ),
      ),
    };
  }, [
    activities,
    deptActivities,
    deptId,
    kpiDeptStaff,
    scorePeriod,
    scoreStaffId,
  ]);

  const workKpiJobs = useMemo(() => {
    const inPeriod = (date: string | null | undefined, createdAt: string) => {
      if (scorePeriod === "all") return true;
      const range = disciplinePeriodRange(scorePeriod);
      const day = (date || createdAt).slice(0, 10);
      return day >= range.start && day <= range.end;
    };
    const staffIds =
      scoreStaffId === "all"
        ? new Set(kpiDeptStaff.map((member) => member.id))
        : new Set([scoreStaffId]);
    const owns = (ownerId: string | null, collaborators: string[]) =>
      Boolean(ownerId && staffIds.has(ownerId)) ||
      collaborators.some((id) => staffIds.has(id));

    const activityJobs: WorkKpiJob[] = activities
      .filter((activity) => {
        if (activity.status === "cancelled") return false;
        if (!owns(activity.assigneeStaffId, activity.collaboratorStaffIds ?? [])) {
          return false;
        }
        if (scoreStaffId === "all" && activity.departmentId !== deptId) {
          const collabHere = (activity.collaboratorStaffIds ?? []).some((id) =>
            staffIds.has(id),
          );
          if (!collabHere) return false;
        }
        return inPeriod(activity.activityDate, activity.createdAt);
      })
      .map((activity) => ({
        id: activity.id,
        title: activity.title,
        kind: "activity" as const,
        status: activity.status,
        ...(activity.projectId
          ? (() => {
              const linked = projects.find((project) => project.id === activity.projectId);
              return {
                workCategory: PROJECT_WORK_CATEGORY,
                difficultyLevel: linked?.difficultyLevel || PROJECT_DIFFICULTY_LEVEL,
                projectId: activity.projectId,
                dueDate: linked?.endDate || activity.dueDate || null,
                completedDate:
                  linked?.completedDate || activity.completedDate || null,
                delayCause: linked?.delayCause || activity.delayCause,
                qualityScore:
                  linked?.qualityScore ?? activity.qualityScore,
              };
            })()
          : {
              workCategory: activity.workCategory,
              difficultyLevel: activity.difficultyLevel,
              dueDate: activity.dueDate || null,
              completedDate: activity.completedDate || null,
              delayCause: activity.delayCause,
              qualityScore: activity.qualityScore,
            }),
      }));

    const linkedProjectIds = new Set(
      activities
        .filter((activity) => activity.projectId && activity.status !== "cancelled")
        .map((activity) => activity.projectId as string),
    );

    const projectJobs: WorkKpiJob[] = projects
      .filter((project) => {
        if (project.status === "cancelled") return false;
        if (linkedProjectIds.has(project.id)) return false;
        if (!owns(project.ownerStaffId, project.collaboratorStaffIds ?? [])) {
          return false;
        }
        if (scoreStaffId === "all" && project.departmentId !== deptId) {
          const collabHere = (project.collaboratorStaffIds ?? []).some((id) =>
            staffIds.has(id),
          );
          if (!collabHere) return false;
        }
        return inPeriod(project.startDate || project.endDate, project.createdAt);
      })
      .map((project) => ({
        id: project.id,
        title: project.title,
        kind: "project" as const,
        status: project.status,
        workCategory: project.workCategory,
        difficultyLevel: project.difficultyLevel,
        dueDate: project.endDate,
        completedDate: project.completedDate || null,
        delayCause: project.delayCause,
        qualityScore: project.qualityScore,
        progressPercent: project.progressPercent,
      }));

    const meetingItems = new Map<
      string,
      (typeof meetings)[number]["items"][number]
    >();
    for (const meeting of meetings) {
      for (const item of [...meeting.items, ...meeting.linkedItems]) {
        meetingItems.set(item.id, item);
      }
    }
    const scoredProjectIds = new Set([
      ...activityJobs
        .map((job) => activities.find((activity) => activity.id === job.id)?.projectId)
        .filter((id): id is string => Boolean(id)),
      ...projectJobs.map((job) => job.id),
    ]);
    const meetingJobs: WorkKpiJob[] = [...meetingItems.values()]
      .filter((item) => {
        const owners = item.ownerStaffIds ?? [];
        if (!owners.some((id) => staffIds.has(id))) return false;
        if (item.projectId && scoredProjectIds.has(item.projectId)) return false;
        if (scoreStaffId === "all") {
          const itemDepts = item.departmentIds ?? [];
          const inDept =
            itemDepts.length === 0 ||
            itemDepts.includes("*") ||
            itemDepts.includes(deptId);
          if (!inDept) return false;
        }
        return inPeriod(item.dueDate || item.startDate, item.createdAt);
      })
      .map((item) => {
        const linked = Boolean(item.projectId);
        return {
          id: item.id,
          title: item.topic,
          kind: "meeting" as const,
          status: meetingItemWorkStatus(item.status),
          workCategory: linked ? PROJECT_WORK_CATEGORY : "",
          difficultyLevel: linked ? PROJECT_DIFFICULTY_LEVEL : "",
          projectId: item.projectId || null,
          dueDate: item.dueDate || null,
          completedDate: meetingItemCompletedDate(item) || null,
          delayCause: "",
          qualityScore: null,
        };
      });

    return [...activityJobs, ...projectJobs, ...meetingJobs];
  }, [
    activities,
    projects,
    meetings,
    deptId,
    kpiDeptStaff,
    scorePeriod,
    scoreStaffId,
  ]);

  const scorePeriods = useMemo(() => {
    const set = new Set<string>();
    for (const d of deptDiscipline) set.add(d.periodLabel);
    for (const a of deptActuals) set.add(a.periodLabel);
    for (const a of deptAssessments) set.add(a.periodLabel);
    for (const a of deptActivities) {
      const d = a.activityDate || a.createdAt.slice(0, 10);
      if (d.length >= 7) set.add(d.slice(0, 7));
    }
    for (const p of ticketPeriodLabels(initialTickets)) set.add(p);
    return [...set].sort().reverse();
  }, [
    deptDiscipline,
    deptActivities,
    deptActuals,
    deptAssessments,
    initialTickets,
  ]);

  const canInputActuals =
    hasScoreRules &&
    scoreStaffId !== "all" &&
    scorePeriod !== "all";

  useEffect(() => {
    if (!canInputActuals) {
      setActualDrafts((prev) =>
        Object.keys(prev).length === 0 ? prev : {},
      );
      setTargetDrafts((prev) =>
        Object.keys(prev).length === 0 ? prev : {},
      );
      return;
    }
    const drafts: Record<string, string> = {};
    const targets: Record<string, string> = {};
    const { assigneeIds } = assigneeIdsForTicketScore({
      staffId: scoreStaffId,
      agents: initialAgents,
      staff,
      itTeam: initialItTeam,
      managerUserStaffIds: managerStaffIds,
    });
    const ticketMetrics = computeTicketScoreMetrics(
      filterTicketsForScoreMetrics(initialTickets, {
        periodYm: scorePeriod,
        assigneeIds,
      }),
    );
    const staffPeriodActs = activitiesForStaffScore(activities, {
      staffId: scoreStaffId,
      departmentId: deptId,
      periodLabel: scorePeriod,
      adminStaffIds: adminStaffSet,
    });
    for (const ind of deptIndicators) {
      const existing = deptActuals.find(
        (a) =>
          a.indicatorId === ind.id &&
          a.staffId === scoreStaffId &&
          a.periodLabel === scorePeriod,
      );
      if (ind.metricType === "attendance") {
        const disc = deptDiscipline.find(
          (d) =>
            d.staffId === scoreStaffId && d.periodLabel === scorePeriod,
        );
        const fromPart = attendanceIndicatorActual(ind, disc);
        drafts[ind.id] =
          existing?.actualValue != null
            ? String(existing.actualValue)
            : fromPart != null
              ? String(fromPart)
              : "";
      } else if (isTicketSourcedIndicator(ind)) {
        const auto = ticketActualValueForIndicator(ind, ticketMetrics);
        drafts[ind.id] =
          existing?.actualValue != null
            ? String(existing.actualValue)
            : auto != null
              ? String(auto)
              : "";
      } else if (
        isActivitySourcedIndicator(ind) ||
        staffPeriodActs.some((activity) => activity.collaborationScore)
      ) {
        const auto = activityActualValueForIndicator(
          ind,
          staffPeriodActs,
          deptIndicators,
          functions,
        );
        drafts[ind.id] = isActivitySourcedIndicator(ind)
          ? auto != null
            ? String(auto)
            : existing?.actualValue != null
              ? String(existing.actualValue)
              : ""
          : existing?.actualValue != null
            ? String(existing.actualValue)
            : auto != null
              ? String(auto)
              : "";
      } else {
        drafts[ind.id] =
          existing?.actualValue != null ? String(existing.actualValue) : "";
      }
      const targetValue =
        existing?.targetOverride != null
          ? existing.targetOverride
          : ind.config.defaultTarget;
      targets[ind.id] = targetValue != null ? String(targetValue) : "";
    }
    setTargetDrafts((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(targets);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every((k) => prev[k] === targets[k])
      ) {
        return prev;
      }
      return targets;
    });
    setActualDrafts((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(drafts);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every((k) => prev[k] === drafts[k])
      ) {
        return prev;
      }
      return drafts;
    });
  }, [
    canInputActuals,
    deptIndicators,
    deptActuals,
    deptDiscipline,
    scoreStaffId,
    scorePeriod,
    initialTickets,
    initialAgents,
    initialItTeam,
    staff,
    managerStaffIds,
    activities,
    deptActivities,
    deptId,
    adminStaffSet,
    functions,
  ]);

  async function saveIndicatorActuals() {
    if (!canInputActuals) return;
    setSaving(true);
    setError(null);
    try {
      const items = deptIndicators
        .filter(
          (i) =>
            i.metricType !== "attendance" &&
            !isTicketSourcedIndicator(i) &&
            !isActivitySourcedIndicator(i) &&
            !isMeetingScheduleIndicator(i) &&
            !isWorkReportIndicator(i),
        )
        .map((ind) => {
          const raw = actualDrafts[ind.id]?.trim();
          const rawTarget = targetDrafts[ind.id]?.trim();
          return {
            indicatorId: ind.id,
            actualValue: raw === "" || raw == null ? null : Number(raw),
            targetOverride:
              ind.metricType === "ratio"
                ? rawTarget === "" || rawTarget == null
                  ? null
                  : Number(rawTarget)
                : undefined,
          };
        })
        .filter(
          (it) => it.actualValue == null || Number.isFinite(it.actualValue),
        );

      const res = await fetch("/api/kpi/indicator-actuals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departmentId: deptId,
          staffId: scoreStaffId,
          periodLabel: scorePeriod,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal simpan capaian indikator");
        return;
      }
      setIndicatorActuals((prev) => {
        const others = prev.filter(
          (a) =>
            !(
              a.departmentId === deptId &&
              a.staffId === scoreStaffId &&
              a.periodLabel === scorePeriod
            ),
        );
        return [...(data.actuals as KpiIndicatorActual[]), ...others];
      });
      router.refresh();
    } catch {
      setError("Gagal simpan capaian indikator");
    } finally {
      setSaving(false);
    }
  }

  const assessmentPeriodOptions = useMemo(
    () => buildDisciplinePeriodOptions(scorePeriods),
    [scorePeriods],
  );

  const currentDisciplinePeriod = useMemo(
    () =>
      disciplinePeriodFromDate(new Date().toISOString().slice(0, 10)),
    [],
  );

  const defaultAssessPeriod =
    scorePeriod !== "all"
      ? scorePeriod
      : assessmentPeriodOptions.includes(currentDisciplinePeriod)
        ? currentDisciplinePeriod
        : (assessmentPeriodOptions[0] ?? "");

  const latestPeriod = deptAssessments[0]?.periodLabel ?? null;
  let weightedScore: number | null = null;
  if (latestPeriod && weightTotal > 0) {
    const periodAssessments = deptAssessments.filter(
      (a) => a.periodLabel === latestPeriod && !a.staffId,
    );
    const majuItems: MajuWeightedScore[] = [];
    for (const a of periodAssessments) {
      const fn = functions.find((f) => f.id === a.kpiFunctionId);
      if (!fn || fn.weightPercent <= 0) continue;
      majuItems.push({
        groupCode: fn.groupCode,
        weightPercent: fn.weightPercent,
        score: a.score,
      });
    }
    weightedScore = rollupMaju(majuItems, majuGroups).overall;
  }

  const fnName = (id: string | null) =>
    initialFunctions.find((f) => f.id === id)?.name ?? "—";
  const staffName = (id: string | null) =>
    staff.find((s) => s.id === id)?.name ?? "—";
  const collaboratorLabel = (ids: string[] | undefined) => {
    const names = (ids ?? [])
      .map((id) => staffName(id))
      .filter((name) => name !== "—");
    return names.length ? names.join(", ") : "";
  };
  const otherDeptStaff = staff.filter(
    (member) =>
      member.active &&
      member.departmentId !== deptId &&
      !adminStaffSet.has(member.id),
  );
  const visibleOtherDeptStaff = otherDeptStaff
    .filter((member) => {
      const query = collaboratorQuery.trim().toLowerCase();
      if (!query) return true;
      const dept = allDepartments.find((item) => item.id === member.departmentId);
      const hay = `${member.name} ${member.employeeCode} ${dept?.code ?? ""} ${dept?.name ?? ""}`.toLowerCase();
      return hay.includes(query);
    })
    .sort((left, right) => {
      if (!activityProjectId) return 0;
      const leftSelected = collaboratorStaffIds.includes(left.id) ? 0 : 1;
      const rightSelected = collaboratorStaffIds.includes(right.id) ? 0 : 1;
      return leftSelected - rightSelected;
    });
  const collaboratorTotalPages = Math.max(
    1,
    Math.ceil(visibleOtherDeptStaff.length / COLLABORATOR_PAGE_SIZE),
  );
  const collaboratorCurrentPage = Math.min(
    collaboratorPage,
    collaboratorTotalPages,
  );

  function toggleCollaborator(staffId: string, checked: boolean) {
    setCollaboratorStaffIds((prev) =>
      checked
        ? prev.includes(staffId)
          ? prev
          : [...prev, staffId]
        : prev.filter((id) => id !== staffId),
    );
  }

  const visibleProjectOtherDeptStaff = otherDeptStaff.filter((member) => {
    const query = projectCollaboratorQuery.trim().toLowerCase();
    if (!query) return true;
    const dept = allDepartments.find((item) => item.id === member.departmentId);
    const hay = `${member.name} ${member.employeeCode} ${dept?.code ?? ""} ${dept?.name ?? ""}`.toLowerCase();
    return hay.includes(query);
  });
  const projectCollaboratorTotalPages = Math.max(
    1,
    Math.ceil(visibleProjectOtherDeptStaff.length / COLLABORATOR_PAGE_SIZE),
  );
  const projectCollaboratorCurrentPage = Math.min(
    projectCollaboratorPage,
    projectCollaboratorTotalPages,
  );

  function toggleProjectCollaborator(staffId: string, checked: boolean) {
    setProjectCollaboratorStaffIds((prev) =>
      checked
        ? prev.includes(staffId)
          ? prev
          : [...prev, staffId]
        : prev.filter((id) => id !== staffId),
    );
  }

  const activityOwnerStaffId =
    editingActivity?.assigneeStaffId || sessionUser?.staffId || null;
  const activityOwnerStaff = activityOwnerStaffId
    ? staff.find((member) => member.id === activityOwnerStaffId) ?? null
    : null;
  const activityOwnerName =
    activityOwnerStaff?.name || sessionUser?.name || "—";
  const activityOwnerUsername =
    !editingActivity || editingActivity.assigneeStaffId === sessionUser?.staffId
      ? sessionUser?.username
      : undefined;
  const projectOwnerStaffId =
    editingProject?.ownerStaffId || sessionUser?.staffId || null;
  const projectOwnerStaff = projectOwnerStaffId
    ? staff.find((member) => member.id === projectOwnerStaffId) ?? null
    : null;
  const projectOwnerName =
    projectOwnerStaff?.name || sessionUser?.name || "—";
  const projectOwnerUsername =
    !editingProject || editingProject.ownerStaffId === sessionUser?.staffId
      ? sessionUser?.username
      : undefined;
  const employeePickOptions = (() => {
    const options = [...kpiDeptStaff];
    const extraIds = [
      sessionUser?.staffId,
      editingActivity?.assigneeStaffId,
      editingProject?.ownerStaffId,
      activityOwnerPick,
      projectOwnerPick,
    ];
    for (const id of extraIds) {
      if (!id || options.some((member) => member.id === id)) continue;
      const member = staff.find((item) => item.id === id);
      if (!member) continue;
      if (
        member.departmentId !== deptId &&
        id !== editingActivity?.assigneeStaffId &&
        id !== editingProject?.ownerStaffId
      ) {
        continue;
      }
      options.push(member);
    }
    return options;
  })();
  const projectEmployeeOptions = (() => {
    const options = staff.filter(
      (member) =>
        member.departmentId === projectDepartmentId &&
        member.active &&
        !adminStaffSet.has(member.id),
    );
    const extraIds = [sessionUser?.staffId, editingProject?.ownerStaffId, projectOwnerPick];
    for (const id of extraIds) {
      if (!id || options.some((member) => member.id === id)) continue;
      const member = staff.find((item) => item.id === id);
      if (!member) continue;
      if (
        member.departmentId !== projectDepartmentId &&
        id !== editingProject?.ownerStaffId
      ) {
        continue;
      }
      options.push(member);
    }
    return options;
  })();
  const deptJobListStaff =
    staff.find(
      (member) => member.departmentId === deptId && usesJobListTiming(member),
    ) ?? null;
  const defaultEmployeePick =
    sessionUser?.staffId &&
    employeePickOptions.some((member) => member.id === sessionUser.staffId)
      ? sessionUser.staffId
      : canPickEmployeeName &&
          deptJobListStaff &&
          employeePickOptions.some((member) => member.id === deptJobListStaff.id)
        ? deptJobListStaff.id
        : "";
  const defaultProjectEmployeePick =
    sessionUser?.staffId &&
    projectEmployeeOptions.some((member) => member.id === sessionUser.staffId)
      ? sessionUser.staffId
      : canPickEmployeeName
        ? projectEmployeeOptions[0]?.id || ""
        : "";
  const activityOwnerJabatanId =
    staff.find((member) => member.id === (activityOwnerPick || defaultEmployeePick))
      ?.jabatanId ?? null;
  const projectOwnerJabatanId =
    staff.find(
      (member) => member.id === (projectOwnerPick || defaultProjectEmployeePick),
    )?.jabatanId ?? null;

  useEffect(() => {
    if (activityProjectId || activityScoreManual.current) return;
    const match = suggestScoreRuleFromText(
      `${activityTitleDraft} ${activityDescriptionDraft}`,
      activityScoreRules,
      activityOwnerJabatanId,
    );
    setScoreIndicatorId(match?.id ?? "");
    setActivityScoreAuto(Boolean(match));
  }, [
    activityProjectId,
    activityTitleDraft,
    activityDescriptionDraft,
    activityScoreRules,
    activityOwnerJabatanId,
  ]);

  useEffect(() => {
    if (projectScoreManual.current) return;
    const match = suggestScoreRuleFromText(
      `${projectTitleDraft} ${projectDescriptionDraft}`,
      projectScoreRules,
      projectOwnerJabatanId,
    );
    setProjectScoreIndicatorId(match?.id ?? "");
    setProjectScoreAuto(Boolean(match));
  }, [
    projectTitleDraft,
    projectDescriptionDraft,
    projectScoreRules,
    projectOwnerJabatanId,
  ]);

  useEffect(() => {
    setActivityOwnerPick(
      editingActivity?.assigneeStaffId || defaultEmployeePick,
    );
  }, [deptId, editingActivity, defaultEmployeePick]);

  useEffect(() => {
    setProjectOwnerPick(
      editingProject?.ownerStaffId || defaultProjectEmployeePick,
    );
  }, [deptId, editingProject, defaultProjectEmployeePick]);

  const activityTimingStaffId = canPickEmployeeName
    ? activityOwnerPick || defaultEmployeePick
    : editingActivity?.assigneeStaffId || sessionUser?.staffId || "";
  const projectTimingStaffId = canPickEmployeeName
    ? projectOwnerPick || defaultEmployeePick
    : editingProject?.ownerStaffId || sessionUser?.staffId || "";
  const activityTimingStaff =
    staff.find((member) => member.id === activityTimingStaffId) ?? null;
  const projectTimingStaff =
    staff.find((member) => member.id === projectTimingStaffId) ?? null;
  const showActivityTiming = usesJobListTiming(
    activityTimingStaff,
    canPickEmployeeName ? null : sessionUser,
  );
  const showProjectTiming = usesJobListTiming(
    projectTimingStaff,
    canPickEmployeeName ? null : sessionUser,
  );
  const sessionUsesJobList = usesJobListTiming(
    staff.find((member) => member.id === sessionUser?.staffId) ?? null,
    sessionUser,
  );
  const showProjectJobListTools =
    sessionUsesJobList || (!staffLimited && Boolean(deptJobListStaff));
  const jobListStaffId =
    (showProjectTiming ? projectTimingStaffId : "") ||
    (sessionUsesJobList ? sessionUser?.staffId || "" : "") ||
    deptJobListStaff?.id ||
    "";

  /** Project terkunci jika sudah ada kegiatan berjalan/selesai */
  function isProjectLocked(projectId: string) {
    return activities.some(
      (a) =>
        a.projectId === projectId &&
        (a.status === "in_progress" || a.status === "done"),
    );
  }

  async function removeItem(
    kind: "projects" | "activities" | "assessments",
    id: string,
  ) {
    if (kind === "projects" && isProjectLocked(id)) {
      setError(
        "Project tidak bisa dihapus: sudah ada kegiatan yang berjalan/selesai",
      );
      return;
    }
    if (!confirm("Hapus data ini?")) return;
    setError(null);
    const res = await fetch(`/api/kpi/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleteId: id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Gagal menghapus");
      return;
    }
    if (kind === "projects") {
      setProjects((prev) => prev.filter((p) => p.id !== id));
      setEditingProject((prev) => (prev?.id === id ? null : prev));
      setViewingProject((prev) => (prev?.id === id ? null : prev));
    }
    if (kind === "activities") {
      setActivities((prev) => prev.filter((a) => a.id !== id));
      setEditingActivity((prev) => (prev?.id === id ? null : prev));
    }
    if (kind === "assessments")
      setAssessments((prev) => prev.filter((a) => a.id !== id));
    router.refresh();
  }

  const deleteDayActivities = deptActivities.filter((activity) => {
    if (activityReportDate(activity) !== deleteDay) return false;
    if (staffLimited && activity.assigneeStaffId !== sessionUser?.staffId) {
      return false;
    }
    return true;
  });

  async function removeActivitiesByDay() {
    if (!deleteDay) {
      setError("Pilih tanggal kegiatan yang akan dihapus");
      return;
    }
    if (deleteDayActivities.length === 0) {
      setError("Tidak ada kegiatan pada tanggal itu");
      return;
    }
    const label = new Date(`${deleteDay}T00:00:00`).toLocaleDateString("id-ID");
    if (
      !confirm(
        `Hapus ${deleteDayActivities.length} kegiatan tanggal ${label}? Tindakan ini tidak bisa dibatalkan.`,
      )
    ) {
      return;
    }
    setError(null);
    const res = await fetch("/api/kpi/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleteDate: deleteDay, departmentId: deptId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Gagal menghapus kegiatan");
      return;
    }
    const ids = new Set(
      Array.isArray(data.ids) ? data.ids.map((id: unknown) => String(id)) : [],
    );
    setActivities((prev) => prev.filter((activity) => !ids.has(activity.id)));
    setEditingActivity((prev) => (prev && ids.has(prev.id) ? null : prev));
    router.refresh();
  }

  async function saveProject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editingProject && isProjectLocked(editingProject.id)) {
      setError(
        "Project tidak bisa diedit: sudah ada kegiatan yang berjalan/selesai",
      );
      return;
    }
    setSaving(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/kpi/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingProject?.id,
        title: fd.get("title"),
        departmentId: String(fd.get("departmentId") || projectDepartmentId || deptId),
        scoreIndicatorId: projectScoreIndicatorId || null,
        description:
          departments.find(
            (item) =>
              item.id ===
              String(fd.get("departmentId") || projectDepartmentId || deptId),
          )?.code === "IT"
            ? composeActivityDescription(
                String(fd.get("company") || ""),
                String(fd.get("description") || ""),
              )
            : fd.get("description"),
        ownerStaffId: canPickEmployeeName
          ? projectOwnerPick || defaultProjectEmployeePick || null
          : editingProject?.ownerStaffId || sessionUser?.staffId || null,
        collaboratorStaffIds: projectCollaboratorStaffIds,
        startDate: fd.get("startDate") || null,
        endDate: fd.get("endDate") || null,
        ...(showProjectTiming
          ? {
              startTime: String(fd.get("startTime") || ""),
              endTime: String(fd.get("endTime") || ""),
              priority: String(fd.get("priority") || ""),
              unit: String(fd.get("unit") || ""),
            }
          : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Gagal simpan project");
      return;
    }
    if (editingProject) {
      setProjects((prev) =>
        prev.map((p) => (p.id === data.project.id ? data.project : p)),
      );
      setEditingProject(null);
    } else {
      setProjects((prev) => [data.project, ...prev]);
    }
    setProjectCollaboratorStaffIds([]);
    setProjectCollaboratorQuery("");
    setProjectCollaboratorPage(1);
    setProjectScoreIndicatorId("");
    setProjectTitleDraft("");
    setProjectDescriptionDraft("");
    projectScoreManual.current = false;
    setProjectScoreAuto(false);
    const savedDeptId = String(data.project?.departmentId || "");
    if (savedDeptId && savedDeptId !== deptId) {
      setDeptId(savedDeptId);
      const next = new URLSearchParams(searchParams.toString());
      next.set("dept", savedDeptId);
      router.replace(`/kpi/departments?${next.toString()}`, { scroll: false });
    }
    (e.target as HTMLFormElement).reset();
    router.refresh();
  }

  async function uploadActivityPhotos(activityId: string, files: File[]) {
    if (!files.length) return null;
    const fd = new FormData();
    fd.append("activityId", activityId);
    for (const f of files) fd.append("photos", f);
    const res = await fetch("/api/kpi/activities/photos", {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Gagal unggah foto");
      return null;
    }
    return data.activity as KpiActivity;
  }

  async function uploadActivityDocuments(activityId: string, files: File[]) {
    if (!files.length) return null;
    const fd = new FormData();
    fd.append("activityId", activityId);
    for (const f of files) fd.append("documents", f);
    const res = await fetch("/api/kpi/activities/documents", {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Gagal unggah dokumen");
      return null;
    }
    return data.activity as KpiActivity;
  }

  function clearPendingPhotos() {
    setPendingPreview((prev) => {
      for (const url of prev) URL.revokeObjectURL(url);
      return [];
    });
    setPendingPhotos([]);
  }

  function clearPendingDocs() {
    setPendingDocs([]);
  }

  function clearPendingUploads() {
    clearPendingPhotos();
    clearPendingDocs();
  }

  function onPickPhotos(files: FileList | null) {
    if (!files?.length) return;
    const picked = Array.from(files);
    setPendingPhotos((prev) => {
      const next = [...prev, ...picked].slice(0, 8);
      setPendingPreview((old) => {
        for (const url of old) URL.revokeObjectURL(url);
        return next.map((f) => URL.createObjectURL(f));
      });
      return next;
    });
  }

  function onPickDocs(files: FileList | null) {
    if (!files?.length) return;
    const picked = Array.from(files);
    setPendingDocs((prev) => [...prev, ...picked].slice(0, 8));
  }

  async function removeSavedPhoto(activityId: string, url: string) {
    if (!confirm("Hapus foto ini?")) return;
    const fd = new FormData();
    fd.append("activityId", activityId);
    fd.append("removeUrl", url);
    const res = await fetch("/api/kpi/activities/photos", {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Gagal hapus foto");
      return;
    }
    setActivities((prev) =>
      prev.map((a) => (a.id === data.activity.id ? data.activity : a)),
    );
    setEditingActivity((prev) =>
      prev?.id === data.activity.id ? data.activity : prev,
    );
    router.refresh();
  }

  async function removeSavedDocument(activityId: string, url: string) {
    if (!confirm("Hapus dokumen ini?")) return;
    const fd = new FormData();
    fd.append("activityId", activityId);
    fd.append("removeUrl", url);
    const res = await fetch("/api/kpi/activities/documents", {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Gagal hapus dokumen");
      return;
    }
    setActivities((prev) =>
      prev.map((a) => (a.id === data.activity.id ? data.activity : a)),
    );
    setEditingActivity((prev) =>
      prev?.id === data.activity.id ? data.activity : prev,
    );
    router.refresh();
  }

  async function importProjectFile(file: File) {
    setSaving(true);
    setError(null);
    setProjectImportNote(null);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("departmentId", deptId);
      const res = await fetch("/api/kpi/projects/import", {
        method: "POST",
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal unggah Excel");
        return;
      }
      const created = (data.projects ?? []) as KpiProject[];
      if (created.length) {
        setProjects((prev) => [...created, ...prev]);
      }
      const skipped = Number(data.skipped || 0);
      setProjectImportNote(
        [
          `${created.length} rencana kerja masuk.`,
          skipped ? `${skipped} baris dilewati karena sudah ada.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  async function importActivityFile(file: File) {
    setSaving(true);
    setError(null);
    setImportNote(null);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("departmentId", deptId);
      body.set("frequency", activityFreq);
      const res = await fetch("/api/kpi/activities/import", {
        method: "POST",
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal unggah Excel");
        return;
      }
      const created = (data.activities ?? []) as KpiActivity[];
      if (created.length) {
        setActivities((prev) => [...created, ...prev]);
      }
      const warnings = Array.isArray(data.warnings)
        ? data.warnings.filter((item: unknown) => typeof item === "string")
        : [];
      const skipped = Number(data.skipped || 0);
      setImportNote(
        [
          `${created.length} kegiatan masuk.`,
          skipped ? `${skipped} baris dilewati karena sudah ada.` : "",
          ...warnings,
        ]
          .filter(Boolean)
          .join(" "),
      );
      closeActivityForm();
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  async function saveActivity(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const rawTitle = String(fd.get("title") || "").trim();
    const splitItReport = currentDept?.code === "IT";
    const title = splitItReport
      ? activityReportSection === "pending"
        ? `Pending ${activityReportTitle(rawTitle)}`
        : activityReportTitle(rawTitle)
      : rawTitle;
    const res = await fetch("/api/kpi/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingActivity?.id,
        title,
        departmentId: deptId,
        projectId:
          String(fd.get("workCategory") || "") === PROJECT_WORK_CATEGORY
            ? fd.get("projectId") || null
            : null,
        kpiFunctionId: fd.get("kpiFunctionId") || null,
        scoreIndicatorId: scoreIndicatorId || null,
        description: splitItReport
          ? composeActivityDescription(
              activityCompany,
              fd.has("remark")
                ? String(fd.get("remark") || "")
                : activityRemarkText(editingActivity?.description ?? ""),
            )
          : fd.get("description"),
        status: fd.get("status"),
        frequency: activityFreq,
        assigneeStaffId: canPickEmployeeName
          ? activityOwnerPick || defaultEmployeePick || null
          : editingActivity?.assigneeStaffId || sessionUser?.staffId || null,
        collaboratorStaffIds,
        activityDate: fd.get("activityDate") || null,
        ...(showActivityTiming
          ? {
              startTime: String(fd.get("startTime") || ""),
              endTime: String(fd.get("endTime") || ""),
              priority: String(fd.get("priority") || ""),
              unit: String(fd.get("unit") || ""),
            }
          : {}),
        workCategory: String(fd.get("workCategory") || ""),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSaving(false);
      setError(data.error || "Gagal simpan kegiatan");
      return;
    }

    let activity = data.activity as KpiActivity;
    if (pendingPhotos.length) {
      const withPhotos = await uploadActivityPhotos(activity.id, pendingPhotos);
      if (withPhotos) activity = withPhotos;
    }
    if (pendingDocs.length) {
      const withDocs = await uploadActivityDocuments(activity.id, pendingDocs);
      if (withDocs) activity = withDocs;
    }

    if (editingActivity) {
      setActivities((prev) =>
        prev.map((a) => (a.id === activity.id ? activity : a)),
      );
      setEditingActivity(null);
    } else {
      setActivities((prev) => [activity, ...prev]);
    }
    (e.target as HTMLFormElement).reset();
    closeActivityForm();
    clearPendingUploads();
    setScoreIndicatorId("");
    setActivityTitleDraft("");
    setActivityDescriptionDraft("");
    activityScoreManual.current = false;
    setActivityScoreAuto(false);
    setActivityProjectId("");
    setActivityCompany("");
    setCollaboratorStaffIds([]);
    setCollaboratorQuery("");
    setCollaboratorPage(1);
    setSaving(false);
    router.refresh();
  }

  async function saveDailyReport(
    detail: DailyReportDetail,
    assigneeStaffId: string | null,
  ) {
    setSaving(true);
    setError(null);
    const nama = detail.nama.trim();
    const title = nama
      ? `${reportTitle(detail.kind)} — ${nama}`
      : reportTitle(detail.kind);
    const res = await fetch("/api/kpi/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingActivity?.id,
        title,
        departmentId: deptId,
        description: summarizeDailyReport(detail),
        status: "done",
        frequency: "daily",
        assigneeStaffId:
          assigneeStaffId ||
          editingActivity?.assigneeStaffId ||
          sessionUser?.staffId ||
          null,
        collaboratorStaffIds,
        activityDate: detail.tanggal || null,
        detail,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Gagal simpan laporan");
      return;
    }
    const activity = data.activity as KpiActivity;
    if (editingActivity) {
      setActivities((prev) =>
        prev.map((item) => (item.id === activity.id ? activity : item)),
      );
      setEditingActivity(null);
    } else {
      setActivities((prev) => [activity, ...prev]);
    }
    closeActivityForm();
    setCollaboratorStaffIds([]);
    setCollaboratorQuery("");
    setCollaboratorPage(1);
    router.refresh();
  }

  function startEditAssessment(a: KpiAssessment) {
    setError(null);
    setAssessMessage(null);
    setAssessDeptId(a.departmentId);
    setAssessStaffId(a.staffId || "");
    setEditingAssessment(a);
    setAssessFormKey((k) => k + 1);
    requestAnimationFrame(() => {
      document
        .getElementById("assess-manual-form")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function cancelEditAssessment() {
    setEditingAssessment(null);
    setAssessStaffId("");
    setAssessFormKey((k) => k + 1);
    setAssessMessage(null);
    setError(null);
  }

  async function deleteAssessment(a: KpiAssessment) {
    const fn =
      initialFunctions.find((f) => f.id === a.kpiFunctionId)?.name || "fungsi";
    if (
      !confirm(
        `Hapus penilaian "${fn}" · skor ${a.score} · ${formatDisciplinePeriodLabel(a.periodLabel)}?`,
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    setAssessMessage(null);
    try {
      const res = await fetch("/api/kpi/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteId: a.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal menghapus penilaian");
        return;
      }
      setAssessments((prev) => prev.filter((x) => x.id !== a.id));
      if (editingAssessment?.id === a.id) {
        cancelEditAssessment();
      }
      setAssessMessage(`Penilaian "${fn}" dihapus.`);
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  async function saveAssessment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setAssessMessage(null);
    const fd = new FormData(e.currentTarget);
    const periodLabel = String(fd.get("periodLabel") || "").trim();
    const kpiFunctionId = String(fd.get("kpiFunctionId") || "").trim();
    const scoreRaw = String(fd.get("score") ?? "").trim();
    const score = Number(scoreRaw);

    if (!periodLabel) {
      setError("Pilih periode penilaian.");
      setSaving(false);
      return;
    }
    if (!kpiFunctionId) {
      setError("Pilih fungsi KPI yang dinilai.");
      setSaving(false);
      return;
    }
    if (!scoreRaw || !Number.isFinite(score)) {
      setError("Isi skor 0–100.");
      setSaving(false);
      return;
    }
    if (score < 0 || score > 100) {
      setError("Skor harus antara 0 dan 100.");
      setSaving(false);
      return;
    }
    if (assessFunctions.length === 0) {
      setError("Departemen ini belum punya fungsi KPI aktif.");
      setSaving(false);
      return;
    }
    if (!canAssessDeptAggregate && !assessStaffId) {
      setError("Pilih karyawan yang akan dinilai.");
      setSaving(false);
      return;
    }

    try {
      const res = await fetch("/api/kpi/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingAssessment?.id,
          departmentId: assessDeptId,
          periodLabel,
          kpiFunctionId,
          staffId: assessStaffId || null,
          score,
          targetScore: fd.get("targetScore"),
          notes: fd.get("notes"),
          assessedByName: assessorName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal simpan penilaian");
        return;
      }
      setAssessments((prev) => {
        const next = prev.filter((x) => x.id !== data.assessment.id);
        return [data.assessment, ...next];
      });
      const wasEditing = Boolean(editingAssessment);
      setEditingAssessment(null);
      setAssessStaffId("");
      setAssessFormKey((k) => k + 1);
      const fnName =
        assessFunctions.find((f) => f.id === kpiFunctionId)?.name || "fungsi";
      setAssessMessage(
        wasEditing
          ? `Penilaian diperbarui: ${fnName} · skor ${score}.`
          : `Penilaian tersimpan: ${fnName} · skor ${score} · ${formatDisciplinePeriodLabel(periodLabel)}.`,
      );
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  async function recalculateScores() {
    setRecalculating(true);
    setError(null);
    setRecalcMessage(null);
    try {
      const res = await fetch("/api/kpi/recalculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal menghitung ulang skor KPI");
        return;
      }
      const items = Number(data.itemsWritten || 0);
      const staffCount = Number(data.staffSynced || 0);
      setRecalcMessage(
        `Skor KPI dihitung ulang. ${staffCount} karyawan · ${items} capaian diperbarui.`,
      );
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    } finally {
      setRecalculating(false);
    }
  }

  const tabs: { id: Tab; label: string }[] = staffLimited
    ? [
        { id: "project", label: "Project / Rencana Kerja" },
        { id: "kegiatan", label: "Kegiatan" },
        { id: "lapor_wa", label: "Lapor WhatsApp" },
      ]
    : [
        { id: "project", label: "Project / Rencana Kerja" },
        { id: "kegiatan", label: "Kegiatan" },
        { id: "lapor_wa", label: "Lapor WhatsApp" },
        { id: "kedisiplinan", label: "Kedisiplinan" },
        { id: "penilaian", label: "Penilaian & Skor" },
      ];

  const currentDept = departments.find((d) => d.id === deptId);
  const deptPrintLabel = currentDept
    ? `${currentDept.code} — ${currentDept.name}`
    : "Departemen";

  return (
    <div className="space-y-4 print:space-y-0">
      <div className="panel grid gap-3 p-3 print:hidden sm:grid-cols-2 sm:p-4">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Departemen</span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
            value={deptId}
            disabled={staffLimited || departments.length <= 1}
            onChange={(e) => {
              const nextDept = e.target.value;
              setDeptId(nextDept);
              setScoreStaffId("all");
              setScorePeriod("all");
              const next = new URLSearchParams(searchParams.toString());
              next.set("dept", nextDept);
              router.replace(`/kpi/departments?${next.toString()}`, {
                scroll: false,
              });
            }}
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        </label>
        {!staffLimited ? (
          <div className="flex items-end">
            <p className="text-sm text-ink-muted">
              Bobot fungsi aktif:{" "}
              <strong
                className={
                  Math.abs(weightTotal - 100) < 0.01 ? "text-ok" : "text-warn"
                }
              >
                {weightTotal.toFixed(weightTotal % 1 ? 1 : 0)}%
              </strong>
              {sessionUser?.role === "admin" || sessionUser?.role === "it_staff" ? (
                <>
                  {" "}
                  ·{" "}
                  <Link
                    href={`/master/kpi-functions?departmentId=${encodeURIComponent(deptId)}`}
                    className="font-medium text-brand hover:underline"
                  >
                    Kelola di Master Fungsi KPI
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        ) : (
          <div className="flex items-end">
            <p className="text-sm text-ink-muted">
              Akses staf: <strong>Project</strong>, <strong>Kegiatan</strong> &amp; <strong>Lapor WhatsApp</strong>
            </p>
          </div>
        )}
      </div>

      <div className="panel overflow-hidden print:overflow-visible print:border-0 print:shadow-none">
        <div className="flex gap-1 overflow-x-auto border-b border-line px-2 pt-2 print:hidden">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                const next = withDept(new URLSearchParams());
                next.set("tab", t.id);
                if (t.id === "kegiatan") {
                  if (activityProgress !== "all") {
                    next.set("progress", activityProgress);
                  }
                }
                if (t.id === "project" && projectProgress !== "all") {
                  next.set("projectProgress", projectProgress);
                }
                router.push(`/kpi/departments?${next.toString()}`, {
                  scroll: false,
                });
              }}
              className={`shrink-0 rounded-t-xl px-3 py-2.5 text-sm font-medium ${
                tab === t.id
                  ? "bg-brand text-white"
                  : "text-ink-muted hover:bg-brand-soft"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {error ? (
          <p className="px-4 pt-3 text-sm text-danger print:hidden">{error}</p>
        ) : null}

        {tab === "project" ? (
          <>
          <div className="hidden print:block print-report p-4">
            <p className="text-[11px] text-slate-500">{companyName}</p>
            <p className="mt-0.5 text-xl font-semibold text-slate-900">
              Laporan Project
            </p>
            <div className="mt-2 space-y-0.5 text-[12px] text-slate-600">
              <p>Departemen: {deptPrintLabel}</p>
              <p>Nama karyawan: {printEmployeeName}</p>
              <p>User: {printUsername}</p>
              <p>Periode: {periodExportLabel(reportDateFrom, reportDateTo)}</p>
              <p>Dicetak: {printedAt || "—"}</p>
            </div>
            {printProjectGroups(
              filteredProjects
                .filter((project) => {
                  const date = project.startDate || project.createdAt.slice(0, 10);
                  if (reportDateFrom && date < reportDateFrom) return false;
                  if (reportDateTo && date > reportDateTo) return false;
                  return true;
                })
                .sort((a, b) => {
                  const dateA = a.startDate || a.createdAt.slice(0, 10);
                  const dateB = b.startDate || b.createdAt.slice(0, 10);
                  if (dateA !== dateB) return dateA.localeCompare(dateB);
                  return (a.startTime || "99:99").localeCompare(b.startTime || "99:99");
                }),
            ).map((group) => (
              <div key={group.label} className="mt-4">
                <p className="mb-1.5 text-sm font-semibold text-slate-900">
                  {group.label} ({group.items.length})
                </p>
                <table className="print-report-table w-full text-left text-[11px]">
                  <thead>
                    <tr>
                      <th>No</th>
                      {printProjectsUseTiming ? (
                        <>
                          <th>Tanggal</th>
                          <th>From – To</th>
                        </>
                      ) : null}
                      <th>Project</th>
                      <th>Deskripsi</th>
                      <th>Status</th>
                      {printProjectsUseTiming ? null : <th>Tanggal</th>}
                      <th>PIC</th>
                      <th>Aturan skor KPI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((project, index) => (
                      <tr key={project.id}>
                        <td>{index + 1}</td>
                        {printProjectsUseTiming ? (
                          <>
                            <td>
                              {project.startDate
                                ? new Date(project.startDate).toLocaleDateString("id-ID")
                                : "—"}
                            </td>
                            <td>
                              {formatTimeRange(project.startTime, project.endTime) || "—"}
                            </td>
                          </>
                        ) : null}
                        <td className="font-medium">{project.title}</td>
                        <td className="whitespace-pre-wrap">{project.description || "—"}</td>
                        <td>{PROJECT_STATUS[project.status]}</td>
                        {printProjectsUseTiming ? null : (
                          <td>
                            {project.startDate
                              ? new Date(project.startDate).toLocaleDateString("id-ID")
                              : "—"}
                          </td>
                        )}
                        <td>{staffName(project.ownerStaffId)}</td>
                        <td>
                          {project.scoreIndicatorId
                            ? scoreRuleLabel(project.scoreIndicatorId)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <div className="grid gap-4 p-4 print:hidden lg:grid-cols-[1fr_1.1fr]">
            {viewingProject ? (
              <div className="space-y-3 rounded-xl border border-line bg-bg-elevated/40 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="mono text-xs text-brand">{viewingProject.code}</p>
                    <h3 className="mt-1 text-lg font-semibold">
                      {viewingProject.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingProject(null)}
                    className="shrink-0 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs"
                  >
                    Tutup
                  </button>
                </div>
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-ink-muted">Status</dt>
                    <dd className="font-medium">
                      {PROJECT_STATUS[viewingProject.status]} ·{" "}
                      {viewingProject.progressPercent}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Aturan skor KPI</dt>
                    <dd className="font-medium">
                      {viewingProject.scoreIndicatorId
                        ? scoreRuleLabel(viewingProject.scoreIndicatorId)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Owner</dt>
                    <dd className="font-medium">
                      {staffName(viewingProject.ownerStaffId)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">
                      Karyawan departemen lain
                    </dt>
                    <dd className="font-medium">
                      {collaboratorLabel(viewingProject.collaboratorStaffIds) ||
                        "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Jadwal</dt>
                    <dd className="font-medium">
                      {viewingProject.startDate
                        ? new Date(viewingProject.startDate).toLocaleDateString(
                            "id-ID",
                          )
                        : "—"}{" "}
                      →{" "}
                      {viewingProject.endDate
                        ? new Date(viewingProject.endDate).toLocaleDateString(
                            "id-ID",
                          )
                        : "—"}
                    </dd>
                  </div>
                  {formatTimeRange(viewingProject.startTime, viewingProject.endTime) ? (
                    <div>
                      <dt className="text-xs text-ink-muted">Waktu</dt>
                      <dd className="font-medium">
                        {formatTimeRange(
                          viewingProject.startTime,
                          viewingProject.endTime,
                        )}
                      </dd>
                    </div>
                  ) : null}
                  {viewingProject.priority ? (
                    <div>
                      <dt className="text-xs text-ink-muted">Prioritas</dt>
                      <dd className="font-medium">{viewingProject.priority}</dd>
                    </div>
                  ) : null}
                  {viewingProject.unit ? (
                    <div>
                      <dt className="text-xs text-ink-muted">Unit</dt>
                      <dd className="font-medium">{viewingProject.unit}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-xs text-ink-muted">Kategori</dt>
                    <dd className="font-medium">
                      {viewingProject.workCategory || "Proyek"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Tingkat kesulitan</dt>
                    <dd className="font-medium">
                      {difficultyLabel(
                        resolvedDifficultyLevel({
                          kind: "project",
                          workCategory: viewingProject.workCategory,
                          difficultyLevel: viewingProject.difficultyLevel,
                        }),
                      )}
                    </dd>
                  </div>
                </dl>
                {activityCompanyName(viewingProject.description) ? (
                  <div>
                    <p className="text-xs text-ink-muted">Company</p>
                    <p className="mt-1 text-sm font-medium">
                      {activityCompanyName(viewingProject.description)}
                    </p>
                  </div>
                ) : null}
                {activityRemarkText(viewingProject.description) ? (
                  <div>
                    <p className="text-xs text-ink-muted">Deskripsi</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">
                      {activityRemarkText(viewingProject.description)}
                    </p>
                  </div>
                ) : null}
                <div>
                  <p className="text-xs font-medium text-ink-muted uppercase">
                    Kegiatan terkait
                  </p>
                  {(() => {
                    const related = deptActivities.filter(
                      (a) => a.projectId === viewingProject.id,
                    );
                    if (related.length === 0) {
                      return (
                        <p className="mt-2 text-sm text-ink-muted">
                          Belum ada kegiatan.
                        </p>
                      );
                    }
                    return (
                      <ul className="mt-2 space-y-2">
                        {related.map((a) => (
                          <li
                            key={a.id}
                            className="rounded-xl border border-line bg-surface px-3 py-2 text-sm"
                          >
                            <p className="font-medium">{a.title}</p>
                            <p className="mt-0.5 text-xs text-ink-muted">
                              {ACTIVITY_STATUS[a.status]} ·{" "}
                              {staffName(a.assigneeStaffId)}
                              {a.activityDate
                                ? ` · ${new Date(a.activityDate).toLocaleDateString("id-ID")}`
                                : ""}
                            </p>
                          </li>
                        ))}
                      </ul>
                    );
                  })()}
                </div>
                {isProjectLocked(viewingProject.id) ? (
                  <p className="text-xs text-ink-muted">
                    Edit &amp; hapus dikunci karena ada kegiatan yang
                    berjalan/selesai. Detail tetap bisa dilihat.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProject(viewingProject);
                      setViewingProject(null);
                      setError(null);
                    }}
                    className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white"
                  >
                    Edit project
                  </button>
                )}
              </div>
            ) : (
              <form
                key={editingProject?.id ?? "new-project"}
                onSubmit={saveProject}
                className="space-y-3"
              >
                <h3 className="font-semibold">
                  {editingProject
                    ? "Edit project / rencana kerja"
                    : "Tambah project / rencana kerja"}
                </h3>
                <label className="block text-sm">
                  <span className="text-xs text-ink-muted">Departemen</span>
                  <select
                    name="departmentId"
                    required
                    value={projectDepartmentId}
                    disabled={staffLimited || departments.length <= 1}
                    onChange={(event) => {
                      const next = event.target.value;
                      setProjectDepartmentId(next);
                      setProjectScoreIndicatorId("");
                      projectScoreManual.current = false;
                      setProjectScoreAuto(false);
                      const ownerStillValid = staff.some(
                        (member) =>
                          member.id === projectOwnerPick &&
                          member.departmentId === next,
                      );
                      if (!ownerStillValid) setProjectOwnerPick("");
                    }}
                    className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 disabled:opacity-70"
                  >
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.code} — {department.name}
                      </option>
                    ))}
                  </select>
                </label>
                <EmployeeNameField
                  canPick={canPickEmployeeName}
                  value={projectOwnerPick || defaultProjectEmployeePick}
                  display={
                    projectOwnerUsername
                      ? `${projectOwnerName} (${projectOwnerUsername})`
                      : projectOwnerName
                  }
                  options={projectEmployeeOptions}
                  onChange={setProjectOwnerPick}
                />
                {showProjectTiming ? (
                  <JobListTimingFields
                    startTime={editingProject?.startTime}
                    endTime={editingProject?.endTime}
                    priority={editingProject?.priority}
                    unit={editingProject?.unit}
                  />
                ) : null}
                <input
                  name="title"
                  required
                  defaultValue={editingProject?.title ?? ""}
                  onChange={(event) => setProjectTitleDraft(event.target.value)}
                  placeholder="Judul project / rencana kerja"
                  className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                />
                {departments.find((item) => item.id === projectDepartmentId)
                  ?.code === "IT" ? (
                  <select
                    name="company"
                    defaultValue={
                      editingProject
                        ? activityCompanyName(editingProject.description)
                        : ""
                    }
                    className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                  >
                    <option value="">Pilih company</option>
                    {companyOptions(
                      entities,
                      editingProject
                        ? activityCompanyName(editingProject.description)
                        : "",
                    ).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <textarea
                  name="description"
                  rows={2}
                  defaultValue={
                    editingProject
                      ? departments.find((item) => item.id === projectDepartmentId)
                          ?.code === "IT"
                        ? activityRemarkText(editingProject.description)
                        : editingProject.description
                      : ""
                  }
                  onChange={(event) => setProjectDescriptionDraft(event.target.value)}
                  placeholder="Deskripsi"
                  className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-sm">
                    <span className="text-xs text-ink-muted">Tanggal mulai</span>
                    <input
                      name="startDate"
                      type="date"
                      defaultValue={editingProject?.startDate ?? ""}
                      className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                    />
                  </label>
                  <label className="text-sm">
                    <span className="text-xs text-ink-muted">Target selesai</span>
                    <input
                      name="endDate"
                      type="date"
                      required
                      defaultValue={editingProject?.endDate ?? ""}
                      className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                    />
                  </label>
                </div>
                <CollaboratorPicker
                  staff={visibleProjectOtherDeptStaff}
                  departments={allDepartments}
                  selectedIds={projectCollaboratorStaffIds}
                  query={projectCollaboratorQuery}
                  page={projectCollaboratorCurrentPage}
                  hint="Jika ada kerjasama, project ini juga dihitung ke KPI karyawan yang dipilih. Bisa lebih dari 1 orang."
                  onQueryChange={(value) => {
                    setProjectCollaboratorQuery(value);
                    setProjectCollaboratorPage(1);
                  }}
                  onPageChange={setProjectCollaboratorPage}
                  onToggle={toggleProjectCollaborator}
                />
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setScoreRuleQuery("");
                      setScoreRuleOpen("project");
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-bg-elevated px-3 py-2 text-left text-sm hover:border-brand"
                  >
                    <span className="font-semibold text-ink">
                      {projectScoreIndicatorId
                        ? scoreRuleLabel(projectScoreIndicatorId)
                        : "Aturan skor KPI (opsional)"}
                    </span>
                    <span className="shrink-0 text-xs font-medium text-brand">Pilih</span>
                  </button>
                  <p className="text-[11px] text-ink-muted">
                    {projectScoreAuto
                      ? "Dipilih otomatis dari judul dan deskripsi. Bisa diganti lewat Pilih."
                      : "Isi judul dan deskripsi agar aturan terpilih sendiri, atau pilih manual."}
                  </p>
                  {projectScoreIndicatorId ? (
                    <button
                      type="button"
                      onClick={() => {
                        projectScoreManual.current = true;
                        setProjectScoreAuto(false);
                        setProjectScoreIndicatorId("");
                      }}
                      className="text-xs text-danger hover:underline"
                    >
                      Hapus pilihan aturan
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                  >
                    {editingProject ? "Simpan perubahan" : "Simpan project"}
                  </button>
                  {editingProject ? (
                    <button
                      type="button"
                      onClick={() => setEditingProject(null)}
                      className="rounded-xl border border-line px-4 py-2 text-sm"
                    >
                      Batal
                    </button>
                  ) : null}
                </div>
              </form>
            )}
            <div className="space-y-2">
              {showProjectJobListTools ? (
                <div className="rounded-xl border border-dashed border-line p-3 print:hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">Job list rencana kerja</p>
                      <p className="mt-1 max-w-xl text-[11px] text-ink-muted">
                        Template Excel berwaktu untuk Afriyani Endah Gunarti.
                        Karyawan lain tetap memakai form project biasa.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`/api/kpi/projects/template?departmentId=${encodeURIComponent(deptId)}&staffId=${encodeURIComponent(jobListStaffId)}`}
                        className="rounded-xl border border-line px-3 py-2 text-xs font-medium hover:bg-bg-elevated"
                      >
                        Unduh template
                      </a>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="rounded-xl border border-line px-3 py-2 text-xs font-medium hover:bg-bg-elevated"
                      >
                        Cetak laporan
                      </button>
                      <a
                        href={`/api/kpi/projects/export?departmentId=${encodeURIComponent(deptId)}&from=${encodeURIComponent(reportDateFrom)}&to=${encodeURIComponent(reportDateTo)}&staffId=${encodeURIComponent(jobListStaffId)}`}
                        className="rounded-xl bg-brand px-3 py-2 text-xs font-medium text-white"
                      >
                        Download laporan
                      </a>
                    </div>
                  </div>
                  <label className="mt-3 flex cursor-pointer items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-deep">
                    {saving ? "Mengunggah..." : "Unggah Excel job list"}
                    <input
                      type="file"
                      accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      className="sr-only"
                      disabled={saving || !deptId}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void importProjectFile(file);
                      }}
                    />
                  </label>
                  {projectImportNote ? (
                    <p className="mt-2 text-xs text-ink-muted">{projectImportNote}</p>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-1">
                {PROGRESS_FILTERS.map((f) => {
                  const count =
                    f.id === "pending"
                      ? pendingProjectCount
                      : f.id === "done"
                        ? deptProjects.filter((p) => p.status === "done").length
                        : deptProjects.length;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => goProjectProgress(f.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                        projectProgress === f.id
                          ? "bg-brand text-white"
                          : "border border-line text-ink-muted hover:bg-bg-elevated"
                      }`}
                    >
                      {f.label}
                      {f.id === "pending" ? ` (${count})` : ""}
                    </button>
                  );
                })}
              </div>
              {deptProjects.length === 0 ? (
                <p className="text-sm text-ink-muted">Belum ada project.</p>
              ) : filteredProjects.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  {projectProgress === "pending"
                    ? "Tidak ada project yang masih pending."
                    : projectProgress === "done"
                      ? "Belum ada project selesai."
                      : "Belum ada project."}
                </p>
              ) : (
                filteredProjects.map((p) => {
                  const locked = isProjectLocked(p.id);
                  const selected = viewingProject?.id === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border px-3 py-3 ${
                        selected
                          ? "border-brand bg-brand-soft/30"
                          : "border-line"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setViewingProject(p);
                            setEditingProject(null);
                            setError(null);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="mono text-[11px] text-brand">{p.code}</p>
                          <p className="font-medium hover:underline">{p.title}</p>
                          <p className="mt-1 text-xs text-ink-muted">
                            {PROJECT_STATUS[p.status]} · {p.progressPercent}% ·{" "}
                            {p.scoreIndicatorId
                              ? scoreRuleLabel(p.scoreIndicatorId)
                              : fnName(p.kpiFunctionId)}
                            {formatTimeRange(p.startTime, p.endTime)
                              ? ` · ${formatTimeRange(p.startTime, p.endTime)}`
                              : ""}
                            {p.priority ? ` · ${p.priority}` : ""}
                            {collaboratorLabel(p.collaboratorStaffIds)
                              ? ` · terlibat: ${collaboratorLabel(p.collaboratorStaffIds)}`
                              : ""}
                          </p>
                          {locked ? (
                            <p className="mt-1 text-[11px] text-ink-muted">
                              Kegiatan terkait sudah berjalan/selesai — edit
                              &amp; hapus dikunci · klik untuk lihat detail
                            </p>
                          ) : (
                            <p className="mt-1 text-[11px] text-ink-muted">
                              Klik untuk lihat detail
                            </p>
                          )}
                        </button>
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            disabled={locked}
                            title={
                              locked
                                ? "Tidak bisa diedit: kegiatan sudah berjalan/selesai"
                                : "Edit project"
                            }
                            onClick={() => {
                              if (locked) return;
                              setEditingProject(p);
                              setViewingProject(null);
                              setError(null);
                            }}
                            className={`text-xs ${
                              locked
                                ? "cursor-not-allowed text-ink-muted/40"
                                : "text-brand hover:underline"
                            }`}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={locked}
                            title={
                              locked
                                ? "Tidak bisa dihapus: kegiatan sudah berjalan/selesai"
                                : "Hapus project"
                            }
                            onClick={() => removeItem("projects", p.id)}
                            className={`text-xs ${
                              locked
                                ? "cursor-not-allowed text-ink-muted/40"
                                : "text-danger hover:underline"
                            }`}
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
          </>
        ) : null}

        {tab === "kegiatan" ? (
          <div className="space-y-4 p-4 print:space-y-0 print:p-0">
            {activityFormOpen ? (
              <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => closeActivityForm()}
                  className="rounded-xl bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-deep"
                >
                  Kembali ke daftar
                </button>
                <p className="text-sm font-medium">
                  {editingActivity ? "Edit kegiatan" : "Tambah kegiatan"}
                </p>
              </div>
            ) : (
              <>
            <ActivityExportBar
              departmentId={deptId}
              dateFrom={reportDateFrom}
              dateTo={reportDateTo}
              onDateFromChange={setReportDateFrom}
              onDateToChange={setReportDateTo}
              progress={activityProgress}
              onAdd={() => openActivityForm()}
              staffId={canPickEmployeeName ? reportStaffId : ""}
              staffOptions={canPickEmployeeName ? kpiDeptStaff : []}
              onStaffIdChange={
                canPickEmployeeName ? setReportStaffId : undefined
              }
            />
              </>
            )}

            {activityFormOpen ? (
            <div className="rounded-xl border border-dashed border-line p-3 print:hidden">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Unggah dari Excel atau Word</p>
                  <p className="mt-1 max-w-xl text-[11px] text-ink-muted">
                    {currentDept?.code === "MKT" && activityFreq === "daily"
                      ? "Marketing bisa mengisi form laporan harian, atau mengunggah file Excel/Word yang sama."
                      : showActivityTiming || sessionUsesJobList
                        ? "Unggah job list Excel berwaktu. Kolom Waktu, Unit, Prioritas, Status, dan Catatan akan masuk ke kegiatan."
                        : "File Excel atau Word masuk ke daftar kegiatan."}
                  </p>
                </div>
                <a
                  href={`/api/kpi/activities/template?departmentId=${encodeURIComponent(deptId)}&staffId=${encodeURIComponent(activityTimingStaffId || sessionUser?.staffId || "")}`}
                  className="rounded-xl border border-line px-3 py-2 text-xs font-medium hover:bg-bg-elevated"
                >
                  Unduh template
                </a>
              </div>
              <label className="mt-3 block text-sm">
                <span className="text-xs text-ink-muted">Jenis</span>
                <select
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 sm:w-52"
                  value={activityFreq}
                  onChange={(e) =>
                    setActivityFreq(e.target.value as KpiActivityFrequency)
                  }
                >
                  <option value="daily">Harian</option>
                  <option value="weekly">Mingguan</option>
                  <option value="monthly">Bulanan</option>
                </select>
              </label>
              <label className="mt-3 flex cursor-pointer items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-deep">
                {saving ? "Mengunggah..." : "Pilih file Excel atau Word"}
                <input
                  type="file"
                  accept=".xlsx,.xls,.docx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="sr-only"
                  disabled={saving || !deptId}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void importActivityFile(file);
                  }}
                />
              </label>
              {importNote ? (
                <p className="mt-2 text-xs text-ink-muted">{importNote}</p>
              ) : null}
            </div>

            ) : null}

            {!activityFormOpen ? (
            <div className="hidden print:block print-report">
              <p className="text-[11px] text-slate-500">{companyName}</p>
              <p className="mt-0.5 text-xl font-semibold text-slate-900">
                Laporan Kegiatan
              </p>
              <div className="mt-2 space-y-0.5 text-[12px] text-slate-600">
                <p>Departemen: {deptPrintLabel}</p>
                <p>Nama karyawan: {printEmployeeName}</p>
                <p>User: {printUsername}</p>
                <p>Periode: {periodExportLabel(reportDateFrom, reportDateTo)}</p>
                <p>Status: {progressExportLabel(activityProgress)}</p>
                <p>Dicetak: {printedAt || "—"}</p>
              </div>
              {printActivities.length === 0 ? (
                <p className="mt-4 text-sm text-ink-muted">
                  Tidak ada kegiatan untuk dicetak.
                </p>
              ) : (
                printReportGroups(printActivities).map((group) => (
                  <div key={group.label} className="mt-4">
                    <p className="mb-1.5 text-sm font-semibold text-slate-900">
                      {group.label} ({group.items.length})
                    </p>
                    <table className="print-report-table w-full text-left text-[11px]">
                      <colgroup>
                        <col className="w-[4%]" />
                        {printUsesTiming ? (
                          <>
                            <col className="w-[11%]" />
                            <col className="w-[12%]" />
                          </>
                        ) : null}
                        <col className="w-[14%]" />
                        <col className="w-[8%]" />
                        <col className="w-[14%]" />
                        <col className="w-[8%]" />
                        {printUsesTiming ? null : <col className="w-[9%]" />}
                        <col className="w-[12%]" />
                        <col className="w-[12%]" />
                        <col className="w-[14%]" />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>No</th>
                          {printUsesTiming ? (
                            <>
                              <th>Tanggal</th>
                              <th>From – To</th>
                            </>
                          ) : null}
                          <th>Kegiatan</th>
                          <th>Entity</th>
                          <th>Remark / Deskripsi</th>
                          <th>Status</th>
                          {printUsesTiming ? null : <th>Tanggal</th>}
                          <th>PIC</th>
                          <th>Project</th>
                          <th>Aturan skor KPI</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...group.items]
                          .sort((a, b) => {
                            const dateA = a.activityDate || a.createdAt.slice(0, 10);
                            const dateB = b.activityDate || b.createdAt.slice(0, 10);
                            if (dateA !== dateB) return dateA.localeCompare(dateB);
                            return (a.startTime || "99:99").localeCompare(
                              b.startTime || "99:99",
                            );
                          })
                          .map((a, i) => (
                          <tr key={a.id}>
                            <td>{i + 1}</td>
                            {printUsesTiming ? (
                              <>
                                <td className="whitespace-nowrap">
                                  {a.activityDate
                                    ? new Date(a.activityDate).toLocaleDateString(
                                        "id-ID",
                                      )
                                    : "—"}
                                </td>
                                <td className="whitespace-nowrap">
                                  {formatTimeRange(a.startTime, a.endTime) || "—"}
                                </td>
                              </>
                            ) : null}
                            <td className="font-medium">
                              {activityReportTitle(a.title)}
                            </td>
                            <td className="whitespace-nowrap">
                              {activityCompanyName(a.description) || a.unit || "—"}
                            </td>
                            <td className="whitespace-pre-wrap text-slate-600">
                              {activityRemark(a.description) || "—"}
                            </td>
                            <td className="whitespace-nowrap">
                              {ACTIVITY_STATUS[a.status]}
                            </td>
                            {printUsesTiming ? null : (
                              <td className="whitespace-nowrap">
                                {a.activityDate
                                  ? new Date(a.activityDate).toLocaleDateString(
                                      "id-ID",
                                    )
                                  : "—"}
                              </td>
                            )}
                            <td
                              className={
                                collaboratorLabel(a.collaboratorStaffIds)
                                  ? ""
                                  : "whitespace-nowrap"
                              }
                            >
                              {staffName(a.assigneeStaffId)}
                              {collaboratorLabel(a.collaboratorStaffIds)
                                ? ` · ${collaboratorLabel(a.collaboratorStaffIds)}`
                                : ""}
                            </td>
                            <td>
                              {(() => {
                                const project = a.projectId
                                  ? projects.find((item) => item.id === a.projectId)
                                  : null;
                                return project
                                  ? `${project.code} — ${project.title}`
                                  : "—";
                              })()}
                            </td>
                            <td>
                              {a.scoreIndicatorId
                                ? scoreRuleLabel(a.scoreIndicatorId)
                                : (() => {
                                    const project = a.projectId
                                      ? projects.find((item) => item.id === a.projectId)
                                      : null;
                                    return project?.scoreIndicatorId
                                      ? scoreRuleLabel(project.scoreIndicatorId)
                                      : "—";
                                  })()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))
              )}
            </div>

            ) : null}

            {activityFormOpen ? (
            <div className="print:hidden">
            {currentDept?.code === "MKT" &&
            activityFreq === "daily" &&
            (!editingActivity || editingActivity.detail) ? (
              <div className="space-y-3">
              <DailyReportForm
                key={editingActivity?.id ?? "new-mkt-report"}
                kinds={["sales", "marketing"]}
                staff={deptStaff}
                defaultNama={activityOwnerName === "—" ? "" : activityOwnerName}
                initial={editingActivity?.detail ?? null}
                saving={saving}
                showCancel={Boolean(editingActivity)}
                onCancel={() => {
                  closeActivityForm();
                  setError(null);
                }}
                onSubmit={(detail, assigneeStaffId) =>
                  void saveDailyReport(detail, assigneeStaffId)
                }
              />
              <CollaboratorPicker
                staff={visibleOtherDeptStaff}
                departments={allDepartments}
                selectedIds={collaboratorStaffIds}
                query={collaboratorQuery}
                page={collaboratorCurrentPage}
                onQueryChange={(value) => {
                  setCollaboratorQuery(value);
                  setCollaboratorPage(1);
                }}
                onPageChange={setCollaboratorPage}
                onToggle={toggleCollaborator}
              />
              </div>
            ) : (
            <form
              key={`${editingActivity?.id ?? "new-activity"}-${activityFreq}-${deptId}`}
              onSubmit={saveActivity}
              className="space-y-3"
            >
              <h3 className="font-semibold">
                {editingActivity ? "Edit kegiatan" : "Tambah kegiatan"}
              </h3>
              <EmployeeNameField
                canPick={canPickEmployeeName}
                value={activityOwnerPick || defaultEmployeePick}
                display={
                  activityOwnerUsername
                    ? `${activityOwnerName} (${activityOwnerUsername})`
                    : activityOwnerName
                }
                options={employeePickOptions}
                onChange={setActivityOwnerPick}
              />
              {showActivityTiming ? (
                <JobListTimingFields
                  startTime={editingActivity?.startTime}
                  endTime={editingActivity?.endTime}
                  priority={editingActivity?.priority}
                  unit={editingActivity?.unit}
                />
              ) : null}
              <ActivityNatureFields
                workCategory={editingActivity?.workCategory}
                projectId={editingActivity?.projectId}
                projects={deptProjects}
                onProjectChange={applyActivityProject}
              />
              {currentDept?.code === "IT" ? (
                <div className="flex gap-1 rounded-xl bg-bg-elevated p-1">
                  {(
                    [
                      ["daily", "Activity harian"],
                      ["pending", "Pekerjaan Pending"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActivityReportSection(id)}
                      className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium ${
                        activityReportSection === id
                          ? "bg-brand text-white"
                          : "text-ink-muted hover:bg-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
              <input
                name="title"
                required
                defaultValue={
                  editingActivity
                    ? currentDept?.code === "IT"
                      ? activityReportTitle(editingActivity.title)
                      : editingActivity.title
                    : ""
                }
                onChange={(event) => setActivityTitleDraft(event.target.value)}
                placeholder={
                  currentDept?.code === "IT" ? "Activity" : "Judul kegiatan"
                }
                className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
              />
              {currentDept?.code === "IT" ? (
                <div className="space-y-1">
                  <select
                    name="company"
                    value={activityCompany}
                    disabled={Boolean(activityProjectId)}
                    onChange={(event) => setActivityCompany(event.target.value)}
                    className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 disabled:opacity-70"
                  >
                    <option value="">Pilih company</option>
                    {companyOptions(entities, activityCompany).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  {activityProjectId ? (
                    <p className="text-[11px] text-ink-muted">
                      Company mengikuti project yang dipilih, sesuai pilihan saat
                      project dibuat.
                    </p>
                  ) : null}
                </div>
              ) : null}
              {hasActivityField(currentDept, "description") ? (
                <textarea
                  name={currentDept?.code === "IT" ? "remark" : "description"}
                  rows={2}
                  defaultValue={
                    editingActivity
                      ? currentDept?.code === "IT"
                        ? activityRemarkText(editingActivity.description)
                        : editingActivity.description
                      : ""
                  }
                  onChange={(event) => setActivityDescriptionDraft(event.target.value)}
                  placeholder={
                    currentDept?.code === "IT"
                      ? "Remark / Deskripsi"
                      : "Detail kegiatan"
                  }
                  className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                />
              ) : null}
              {hasActivityField(currentDept, "status") ||
              hasActivityField(currentDept, "date") ? (
                <div className="grid grid-cols-2 gap-2">
                  {hasActivityField(currentDept, "status") ? (
                    <label className="text-sm">
                      <span className="text-xs text-ink-muted">Status</span>
                      <select
                        name="status"
                        defaultValue={
                          editingActivity?.status &&
                          editingActivity.status !== "planned"
                            ? editingActivity.status
                            : "in_progress"
                        }
                        className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                      >
                        {Object.entries(ACTIVITY_STATUS_FORM).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {hasActivityField(currentDept, "date") ? (
                    <label className="text-sm">
                      <span className="text-xs text-ink-muted">
                        Tanggal kegiatan
                      </span>
                      <input
                        name="activityDate"
                        type="date"
                        defaultValue={editingActivity?.activityDate ?? ""}
                        className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                      />
                      <span className="mt-1 block text-[11px] text-ink-muted">
                        Tanggal kegiatan dikerjakan. Jika dikosongkan, dipakai
                        tanggal hari ini.
                      </span>
                    </label>
                  ) : null}
                </div>
              ) : null}
              <CollaboratorPicker
                staff={visibleOtherDeptStaff}
                departments={allDepartments}
                selectedIds={collaboratorStaffIds}
                query={collaboratorQuery}
                page={collaboratorCurrentPage}
                locked={Boolean(activityProjectId)}
                hint={
                  activityProjectId
                    ? "Karyawan terlibat mengikuti project yang dipilih, sesuai pilihan saat project dibuat."
                    : undefined
                }
                onQueryChange={(value) => {
                  setCollaboratorQuery(value);
                  setCollaboratorPage(1);
                }}
                onPageChange={setCollaboratorPage}
                onToggle={toggleCollaborator}
              />
              <div className="space-y-1">
                <input type="hidden" name="scoreIndicatorId" value={scoreIndicatorId} />
                <button
                  type="button"
                  disabled={Boolean(activityProjectId)}
                  onClick={() => {
                    setScoreRuleQuery("");
                    setScoreRuleOpen("activity");
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-bg-elevated px-3 py-2 text-left text-sm hover:border-brand disabled:cursor-default disabled:hover:border-line"
                >
                  <span className="font-semibold text-ink">
                    {scoreIndicatorId
                      ? scoreRuleLabel(scoreIndicatorId)
                      : activityProjectId
                        ? "Project ini belum punya aturan skor KPI"
                        : "Aturan skor KPI (opsional)"}
                  </span>
                  {activityProjectId ? null : (
                    <span className="shrink-0 text-xs font-medium text-brand">Pilih</span>
                  )}
                </button>
                <p className="text-[11px] text-ink-muted">
                  {activityProjectId
                    ? "Aturan skor mengikuti project yang dipilih, sesuai pilihan saat project dibuat."
                    : activityScoreAuto
                      ? "Dipilih otomatis dari judul dan deskripsi. Bisa diganti lewat Pilih."
                      : "Isi judul dan deskripsi agar aturan terpilih sendiri, atau pilih manual. Kegiatan selesai dihitung 100%, berjalan 50%."}
                </p>
                {scoreIndicatorId && !activityProjectId ? (
                  <button
                    type="button"
                    onClick={() => {
                      activityScoreManual.current = true;
                      setActivityScoreAuto(false);
                      setScoreIndicatorId("");
                    }}
                    className="text-xs text-danger hover:underline"
                  >
                    Hapus pilihan aturan
                  </button>
                ) : null}
              </div>
              {hasActivityField(currentDept, "photos") ? (
              <div className="space-y-2 rounded-xl border border-dashed border-brand/40 bg-brand-soft/30 p-3">
                <p className="text-xs font-medium text-brand-deep">
                  Foto kegiatan (bisa lebih dari 1, max 8)
                </p>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-medium text-white hover:bg-brand-deep">
                  Pilih / unggah foto
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      onPickPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
                <p className="text-[11px] text-ink-muted">
                  Format JPG, PNG, WebP, atau GIF · max 5MB per foto
                </p>
                {editingActivity && editingActivity.photoUrls.length > 0 ? (
                  <ActivityPhotoSlider
                    photos={editingActivity.photoUrls}
                    onRemove={(url) =>
                      void removeSavedPhoto(editingActivity.id, url)
                    }
                  />
                ) : null}
                {pendingPreview.length > 0 ? (
                  <div>
                    <p className="text-xs text-ink-muted">
                      Preview upload baru ({pendingPreview.length})
                    </p>
                    <ActivityPhotoSlider photos={pendingPreview} />
                    <button
                      type="button"
                      onClick={clearPendingPhotos}
                      className="mt-1 text-xs text-danger hover:underline"
                    >
                      Buang foto baru
                    </button>
                  </div>
                ) : null}
              </div>
              ) : null}
              {hasActivityField(currentDept, "documents") ? (
              <div className="space-y-2 rounded-xl border border-dashed border-brand/40 bg-brand-soft/30 p-3">
                <p className="text-xs font-medium text-brand-deep">
                  Dokumen kegiatan (bisa lebih dari 1, max 8)
                </p>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-medium text-white hover:bg-brand-deep">
                  Pilih / unggah dokumen
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      onPickDocs(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
                <p className="text-[11px] text-ink-muted">
                  Format PDF, Word, Excel, PowerPoint, TXT, atau CSV · max 10MB
                  per file
                </p>
                {editingActivity && (editingActivity.documents?.length ?? 0) > 0 ? (
                  <ActivityDocumentList
                    documents={editingActivity.documents}
                    onRemove={(url) =>
                      void removeSavedDocument(editingActivity.id, url)
                    }
                  />
                ) : null}
                {pendingDocs.length > 0 ? (
                  <div>
                    <p className="text-xs text-ink-muted">
                      File baru ({pendingDocs.length})
                    </p>
                    <ul className="mt-1 space-y-1 text-sm">
                      {pendingDocs.map((f, i) => (
                        <li
                          key={`${f.name}-${i}`}
                          className="truncate rounded-lg border border-line bg-surface px-3 py-2"
                        >
                          {f.name}
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={clearPendingDocs}
                      className="mt-1 text-xs text-danger hover:underline"
                    >
                      Buang dokumen baru
                    </button>
                  </div>
                ) : null}
              </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                >
                  {editingActivity ? "Simpan perubahan" : "Simpan kegiatan"}
                </button>
                {editingActivity ? (
                  <button
                    type="button"
                    onClick={() => {
                      closeActivityForm();
                    }}
                    className="rounded-xl border border-line px-4 py-2 text-sm"
                  >
                    Batal
                  </button>
                ) : null}
              </div>
            </form>
            )}
            </div>
            ) : null}

            {!activityFormOpen ? (
            <div className="space-y-2 print:hidden">
              {importNote ? (
                <p className="text-xs text-ink-muted print:hidden">{importNote}</p>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {PROGRESS_FILTERS.map((f) => {
                  const count =
                    f.id === "pending"
                      ? pendingActivityCount
                      : f.id === "done"
                        ? datedActivities.filter((a) => a.status === "done")
                            .length
                        : datedActivities.length;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => goActivityProgress(f.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                        activityProgress === f.id
                          ? "bg-brand text-white"
                          : "border border-line text-ink-muted hover:bg-bg-elevated"
                      }`}
                    >
                      {f.label}
                      {f.id === "pending" ? ` (${count})` : ""}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs text-ink-muted">
                  Hapus per hari
                  <input
                    type="date"
                    value={deleteDay}
                    onChange={(e) => setDeleteDay(e.target.value)}
                    className="rounded-lg border border-line bg-bg-elevated px-2 py-1 text-xs text-ink"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void removeActivitiesByDay()}
                  disabled={deleteDayActivities.length === 0}
                  className="rounded-lg border border-danger/30 px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
                >
                  Hapus {deleteDayActivities.length} kegiatan
                </button>
              </div>
              </div>
              {deptActivities.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  Belum ada kegiatan.
                </p>
              ) : datedActivities.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  Tidak ada kegiatan pada rentang tanggal ini.
                </p>
              ) : filteredActivities.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  {activityProgress === "pending"
                    ? "Tidak ada kegiatan yang masih pending."
                    : activityProgress === "done"
                      ? "Belum ada kegiatan selesai."
                      : "Belum ada kegiatan."}
                </p>
              ) : (
                (currentDept?.code === "IT"
                  ? [
                      {
                        title: "Activity harian",
                        items: filteredActivities.filter(
                          (item) => !isPendingReportTitle(item.title),
                        ),
                      },
                      {
                        title: "Pekerjaan Pending",
                        items: filteredActivities.filter((item) =>
                          isPendingReportTitle(item.title),
                        ),
                      },
                    ]
                  : [{ title: "", items: filteredActivities }]
                ).map((group) => {
                  const pageItems = group.items.filter((item) =>
                    pagedActivityIds.has(item.id),
                  );
                  if (group.items.length > 0 && pageItems.length === 0) {
                    return null;
                  }
                  return (
                  <div key={group.title || "kegiatan"} className="space-y-2">
                    {group.title ? (
                      <p className="pt-1 text-sm font-semibold">{group.title}</p>
                    ) : null}
                    {group.items.length === 0 ? (
                      <p className="text-sm text-ink-muted">
                        Belum ada {group.title.toLowerCase() || "kegiatan"}.
                      </p>
                    ) : (
                      pageItems.map((a) => {
                        const index = group.items.findIndex(
                          (item) => item.id === a.id,
                        );
                  const aWaReports = waReports.filter((w) => w.activityId === a.id);
                  return (
                    <div
                      key={a.id}
                      className="rounded-xl border border-line px-3 py-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/kpi/activities/${a.id}`}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="w-5 shrink-0 text-sm font-medium text-ink-muted">
                              {index + 1}
                            </span>
                            <p className="font-medium hover:underline">
                              {activityReportTitle(a.title)}
                            </p>
                            {aWaReports.length > 0 ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-600/30 dark:text-emerald-300"
                                title="Sudah ada bukti screenshot chat WhatsApp ke pimpinan"
                              >
                                <svg
                                  className="h-3 w-3 fill-current"
                                  viewBox="0 0 24 24"
                                >
                                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                                </svg>
                                Terlapor WA ({aWaReports.length})
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1 text-xs text-ink-muted">
                            {ACTIVITY_STATUS[a.status]} ·{" "}
                            {ACTIVITY_FREQUENCY[a.frequency || "daily"]} ·{" "}
                            {fnName(a.kpiFunctionId)}
                            {a.scoreIndicatorId
                              ? ` · ${scoreRuleLabel(a.scoreIndicatorId)}`
                              : ""}{" "}
                            ·{" "}
                            {staffName(a.assigneeStaffId)}
                            {collaboratorLabel(a.collaboratorStaffIds)
                              ? ` · terlibat: ${collaboratorLabel(a.collaboratorStaffIds)}`
                              : ""}
                            {a.activityDate
                              ? ` · ${new Date(a.activityDate).toLocaleDateString("id-ID")}`
                              : ""}
                            {formatTimeRange(a.startTime, a.endTime)
                              ? ` · ${formatTimeRange(a.startTime, a.endTime)}`
                              : ""}
                            {a.priority ? ` · ${a.priority}` : ""}
                            {a.photoUrls?.length
                              ? ` · ${a.photoUrls.length} foto`
                              : ""}
                            {a.documents?.length
                              ? ` · ${a.documents.length} dokumen`
                              : ""}
                          </p>
                          {currentDept?.code === "IT" &&
                          activityCompanyName(a.description) ? (
                            <p className="mt-1 text-xs text-ink-muted">
                              Company: {activityCompanyName(a.description)}
                            </p>
                          ) : null}
                          {currentDept?.code === "IT" && activityRemark(a.description) ? (
                            <p className="mt-1 whitespace-pre-wrap text-xs text-ink-muted">
                              Remarks: {activityRemark(a.description)}
                            </p>
                          ) : null}
                          <p className="mt-1 text-[11px] text-ink-muted">
                            Klik untuk buka halaman detail
                          </p>
                        </Link>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setTargetWaActivityId(a.id);
                              setTab("lapor_wa");
                              const next = withDept(new URLSearchParams());
                              next.set("tab", "lapor_wa");
                              router.push(`/kpi/departments?${next.toString()}`, {
                                scroll: false,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                            title="Upload screenshot WhatsApp laporan ke pimpinan untuk kegiatan ini"
                          >
                            + Lapor WA
                          </button>
                          <Link
                            href={`/kpi/activities/${a.id}`}
                            className="text-xs text-ink-muted hover:underline"
                          >
                            Lihat
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              openActivityForm(a);
                            }}
                            className="text-xs text-brand hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem("activities", a.id)}
                            className="text-xs text-danger hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                      })
                    )}
                  </div>
                  );
                })
              )}
              {activityListOrdered.length > ACTIVITY_LIST_PAGE_SIZE ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 print:hidden">
                  <p className="text-xs text-ink-muted">
                    Halaman {activityListCurrentPage} dari {activityListPageCount}
                    {" · "}
                    {activityListStart + 1}–
                    {Math.min(
                      activityListStart + ACTIVITY_LIST_PAGE_SIZE,
                      activityListOrdered.length,
                    )}{" "}
                    dari {activityListOrdered.length}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={activityListCurrentPage <= 1}
                      onClick={() => setActivityListPage(1)}
                      className="rounded-lg border border-line px-2.5 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Halaman awal"
                      title="Halaman awal"
                    >
                      «
                    </button>
                    <button
                      type="button"
                      disabled={activityListCurrentPage <= 1}
                      onClick={() =>
                        setActivityListPage(Math.max(1, activityListCurrentPage - 1))
                      }
                      className="rounded-lg border border-line px-2.5 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Halaman sebelumnya"
                      title="Halaman sebelumnya"
                    >
                      ‹
                    </button>
                    {Array.from(
                      { length: activityListPageCount },
                      (_, index) => index + 1,
                    ).map((page) => (
                      <button
                        key={page}
                        type="button"
                        onClick={() => setActivityListPage(page)}
                        className={`min-w-8 rounded-lg px-2 py-1.5 text-xs font-medium ${
                          page === activityListCurrentPage
                            ? "bg-brand text-white"
                            : "border border-line hover:bg-bg"
                        }`}
                      >
                        {page}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={activityListCurrentPage >= activityListPageCount}
                      onClick={() =>
                        setActivityListPage(
                          Math.min(
                            activityListPageCount,
                            activityListCurrentPage + 1,
                          ),
                        )
                      }
                      className="rounded-lg border border-line px-2.5 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Halaman berikutnya"
                      title="Halaman berikutnya"
                    >
                      ›
                    </button>
                    <button
                      type="button"
                      disabled={activityListCurrentPage >= activityListPageCount}
                      onClick={() => setActivityListPage(activityListPageCount)}
                      className="rounded-lg border border-line px-2.5 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Halaman akhir"
                      title="Halaman akhir"
                    >
                      »
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
            ) : null}
          </div>
        ) : null}

        {tab === "lapor_wa" ? (
          <WaReportWorkspace
            departmentId={deptId}
            departments={departments}
            activities={activities}
            projects={projects}
            staff={staff}
            managerStaffIds={managerStaffIds}
            sessionUser={sessionUser}
            reports={waReports}
            onReportsChange={setWaReports}
            staffLimited={staffLimited}
            preselectedActivityId={targetWaActivityId}
            onClearPreselectedActivity={() => setTargetWaActivityId(null)}
          />
        ) : null}

        
{tab === "penilaian" ? (
          <div className="space-y-4 p-4">
            <div className="rounded-xl border border-brand/20 bg-brand-soft/40 p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">Skor otomatis (Master Fungsi KPI)</h3>
                    <button
                      type="button"
                      onClick={() => openRuleView(null)}
                      className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium hover:border-brand hover:text-brand"
                    >
                      Lihat aturan skor departemen
                    </button>
                    <button
                      type="button"
                      disabled={recalculating}
                      onClick={() => void recalculateScores()}
                      className="rounded-lg bg-brand px-2.5 py-1 text-xs font-medium text-white disabled:opacity-60"
                    >
                      {recalculating ? "Menghitung ulang..." : "Hitung ulang skor"}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    {hasScoreRules
                      ? "Prioritas: capaian indikator (absensi, tiket, dan kegiatan otomatis) → penilaian manual → rata-rata kegiatan fungsi."
                      : "Filter per departemen & karyawan. Penilaian manual dipakai jika ada; selain itu kegiatan (Selesai tepat waktu 100% · Selesai lewat target 75% · Berjalan 50%) / absensi."}{" "}
                    Skor sudah dihitung otomatis saat data berubah. Tombol ini
                    menghitung ulang sekarang jika ada perubahan yang belum masuk.
                  </p>
                  {recalcMessage ? (
                    <p className="mt-1 text-xs text-brand">{recalcMessage}</p>
                  ) : null}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm text-ink-muted">
                    Capaian tertimbang · {autoScores.scopeLabel}
                  </p>
                  <p className="mt-0.5 text-4xl font-semibold leading-none text-brand">
                    {autoScores.weightUsed > 0
                      ? formatScore(autoScores.overallPercent)
                      : "—"}
                    {autoScores.weightUsed > 0 &&
                    kpiGrade(autoScores.overallPercent) ? (
                      <span className="ml-2 align-middle text-2xl">
                        {kpiGrade(autoScores.overallPercent)?.letter}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1.5 text-sm text-ink-muted">
                    Sebelum syarat ambang · bobot terpakai {autoScores.weightUsed}%
                    {autoScores.total > 0
                      ? ` · kegiatan ${autoScores.done}/${autoScores.total}`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-4">
                {autoScores.groups.map((group) => (
                  <div
                    key={group.code}
                    className="rounded-xl border border-line bg-surface px-3 py-2"
                  >
                    <p className="text-xs font-semibold">
                      {group.code} — {group.name}
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      {group.subtitle} · {group.weightPercent}%
                    </p>
                    <p className="mt-1 text-lg font-semibold text-brand">
                      {group.score == null ? "—" : group.score}
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      {group.functionCount === 0
                        ? "Belum ada fungsi"
                        : `${group.functionCount} fungsi`}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <label className="text-sm">
                  <span className="text-xs text-ink-muted">Departemen</span>
                  <select
                    className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
                    value={deptId}
                    disabled={staffLimited || departments.length <= 1}
                    onChange={(e) => {
                      const nextDept = e.target.value;
                      setDeptId(nextDept);
                      setScoreStaffId("all");
                      const next = new URLSearchParams(searchParams.toString());
                      next.set("dept", nextDept);
                      router.replace(`/kpi/departments?${next.toString()}`, {
                        scroll: false,
                      });
                    }}
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="text-xs text-ink-muted">Karyawan</span>
                  <select
                    className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
                    value={scoreStaffId}
                    onChange={(e) => setScoreStaffId(e.target.value)}
                  >
                    <option value="all">Semua karyawan (agregat dept)</option>
                    {kpiDeptStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.employeeCode})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="text-xs text-ink-muted">Periode</span>
                  <select
                    className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
                    value={scorePeriod}
                    onChange={(e) => setScorePeriod(e.target.value)}
                  >
                    <option value="all">Semua periode</option>
                    {scorePeriods.map((p) => (
                      <option key={p} value={p}>
                        {formatDisciplinePeriodLabel(p)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-3">
                <WorkKpiScorePanel
                  jobs={workKpiJobs}
                  scopeLabel={
                    scoreStaffId === "all"
                      ? "Seluruh departemen."
                      : `${kpiDeptStaff.find((member) => member.id === scoreStaffId)?.name || "Karyawan"}.`
                  }
                />
              </div>

              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <div className="rounded-xl border border-line bg-surface p-3">
                  <p className="text-sm font-semibold">
                    Kegiatan{" "}
                    {scoreStaffId === "all"
                      ? "departemen"
                      : kpiDeptStaff.find((member) => member.id === scoreStaffId)
                          ?.name || "karyawan"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    Kegiatan yang menjadi PIC. Selesai tepat waktu 100%, selesai lewat target 75%, berjalan 50%.
                  </p>
                  {scoreActivityInfo.own.length === 0 ? (
                    <p className="mt-2 text-xs text-ink-muted">
                      Belum ada kegiatan pada filter ini.
                    </p>
                  ) : (
                    <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto">
                      {scoreActivityInfo.own.map((activity) => (
                        <li key={activity.id}>
                          <Link
                            href={`/kpi/activities/${activity.id}`}
                            className="block rounded-lg border border-line px-3 py-2 hover:border-brand"
                          >
                            <p className="text-sm font-medium">{activity.title}</p>
                            <p className="mt-0.5 text-[11px] text-ink-muted">
                              {ACTIVITY_STATUS[activity.status]}
                              {activity.activityDate
                                ? ` · ${new Date(activity.activityDate).toLocaleDateString("id-ID")}`
                                : ""}
                              {` · PIC ${staffName(activity.assigneeStaffId)}`}
                              {collaboratorLabel(activity.collaboratorStaffIds)
                                ? ` · terlibat: ${collaboratorLabel(activity.collaboratorStaffIds)}`
                                : ""}
                            </p>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="rounded-xl border border-line bg-surface p-3">
                  <p className="text-sm font-semibold">
                    Kerjasama dengan karyawan departemen lain
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    Kegiatan departemen lain yang melibatkan{" "}
                    {scoreStaffId === "all"
                      ? "karyawan departemen ini"
                      : "karyawan ini"}
                    . Capaiannya ikut dihitung ke KPI.
                  </p>
                  {scoreActivityInfo.collab.length === 0 ? (
                    <p className="mt-2 text-xs text-ink-muted">
                      Belum ada kerjasama pada filter ini.
                    </p>
                  ) : (
                    <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto">
                      {scoreActivityInfo.collab.map((activity) => {
                        const dept = allDepartments.find(
                          (item) => item.id === activity.departmentId,
                        );
                        return (
                          <li key={activity.id}>
                            <Link
                              href={`/kpi/activities/${activity.id}`}
                              className="block rounded-lg border border-line px-3 py-2 hover:border-brand"
                            >
                              <p className="text-sm font-medium">
                                {activity.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-ink-muted">
                                {dept ? `${dept.code} · ` : ""}
                                {ACTIVITY_STATUS[activity.status]}
                                {activity.activityDate
                                  ? ` · ${new Date(activity.activityDate).toLocaleDateString("id-ID")}`
                                  : ""}
                                {` · PIC ${staffName(activity.assigneeStaffId)}`}
                                {collaboratorLabel(activity.collaboratorStaffIds)
                                  ? ` · terlibat: ${collaboratorLabel(activity.collaboratorStaffIds)}`
                                  : ""}
                              </p>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>

              {hasScoreRules && !canInputActuals ? (
                <p className="mt-3 rounded-lg border border-line bg-surface/80 px-3 py-2 text-xs text-ink-muted">
                  Indikator tiket (SLA, response, satisfaction, non-repeat)
                  dan kegiatan (Backup, Patch, dll.) terisi otomatis. Pilih{" "}
                  <strong>satu karyawan</strong> dan{" "}
                  <strong>satu periode</strong> untuk melihat detail / isi
                  indikator manual.
                </p>
              ) : null}

              {canInputActuals ? (
                <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold">
                        Input capaian indikator
                      </h4>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {autoScores.selectedStaff?.name} ·{" "}
                        {formatDisciplinePeriodLabel(scorePeriod)}. Absensi,
                        tiket, dan kegiatan terisi otomatis. Simpan untuk
                        indikator manual.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void saveIndicatorActuals()}
                      className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                    >
                      {saving ? "Menyimpan…" : "Simpan capaian"}
                    </button>
                  </div>
                  <div className="space-y-4">
                    {functions.map((fn) => {
                      const scoreStaff = staff.find(
                        (member) => member.id === scoreStaffId,
                      );
                      const inds = indicatorsForStaffFunction(
                        deptIndicators,
                        fn.id,
                        scoreStaff?.jabatanId,
                        jabatanOwnsScoreSheet(
                          deptIndicators,
                          scoreStaff?.jabatanId,
                        ),
                      );
                      if (inds.length === 0) return null;
                      return (
                        <div key={fn.id}>
                          <p className="mb-2 text-xs font-semibold text-brand">
                            {fn.name}{" "}
                            <span className="font-normal text-ink-muted">
                              ({fn.weightPercent}%)
                            </span>
                          </p>
                          <div className="overflow-x-auto rounded-lg border border-line">
                            <table className="w-full min-w-[480px] text-left text-sm">
                              <thead>
                                <tr className="border-b border-line bg-bg-elevated/60 text-[11px] uppercase text-ink-muted">
                                  <th className="px-3 py-2 font-medium">
                                    Indikator
                                  </th>
                                  <th className="px-3 py-2 font-medium">
                                    Bobot
                                  </th>
                                  <th className="px-3 py-2 font-medium">
                                    Target angka
                                  </th>
                                  <th className="px-3 py-2 font-medium">
                                    Realisasi
                                  </th>
                                  <th className="px-3 py-2 font-medium">
                                    Skor
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {inds.map((ind) => {
                                  const target =
                                    ind.config.defaultTarget ?? null;
                                  const readonly =
                                    ind.metricType === "attendance" ||
                                    isTicketSourcedIndicator(ind) ||
                                    isActivitySourcedIndicator(ind) ||
                                    isMeetingScheduleIndicator(ind) ||
                                    isWorkReportIndicator(ind);
                                  const srcBadge = dataSourceBadgeLabel(
                                    ind.metricType,
                                    ind.config,
                                  );
                                  return (
                                    <tr
                                      key={ind.id}
                                      className="border-b border-line last:border-0"
                                    >
                                      <td className="px-3 py-2">
                                        <p className="font-medium">
                                          {ind.config.code
                                            ? `${ind.config.code} · `
                                            : ""}
                                          {ind.name}
                                        </p>
                                        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-ink-muted">
                                          <span
                                            className={
                                              srcBadge.kind === "manual"
                                                ? "text-ink-muted"
                                                : srcBadge.wired
                                                  ? "text-ok"
                                                  : "text-warn"
                                            }
                                          >
                                            {srcBadge.label}
                                          </span>
                                          <span>·</span>
                                          <span>
                                            {METRIC_TYPE_LABEL[ind.metricType]}
                                          </span>
                                        </p>
                                      </td>
                                      <td className="px-3 py-2 text-ink-muted">
                                        {ind.weightPercent}%
                                      </td>
                                      <td className="px-3 py-2 text-ink-muted">
                                        {ind.metricType === "ratio" ? (
                                          <input
                                            type="number"
                                            step="any"
                                            disabled={readonly || saving}
                                            className="w-24 rounded-lg border border-line bg-bg px-2 py-1.5 text-sm disabled:opacity-70"
                                            value={targetDrafts[ind.id] ?? ""}
                                            placeholder={
                                              ind.config.defaultTarget != null
                                                ? String(ind.config.defaultTarget)
                                                : "wajib"
                                            }
                                            onChange={(e) =>
                                              setTargetDrafts((prev) => ({
                                                ...prev,
                                                [ind.id]: e.target.value,
                                              }))
                                            }
                                          />
                                        ) : target != null ? (
                                          target
                                        ) : (
                                          "—"
                                        )}
                                      </td>
                                      <td className="px-3 py-2">
                                        <input
                                          type="number"
                                          step="any"
                                          disabled={readonly || saving}
                                          className="w-28 rounded-lg border border-line bg-bg px-2 py-1.5 text-sm disabled:opacity-70"
                                          value={actualDrafts[ind.id] ?? ""}
                                          onChange={(e) =>
                                            setActualDrafts((prev) => ({
                                              ...prev,
                                              [ind.id]: e.target.value,
                                            }))
                                          }
                                          placeholder={
                                            ind.metricType === "weighted_leaf"
                                              ? "0–100"
                                              : "nilai"
                                          }
                                        />
                                      </td>
                                      <td className="px-3 py-2 font-medium">
                                        {(() => {
                                          const rawActual = actualDrafts[ind.id]?.trim();
                                          const actual =
                                            rawActual === "" || rawActual == null
                                              ? null
                                              : Number(rawActual);
                                          const rawTarget = targetDrafts[ind.id]?.trim();
                                          const targetOverride =
                                            rawTarget === "" || rawTarget == null
                                              ? null
                                              : Number(rawTarget);
                                          if (
                                            !indicatorScoreCounts(
                                              ind,
                                              actual,
                                              targetOverride,
                                            )
                                          ) {
                                            return (
                                              <span className="text-xs font-normal text-ink-muted">
                                                {actual != null &&
                                                ind.metricType === "ratio"
                                                  ? "isi target"
                                                  : "—"}
                                              </span>
                                            );
                                          }
                                          return formatScore(
                                            computeIndicatorScore(
                                              ind,
                                              actual,
                                              targetOverride,
                                            ),
                                          );
                                        })()}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {canInputActuals ? (
                <KpiAmbangPanel
                  staffId={scoreStaffId}
                  periodLabel={scorePeriod}
                  checkedBy={assessorName}
                />
              ) : null}

              {autoScores.rows.length === 0 ? (
                <p className="mt-3 text-sm text-ink-muted">
                  Belum ada fungsi KPI aktif di master.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="rounded-xl border border-line bg-bg-elevated/50 px-3 py-2.5 text-xs text-ink-muted">
                    <p className="font-medium text-ink">
                      Arti kolom Sumber — klik tombol untuk lihat rumus
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(
                        [
                          "tiket",
                          "indikator",
                          "absensi",
                          "kegiatan",
                          "manual",
                        ] as const
                      ).map((key) => {
                        const meta = SCORE_SOURCE_META[key];
                        const active = openSourceFormula === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            title={meta.hint}
                            aria-expanded={active}
                            onClick={() =>
                              setOpenSourceFormula((prev) =>
                                prev === key ? null : key,
                              )
                            }
                            className={`rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium transition ${meta.className} ${
                              active
                                ? "ring-2 ring-offset-1 ring-offset-bg-elevated"
                                : "hover:opacity-90"
                            }`}
                          >
                            <span className="block">{meta.label}</span>
                            <span className="mt-0.5 block text-[10px] font-normal opacity-80">
                              {active ? "Tutup rumus" : "Lihat rumus"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {openSourceFormula ? (
                      <div className="mt-3 rounded-lg border border-line bg-surface px-3 py-2.5">
                        <p className="font-semibold text-ink">
                          Rumus · {SCORE_SOURCE_META[openSourceFormula].label}
                        </p>
                        <p className="mt-1 leading-snug">
                          {SCORE_SOURCE_META[openSourceFormula].hint}
                        </p>
                        <ul className="mt-2 space-y-1">
                          {SCORE_SOURCE_META[openSourceFormula].formula.map(
                            (line, i) => (
                              <li
                                key={i}
                                className="border-l-2 border-brand/25 pl-2 leading-snug"
                              >
                                {line}
                              </li>
                            ),
                          )}
                        </ul>
                        <p className="mt-2 text-[11px] text-ink-muted">
                          Detail per fungsi (bobot indikator &amp; skala) ada di{" "}
                          <strong>Rumus penilaian</strong> pada baris tabel —
                          bisa dibuka/ditutup.
                        </p>
                      </div>
                    ) : null}
                    <p className="mt-2 border-t border-line pt-2 font-medium text-ink">
                      Skor indikator = realisasi ÷ target × 100, maksimal 100. Skor fungsi = rata-rata indikator yang sudah ada nilainya. Nilai akhir = Σ (skor fungsi × bobot MAJU) ÷ Σ bobot yang terpakai. Huruf: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, E di bawah 60.
                    </p>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-line bg-bg-elevated/70 text-xs text-ink-muted uppercase">
                        <th className="py-2 pr-3 pl-4 font-medium">Fungsi</th>
                        <th className="px-3 py-2 font-medium">Bobot</th>
                        <th className="px-3 py-2 font-medium">Sumber</th>
                        <th className="px-3 py-2 font-medium">Detail</th>
                        <th className="px-3 py-2 font-medium">% Capaian</th>
                        <th className="px-3 py-2 font-medium">
                          Skor
                          <span className="mt-0.5 block font-normal normal-case text-[10px]">
                            capaian × bobot
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupKpiFunctions(autoScores.rows, majuGroups).map(({ group, items }) => (
                        <Fragment key={group.code}>
                          <tr className="border-b border-line bg-bg-elevated/80">
                            <td colSpan={6} className="py-2 pr-3 pl-4 text-sm font-semibold normal-case">
                              {group.code} — {group.name}
                              <span className="ml-2 font-normal text-ink-muted">
                                {group.subtitle} · bobot grup {group.weightPercent}%
                                {items.length === 0 ? " · belum ada fungsi" : ""}
                              </span>
                            </td>
                          </tr>
                          {items.map((r) => {
                        const srcMeta =
                          SCORE_SOURCE_META[
                            r.source as keyof typeof SCORE_SOURCE_META
                          ] ?? SCORE_SOURCE_META.kegiatan;
                        return (
                        <tr
                          key={r.id}
                          className="cursor-pointer border-b border-line transition hover:bg-brand-soft/40"
                          onClick={() =>
                            router.push(`/kpi/assessments/${r.id}`)
                          }
                          title="Buka halaman riwayat penilaian fungsi ini"
                        >
                          <td className="py-2.5 pr-3 pl-4">
                            <p className="font-medium text-brand underline-offset-2 hover:underline">
                              {r.name}
                            </p>
                            {r.focus ? (
                              <p className="mt-0.5 max-w-xs text-xs font-normal leading-snug text-ink-muted normal-case">
                                {r.focus}
                              </p>
                            ) : null}
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                openRuleView(r.id);
                              }}
                              className="mt-2 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold normal-case text-ink hover:border-brand hover:text-brand"
                            >
                              Lihat aturan
                            </button>
                            {r.formulaSummary ? (
                              <details
                                className="mt-2 max-w-lg rounded-lg border border-line/80 bg-surface/80 px-2.5 py-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <summary className="cursor-pointer text-[11px] font-semibold text-ink hover:text-brand">
                                  Rumus penilaian
                                </summary>
                                <p className="mt-1.5 text-[11px] leading-snug text-ink-muted">
                                  {r.formulaSummary}
                                </p>
                                <ul className="mt-1.5 space-y-1 text-[11px] leading-snug text-ink-muted">
                                  {r.formulaLines.map((line, i) => (
                                    <li key={i} className="border-l-2 border-brand/20 pl-2">
                                      {line}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5">{r.weight}%</td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              title={`Klik untuk rumus: ${srcMeta.hint}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                const key = (r.source in SCORE_SOURCE_META
                                  ? r.source
                                  : "kegiatan") as ScoreSourceKey;
                                setOpenSourceFormula((prev) =>
                                  prev === key ? null : key,
                                );
                              }}
                              className={`inline-flex flex-col gap-0.5 rounded-md px-2 py-1 text-left text-[11px] font-medium transition hover:opacity-90 ${srcMeta.className}`}
                            >
                              <span>{srcMeta.label}</span>
                              <span className="text-[10px] font-normal opacity-80 normal-case">
                                Lihat rumus
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-ink-muted">
                            {r.detail}
                          </td>
                          <td className="px-3 py-2.5">
                            {r.score == null ? (
                              <span className="text-ink-muted">—</span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-line">
                                  <div
                                    className="h-full rounded-full bg-brand"
                                    style={{
                                      width: `${Math.min(100, r.percent)}%`,
                                    }}
                                  />
                                </div>
                                <span className="font-medium">
                                  {formatScore(r.percent)}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {r.score == null ? (
                              <span className="text-ink-muted">—</span>
                            ) : (
                              <>
                                <span
                                  className={`font-semibold ${
                                    r.score >= 80
                                      ? "text-ok"
                                      : r.score >= 50
                                        ? "text-warn"
                                        : r.total === 0 && r.score === 0
                                          ? "text-ink-muted"
                                          : "text-danger"
                                  }`}
                                >
                                  {formatScore(r.contribution, 2)}
                                </span>
                                <span className="mt-0.5 block text-[10px] text-ink-muted">
                                  dari capaian {formatScore(r.score)}
                                </span>
                              </>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                        </Fragment>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-line bg-bg-elevated/80">
                        <td className="py-3 pr-3 pl-4 font-semibold">
                          Total tertimbang
                          <p className="mt-0.5 text-xs font-normal text-ink-muted normal-case">
                            Indikator atau fungsi tanpa nilai tidak dihitung ·{" "}
                            {autoScores.scopeLabel}
                          </p>
                        </td>
                        <td className="px-3 py-3 font-semibold">
                          {autoScores.weightUsed}%
                        </td>
                        <td className="px-3 py-3 text-xs text-ink-muted">—</td>
                        <td className="px-3 py-3 text-xs text-ink-muted">
                          {autoScores.total > 0
                            ? `${autoScores.done}/${autoScores.total} kegiatan`
                            : "—"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-line">
                              <div
                                className="h-full rounded-full bg-brand"
                                style={{
                                  width: `${Math.min(100, autoScores.overallPercent)}%`,
                                }}
                              />
                            </div>
                            <span className="font-semibold">
                              {autoScores.overallPercent}%
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`text-base font-bold ${
                              autoScores.overallPercent >= 80
                                ? "text-ok"
                                : autoScores.overallPercent >= 50
                                  ? "text-warn"
                                  : autoScores.overallPercent === 0
                                    ? "text-ink-muted"
                                    : "text-danger"
                            }`}
                          >
                            {autoScores.overallPercent}
                          </span>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                  <p className="mt-2 px-4 pb-3 text-xs font-semibold text-blue-600">
                    Klik baris fungsi untuk membuka halaman riwayat penilaian.
                  </p>
                </div>
                </div>
              )}
            </div>

            <form
              id="assess-manual-form"
              key={assessFormKey}
              onSubmit={saveAssessment}
              noValidate
              className="max-w-xl space-y-3"
            >
              <h3 className="font-semibold">
                {editingAssessment
                  ? "Edit penilaian manual"
                  : "Input penilaian manual"}
              </h3>
              <p className="text-xs text-ink-muted">
                Dept sendiri selalu boleh dinilai. Dept lain hanya staf yang
                diizinkan admin di User &amp; Role. Wajib: periode, fungsi KPI,
                skor.
              </p>
              {assessMessage ? (
                <p className="rounded-xl bg-ok-soft px-3 py-2 text-sm text-ok">
                  {assessMessage}
                </p>
              ) : null}
              {error && tab === "penilaian" ? (
                <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              ) : null}
              {weightedScore != null && latestPeriod ? (
                <p className="rounded-xl bg-bg-elevated px-3 py-2 text-sm text-ink-muted">
                  Skor manual tertimbang periode{" "}
                  <strong>{formatDisciplinePeriodLabel(latestPeriod)}</strong>:{" "}
                  <strong>{weightedScore.toFixed(1)}</strong> / 100
                </p>
              ) : null}
              <label className="block text-sm">
                <span className="text-xs text-ink-muted">
                  Departemen yang dinilai
                </span>
                <select
                  value={assessDeptId}
                  onChange={(e) => {
                    setAssessDeptId(e.target.value);
                    setAssessStaffId("");
                    setAssessMessage(null);
                    if (editingAssessment) {
                      setEditingAssessment(null);
                      setAssessFormKey((k) => k + 1);
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                >
                  {assessDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                      {assessorHomeDepartmentId &&
                      d.id === assessorHomeDepartmentId
                        ? " · dept Anda"
                        : ""}
                    </option>
                  ))}
                </select>
                {!assessmentUnrestricted ? (
                  <span className="mt-1 block text-[11px] text-ink-muted">
                    Lintas dept: hanya staf yang diizinkan. Agregat dept hanya
                    untuk dept sendiri.
                  </span>
                ) : null}
              </label>
              <label className="block text-sm">
                <span className="text-xs text-ink-muted">Periode</span>
                <select
                  key={`period-${scorePeriod}-${assessDeptId}-${editingAssessment?.id ?? "new"}`}
                  name="periodLabel"
                  required
                  defaultValue={
                    editingAssessment?.periodLabel || defaultAssessPeriod
                  }
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                >
                  <option value="" disabled>
                    Pilih periode
                  </option>
                  {assessmentPeriodOptions.map((p) => (
                    <option key={p} value={p}>
                      {formatDisciplinePeriodLabel(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-xs text-ink-muted">Fungsi KPI</span>
                <select
                  key={`fn-${assessDeptId}-${editingAssessment?.id ?? "new"}`}
                  name="kpiFunctionId"
                  required
                  defaultValue={editingAssessment?.kpiFunctionId || ""}
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                >
                  <option value="">Pilih fungsi KPI</option>
                  {assessFunctions.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.weightPercent}%)
                    </option>
                  ))}
                </select>
                {assessFunctions.length === 0 ? (
                  <span className="mt-1 block text-xs text-danger">
                    Belum ada fungsi aktif di departemen ini.
                  </span>
                ) : null}
              </label>
              <label className="block text-sm">
                <span className="text-xs text-ink-muted">
                  Karyawan / manager yang dinilai
                </span>
                <select
                  value={assessStaffId}
                  onChange={(e) => setAssessStaffId(e.target.value)}
                  required={!canAssessDeptAggregate}
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                >
                  {canAssessDeptAggregate ? (
                    <option value="">
                      Penilaian departemen (bukan individu)
                    </option>
                  ) : (
                    <option value="">Pilih karyawan</option>
                  )}
                  {assessStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.position ? ` · ${s.position}` : ""}
                      {managerStaffSet.has(s.id) ? " · Manager" : ""}
                      {` (${s.employeeCode})`}
                    </option>
                  ))}
                </select>
                {!canAssessDeptAggregate ? (
                  <span className="mt-1 block text-[11px] text-ink-muted">
                    Dept lain: wajib pilih individu yang diizinkan.
                  </span>
                ) : null}
                {!assessmentUnrestricted &&
                canAssessDeptAggregate &&
                assessStaff.length === 0 ? (
                  <span className="mt-1 block text-[11px] text-ink-muted">
                    Belum ada staf aktif di dept ini (selain admin).
                  </span>
                ) : null}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-sm">
                  <span className="text-xs text-ink-muted">Skor 0–100</span>
                  <input
                    name="score"
                    type="number"
                    required
                    min={0}
                    max={100}
                    step={0.1}
                    defaultValue={editingAssessment?.score ?? ""}
                    placeholder="Mis. 85"
                    className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-xs text-ink-muted">Target</span>
                  <input
                    name="targetScore"
                    type="number"
                    min={0}
                    max={100}
                    defaultValue={editingAssessment?.targetScore ?? 100}
                    placeholder="Target"
                    className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                  />
                </label>
              </div>
              <label className="block text-sm">
                <span className="text-xs text-ink-muted">Catatan penilaian</span>
                <textarea
                  name="notes"
                  rows={2}
                  defaultValue={editingAssessment?.notes ?? ""}
                  placeholder="Opsional"
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={saving || assessFunctions.length === 0}
                  className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                >
                  {saving
                    ? "Menyimpan..."
                    : editingAssessment
                      ? "Perbarui penilaian"
                      : "Simpan penilaian"}
                </button>
                {editingAssessment ? (
                  <button
                    type="button"
                    onClick={cancelEditAssessment}
                    className="rounded-xl border border-line px-4 py-2 text-sm"
                  >
                    Batal
                  </button>
                ) : null}
              </div>

              {assessments.filter((a) => a.departmentId === assessDeptId)
                .length > 0 ? (
                <div className="rounded-xl border border-line pt-2">
                  <p className="px-3 py-2 text-xs font-medium tracking-wide text-ink-muted uppercase">
                    Penilaian manual terbaru
                  </p>
                  <ul className="divide-y divide-line">
                    {assessments
                      .filter((a) => a.departmentId === assessDeptId)
                      .slice(0, 8)
                      .map((a) => {
                        const fn =
                          initialFunctions.find((f) => f.id === a.kpiFunctionId)
                            ?.name || "Fungsi";
                        const who =
                          assessStaff.find((s) => s.id === a.staffId)?.name ||
                          staff.find((s) => s.id === a.staffId)?.name ||
                          "Departemen";
                        return (
                          <li
                            key={a.id}
                            className="flex flex-col gap-2 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <p>
                                <span className="font-medium">{fn}</span>
                                <span className="text-ink-muted">
                                  {" "}
                                  · {who} ·{" "}
                                  {formatDisciplinePeriodLabel(a.periodLabel)}
                                </span>
                              </p>
                              <p className="mt-0.5 text-xs text-ink-muted">
                                Dinilai oleh{" "}
                                <span className="font-medium text-ink">
                                  {a.assessedByName?.trim() || "—"}
                                </span>
                                <span className="ml-2 font-semibold text-brand">
                                  Skor {a.score}
                                </span>
                              </p>
                            </div>
                            <div className="flex shrink-0 gap-2">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => startEditAssessment(a)}
                                className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-bg-elevated disabled:opacity-60"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void deleteAssessment(a)}
                                className="rounded-lg border border-danger/30 px-3 py-1.5 text-xs text-danger hover:bg-danger/5 disabled:opacity-60"
                              >
                                Hapus
                              </button>
                            </div>
                          </li>
                        );
                      })}
                  </ul>
                </div>
              ) : null}
            </form>
          </div>
        ) : null}

        {tab === "kedisiplinan" ? (
          <div className="space-y-4 p-4">
            <p className="text-sm text-ink-muted">
              Skor = rata-rata 4 komponen (masing-masing 25%): kehadiran,
              keterlambatan (target 0 kali), laporan kerja harian (target
              100%), dan pelanggaran aturan. Jam masuk, batas telat, dan jam
              pulang mengikuti Master Jadwal Kerja per departemen. Laporan
              harian dihitung dari Lapor
              WhatsApp: satu laporan per tanggal pada periode{" "}
              <strong>21 s/d 20</strong>, kecuali hari libur. Tingkat
              pelanggaran diisi di Master Absensi.
            </p>

            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="text-sm">
                <span className="text-xs text-ink-muted">Dari tanggal</span>
                <input
                  type="date"
                  value={disciplineFrom}
                  onChange={(e) => setDisciplineFrom(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="text-xs text-ink-muted">Sampai tanggal</span>
                <input
                  type="date"
                  value={disciplineTo}
                  min={disciplineFrom || undefined}
                  onChange={(e) => setDisciplineTo(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const range = defaultDisciplineDates();
                  setDisciplineFrom(range.start);
                  setDisciplineTo(range.end);
                }}
                className="rounded-xl border border-line px-3 py-2 text-sm hover:bg-bg-elevated"
              >
                Periode baku
              </button>
            </div>
            {disciplineRangeError ? (
              <p className="text-sm text-danger">{disciplineRangeError}</p>
            ) : null}
            {disciplineRangeLoading ? (
              <p className="text-xs text-ink-muted">Menghitung skor...</p>
            ) : null}

            {shownDiscipline.length === 0 && !disciplineRangeLoading ? (
              <p className="py-6 text-center text-sm text-ink-muted">
                {disciplineFrom && disciplineTo
                  ? "Tidak ada data absensi pada rentang tanggal ini."
                  : "Belum ada data kedisiplinan untuk departemen ini."}
              </p>
            ) : shownDiscipline.length === 0 ? null : (
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-bg-elevated/70 text-xs text-ink-muted uppercase">
                      <th className="px-3 py-2.5 font-medium">Staf</th>
                      <th className="px-3 py-2.5 font-medium">Periode</th>
                      <th className="px-3 py-2.5 font-medium">Hadir</th>
                      <th className="px-3 py-2.5 font-medium">Absen</th>
                      <th className="px-3 py-2.5 font-medium">Telat</th>
                      <th className="px-3 py-2.5 font-medium">Lembur</th>
                      <th className="px-3 py-2.5 font-medium">Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownDiscipline.map((d) => (
                      <tr key={d.id} className="border-b border-line">
                        <td className="px-3 py-2.5 font-medium">
                          {d.staff?.name ?? "—"}
                        </td>
                        <td className="px-3 py-2.5 text-xs leading-snug">
                          {disciplineRangeRows
                            ? `${formatIsoDateId(disciplineFrom)} – ${formatIsoDateId(disciplineTo)}`
                            : formatDisciplinePeriodLabel(d.periodLabel)}
                        </td>
                        <td className="px-3 py-2.5">
                          {d.presentDays}/{d.workDays}
                        </td>
                        <td className="px-3 py-2.5">{d.absentDays}</td>
                        <td className="px-3 py-2.5">
                          {d.lateCount}x · {d.totalLateMinutes} mnt
                        </td>
                        <td className="px-3 py-2.5">
                          {d.totalOvertimeMinutes} mnt
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`font-semibold ${
                              d.disciplineScore >= 80
                                ? "text-ok"
                                : d.disciplineScore >= 60
                                  ? "text-warn"
                                  : "text-danger"
                            }`}
                          >
                            {d.disciplineScore}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </div>
      {ruleView ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Tutup"
            onClick={() => setRuleView(null)}
          />
          <div className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-line bg-surface shadow-xl">
            <div className="border-b border-line px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">Aturan skor KPI</h3>
                  <p className="mt-1 text-xs text-ink-muted">
                    {deptPrintLabel}
                    {ruleView.functionId
                      ? ` · ${functions.find((item) => item.id === ruleView.functionId)?.name ?? "Fungsi"}`
                      : " · semua fungsi"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRuleView(null)}
                  className="rounded-lg border border-line px-2.5 py-1 text-xs"
                >
                  Tutup
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              {groupKpiFunctions(
                functions.filter(
                  (item) =>
                    !ruleView.functionId || item.id === ruleView.functionId,
                ),
                majuGroups,
              )
                .filter(({ items }) => !ruleView.functionId || items.length > 0)
                .map(({ group, items }) => (
                <section key={group.code}>
                  <p className="text-xs font-semibold text-ink-muted">
                    {group.code} — {group.name}
                    <span className="font-normal">
                      {" "}
                      · bobot grup {group.weightPercent}%
                    </span>
                  </p>
                  {items.length === 0 ? (
                    <p className="mt-2 text-sm text-ink-muted">
                      Belum ada fungsi di grup ini.
                    </p>
                  ) : (
                    items.map((fn) => {
                      const rules = uniqueDepartmentScoreRules(
                        deptIndicators.filter(
                          (indicator) => indicator.kpiFunctionId === fn.id,
                        ),
                      );
                      return (
                        <div
                          key={fn.id}
                          className="mt-2 rounded-xl border border-line px-3 py-3"
                        >
                          <p className="font-medium">
                            {fn.name}
                            <span className="ml-2 text-xs font-normal text-ink-muted">
                              bobot fungsi {fn.weightPercent}%
                            </span>
                          </p>
                          {fn.focus ? (
                            <p className="mt-0.5 text-xs text-ink-muted">{fn.focus}</p>
                          ) : null}
                          {rules.length === 0 ? (
                            <p className="mt-2 text-sm text-ink-muted">
                              Belum ada aturan skor pada fungsi ini.
                            </p>
                          ) : (
                            <ul className="mt-2 space-y-2">
                              {rules.map((indicator) => {
                                const source = dataSourceBadgeLabel(
                                  indicator.metricType,
                                  indicator.config,
                                );
                                return (
                                  <li
                                    key={indicator.id}
                                    className="rounded-lg bg-bg-elevated/70 px-3 py-2"
                                  >
                                    <p className="text-sm font-medium">
                                      {indicator.config.code
                                        ? `${indicator.config.code} · `
                                        : ""}
                                      {indicator.name}
                                    </p>
                                    <p className="mt-0.5 text-xs text-ink-muted">
                                      {jabatanLabel(indicator)} · bobot{" "}
                                      {indicator.weightPercent}% · {source.label}
                                      {indicator.config.defaultTarget != null
                                        ? ` · target ${indicator.config.defaultTarget}${indicator.config.unit ? ` ${indicator.config.unit}` : ""}`
                                        : ""}
                                    </p>
                                    {indicator.description ? (
                                      <p className="mt-1 text-xs leading-snug">
                                        {indicator.description}
                                      </p>
                                    ) : null}
                                    <p className="mt-1 text-xs leading-snug text-ink-muted">
                                      {indicatorRuleText(indicator)}
                                    </p>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      );
                    })
                  )}
                </section>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {scoreRuleOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Tutup"
            onClick={() => setScoreRuleOpen(null)}
          />
          <div className="relative flex max-h-[80vh] w-full max-w-lg flex-col rounded-2xl border border-line bg-surface shadow-xl">
            <div className="border-b border-line px-4 py-3">
              <h3 className="font-semibold">Pilih aturan skor KPI</h3>
              <p className="mt-1 text-xs text-ink-muted">
                Aturan skor{" "}
                {activeScoreRuleDept
                  ? `${activeScoreRuleDept.code} — ${activeScoreRuleDept.name}`
                  : "departemen"}
                . Satu aturan ditampilkan sekali.
              </p>
              <input
                autoFocus
                value={scoreRuleQuery}
                onChange={(event) => setScoreRuleQuery(event.target.value)}
                placeholder="Cari nama aturan atau fungsi..."
                className="mt-3 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 text-sm"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {activeScoreRuleChoices.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-ink-muted">
                  Tidak ada aturan skor untuk departemen ini.
                </p>
              ) : (
                activeScoreRuleChoices.map((indicator) => {
                  const fn = initialFunctions.find(
                    (item) => item.id === indicator.kpiFunctionId,
                  );
                  const selected =
                    indicator.id === activeScoreRuleId ||
                    scoreIndicators.some(
                      (item) =>
                        item.id === activeScoreRuleId &&
                        item.departmentId === indicator.departmentId &&
                        item.name.trim().toLowerCase() ===
                          indicator.name.trim().toLowerCase(),
                    );
                  return (
                    <button
                      key={indicator.id}
                      type="button"
                      onClick={() => {
                        if (scoreRuleOpen === "project") {
                          projectScoreManual.current = true;
                          setProjectScoreAuto(false);
                          setProjectScoreIndicatorId(indicator.id);
                        } else {
                          activityScoreManual.current = true;
                          setActivityScoreAuto(false);
                          setScoreIndicatorId(indicator.id);
                        }
                        setScoreRuleOpen(null);
                      }}
                      className={`mb-1 w-full rounded-xl px-3 py-2 text-left hover:bg-brand-soft ${
                        selected ? "bg-brand-soft" : ""
                      }`}
                    >
                      <p className="text-sm font-medium">
                        {indicator.config.code
                          ? `${indicator.config.code} · `
                          : ""}
                        {indicator.name}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {fn?.name ?? "Fungsi"} · bobot {indicator.weightPercent}%
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
