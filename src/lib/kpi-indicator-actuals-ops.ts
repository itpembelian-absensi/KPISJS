import { randomUUID } from "crypto";
import { syncStoredDisciplineToScoreRules } from "./attendance-ops";
import { getDb } from "./db";
import {
  attendanceIndicatorActual,
  dailyReportCoverage,
  dailyReportDisciplineScore,
  todayIsoJakarta,
  type DisciplineBreakdown,
} from "./discipline-score";
import {
  majuGroupsWeightedByItems,
  rollupMaju,
  type MajuWeightedScore,
} from "./kpi-maju";
import { listMajuGroups } from "./kpi-maju-ops";
import {
  computeFunctionScoreFromIndicators,
  computeIndicatorScore,
  indicatorsForStaffScore,
} from "./kpi-score-compute";
import { listKpiScoreIndicators } from "./kpi-score-ops";
import {
  isMeetingScheduleIndicator,
  meetingSchedulePeriods,
  meetingScheduleScore,
  type MeetingScheduleItem,
} from "./meeting-score";
import { isWorkReportIndicator } from "./work-report-score";
import {
  disciplinePeriodFromDate,
  disciplinePeriodRange,
} from "./discipline-period";
import { listKpiActivities, upsertKpiAssessment } from "./kpi-ops";
import {
  activitiesForStaffScore,
  activityActualValueForIndicator,
  activityCollaboratorIds,
  activityInScorePeriod,
  activityMetricItemsForIndicators,
  activityPeriodLabels,
  filterActivitiesForScoreMetrics,
  isActivitySourcedIndicator,
} from "./activity-score-metrics";
import {
  assigneeIdsForTicketScore,
  computeTicketScoreMetrics,
  filterTicketsForScoreMetrics,
  isTicketSourcedIndicator,
  ticketActualValueForIndicator,
  ticketMetricItemsForIndicators,
  ticketPeriodLabels,
} from "./ticket-score-metrics";
import {
  listAdminStaffIds,
  listAgents,
  listDepartments,
  listItTeam,
  listKpiFunctions,
  listStaff,
  listTickets,
  listUsers,
} from "./store";
import type { KpiActivity, KpiIndicatorActual, KpiScoreIndicator } from "./types";

type ActualRow = {
  id: string;
  department_id: string;
  staff_id: string;
  period_label: string;
  indicator_id: string;
  actual_value: number | null;
  target_override: number | null;
  computed_score: number;
  notes: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
};

function staffScoreContext(staffId: string): {
  jabatanId: string | null;
  scoreMethod: "" | "bobot" | "rata-rata";
} {
  const row = getDb()
    .prepare(
      `SELECT s.jabatan_id AS jabatan_id, j.score_method AS score_method
       FROM staff s
       LEFT JOIN jabatan j ON j.id = s.jabatan_id
       WHERE s.id = ?`,
    )
    .get(staffId) as
    | { jabatan_id: string | null; score_method: string | null }
    | undefined;
  const method = row?.score_method;
  return {
    jabatanId: row?.jabatan_id || null,
    scoreMethod: method === "bobot" || method === "rata-rata" ? method : "",
  };
}

