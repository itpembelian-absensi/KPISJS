import { randomUUID } from "crypto";
import {
  computeDisciplineScore,
  defaultAttendanceFilePath,
  parseAttendanceExcel,
  parseAttendanceExcelBuffer,
  type ExcelAttendanceRow,
} from "./attendance-import";
import { getDb, getMeta, setMeta } from "./db";
import {
  computeDisciplineBreakdown,
  dailyReportCoverage,
  disciplineComponentScore,
  disciplinePartNotes,
  parseViolationLevel,
  resolveDisciplinePart,
  todayIsoJakarta,
  violationLevelLabel,
  worstViolationLevel,
  type DisciplineBreakdown,
  type ViolationLevel,
} from "./discipline-score";
import {
  buildDisciplinePeriodOptions,
  disciplinePeriodFromDate,
  disciplinePeriodRange,
  disciplinePeriodsOverlapping,
  formatDisciplinePeriodLabel,
  resolveDisciplineDeleteRange,
  type DisciplineDeleteUnit,
} from "./discipline-period";
import {
  defaultTalentaSchedule,
  measureTalentaClocks,
  workScheduleMap,
  type TalentaSchedule,
} from "./talenta-schedule";
import { upsertKpiAssessment } from "./kpi-ops";
import {
  ensureDepartmentKpiTemplates,
  listStaff,
} from "./store";
import type {
  AttendancePeriodSummary,
  AttendanceRecord,
  AttendanceStatus,
  StaffMember,
} from "./types";

export {
  disciplinePeriodFromDate,
  disciplinePeriodRange,
  formatDisciplinePeriodLabel,
  resolveDisciplineDeleteRange,
} from "./discipline-period";
export type { DisciplineDeleteUnit } from "./discipline-period";

const DISCIPLINE_FN_NAME = "Kedisiplinan & Kehadiran";

type RecordRow = {
  id: string;
  staff_id: string;
  work_date: string;
  clock_in: string | null;
  clock_out: string | null;
  late_minutes: number;
  early_leave_minutes: number;
  overtime_minutes: number;
  status: string;
  absence_code?: string | null;
  source_file: string;
  imported_at: string;
};

type SummaryRow = {
  id: string;
  staff_id: string;
  period_label: string;
  work_days: number;
  present_days: number;
  absent_days: number;
  late_count: number;
  total_late_minutes: number;
  total_overtime_minutes: number;
  discipline_score: number;
  violation_level: string | null;
  notes: string;
  updated_at: string;
};

function mapRecord(row: RecordRow): AttendanceRecord {
  return {
    id: row.id,
    staffId: row.staff_id,
    workDate: row.work_date,
    clockIn: row.clock_in,
    clockOut: row.clock_out,
    lateMinutes: Number(row.late_minutes) || 0,
    earlyLeaveMinutes: Number(row.early_leave_minutes) || 0,
    overtimeMinutes: Number(row.overtime_minutes) || 0,
    status: row.status as AttendanceStatus,
    absenceCode: row.absence_code || "",
    sourceFile: row.source_file,
    importedAt: row.imported_at,
  };
}

function mapSummary(row: SummaryRow): AttendancePeriodSummary {
  return {
    id: row.id,
    staffId: row.staff_id,
    periodLabel: row.period_label,
    workDays: Number(row.work_days) || 0,
    presentDays: Number(row.present_days) || 0,
    absentDays: Number(row.absent_days) || 0,
    lateCount: Number(row.late_count) || 0,
    totalLateMinutes: Number(row.total_late_minutes) || 0,
    totalOvertimeMinutes: Number(row.total_overtime_minutes) || 0,
    disciplineScore: Number(row.discipline_score) || 0,
    violationLevel: parseViolationLevel(row.violation_level),
    notes: row.notes || "",
    updatedAt: row.updated_at,
  };
}

/**
 * Periode kedisiplinan: tanggal 21 s/d tanggal 20 bulan berikutnya.
 * Label = bulan akhir periode (YYYY-MM), contoh:
 * 21 Mei–20 Jun 2026 → "2026-06"
 */
// period helpers di ./discipline-period.ts

function periodFromDate(isoDate: string): string {
  return disciplinePeriodFromDate(isoDate);
}

/** Fungsi kedisiplinan lama tidak dibuat lagi. Skornya dipasang pada Andal. */
export function ensureDisciplineKpiFunctions() {
  ensureDepartmentKpiTemplates();
}

function getDisciplineFunctionId(departmentId: string): string | null {
  ensureDisciplineKpiFunctions();
  const row = getDb()
    .prepare(
      `SELECT id FROM kpi_functions
       WHERE department_id = ? AND lower(name) = lower(?) LIMIT 1`,
    )
    .get(departmentId, DISCIPLINE_FN_NAME) as { id: string } | undefined;
  return row?.id ?? null;
}

function dailyReportCoverageForStaff(
  staffId: string,
  start: string,
  end: string,
) {
  const db = getDb();
  const holidays = db
    .prepare(
      `SELECT work_date FROM attendance_records
       WHERE staff_id = ? AND work_date >= ? AND work_date <= ?
         AND status = 'holiday'`,
    )
    .all(staffId, start, end) as Array<{ work_date: string }>;
  const reports = db
    .prepare(
      `SELECT r.report_date AS report_date
       FROM kpi_wa_reports r
       INNER JOIN users u ON u.id = r.user_id
       WHERE u.staff_id = ?
         AND substr(r.report_date, 1, 10) >= ?
         AND substr(r.report_date, 1, 10) <= ?`,
    )
    .all(staffId, start, end) as Array<{ report_date: string }>;
  return dailyReportCoverage({
    start,
    end,
    holidayDates: holidays.map((row) => row.work_date),
    reportDates: reports.map((row) => row.report_date),
    asOf: todayIsoJakarta(),
  });
}

export function dailyReportScoreInput(staffId: string, periodLabel: string) {
  if (!/^\d{4}-\d{2}$/.test(periodLabel)) return null;
  const { start, end } = disciplinePeriodRange(periodLabel);
  return dailyReportCoverageForStaff(staffId, start, end);
}

/** Hitung ulang skor kedisiplinan setelah bukti Lapor WhatsApp berubah. */
export function refreshDisciplineAfterWaReport(
  userId: string,
  reportDates: Array<string | null | undefined>,
) {
  const dates = reportDates
    .map((value) => (value || "").slice(0, 10))
    .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value));
  if (!userId || dates.length === 0) return;
  const row = getDb()
    .prepare("SELECT staff_id FROM users WHERE id = ?")
    .get(userId) as { staff_id: string | null } | undefined;
  const staffId = row?.staff_id?.trim();
  if (!staffId) return;
  const periods = [
    ...new Set(dates.map((date) => disciplinePeriodFromDate(date))),
  ];
  rebuildPeriodSummaries([staffId], periods, "Sistem · lapor WhatsApp");
}

function violationKey(staffId: string, period: string) {
  return `${staffId}|${period}`;
}

function readStoredViolationLevel(
  staffId: string,
  period: string,
): ViolationLevel {
  const row = getDb()
    .prepare(
      `SELECT violation_level FROM attendance_period_summaries
       WHERE staff_id = ? AND period_label = ?`,
    )
    .get(staffId, period) as { violation_level: string | null } | undefined;
  return parseViolationLevel(row?.violation_level);
}

function snapshotViolationLevels(): Map<string, ViolationLevel> {
  const rows = getDb()
    .prepare(
      `SELECT staff_id, period_label, violation_level
       FROM attendance_period_summaries`,
    )
    .all() as Array<{
    staff_id: string;
    period_label: string;
    violation_level: string | null;
  }>;
  const saved = new Map<string, ViolationLevel>();
  for (const row of rows) {
    saved.set(
      violationKey(row.staff_id, row.period_label),
      parseViolationLevel(row.violation_level),
    );
  }
  return saved;
}

function violationLevelForRange(
  staffId: string,
  from: string,
  to: string,
): ViolationLevel {
  const periods = disciplinePeriodsOverlapping(from, to);
  if (periods.length === 0) return "none";
  const placeholders = periods.map(() => "?").join(", ");
  const rows = getDb()
    .prepare(
      `SELECT violation_level FROM attendance_period_summaries
       WHERE staff_id = ? AND period_label IN (${placeholders})`,
    )
    .all(staffId, ...periods) as Array<{ violation_level: string | null }>;
  return worstViolationLevel(
    rows.map((row) => parseViolationLevel(row.violation_level)),
  );
}