function mapActual(row: ActualRow): KpiIndicatorActual {
  return {
    id: row.id,
    departmentId: row.department_id,
    staffId: row.staff_id,
    periodLabel: row.period_label,
    indicatorId: row.indicator_id,
    actualValue:
      row.actual_value == null ? null : Number(row.actual_value),
    targetOverride:
      row.target_override == null ? null : Number(row.target_override),
    computedScore: Number(row.computed_score),
    notes: row.notes || "",
    updatedBy: row.updated_by || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listKpiIndicatorActuals(filters?: {
  departmentId?: string;
  staffId?: string;
  periodLabel?: string;
}): KpiIndicatorActual[] {
  let sql = "SELECT * FROM kpi_indicator_actuals WHERE 1=1";
  const params: string[] = [];
  if (filters?.departmentId) {
    sql += " AND department_id = ?";
    params.push(filters.departmentId);
  }
  if (filters?.staffId) {
    sql += " AND staff_id = ?";
    params.push(filters.staffId);
  }
  if (filters?.periodLabel) {
    sql += " AND period_label = ?";
    params.push(filters.periodLabel);
  }
  sql += " ORDER BY period_label DESC, updated_at DESC";
  const rows = getDb().prepare(sql).all(...params) as ActualRow[];
  return rows.map(mapActual);
}

export type ActualInputItem = {
  indicatorId: string;
  actualValue: number | null;
  targetOverride?: number | null;
  notes?: string;
};

/**
 * Upsert batch capaian indikator untuk satu staf + periode.
 * Attendance digisi lewat disciplineScore (opsional).
 * Opsional sync skor fungsi ke kpi_assessments.
 */
export function upsertKpiIndicatorActualsBatch(input: {
  departmentId: string;
  staffId: string;
  periodLabel: string;
  items: ActualInputItem[];
  updatedBy?: string;
  /** Skor gabungan, dipakai jika rincian komponen tidak dikirim */
  disciplineScore?: number | null;
  /** Rincian 4 komponen. Jika ada, tiap indikator absensi diisi skor bagiannya. */
  disciplineBreakdown?: DisciplineBreakdown | null;
  syncAssessments?: boolean;
}):
  | {
      ok: true;
      actuals: KpiIndicatorActual[];
      functionScores: Array<{ kpiFunctionId: string; score: number }>;
    }
  | { error: string } {
  const departmentId = input.departmentId.trim();
  const staffId = input.staffId.trim();
  const periodLabel = input.periodLabel.trim();
  if (!departmentId || !staffId || !periodLabel) {
    return { error: "Departemen, karyawan, dan periode wajib" };
  }

  const indicators = listKpiScoreIndicators(departmentId).filter(
    (i) => i.active,
  );
  if (indicators.length === 0) {
    return { error: "Belum ada indikator Aturan Skor KPI di departemen ini" };
  }

  const byId = new Map(indicators.map((i) => [i.id, i]));
  const db = getDb();
  const now = new Date().toISOString();
  const updatedBy = input.updatedBy?.trim() || "";
  const saved: KpiIndicatorActual[] = [];

  const tx = db.transaction(() => {
    for (const item of input.items) {
      const ind = byId.get(item.indicatorId);
      if (!ind) continue;

      let actualValue = item.actualValue;
      if (ind.metricType === "attendance") {
        const fromDiscipline = attendanceIndicatorActual(
          ind,
          input.disciplineBreakdown ?? null,
        );
        if (fromDiscipline != null) {
          actualValue = fromDiscipline;
        } else if (
          input.disciplineScore != null &&
          Number.isFinite(input.disciplineScore)
        ) {
          actualValue = Number(input.disciplineScore);
        }
      }

      if (actualValue != null && !Number.isFinite(actualValue)) {
        continue;
      }

      const targetOverride =
        item.targetOverride != null && Number.isFinite(item.targetOverride)
          ? Number(item.targetOverride)
          : null;
      const computed =
        actualValue == null
          ? 0
          : computeIndicatorScore(ind, actualValue, targetOverride);
      const notes = item.notes?.trim() || "";

      const existing = db
        .prepare(
          `SELECT id FROM kpi_indicator_actuals
           WHERE staff_id = ? AND period_label = ? AND indicator_id = ?`,
        )
        .get(staffId, periodLabel, ind.id) as { id: string } | undefined;

      if (existing) {
        db.prepare(
          `UPDATE kpi_indicator_actuals SET
            department_id = ?, actual_value = ?, target_override = ?,
            computed_score = ?, notes = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          departmentId,
          actualValue,
          targetOverride,
          computed,
          notes,
          updatedBy,
          now,
          existing.id,
        );
        saved.push(
          mapActual(
            db
              .prepare("SELECT * FROM kpi_indicator_actuals WHERE id = ?")
              .get(existing.id) as ActualRow,
          ),
        );
      } else if (actualValue != null) {
        const id = randomUUID();
        db.prepare(
          `INSERT INTO kpi_indicator_actuals (
            id, department_id, staff_id, period_label, indicator_id,
            actual_value, target_override, computed_score, notes,
            updated_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          departmentId,
          staffId,
          periodLabel,
          ind.id,
          actualValue,
          targetOverride,
          computed,
          notes,
          updatedBy,
          now,
          now,
        );
        saved.push(
          mapActual(
            db
              .prepare("SELECT * FROM kpi_indicator_actuals WHERE id = ?")
              .get(id) as ActualRow,
          ),
        );
      }
    }
  });
  tx();

  // Isi indikator absensi yang belum ikut di batch
  const hasDiscipline =
    input.disciplineBreakdown != null ||
    (input.disciplineScore != null && Number.isFinite(input.disciplineScore));
  if (hasDiscipline) {
    for (const ind of indicators.filter((i) => i.metricType === "attendance")) {
      if (saved.some((a) => a.indicatorId === ind.id)) continue;
      const fromPart = attendanceIndicatorActual(
        ind,
        input.disciplineBreakdown ?? null,
      );
      const disc =
        fromPart != null
          ? fromPart
          : input.disciplineScore != null &&
              Number.isFinite(input.disciplineScore)
            ? Number(input.disciplineScore)
            : null;
      if (disc == null) continue;
      const existing = db
        .prepare(
          `SELECT id FROM kpi_indicator_actuals
           WHERE staff_id = ? AND period_label = ? AND indicator_id = ?`,
        )
        .get(staffId, periodLabel, ind.id) as { id: string } | undefined;
      const computed = computeIndicatorScore(ind, disc);
      if (existing) {
        db.prepare(
          `UPDATE kpi_indicator_actuals SET
            department_id = ?, actual_value = ?, computed_score = ?,
            updated_by = ?, updated_at = ?
           WHERE id = ?`,
        ).run(departmentId, disc, computed, updatedBy, now, existing.id);
      } else {
        db.prepare(
          `INSERT INTO kpi_indicator_actuals (
            id, department_id, staff_id, period_label, indicator_id,
            actual_value, target_override, computed_score, notes,
            updated_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, '', ?, ?, ?)`,
        ).run(
          randomUUID(),
          departmentId,
          staffId,
          periodLabel,
          ind.id,
          disc,
          computed,
          updatedBy,
          now,
          now,
        );
      }
    }
  }

  const actualMap = new Map(
    listKpiIndicatorActuals({ departmentId, staffId, periodLabel }).map(
      (a) => [a.indicatorId, a],
    ),
  );

  const functions = listKpiFunctions(true, departmentId);
  const functionScores: Array<{ kpiFunctionId: string; score: number }> = [];
  const scoreContext = staffScoreContext(staffId);
  const staffIndicators = indicatorsForStaffScore(
    indicators,
    scoreContext.jabatanId,
  );

  for (const fn of functions) {
    const fnInds = staffIndicators.filter((i) => i.kpiFunctionId === fn.id);
    if (fnInds.length === 0) continue;
    const result = computeFunctionScoreFromIndicators(
      fn.id,
      fnInds,
      (ind) => {
        const a = actualMap.get(ind.id);
        if (!a || a.actualValue == null) return null;
        return {
          actualValue: a.actualValue,
          targetOverride: a.targetOverride,
        };
      },
      { scoreMethod: scoreContext.scoreMethod },
    );
    if (result.filledCount === 0) continue;
    functionScores.push({ kpiFunctionId: fn.id, score: result.score });

    if (input.syncAssessments !== false) {
      const existingAsm = db
        .prepare(
          `SELECT id FROM kpi_assessments
           WHERE department_id = ? AND period_label = ?
             AND kpi_function_id = ? AND staff_id = ?`,
        )
        .get(departmentId, periodLabel, fn.id, staffId) as
        | { id: string }
        | undefined;
      upsertKpiAssessment({
        id: existingAsm?.id,
        departmentId,
        periodLabel,
        staffId,
        kpiFunctionId: fn.id,
        score: result.score,
        targetScore: 100,
        notes: "Auto dari capaian indikator Aturan Skor KPI",
        assessedByName: updatedBy || "Sistem",
      });
    }
  }

  return {
    ok: true,
    actuals: listKpiIndicatorActuals({ departmentId, staffId, periodLabel }),
    functionScores,
  };
}

export function buildActualLookup(
  actuals: KpiIndicatorActual[],
): Map<string, KpiIndicatorActual> {
  return new Map(actuals.map((a) => [a.indicatorId, a]));
}

export function scoreStaffPeriodFromIndicators(input: {
  departmentId: string;
  staffId: string;
  periodLabel: string;
  indicators?: KpiScoreIndicator[];
  actuals?: KpiIndicatorActual[];
  disciplineScore?: number | null;
  disciplineBreakdown?: DisciplineBreakdown | null;
  tickets?: import("./types").Ticket[];
  agents?: import("./types").Agent[];
  activities?: KpiActivity[];
}): {
  byFunction: Map<string, ReturnType<typeof computeFunctionScoreFromIndicators>>;
  overall: number;
  weightUsed: number;
  hasAny: boolean;
} {
  const indicators =
    input.indicators ??
    listKpiScoreIndicators(input.departmentId).filter((i) => i.active);
  const actuals =
    input.actuals ??
    listKpiIndicatorActuals({
      departmentId: input.departmentId,
      staffId: input.staffId,
      periodLabel: input.periodLabel,
    });
  const actualMap = buildActualLookup(actuals);
  const scoreContext = staffScoreContext(input.staffId);
  const scopedIndicators = indicatorsForStaffScore(
    indicators,
    scoreContext.jabatanId,
  );
  const functions = listKpiFunctions(true, input.departmentId);
  const byFunction = new Map<
    string,
    ReturnType<typeof computeFunctionScoreFromIndicators>
  >();

  const tickets = input.tickets ?? listTickets();
  const agents = input.agents ?? listAgents();
  const staffList = listStaff(true);
  const itTeam = listItTeam(true);
  const managerUserStaffIds = listUsers()
    .filter((u) => u.active && u.role === "manager" && u.staffId)
    .map((u) => u.staffId as string);
  const { assigneeIds, scope } = assigneeIdsForTicketScore({
    staffId: input.staffId,
    agents,
    staff: staffList,
    itTeam,
    managerUserStaffIds,
  });
  const ticketMetrics = computeTicketScoreMetrics(
    filterTicketsForScoreMetrics(tickets, {
      periodYm: input.periodLabel,
      assigneeIds,
    }),
  );
  void scope;

  const staffActivities = activitiesForStaffScore(
    input.activities ?? listKpiActivities(),
    {
      staffId: input.staffId,
      departmentId: input.departmentId,
      periodLabel: input.periodLabel,
      adminStaffIds: listAdminStaffIds(),
    },
  );

  const majuItems: MajuWeightedScore[] = [];
  let hasAny = false;

  for (const fn of functions) {
    const fnInds = scopedIndicators.filter((i) => i.kpiFunctionId === fn.id);
    if (fnInds.length === 0) continue;

    const result = computeFunctionScoreFromIndicators(
      fn.id,
      fnInds,
      (ind) => {
        if (ind.metricType === "attendance") {
          const fromDb = actualMap.get(ind.id);
          if (fromDb?.actualValue != null) {
            return {
              actualValue: fromDb.actualValue,
              targetOverride: fromDb.targetOverride,
            };
          }
          const fromPart = attendanceIndicatorActual(
            ind,
            input.disciplineBreakdown ?? null,
          );
          if (fromPart != null) return { actualValue: fromPart };
          if (
            input.disciplineScore != null &&
            Number.isFinite(input.disciplineScore)
          ) {
            return { actualValue: Number(input.disciplineScore) };
          }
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
            staffActivities,
            indicators,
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
        if (staffActivities.some((activity) => activity.collaborationScore)) {
          const fromDb = actualMap.get(ind.id);
          if (fromDb?.actualValue != null) {
            return {
              actualValue: fromDb.actualValue,
              targetOverride: fromDb.targetOverride,
            };
          }
          const auto = activityActualValueForIndicator(
            ind,
            staffActivities,
            indicators,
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
      },
      { scoreMethod: scoreContext.scoreMethod },
    );
    byFunction.set(fn.id, result);
    if (result.filledCount > 0) {
      hasAny = true;
      const weight =
        scoreContext.scoreMethod === "bobot"
          ? result.weightUsed
          : fn.weightPercent;
      if (weight > 0) {
        majuItems.push({
          groupCode: fn.groupCode,
          weightPercent: weight,
          score: result.score,
        });
      }
    }
  }

  const catalog = listMajuGroups();
  const maju = rollupMaju(
    majuItems,
    scoreContext.scoreMethod === "bobot"
      ? majuGroupsWeightedByItems(majuItems, catalog)
      : catalog,
  );
  return {
    byFunction,
    overall: maju.overall ?? 0,
    weightUsed: maju.weightUsed,
    hasAny,
  };
}

/**
 * Hitung ulang capaian indikator ticket dari antrian tiket,
 * simpan ke kpi_indicator_actuals + sync penilaian fungsi.
 */
export function syncTicketScoreActuals(opts?: {
  departmentId?: string;
  periodLabel?: string;
}): {
  departments: number;
  periods: number;
  staffSynced: number;
  itemsWritten: number;
} {
  const tickets = listTickets();
  const agents = listAgents();
  const staff = listStaff(true);
  const itTeam = listItTeam(true);
  const managerUserStaffIds = listUsers()
    .filter((u) => u.active && u.role === "manager" && u.staffId)
    .map((u) => u.staffId as string);
  const depts = listDepartments(true).filter((d) =>
    opts?.departmentId ? d.id === opts.departmentId : true,
  );

  let departments = 0;
  let periods = 0;
  let staffSynced = 0;
  let itemsWritten = 0;

  for (const dept of depts) {
    const indicators = listKpiScoreIndicators(dept.id).filter(
      (i) => i.active && isTicketSourcedIndicator(i),
    );
    if (indicators.length === 0) continue;
    departments += 1;

    const allIndicators = listKpiScoreIndicators(dept.id).filter((i) => i.active);
    const periodList = opts?.periodLabel
      ? [opts.periodLabel]
      : ticketPeriodLabels(tickets);
    if (periodList.length === 0) continue;

    const deptStaff = staff.filter((s) => s.departmentId === dept.id);
    const agentStaff = deptStaff.filter((s) => {
      const { assigneeIds } = assigneeIdsForTicketScore({
        staffId: s.id,
        agents,
        staff,
        itTeam,
        managerUserStaffIds,
      });
      return assigneeIds.length > 0;
    });
    const targets =
      agentStaff.length > 0 ? agentStaff : deptStaff.slice(0, 1);

    for (const periodLabel of periodList) {
      periods += 1;
      const deptMetrics = computeTicketScoreMetrics(
        filterTicketsForScoreMetrics(tickets, {
          periodYm: periodLabel,
          assigneeIds: null,
        }),
      );

      for (const member of targets) {
        const { assigneeIds, scope } = assigneeIdsForTicketScore({
          staffId: member.id,
          agents,
          staff,
          itTeam,
          managerUserStaffIds,
        });
        if (assigneeIds.length === 0) continue;

        const metrics = computeTicketScoreMetrics(
          filterTicketsForScoreMetrics(tickets, {
            periodYm: periodLabel,
            assigneeIds,
          }),
        );
        // Staf: hanya tiket pribadi. Manager: tiket tim. Tanpa fallback dept.
        if (metrics.ticketCount <= 0) continue;

        const items = ticketMetricItemsForIndicators(
          allIndicators,
          metrics,
        );
        if (items.length === 0) continue;

        const result = upsertKpiIndicatorActualsBatch({
          departmentId: dept.id,
          staffId: member.id,
          periodLabel,
          items,
          updatedBy:
            scope === "team"
              ? "Sistem · sync tiket tim"
              : "Sistem · sync tiket",
          syncAssessments: true,
        });
        if ("ok" in result && result.ok) {
          staffSynced += 1;
          itemsWritten += items.length;
        }
      }

      // Penilaian level departemen (staff_id null) dari semua tiket
      if (deptMetrics.ticketCount > 0) {
        const functions = listKpiFunctions(true, dept.id);
        for (const fn of functions) {
          const fnInds = allIndicators.filter((i) => i.kpiFunctionId === fn.id);
          if (!fnInds.some((i) => isTicketSourcedIndicator(i))) continue;
          const result = computeFunctionScoreFromIndicators(
            fn.id,
            fnInds,
            (ind) => {
              const auto = ticketActualValueForIndicator(ind, deptMetrics);
              return auto == null ? null : { actualValue: auto };
            },
          );
          if (result.filledCount === 0) continue;
          const db = getDb();
          const existingAsm = db
            .prepare(
              `SELECT id FROM kpi_assessments
               WHERE department_id = ? AND period_label = ?
                 AND kpi_function_id = ? AND staff_id IS NULL`,
            )
            .get(dept.id, periodLabel, fn.id) as { id: string } | undefined;
          upsertKpiAssessment({
            id: existingAsm?.id,
            departmentId: dept.id,
            periodLabel,
            staffId: null,
            kpiFunctionId: fn.id,
            score: result.score,
            targetScore: 100,
            notes: `Auto dari tiket · ${deptMetrics.ticketCount} tiket`,
            assessedByName: "Sistem · sync tiket",
          });
        }
      }
    }
  }

  return { departments, periods, staffSynced, itemsWritten };
}

function loadMeetingScheduleItems(): MeetingScheduleItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, due_date, status, updated_at, owner_staff_id, owner_staff_ids_json
       FROM meeting_items
       WHERE trim(due_date) != ''`,
    )
    .all() as Array<{
    id: string;
    due_date: string;
    status: string;
    updated_at: string;
    owner_staff_id: string | null;
    owner_staff_ids_json: string | null;
  }>;
  const doneRows = db
    .prepare(
      `SELECT item_id, session_date
       FROM meeting_item_sessions
       WHERE COALESCE(hidden, 0) = 0 AND status = 'done'`,
    )
    .all() as Array<{ item_id: string; session_date: string }>;
  const doneOn = new Map<string, string>();
  for (const row of doneRows) {
    const day = row.session_date.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const current = doneOn.get(row.item_id);
    if (!current || day < current) doneOn.set(row.item_id, day);
  }

  return rows.map((row) => {
    let owners: string[] = [];
    try {
      const parsed = JSON.parse(row.owner_staff_ids_json || "[]") as unknown;
      if (Array.isArray(parsed)) {
        owners = parsed.map((id) => String(id || "").trim()).filter(Boolean);
      }
    } catch {
      owners = [];
    }
    if (owners.length === 0 && row.owner_staff_id?.trim()) {
      owners = [row.owner_staff_id.trim()];
    }
    const updated = row.updated_at.slice(0, 10);
    return {
      dueDate: row.due_date.slice(0, 10),
      status: row.status,
      updatedAt: row.updated_at,
      ownerStaffIds: [...new Set(owners)],
      doneOn:
        row.status === "done"
          ? doneOn.get(row.id) ||
            (/^\d{4}-\d{2}-\d{2}$/.test(updated) ? updated : "")
          : "",
    };
  });
}

/** Hitung ulang ketepatan jadwal notulen tiap PIC ke indikator Unjuk Kerja. */
export function syncMeetingScheduleActuals(): {
  staffSynced: number;
  itemsWritten: number;
} {
  const items = loadMeetingScheduleItems();
  const periods = meetingSchedulePeriods(items);
  const db = getDb();
  const adminIds = new Set(listAdminStaffIds());
  const staff = db
    .prepare(
      `SELECT id, department_id, jabatan_id
       FROM staff WHERE active = 1 AND department_id != ''`,
    )
    .all() as Array<{
    id: string;
    department_id: string;
    jabatan_id: string | null;
  }>;
  const indicators = listKpiScoreIndicators().filter(
    (indicator) => indicator.active && isMeetingScheduleIndicator(indicator),
  );
  let staffSynced = 0;
  let itemsWritten = 0;
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    for (const member of staff) {
      if (adminIds.has(member.id)) continue;
      const mine = indicators.filter(
        (indicator) =>
          indicator.departmentId === member.department_id &&
          (!indicator.jabatanId || indicator.jabatanId === member.jabatan_id),
      );
      if (mine.length === 0) continue;
      const kept = new Set<string>();
      let wrote = false;
      for (const periodLabel of periods) {
        const score = meetingScheduleScore(items, member.id, periodLabel);
        if (score.percent == null) continue;
        kept.add(periodLabel);
        const notes = `${score.onTime} tepat waktu, ${score.late} lewat jadwal, dari ${score.total} bahasan.`;
        for (const indicator of mine) {
          const existing = db
            .prepare(
              `SELECT id FROM kpi_indicator_actuals
               WHERE staff_id = ? AND period_label = ? AND indicator_id = ?`,
            )
            .get(member.id, periodLabel, indicator.id) as
            | { id: string }
            | undefined;
          if (existing) {
            db.prepare(
              `UPDATE kpi_indicator_actuals SET
                department_id = ?, actual_value = ?, computed_score = ?,
                notes = ?, updated_by = ?, updated_at = ?
               WHERE id = ?`,
            ).run(
              member.department_id,
              score.percent,
              score.percent,
              notes,
              "Sistem · notulen",
              now,
              existing.id,
            );
          } else {
            db.prepare(
              `INSERT INTO kpi_indicator_actuals (
                id, department_id, staff_id, period_label, indicator_id,
                actual_value, target_override, computed_score, notes,
                updated_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
            ).run(
              randomUUID(),
              member.department_id,
              member.id,
              periodLabel,
              indicator.id,
              score.percent,
              score.percent,
              notes,
              "Sistem · notulen",
              now,
              now,
            );
          }
          itemsWritten += 1;
          wrote = true;
        }
      }
      for (const indicator of mine) {
        const stale = db
          .prepare(
            `SELECT id, period_label FROM kpi_indicator_actuals
             WHERE staff_id = ? AND indicator_id = ?`,
          )
          .all(member.id, indicator.id) as Array<{
          id: string;
          period_label: string;
        }>;
        for (const row of stale) {
          if (kept.has(row.period_label)) continue;
          db.prepare("DELETE FROM kpi_indicator_actuals WHERE id = ?").run(row.id);
        }
      }
      if (wrote) staffSynced += 1;
    }
  });
  tx();
  return { staffSynced, itemsWritten };
}