function rebuildPeriodSummaries(
  staffIds: string[],
  periods: string[],
  assessedByName: string,
  violationOverrides?: Map<string, ViolationLevel>,
) {
  const db = getDb();
  const staffMap = new Map(listStaff().map((s) => [s.id, s]));

  for (const staffId of staffIds) {
    const staff = staffMap.get(staffId);
    if (!staff) continue;
    for (const period of periods) {
      const { start, end } = disciplinePeriodRange(period);
      const rows = db
        .prepare(
          `SELECT * FROM attendance_records
           WHERE staff_id = ? AND work_date >= ? AND work_date <= ?
           ORDER BY work_date`,
        )
        .all(staffId, start, end) as RecordRow[];

      let workDays = 0;
      let presentDays = 0;
      let absentDays = 0;
      let lateCount = 0;
      let totalLateMinutes = 0;
      let totalOvertimeMinutes = 0;

      for (const r of rows) {
        if (r.status === "holiday") continue;
        workDays += 1;
        if (r.status === "present") {
          presentDays += 1;
        } else if (r.status === "absent") {
          absentDays += 1;
        }
        if ((Number(r.late_minutes) || 0) > 0) {
          lateCount += 1;
          totalLateMinutes += Number(r.late_minutes) || 0;
        }
        totalOvertimeMinutes += Number(r.overtime_minutes) || 0;
      }

      if (workDays === 0) {
        clearDisciplinePeriod(staff, period);
        continue;
      }

      const reports = dailyReportCoverageForStaff(staffId, start, end);
      const violationLevel =
        violationOverrides?.get(violationKey(staffId, period)) ??
        readStoredViolationLevel(staffId, period);
      const parts = computeDisciplineBreakdown({
        workDays,
        presentDays,
        absentDays,
        lateCount,
        dailyReportPercent: reports.percent,
        reportRequiredDays: reports.requiredDays,
        reportCoveredDays: reports.coveredDays,
        violationLevel,
      });
      const disciplineScore = parts.total;

      const notes = `Kehadiran ${parts.attendanceScore} (${presentDays}/${workDays}), telat ${lateCount}x skor ${parts.latenessScore}, laporan harian ${parts.dailyReportScore}, pelanggaran ${violationLevelLabel(parts.violationLevel)} skor ${parts.violationScore} · rata-rata 4 komponen · periode ${formatDisciplinePeriodLabel(period)}`;
      const now = new Date().toISOString();
      const existing = db
        .prepare(
          `SELECT id FROM attendance_period_summaries
           WHERE staff_id = ? AND period_label = ?`,
        )
        .get(staffId, period) as { id: string } | undefined;

      if (existing) {
        db.prepare(
          `UPDATE attendance_period_summaries SET
            work_days = ?, present_days = ?, absent_days = ?, late_count = ?,
            total_late_minutes = ?, total_overtime_minutes = ?,
            discipline_score = ?, violation_level = ?, notes = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          workDays,
          presentDays,
          absentDays,
          lateCount,
          totalLateMinutes,
          totalOvertimeMinutes,
          disciplineScore,
          violationLevel,
          notes,
          now,
          existing.id,
        );
      } else {
        db.prepare(
          `INSERT INTO attendance_period_summaries
            (id, staff_id, period_label, work_days, present_days, absent_days,
             late_count, total_late_minutes, total_overtime_minutes,
             discipline_score, violation_level, notes, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          randomUUID(),
          staffId,
          period,
          workDays,
          presentDays,
          absentDays,
          lateCount,
          totalLateMinutes,
          totalOvertimeMinutes,
          disciplineScore,
          violationLevel,
          notes,
          now,
        );
      }

      const fnId = getDisciplineFunctionId(staff.departmentId);
      if (fnId) {
        const existingAssess = db
          .prepare(
            `SELECT id FROM kpi_assessments
             WHERE department_id = ? AND period_label = ?
               AND staff_id = ? AND kpi_function_id = ?`,
          )
          .get(staff.departmentId, period, staffId, fnId) as
          | { id: string }
          | undefined;

        upsertKpiAssessment({
          id: existingAssess?.id,
          departmentId: staff.departmentId,
          periodLabel: period,
          staffId,
          kpiFunctionId: fnId,
          score: disciplineScore,
          targetScore: 100,
          notes,
          assessedByName,
        });
      }
      syncAttendanceIndicatorActuals(staffId, period, parts);
    }
  }
}

function clearDisciplinePeriodByStaffId(staffId: string, period: string) {
  const db = getDb();
  db.prepare(
    `DELETE FROM attendance_period_summaries
     WHERE staff_id = ? AND period_label = ?`,
  ).run(staffId, period);
  db.prepare(
    `DELETE FROM kpi_assessments
     WHERE staff_id = ? AND period_label = ?
       AND kpi_function_id IN (
         SELECT id FROM kpi_functions WHERE lower(name) = lower(?)
       )`,
  ).run(staffId, period, DISCIPLINE_FN_NAME);
  syncAttendanceIndicatorActuals(staffId, period, null);
}

function clearDisciplinePeriod(staff: StaffMember, period: string) {
  clearDisciplinePeriodByStaffId(staff.id, period);
}

type DisciplineIndicatorRow = {
  id: string;
  name: string;
  config_json: string;
  department_id: string;
};

function disciplineIndicatorsForStaff(staffId: string): DisciplineIndicatorRow[] {
  return getDb()
    .prepare(
      `SELECT i.id, i.name, i.config_json, i.department_id
       FROM kpi_score_indicators i
       INNER JOIN staff s ON s.department_id = i.department_id
       INNER JOIN kpi_functions f ON f.id = i.kpi_function_id
       WHERE s.id = ?
         AND f.active = 1
         AND i.active = 1
         AND i.metric_type = 'attendance'
         AND json_extract(i.config_json, '$.disciplinePart') IS NOT NULL
         AND (
           i.jabatan_id IS NULL OR trim(i.jabatan_id) = ''
           OR i.jabatan_id = s.jabatan_id
         )`,
    )
    .all(staffId) as DisciplineIndicatorRow[];
}

function readIndicatorConfig(raw: string): { disciplinePart?: string | null } {
  try {
    const parsed = JSON.parse(raw || "{}") as { disciplinePart?: string | null };
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** Absensi yang sudah tersimpan ditulis ulang ke aturan Andal. */
export function syncStoredDisciplineToScoreRules() {
  const rows = getDb()
    .prepare(
      `SELECT staff_id, period_label, work_days, present_days, absent_days,
              late_count, violation_level
       FROM attendance_period_summaries`,
    )
    .all() as Array<{
    staff_id: string;
    period_label: string;
    work_days: number;
    present_days: number;
    absent_days: number;
    late_count: number;
    violation_level: string;
  }>;
  for (const row of rows) {
    if (!row.staff_id || !/^\d{4}-\d{2}$/.test(row.period_label)) continue;
    const reports = dailyReportScoreInput(row.staff_id, row.period_label);
    const parts = computeDisciplineBreakdown({
      workDays: Number(row.work_days) || 0,
      presentDays: Number(row.present_days) || 0,
      absentDays: Number(row.absent_days) || 0,
      lateCount: Number(row.late_count) || 0,
      dailyReportPercent: reports?.percent,
      reportRequiredDays: reports?.requiredDays,
      reportCoveredDays: reports?.coveredDays,
      violationLevel: parseViolationLevel(row.violation_level),
    });
    syncAttendanceIndicatorActuals(row.staff_id, row.period_label, parts);
  }
}

/** Tulis skor tiap komponen kedisiplinan ke capaian indikator. */
function syncAttendanceIndicatorActuals(
  staffId: string,
  period: string,
  parts: DisciplineBreakdown | null,
) {
  const db = getDb();
  const indicators = disciplineIndicatorsForStaff(staffId);
  const now = new Date().toISOString();

  if (parts == null) {
    const rows = db
      .prepare(
        `SELECT a.id
         FROM kpi_indicator_actuals a
         INNER JOIN kpi_score_indicators i ON i.id = a.indicator_id
         WHERE a.staff_id = ? AND a.period_label = ? AND i.metric_type = 'attendance'`,
      )
      .all(staffId, period) as Array<{ id: string }>;
    const del = db.prepare("DELETE FROM kpi_indicator_actuals WHERE id = ?");
    for (const row of rows) del.run(row.id);
    return;
  }

  const findExisting = db.prepare(
    `SELECT id FROM kpi_indicator_actuals
     WHERE staff_id = ? AND period_label = ? AND indicator_id = ?`,
  );
  const updateActual = db.prepare(
    `UPDATE kpi_indicator_actuals SET
      department_id = ?, actual_value = ?, computed_score = ?, notes = ?,
      updated_by = ?, updated_at = ?
     WHERE id = ?`,
  );
  const insertActual = db.prepare(
    `INSERT INTO kpi_indicator_actuals (
      id, department_id, staff_id, period_label, indicator_id,
      actual_value, target_override, computed_score, notes,
      updated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
  );

  for (const ind of indicators) {
    const part = resolveDisciplinePart({
      name: ind.name,
      config: readIndicatorConfig(ind.config_json),
    });
    const score = disciplineComponentScore(part, parts);
    const notes = disciplinePartNotes(part, parts);
    const existing = findExisting.get(staffId, period, ind.id) as
      | { id: string }
      | undefined;
    if (existing) {
      updateActual.run(
        ind.department_id,
        score,
        score,
        notes,
        "Sistem · kedisiplinan",
        now,
        existing.id,
      );
      continue;
    }
    insertActual.run(
      randomUUID(),
      ind.department_id,
      staffId,
      period,
      ind.id,
      score,
      score,
      notes,
      "Sistem · kedisiplinan",
      now,
      now,
    );
  }
}

export function deleteDisciplineData(input: {
  scope: "staff" | "all";
  staffId?: string;
  departmentId?: string;
  unit: DisciplineDeleteUnit;
  anchor: string;
  assessedByName?: string;
}):
  | {
      deletedRecords: number;
      deletedSummaries: number;
      from: string;
      to: string;
      label: string;
      staffCount: number;
    }
  | { error: string } {
  const range = resolveDisciplineDeleteRange(input.unit, input.anchor);
  if ("error" in range) return range;

  const db = getDb();
  const staffIdFilter = input.staffId?.trim() || "";
  if (input.scope === "staff") {
    if (!staffIdFilter) return { error: "Pilih staf yang datanya akan dihapus." };
  } else if (input.scope !== "all") {
    return { error: "Cakupan hapus tidak dikenal." };
  }

  const departmentId = input.departmentId?.trim() || "";
  let departmentStaffIds: string[] | null = null;
  if (input.scope === "all" && departmentId) {
    departmentStaffIds = listStaff()
      .filter((member) => member.departmentId === departmentId)
      .map((member) => member.id);
    if (departmentStaffIds.length === 0) {
      return { error: "Tidak ada staf di departemen ini." };
    }
  }

  const staffLimit = (): { sql: string; params: string[] } => {
    if (input.scope === "staff") {
      return { sql: " AND staff_id = ?", params: [staffIdFilter] };
    }
    if (departmentStaffIds) {
      const marks = departmentStaffIds.map(() => "?").join(", ");
      return {
        sql: ` AND staff_id IN (${marks})`,
        params: departmentStaffIds,
      };
    }
    return { sql: "", params: [] };
  };

  const targetPeriods =
    input.unit === "period"
      ? [input.anchor.trim()]
      : disciplinePeriodsOverlapping(range.from, range.to);

  const recordLimit = staffLimit();
  const params: string[] = [range.from, range.to, ...recordLimit.params];
  const selectSql = `SELECT staff_id, work_date FROM attendance_records
     WHERE work_date >= ? AND work_date <= ?${recordLimit.sql}`;
  const hits = db.prepare(selectSql).all(...params) as Array<{
    staff_id: string;
    work_date: string;
  }>;

  const periodsByStaff = new Map<string, Set<string>>();
  const addPair = (id: string, period: string) => {
    const periods = periodsByStaff.get(id) ?? new Set<string>();
    periods.add(period);
    periodsByStaff.set(id, periods);
  };
  for (const hit of hits) {
    addPair(hit.staff_id, disciplinePeriodFromDate(hit.work_date));
  }

  // Ringkasan tanpa baris absensi (staf sudah dihapus) tidak ketemu lewat attendance_records.
  if (targetPeriods.length) {
    const placeholders = targetPeriods.map(() => "?").join(", ");
    const summaryLimit = staffLimit();
    const sumParams: string[] = [...targetPeriods, ...summaryLimit.params];
    const sumSql = `SELECT staff_id, period_label FROM attendance_period_summaries
      WHERE period_label IN (${placeholders})${summaryLimit.sql}`;
    const summaryRows = db.prepare(sumSql).all(...sumParams) as Array<{
      staff_id: string;
      period_label: string;
    }>;
    const knownStaff = new Set(listStaff().map((s) => s.id));
    const countInPeriod = db.prepare(
      `SELECT COUNT(*) AS n FROM attendance_records
       WHERE staff_id = ? AND work_date >= ? AND work_date <= ?`,
    );
    for (const row of summaryRows) {
      const { start, end } = disciplinePeriodRange(row.period_label);
      const remaining = countInPeriod.get(row.staff_id, start, end) as {
        n: number;
      };
      const periodFullyCovered = range.from <= start && range.to >= end;
      if (
        !knownStaff.has(row.staff_id) ||
        (remaining?.n || 0) === 0 ||
        periodFullyCovered
      ) {
        addPair(row.staff_id, row.period_label);
      }
    }
  }

  if (hits.length === 0 && periodsByStaff.size === 0) {
    return {
      deletedRecords: 0,
      deletedSummaries: 0,
      from: range.from,
      to: range.to,
      label: range.label,
      staffCount: 0,
    };
  }

  const assessedByName = input.assessedByName || "Hapus data kedisiplinan";
  const staffMap = new Map(listStaff().map((s) => [s.id, s]));
  let deletedSummaries = 0;
  const tx = db.transaction(() => {
    if (hits.length > 0) {
      const deleteLimit = staffLimit();
      const delParams: string[] = [range.from, range.to, ...deleteLimit.params];
      const delSql = `DELETE FROM attendance_records WHERE work_date >= ? AND work_date <= ?${deleteLimit.sql}`;
      db.prepare(delSql).run(...delParams);
    }

    const countInPeriod = db.prepare(
      `SELECT COUNT(*) AS n FROM attendance_records
       WHERE staff_id = ? AND work_date >= ? AND work_date <= ?`,
    );
    const summaryExists = db.prepare(
      `SELECT id FROM attendance_period_summaries
       WHERE staff_id = ? AND period_label = ?`,
    );
    for (const [staffId, periods] of periodsByStaff) {
      const staff = staffMap.get(staffId);
      for (const period of periods) {
        const { start, end } = disciplinePeriodRange(period);
        const remaining = countInPeriod.get(staffId, start, end) as {
          n: number;
        };
        if (!staff || (remaining?.n || 0) === 0) {
          if (summaryExists.get(staffId, period)) deletedSummaries += 1;
          clearDisciplinePeriodByStaffId(staffId, period);
          continue;
        }
        rebuildPeriodSummaries([staffId], [period], assessedByName);
      }
    }
  });
  tx();

  return {
    deletedRecords: hits.length,
    deletedSummaries,
    from: range.from,
    to: range.to,
    label: range.label,
    staffCount: periodsByStaff.size,
  };
}

/** Hitung ulang semua ringkasan dengan periode 21–20 */
export function rebuildAllDisciplineSummaries(
  assessedByName = "Periode disiplin 21–20",
) {
  const db = getDb();
  const savedViolations = snapshotViolationLevels();
  const records = db
    .prepare("SELECT staff_id, work_date FROM attendance_records")
    .all() as Array<{ staff_id: string; work_date: string }>;

  db.prepare("DELETE FROM attendance_period_summaries").run();

  if (records.length === 0) {
    setDisciplinePeriodMode();
    return { staffCount: 0, periods: [] as string[] };
  }

  const staffIds = new Set<string>();
  const periods = new Set<string>();
  for (const r of records) {
    staffIds.add(r.staff_id);
    periods.add(disciplinePeriodFromDate(r.work_date));
  }

  rebuildPeriodSummaries(
    [...staffIds],
    [...periods],
    assessedByName,
    savedViolations,
  );
  setDisciplinePeriodMode();
  return { staffCount: staffIds.size, periods: [...periods].sort() };
}

const DISCIPLINE_PERIOD_META = "discipline_period_mode";
const DISCIPLINE_PARTS_META = "discipline_score_parts";

/** Skor kedisiplinan sekarang hidup di fungsi Andal. Fungsi lama tidak dihidupkan lagi. */
export function ensureDisciplineScoreIndicators() {
  ensureDisciplineKpiFunctions();
  ensureDisciplinePartsFormula();
}

/** Hitung ulang ringkasan sekali setelah skala realisasi dipakai. */
export function ensureDisciplinePartsFormula() {
  if (getMeta(DISCIPLINE_PARTS_META) === "4-bands") return;
  rebuildAllDisciplineSummaries("Skor kedisiplinan skala realisasi");
  setMeta(DISCIPLINE_PARTS_META, "4-bands");
}

function setDisciplinePeriodMode() {
  setMeta(DISCIPLINE_PERIOD_META, "21-20");
}

const TALENTA_SCHEDULE_META = "talenta_schedule_v1";

function scheduleForStaff(
  schedules: Map<string, TalentaSchedule>,
  departmentId: string | undefined,
): TalentaSchedule {
  if (!departmentId) return defaultTalentaSchedule("");
  return schedules.get(departmentId) ?? defaultTalentaSchedule("");
}

/** Hitung ulang telat dan pulang cepat satu departemen setelah jadwal master berubah. */
export function recalculateDepartmentClockMetrics(departmentId: string) {
  const db = getDb();
  const schedule =
    workScheduleMap().get(departmentId) ?? defaultTalentaSchedule("");
  const rows = db
    .prepare(
      `SELECT r.id, r.clock_in, r.clock_out, r.status, r.work_date
       FROM attendance_records r
       INNER JOIN staff s ON s.id = r.staff_id
       WHERE s.department_id = ?`,
    )
    .all(departmentId) as Array<{
    id: string;
    clock_in: string | null;
    clock_out: string | null;
    status: string;
    work_date: string;
  }>;
  const update = db.prepare(
    `UPDATE attendance_records
     SET late_minutes = ?, early_leave_minutes = ?, overtime_minutes = ?
     WHERE id = ?`,
  );
  const staffIds = new Set<string>();
  const periods = new Set<string>();
  const staffRows = db
    .prepare("SELECT id FROM staff WHERE department_id = ?")
    .all(departmentId) as Array<{ id: string }>;
  for (const member of staffRows) staffIds.add(member.id);
  const apply = db.transaction(() => {
    for (const row of rows) {
      const clocks = measureTalentaClocks({
        status: row.status,
        clockIn: row.clock_in,
        clockOut: row.clock_out,
        sheetOvertimeMinutes: null,
        schedule,
      });
      update.run(
        clocks.lateMinutes,
        clocks.earlyLeaveMinutes,
        clocks.overtimeMinutes,
        row.id,
      );
      periods.add(disciplinePeriodFromDate(row.work_date));
    }
  });
  apply();
  if (staffIds.size > 0 && periods.size > 0) {
    rebuildPeriodSummaries([...staffIds], [...periods], "Jadwal kerja");
  }
}

/** Tulis ulang menit telat dan pulang cepat dari jam absen menurut jadwal Talenta. */
export function ensureTalentaScheduleMetrics() {
  if (getMeta(TALENTA_SCHEDULE_META) === "0830-1745-ot60") return;
  const db = getDb();
  const schedules = workScheduleMap();
  const staffDepartment = new Map(
    (
      db.prepare("SELECT id, department_id FROM staff").all() as Array<{
        id: string;
        department_id: string;
      }>
    ).map((member) => [member.id, member.department_id] as const),
  );
  const rows = db
    .prepare(
      `SELECT id, staff_id, clock_in, clock_out, status FROM attendance_records`,
    )
    .all() as Array<{
    id: string;
    staff_id: string;
    clock_in: string | null;
    clock_out: string | null;
    status: string;
  }>;
  const update = db.prepare(
    `UPDATE attendance_records
     SET late_minutes = ?, early_leave_minutes = ?, overtime_minutes = ?
     WHERE id = ?`,
  );
  const apply = db.transaction(() => {
    for (const row of rows) {
      const clocks = measureTalentaClocks({
        status: row.status,
        clockIn: row.clock_in,
        clockOut: row.clock_out,
        sheetOvertimeMinutes: null,
        schedule: scheduleForStaff(schedules, staffDepartment.get(row.staff_id)),
      });
      update.run(
        clocks.lateMinutes,
        clocks.earlyLeaveMinutes,
        clocks.overtimeMinutes,
        row.id,
      );
    }
  });
  apply();
  setMeta(TALENTA_SCHEDULE_META, "0830-1745-ot60");
  if (rows.length > 0) rebuildAllDisciplineSummaries("Jadwal Talenta");
}

function ensureDisciplinePeriodMode() {
  if (getMeta(DISCIPLINE_PERIOD_META) === "21-20") return;
  rebuildAllDisciplineSummaries();
}

function importRows(
  rows: ExcelAttendanceRow[],
  sourceFile: string,
  assessedByName: string,
) {
  const db = getDb();
  ensureDisciplineKpiFunctions();

  removeAttendanceWithoutStaff();

  ensureTalentaScheduleMetrics();

  const staffByCode = new Map(
    listStaff().map((s) => [s.employeeCode.toLowerCase(), s] as const),
  );
  const schedules = workScheduleMap();

  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const unknownCodes = new Set<string>();
  const staffIds = new Set<string>();
  const periods = new Set<string>();
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    for (const row of rows) {
      const staff = staffByCode.get(row.employeeCode.toLowerCase());
      if (!staff) {
        skipped += 1;
        unknownCodes.add(row.employeeCode);
        continue;
      }

      const clocks = measureTalentaClocks({
        status: row.status,
        clockIn: row.clockIn,
        clockOut: row.clockOut,
        sheetOvertimeMinutes: row.sheetOvertimeMinutes,
        schedule: scheduleForStaff(schedules, staff.departmentId),
      });

      const existing = db
        .prepare(
          `SELECT id FROM attendance_records
           WHERE staff_id = ? AND work_date = ?`,
        )
        .get(staff.id, row.workDate) as { id: string } | undefined;

      if (existing) {
        db.prepare(
          `UPDATE attendance_records SET
            clock_in = ?, clock_out = ?, late_minutes = ?,
            early_leave_minutes = ?, overtime_minutes = ?,
            status = ?, absence_code = ?, source_file = ?, imported_at = ?
           WHERE id = ?`,
        ).run(
          row.clockIn,
          row.clockOut,
          clocks.lateMinutes,
          clocks.earlyLeaveMinutes,
          clocks.overtimeMinutes,
          row.status,
          row.absenceCode || "",
          sourceFile,
          now,
          existing.id,
        );
        updated += 1;
      } else {
        db.prepare(
          `INSERT INTO attendance_records
            (id, staff_id, work_date, clock_in, clock_out, late_minutes,
             early_leave_minutes, overtime_minutes, status, absence_code,
             source_file, imported_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          randomUUID(),
          staff.id,
          row.workDate,
          row.clockIn,
          row.clockOut,
          clocks.lateMinutes,
          clocks.earlyLeaveMinutes,
          clocks.overtimeMinutes,
          row.status,
          row.absenceCode || "",
          sourceFile,
          now,
        );
        imported += 1;
      }

      staffIds.add(staff.id);
      periods.add(periodFromDate(row.workDate));
    }

    rebuildPeriodSummaries([...staffIds], [...periods], assessedByName);
  });
  tx();

  return {
    totalRows: rows.length,
    imported,
    updated,
    skipped,
    unknownCodes: [...unknownCodes].slice(0, 20),
    periods: [...periods].sort(),
    staffCount: staffIds.size,
    staffCreated: 0,
    createdStaff: [] as Array<{ employeeCode: string; name: string }>,
  };
}

/** Absensi, ringkasan, dan skor milik staf yang sudah tidak ada di master. */
export function removeAttendanceWithoutStaff(): {
  records: number;
  summaries: number;
} {
  const db = getDb();
  const missing = `staff_id NOT IN (SELECT id FROM staff)`;
  const records = db
    .prepare(`DELETE FROM attendance_records WHERE ${missing}`)
    .run().changes;
  const summaries = db
    .prepare(`DELETE FROM attendance_period_summaries WHERE ${missing}`)
    .run().changes;
  db.prepare(`DELETE FROM kpi_indicator_actuals WHERE ${missing}`).run();
  db.prepare(`DELETE FROM kpi_assessments WHERE ${missing}`).run();
  return { records, summaries };
}

export function importAttendanceFromExcel(
  options: {
    filePath?: string;
    buffer?: Buffer;
    sourceFileName?: string;
    assessedByName?: string;
  } = {},
) {
  const assessedByName = options.assessedByName || "Import Absensi";
  let rows: ExcelAttendanceRow[];
  let sourceFile: string;

  if (options.buffer) {
    rows = parseAttendanceExcelBuffer(options.buffer);
    sourceFile = options.sourceFileName || "upload.xlsx";
  } else {
    const filePath = options.filePath || defaultAttendanceFilePath();
    rows = parseAttendanceExcel(filePath);
    sourceFile = filePath;
  }

  if (rows.length === 0) {
    throw new Error(
      "Tidak ada baris absensi valid. Pastikan kolom NIK/Employee ID dan Tanggal terisi.",
    );
  }

  return importRows(rows, sourceFile, assessedByName);
}