/** Salin skor Laporan Kerja Harian ke indikator Unjuk Kerja. Kedisiplinan tidak diubah. */
export function syncWorkReportActuals(): {
  staffSynced: number;
  itemsWritten: number;
} {
  const db = getDb();
  const asOf = todayIsoJakarta();
  const reportRows = db
    .prepare(
      `SELECT u.staff_id AS staff_id, substr(r.report_date, 1, 10) AS report_date
       FROM kpi_wa_reports r
       INNER JOIN users u ON u.id = r.user_id
       WHERE u.staff_id IS NOT NULL AND trim(u.staff_id) != ''`,
    )
    .all() as Array<{ staff_id: string; report_date: string }>;
  const holidayRows = db
    .prepare(
      `SELECT staff_id, work_date FROM attendance_records WHERE status = 'holiday'`,
    )
    .all() as Array<{ staff_id: string; work_date: string }>;
  const summaryRows = db
    .prepare(
      `SELECT staff_id, period_label FROM attendance_period_summaries`,
    )
    .all() as Array<{ staff_id: string; period_label: string }>;

  const reportsByStaff = new Map<string, string[]>();
  const holidaysByStaff = new Map<string, string[]>();
  const periodsByStaff = new Map<string, Set<string>>();
  const addPeriod = (staffId: string, period: string) => {
    if (!/^\d{4}-\d{2}$/.test(period)) return;
    const set = periodsByStaff.get(staffId) ?? new Set<string>();
    set.add(period);
    periodsByStaff.set(staffId, set);
  };
  for (const row of reportRows) {
    const day = row.report_date.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const list = reportsByStaff.get(row.staff_id) ?? [];
    list.push(day);
    reportsByStaff.set(row.staff_id, list);
    addPeriod(row.staff_id, disciplinePeriodFromDate(day));
  }
  for (const row of holidayRows) {
    const list = holidaysByStaff.get(row.staff_id) ?? [];
    list.push(row.work_date.slice(0, 10));
    holidaysByStaff.set(row.staff_id, list);
  }
  for (const row of summaryRows) addPeriod(row.staff_id, row.period_label);

  const adminIds = new Set(listAdminStaffIds());
  const staff = db
    .prepare(
      `SELECT id, department_id, jabatan_id
       FROM staff WHERE active = 1 AND department_id != ''`,
    )
    .all() as Array<{
    id: string;
    department_id: string;
    jabatan_id: string | null;
  }>;
  const indicators = listKpiScoreIndicators().filter(
    (indicator) => indicator.active && isWorkReportIndicator(indicator),
  );
  let staffSynced = 0;
  let itemsWritten = 0;
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    for (const member of staff) {
      if (adminIds.has(member.id)) continue;
      const mine = indicators.filter(
        (indicator) =>
          indicator.departmentId === member.department_id &&
          (!indicator.jabatanId || indicator.jabatanId === member.jabatan_id),
      );
      if (mine.length === 0) continue;
      const periods = periodsByStaff.get(member.id);
      if (!periods || periods.size === 0) continue;
      const kept = new Set<string>();
      let wrote = false;
      for (const periodLabel of periods) {
        const range = disciplinePeriodRange(periodLabel);
        const coverage = dailyReportCoverage({
          start: range.start,
          end: range.end,
          holidayDates: holidaysByStaff.get(member.id) ?? [],
          reportDates: reportsByStaff.get(member.id) ?? [],
          asOf,
        });
        if (coverage.requiredDays === 0) continue;
        const score = dailyReportDisciplineScore(coverage.percent);
        kept.add(periodLabel);
        const notes = `Lapor WA ${coverage.coveredDays}/${coverage.requiredDays} tanggal (${coverage.percent}%). Skala sama dengan kedisiplinan.`;
        for (const indicator of mine) {
          const existing = db
            .prepare(
              `SELECT id FROM kpi_indicator_actuals
               WHERE staff_id = ? AND period_label = ? AND indicator_id = ?`,
            )
            .get(member.id, periodLabel, indicator.id) as
            | { id: string }
            | undefined;
          if (existing) {
            db.prepare(
              `UPDATE kpi_indicator_actuals SET
                department_id = ?, actual_value = ?, computed_score = ?,
                notes = ?, updated_by = ?, updated_at = ?
               WHERE id = ?`,
            ).run(
              member.department_id,
              score,
              score,
              notes,
              "Sistem · laporan kerja",
              now,
              existing.id,
            );
          } else {
            db.prepare(
              `INSERT INTO kpi_indicator_actuals (
                id, department_id, staff_id, period_label, indicator_id,
                actual_value, target_override, computed_score, notes,
                updated_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
            ).run(
              randomUUID(),
              member.department_id,
              member.id,
              periodLabel,
              indicator.id,
              score,
              score,
              notes,
              "Sistem · laporan kerja",
              now,
              now,
            );
          }
          itemsWritten += 1;
          wrote = true;
        }
      }
      for (const indicator of mine) {
        const stale = db
          .prepare(
            `SELECT id, period_label FROM kpi_indicator_actuals
             WHERE staff_id = ? AND indicator_id = ?`,
          )
          .all(member.id, indicator.id) as Array<{
          id: string;
          period_label: string;
        }>;
        for (const row of stale) {
          if (kept.has(row.period_label)) continue;
          db.prepare("DELETE FROM kpi_indicator_actuals WHERE id = ?").run(row.id);
        }
      }
      if (wrote) staffSynced += 1;
    }
  });
  tx();
  return { staffSynced, itemsWritten };
}

let autoScoreSyncAt = 0;

/** Pengajuan yang menempel pada aturan skor masuk capaian. Diajukan 50%, disetujui 100%. */
export function syncPengajuanScoreActuals(opts?: { departmentId?: string }): {
  departments: number;
  staffSynced: number;
  itemsWritten: number;
} {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, department_id, requester_staff_id, status, title, created_at, score_indicator_id
       FROM submissions
       WHERE score_indicator_id IS NOT NULL
         AND trim(score_indicator_id) != ''
         AND status != 'rejected'
         AND requester_staff_id IS NOT NULL
         AND trim(requester_staff_id) != ''`,
    )
    .all() as Array<{
    id: string;
    department_id: string;
    requester_staff_id: string;
    status: string;
    title: string;
    created_at: string;
    score_indicator_id: string;
  }>;
  const activities: KpiActivity[] = rows
    .filter((row) => !opts?.departmentId || row.department_id === opts.departmentId)
    .map((row) => ({
      id: row.id,
      departmentId: row.department_id,
      projectId: null,
      kpiFunctionId: null,
      scoreIndicatorId: row.score_indicator_id,
      title: row.title,
      description: "",
      status: row.status === "submitted" ? "in_progress" : "done",
      frequency: "daily",
      assigneeStaffId: row.requester_staff_id,
      collaboratorStaffIds: [],
      activityDate: row.created_at.slice(0, 10),
      startTime: "",
      endTime: "",
      priority: "",
      unit: "",
      workCategory: "",
      difficultyLevel: "",
      dueDate: "",
      completedDate: "",
      delayCause: "",
      qualityScore: null,
      photoUrls: [],
      documents: [],
      detail: null,
      createdAt: row.created_at,
      updatedAt: row.created_at,
    }));
  return syncLinkedScoreActuals(activities, "Sistem · sync pengajuan");
}

function syncLinkedScoreActuals(
  source: KpiActivity[],
  updatedBy: string,
): { departments: number; staffSynced: number; itemsWritten: number } {
  const staff = listStaff(true);
  const adminStaffIds = listAdminStaffIds();
  const byDept = new Map<string, KpiActivity[]>();
  for (const activity of source) {
    const list = byDept.get(activity.departmentId) ?? [];
    list.push(activity);
    byDept.set(activity.departmentId, list);
  }
  let departments = 0;
  let staffSynced = 0;
  let itemsWritten = 0;
  for (const [departmentId, deptActivities] of byDept) {
    const allIndicators = listKpiScoreIndicators(departmentId).filter(
      (indicator) => indicator.active,
    );
    if (allIndicators.length === 0) continue;
    departments += 1;
    const periods = activityPeriodLabels(deptActivities);
    for (const periodLabel of periods) {
      const periodActs = deptActivities.filter((activity) =>
        activityInScorePeriod(
          activity.activityDate,
          activity.createdAt,
          periodLabel,
        ),
      );
      const staffIds = new Set(
        periodActs.flatMap((activity) => [
          activity.assigneeStaffId,
          ...activityCollaboratorIds(activity),
        ]).filter((id): id is string => Boolean(id)),
      );
      for (const staffId of staffIds) {
        if (adminStaffIds.includes(staffId)) continue;
        if (!staff.some((member) => member.id === staffId && member.active)) continue;
        const staffActs = periodActs.filter((activity) =>
          activity.assigneeStaffId === staffId ||
          activityCollaboratorIds(activity).includes(staffId),
        );
        const items = activityMetricItemsForIndicators(
          allIndicators,
          staffActs,
        ).filter((item) => {
          const indicator = allIndicators.find(
            (candidate) => candidate.id === item.indicatorId,
          );
          return indicator != null && indicator.metricType !== "attendance";
        });
        if (items.length === 0) continue;
        const result = upsertKpiIndicatorActualsBatch({
          departmentId,
          staffId,
          periodLabel,
          items,
          updatedBy,
          syncAssessments: true,
        });
        if ("ok" in result && result.ok) {
          staffSynced += 1;
          itemsWritten += items.length;
        }
      }
    }
  }
  return { departments, staffSynced, itemsWritten };
}

/** Hitung ulang semua sumber skor otomatis, tanpa menunggu jeda semenit. */
export function recalculateKpiScores(opts?: { departmentId?: string }) {
  syncMeetingScheduleActuals();
  syncWorkReportActuals();
  syncStoredDisciplineToScoreRules();
  const tickets = syncTicketScoreActuals(
    opts?.departmentId ? { departmentId: opts.departmentId } : undefined,
  );
  const activities = syncActivityScoreActuals(
    opts?.departmentId ? { departmentId: opts.departmentId } : undefined,
  );
  const pengajuan = syncPengajuanScoreActuals(
    opts?.departmentId ? { departmentId: opts.departmentId } : undefined,
  );
  autoScoreSyncAt = Date.now();
  return {
    tickets,
    activities,
    pengajuan,
    itemsWritten:
      tickets.itemsWritten + activities.itemsWritten + pengajuan.itemsWritten,
    staffSynced:
      tickets.staffSynced + activities.staffSynced + pengajuan.staffSynced,
  };
}

/** Sinkron tiket, kegiatan, pengajuan, dan absensi paling sering sekali semenit. */
export function syncAutoScoreActualsIfStale(maxAgeMs = 60_000) {
  try {
    syncMeetingScheduleActuals();
    syncWorkReportActuals();
  } catch (error) {
    console.error("Skor notulen atau laporan kerja gagal dihitung", error);
  }
  const now = Date.now();
  if (now - autoScoreSyncAt < maxAgeMs) return;
  autoScoreSyncAt = now;
  try {
    syncStoredDisciplineToScoreRules();
    syncTicketScoreActuals();
    syncActivityScoreActuals();
    syncPengajuanScoreActuals();
  } catch (error) {
    autoScoreSyncAt = 0;
    throw error;
  }
}

/**
 * Hitung ulang capaian indikator kegiatan dari modul Kegiatan,
 * simpan ke kpi_indicator_actuals + sync penilaian fungsi.
 * Dipanggil setelah syncTicketScoreActuals agar skor fungsi gabungan lengkap.
 */
export function syncActivityScoreActuals(opts?: {
  departmentId?: string;
  periodLabel?: string;
}): {
  departments: number;
  periods: number;
  staffSynced: number;
  itemsWritten: number;
} {
  const activities = listKpiActivities();
  const tickets = listTickets();
  const staff = listStaff(true);
  const adminStaffIds = listAdminStaffIds();
  const depts = listDepartments(true).filter((d) =>
    opts?.departmentId ? d.id === opts.departmentId : true,
  );

  let departments = 0;
  let periods = 0;
  let staffSynced = 0;
  let itemsWritten = 0;

  for (const dept of depts) {
    const allIndicators = listKpiScoreIndicators(dept.id).filter(
      (i) => i.active,
    );
    const deptActivities = filterActivitiesForScoreMetrics(activities, {
      departmentId: dept.id,
      adminStaffIds,
    });
    const deptStaffIds = new Set(
      staff
        .filter((member) => member.departmentId === dept.id)
        .map((member) => member.id),
    );
    const collabActivities = activities.filter(
      (activity) =>
        activity.departmentId !== dept.id &&
        activity.status !== "cancelled" &&
        activityCollaboratorIds(activity).some((id) => deptStaffIds.has(id)),
    );
    const linkedIds = new Set(
      deptActivities
        .map((activity) => activity.scoreIndicatorId)
        .filter((id): id is string => Boolean(id)),
    );
    const indicators = allIndicators.filter(
      (indicator) =>
        isActivitySourcedIndicator(indicator) || linkedIds.has(indicator.id),
    );
    if (indicators.length === 0 && collabActivities.length === 0) continue;
    departments += 1;
    const periodList = opts?.periodLabel
      ? [opts.periodLabel]
      : activityPeriodLabels([...deptActivities, ...collabActivities]);
    if (periodList.length === 0) continue;

    const assigneeIds = new Set(
      deptActivities
        .map((activity) => activity.assigneeStaffId)
        .filter((id): id is string => Boolean(id)),
    );
    const deptStaff = staff.filter(
      (member) =>
        member.active &&
        !adminStaffIds.includes(member.id) &&
        (member.departmentId === dept.id || assigneeIds.has(member.id)),
    );

    for (const periodLabel of periodList) {
      periods += 1;
      const periodActs = filterActivitiesForScoreMetrics(deptActivities, {
        departmentId: dept.id,
        periodLabel,
        adminStaffIds,
      });

      for (const member of deptStaff) {
        const staffActs = activitiesForStaffScore(activities, {
          staffId: member.id,
          departmentId: dept.id,
          periodLabel,
          adminStaffIds,
        });
        const items = activityMetricItemsForIndicators(
          allIndicators,
          staffActs,
          listKpiFunctions(true, dept.id),
        ).filter((item) => {
          const indicator = allIndicators.find(
            (candidate) => candidate.id === item.indicatorId,
          );
          return indicator != null && indicator.metricType !== "attendance";
        });
        if (items.length === 0) continue;

        const result = upsertKpiIndicatorActualsBatch({
          departmentId: dept.id,
          staffId: member.id,
          periodLabel,
          items,
          updatedBy: "Sistem · sync kegiatan",
          syncAssessments: true,
        });
        if ("ok" in result && result.ok) {
          staffSynced += 1;
          itemsWritten += items.length;
        }
      }

      if (periodActs.length === 0) continue;

      const deptMetrics = computeTicketScoreMetrics(
        filterTicketsForScoreMetrics(tickets, {
          periodYm: periodLabel,
          assigneeIds: null,
        }),
      );
      const functions = listKpiFunctions(true, dept.id);
      for (const fn of functions) {
        const fnInds = allIndicators.filter((i) => i.kpiFunctionId === fn.id);
        if (!fnInds.some((i) => isActivitySourcedIndicator(i))) continue;
        const result = computeFunctionScoreFromIndicators(
          fn.id,
          fnInds,
          (ind) => {
            if (isTicketSourcedIndicator(ind)) {
              const auto = ticketActualValueForIndicator(ind, deptMetrics);
              return auto == null ? null : { actualValue: auto };
            }
            if (isActivitySourcedIndicator(ind)) {
              const auto = activityActualValueForIndicator(
                ind,
                periodActs,
                allIndicators,
              );
              return auto == null ? null : { actualValue: auto };
            }
            return null;
          },
        );
        if (result.filledCount === 0) continue;
        const db = getDb();
        const existingAsm = db
          .prepare(
            `SELECT id FROM kpi_assessments
             WHERE department_id = ? AND period_label = ?
               AND kpi_function_id = ? AND staff_id IS NULL`,
          )
          .get(dept.id, periodLabel, fn.id) as { id: string } | undefined;
        const actCount = periodActs.filter(
          (a) => a.kpiFunctionId === fn.id,
        ).length;
        upsertKpiAssessment({
          id: existingAsm?.id,
          departmentId: dept.id,
          periodLabel,
          staffId: null,
          kpiFunctionId: fn.id,
          score: result.score,
          targetScore: 100,
          notes: `Auto dari kegiatan · ${actCount} kegiatan tertaut`,
          assessedByName: "Sistem · sync kegiatan",
        });
      }
    }
  }

  return { departments, periods, staffSynced, itemsWritten };
}