function tallyDisciplineRecords(rows: RecordRow[]) {
  let workDays = 0;
  let presentDays = 0;
  let absentDays = 0;
  let lateCount = 0;
  let totalLateMinutes = 0;
  let totalOvertimeMinutes = 0;

  for (const r of rows) {
    if (r.status === "holiday") continue;
    workDays += 1;
    if (r.status === "present") {
      presentDays += 1;
    } else if (r.status === "absent") {
      absentDays += 1;
    }
    if ((Number(r.late_minutes) || 0) > 0) {
      lateCount += 1;
      totalLateMinutes += Number(r.late_minutes) || 0;
    }
    totalOvertimeMinutes += Number(r.overtime_minutes) || 0;
  }

  return {
    workDays,
    presentDays,
    absentDays,
    lateCount,
    totalLateMinutes,
    totalOvertimeMinutes,
  };
}

/** Skor kedisiplinan per staf untuk rentang tanggal bebas (tidak mengubah periode baku 21–20). */
export function summarizeDisciplineByRange(filters: {
  from: string;
  to: string;
  departmentId?: string;
}): Array<AttendancePeriodSummary & { staff: StaffMember | null }> {
  const from = filters.from.slice(0, 10);
  const to = filters.to.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return [];
  }
  if (from > to) return [];

  listStaff();
  const staffMap = new Map(listStaff().map((s) => [s.id, s]));
  const rows = getDb()
    .prepare(
      `SELECT * FROM attendance_records
       WHERE work_date >= ? AND work_date <= ?
       ORDER BY work_date`,
    )
    .all(from, to) as RecordRow[];

  const byStaff = new Map<string, RecordRow[]>();
  for (const row of rows) {
    const staff = staffMap.get(row.staff_id);
    if (!staff) continue;
    if (filters.departmentId && staff.departmentId !== filters.departmentId) {
      continue;
    }
    const list = byStaff.get(row.staff_id) ?? [];
    list.push(row);
    byStaff.set(row.staff_id, list);
  }

  const now = new Date().toISOString();
  const result: Array<AttendancePeriodSummary & { staff: StaffMember | null }> =
    [];
  for (const [staffId, list] of byStaff) {
    const tally = tallyDisciplineRecords(list);
    if (tally.workDays === 0) continue;
    const reports = dailyReportCoverageForStaff(staffId, from, to);
    const violationLevel = violationLevelForRange(staffId, from, to);
    const disciplineScore = computeDisciplineScore({
      ...tally,
      dailyReportPercent: reports.percent,
      reportRequiredDays: reports.requiredDays,
      reportCoveredDays: reports.coveredDays,
      violationLevel,
    });
    result.push({
      id: `${staffId}:${from}:${to}`,
      staffId,
      periodLabel: `${from}..${to}`,
      ...tally,
      disciplineScore,
      violationLevel,
      notes: "",
      updatedAt: now,
      staff: staffMap.get(staffId) ?? null,
    });
  }

  result.sort((a, b) =>
    (a.staff?.name ?? "").localeCompare(b.staff?.name ?? "", "id"),
  );
  return result;
}

export function setDisciplineViolation(input: {
  staffId: string;
  periodLabel: string;
  violationLevel: string;
  assessedByName: string;
}):
  | { ok: true; summary: AttendancePeriodSummary }
  | { error: string } {
  const staffId = input.staffId.trim();
  const periodLabel = input.periodLabel.trim();
  if (!staffId || !/^\d{4}-\d{2}$/.test(periodLabel)) {
    return { error: "Staf dan periode wajib." };
  }
  if (
    input.violationLevel !== "none" &&
    input.violationLevel !== "written" &&
    input.violationLevel !== "sp1" &&
    input.violationLevel !== "sp2"
  ) {
    return { error: "Tingkat pelanggaran tidak dikenal." };
  }
  const level = input.violationLevel;
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id FROM attendance_period_summaries
       WHERE staff_id = ? AND period_label = ?`,
    )
    .get(staffId, periodLabel) as { id: string } | undefined;
  if (!existing) {
    return { error: "Belum ada ringkasan absensi pada periode ini." };
  }
  db.prepare(
    `UPDATE attendance_period_summaries
     SET violation_level = ?
     WHERE staff_id = ? AND period_label = ?`,
  ).run(level, staffId, periodLabel);
  rebuildPeriodSummaries([staffId], [periodLabel], input.assessedByName);
  const row = db
    .prepare(
      `SELECT * FROM attendance_period_summaries
       WHERE staff_id = ? AND period_label = ?`,
    )
    .get(staffId, periodLabel) as SummaryRow | undefined;
  if (!row) {
    return { error: "Ringkasan periode tidak ditemukan setelah disimpan." };
  }
  return { ok: true, summary: mapSummary(row) };
}

export function listAttendanceSummaries(filters?: {
  departmentId?: string;
  periodLabel?: string;
}): Array<AttendancePeriodSummary & { staff: StaffMember | null }> {
  listStaff(); // ensure db
  removeAttendanceWithoutStaff();
  ensureTalentaScheduleMetrics();
  ensureDisciplinePeriodMode();
  ensureDisciplineScoreIndicators();
  let sql = "SELECT * FROM attendance_period_summaries";
  const params: string[] = [];
  const where: string[] = [];
  if (filters?.periodLabel) {
    where.push("period_label = ?");
    params.push(filters.periodLabel);
  }
  if (where.length) sql += ` WHERE ${where.join(" AND ")}`;
  sql += " ORDER BY period_label DESC, updated_at DESC";

  const staffMap = new Map(listStaff().map((s) => [s.id, s]));
  return (getDb().prepare(sql).all(...params) as SummaryRow[])
    .map((row) => {
      const staff = staffMap.get(row.staff_id) ?? null;
      return { ...mapSummary(row), staff };
    })
    .filter((row) =>
      filters?.departmentId
        ? row.staff?.departmentId === filters.departmentId
        : true,
    );
}

export function listAttendanceRecords(filters?: {
  staffId?: string;
  periodLabel?: string;
  limit?: number;
}): AttendanceRecord[] {
  listStaff();
  ensureDisciplinePeriodMode();
  let sql = "SELECT * FROM attendance_records";
  const params: string[] = [];
  const where: string[] = [];
  if (filters?.staffId) {
    where.push("staff_id = ?");
    params.push(filters.staffId);
  }
  if (filters?.periodLabel) {
    const { start, end } = disciplinePeriodRange(filters.periodLabel);
    where.push("work_date >= ?");
    where.push("work_date <= ?");
    params.push(start, end);
  }
  if (where.length) sql += ` WHERE ${where.join(" AND ")}`;
  sql += " ORDER BY work_date DESC";
  if (filters?.limit) sql += ` LIMIT ${Math.max(1, Math.floor(filters.limit))}`;
  return (getDb().prepare(sql).all(...params) as RecordRow[]).map(mapRecord);
}

export function listAttendancePeriods(): string[] {
  listStaff();
  ensureDisciplinePeriodMode();
  const existing = (
    getDb()
      .prepare(
        `SELECT DISTINCT period_label FROM attendance_period_summaries
         ORDER BY period_label DESC`,
      )
      .all() as Array<{ period_label: string }>
  ).map((r) => r.period_label);
  return buildDisciplinePeriodOptions(existing);
}

export { DISCIPLINE_FN_NAME };
