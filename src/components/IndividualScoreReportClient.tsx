"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  annualPeriodValue,
  annualPeriodYears,
  buildDisciplinePeriodOptions,
  disciplinePeriodsForYear,
  formatScorePeriodLabel,
  parseAnnualPeriodYear,
} from "@/lib/discipline-period";
import {
  averageIndividualScoreRows,
  buildIndividualScoreReport,
} from "@/lib/individual-score-report";
import { formatScore, kpiGrade } from "@/lib/kpi-grade";
import { compareByMaju, majuGroup, type MajuGroup } from "@/lib/kpi-maju";
import type {
  Agent,
  AttendancePeriodSummary,
  Department,
  KpiActivity,
  KpiAssessment,
  KpiFunction,
  KpiIndicatorActual,
  KpiScoreIndicator,
  StaffMember,
  Ticket,
} from "@/lib/types";
import { ticketPeriodLabels } from "@/lib/ticket-score-metrics";
import type { ItMember } from "@/lib/types";

const SOURCE_LABEL = {
  indikator: "Otomatis · Job desk",
  manual: "Manual",
  absensi: "Otomatis · Absensi",
  kegiatan: "Otomatis · Kegiatan",
} as const;

function staffLookupLabel(member: StaffMember): string {
  return `${member.name} (${member.employeeCode})`;
}

function StaffLookup({
  staff,
  value,
  disabled,
  onChange,
}: {
  staff: StaffMember[];
  value: string;
  disabled?: boolean;
  onChange: (staffId: string) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = staff.find((member) => member.id === value);
  const closedLabel =
    value === "all" || !selected ? "Semua karyawan" : staffLookupLabel(selected);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = [...staff].sort((a, b) => a.name.localeCompare(b.name, "id"));
    if (!term) return list;
    return list.filter(
      (member) =>
        member.name.toLowerCase().includes(term) ||
        member.employeeCode.toLowerCase().includes(term) ||
        member.position.toLowerCase().includes(term),
    );
  }, [staff, query]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  function openLookup() {
    if (disabled) return;
    setQuery("");
    setOpen(true);
  }

  function choose(next: string) {
    onChange(next);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  }

  return (
    <div ref={boxRef} className="relative mt-1">
      <input
        ref={inputRef}
        value={open ? query : closedLabel}
        disabled={disabled}
        placeholder="Cari nama / NIK / jabatan"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls="individual-score-staff-lookup"
        className="w-full rounded-xl border border-line bg-bg-elevated py-2.5 pr-9 pl-3 disabled:opacity-70"
        onFocus={openLookup}
        onClick={() => {
          if (!open) openLookup();
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
          }
          if (e.key === "Enter") {
            e.preventDefault();
            if (!query.trim()) {
              choose("all");
              return;
            }
            if (matches[0]) choose(matches[0].id);
          }
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ink-muted"
      >
        <svg
          viewBox="0 0 20 20"
          className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {open && !disabled ? (
        <ul
          id="individual-score-staff-lookup"
          role="listbox"
          className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-line bg-bg-elevated py-1 shadow-lg"
        >
          <li>
            <button
              type="button"
              role="option"
              aria-selected={value === "all"}
              className={`block w-full px-3 py-2 text-left text-sm hover:bg-bg ${
                value === "all" ? "font-medium text-brand" : ""
              }`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose("all")}
            >
              Semua karyawan
            </button>
          </li>
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-sm text-ink-muted">
              Karyawan tidak ditemukan.
            </li>
          ) : (
            matches.map((member) => (
              <li key={member.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === member.id}
                  className={`block w-full px-3 py-2 text-left text-sm hover:bg-bg ${
                    value === member.id ? "font-medium text-brand" : ""
                  }`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(member.id)}
                >
                  <span className="block">{member.name}</span>
                  <span className="block text-xs text-ink-muted">
                    {member.employeeCode}
                    {member.position ? ` · ${member.position}` : ""}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

export function IndividualScoreReportClient({
  departments,
  staff,
  functions,
  indicators,
  actuals,
  assessments,
  disciplineSummaries,
  activities,
  tickets = [],
  agents = [],
  itTeam = [],
  managerStaffIds = [],
  adminStaffIds,
  lockedDepartmentId,
  lockedStaffId,
  initialPeriod,
  majuGroups,
  jabatanScoreMethods = {},
}: {
  departments: Department[];
  staff: StaffMember[];
  functions: KpiFunction[];
  indicators: KpiScoreIndicator[];
  actuals: KpiIndicatorActual[];
  assessments: KpiAssessment[];
  disciplineSummaries: AttendancePeriodSummary[];
  activities: KpiActivity[];
  tickets?: Ticket[];
  agents?: Agent[];
  itTeam?: ItMember[];
  managerStaffIds?: string[];
  adminStaffIds: string[];
  lockedDepartmentId: string | null;
  lockedStaffId: string | null;
  initialPeriod: string;
  majuGroups: MajuGroup[];
  jabatanScoreMethods?: Record<string, "" | "bobot" | "rata-rata">;
}) {
  const periodOptions = useMemo(() => {
    const fromData = [
      ...disciplineSummaries.map((d) => d.periodLabel),
      ...actuals.map((a) => a.periodLabel),
      ...assessments.map((a) => a.periodLabel),
      ...ticketPeriodLabels(tickets),
    ];
    return buildDisciplinePeriodOptions(fromData);
  }, [disciplineSummaries, actuals, assessments, tickets]);

  const [deptId, setDeptId] = useState(
    lockedDepartmentId || departments[0]?.id || "",
  );
  const [period, setPeriod] = useState(() => {
    if (periodOptions.includes(initialPeriod)) return initialPeriod;
    return periodOptions[0] || initialPeriod;
  });
  const [periodYear, setPeriodYear] = useState(() => {
    const annual = parseAnnualPeriodYear(period);
    if (annual != null) return annual;
    const year = Number(period.slice(0, 4));
    return Number.isFinite(year) ? year : new Date().getFullYear();
  });
  const [staffId, setStaffId] = useState(lockedStaffId || "all");

  const deptStaff = useMemo(() => {
    let list = staff.filter(
      (s) => s.departmentId === deptId && s.active,
    );
    if (lockedStaffId) {
      list = list.filter((s) => s.id === lockedStaffId);
    }
    return list;
  }, [staff, deptId, lockedStaffId]);

  const selectedStaffId =
    lockedStaffId ||
    (staffId !== "all" && deptStaff.some((member) => member.id === staffId)
      ? staffId
      : "all");

  const annualYears = useMemo(
    () => annualPeriodYears(periodOptions),
    [periodOptions],
  );
  const yearPeriodOptions = useMemo(() => {
    const months = disciplinePeriodsForYear(periodYear)
      .filter((month) => periodOptions.includes(month))
      .sort()
      .reverse();
    return [annualPeriodValue(periodYear), ...months];
  }, [periodOptions, periodYear]);

  function changePeriodYear(nextYear: number) {
    setPeriodYear(nextYear);
    if (parseAnnualPeriodYear(period) != null) {
      setPeriod(annualPeriodValue(nextYear));
      return;
    }
    const month = period.slice(5, 7);
    const sameMonth = `${nextYear}-${month}`;
    if (/^\d{2}$/.test(month) && periodOptions.includes(sameMonth)) {
      setPeriod(sameMonth);
      return;
    }
    const months = disciplinePeriodsForYear(nextYear)
      .filter((item) => periodOptions.includes(item))
      .sort();
    setPeriod(months[months.length - 1] || annualPeriodValue(nextYear));
  }

  const rows = useMemo(() => {
    const reportFor = (periodLabel: string) => {
      const disciplineByStaff = new Map<string, AttendancePeriodSummary>();
      for (const item of disciplineSummaries) {
        if (item.periodLabel !== periodLabel) continue;
        disciplineByStaff.set(item.staffId, item);
      }
      return buildIndividualScoreReport({
        staffList: deptStaff,
        periodLabel,
        functions,
        indicators,
        actuals,
        assessments,
        disciplineByStaff,
        activities,
        adminStaffIds,
        tickets,
        agents,
        allStaff: staff,
        itTeam,
        managerUserStaffIds: managerStaffIds,
        majuGroups,
        scoreMethodByJabatan: jabatanScoreMethods,
      });
    };
    const annualYear = parseAnnualPeriodYear(period);
    if (annualYear == null) return reportFor(period);
    return averageIndividualScoreRows(
      disciplinePeriodsForYear(annualYear).map((month) => reportFor(month)),
      period,
    );
  }, [
    deptStaff,
    period,
    functions,
    indicators,
    actuals,
    assessments,
    disciplineSummaries,
    activities,
    adminStaffIds,
    tickets,
    agents,
    staff,
    itTeam,
    managerStaffIds,
    majuGroups,
    jabatanScoreMethods,
  ]);

  const filtered = useMemo(() => {
    if (selectedStaffId === "all") return rows;
    return rows.filter((r) => r.staffId === selectedStaffId);
  }, [rows, selectedStaffId]);

  const functionColumns = useMemo(() => {
    return functions
      .filter((f) => f.departmentId === deptId && f.active)
      .sort((a, b) => compareByMaju(a, b, majuGroups));
  }, [functions, deptId, majuGroups]);

  const avgOverall = useMemo(() => {
    const withScore = filtered.filter((r) => r.overall != null);
    if (!withScore.length) return null;
    return (
      Math.round(
        (withScore.reduce((s, r) => s + (r.overall ?? 0), 0) /
          withScore.length) *
          10,
      ) / 10
    );
  }, [filtered]);

  return (
    <div className="space-y-4">
      <div className="panel relative z-30 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4 sm:p-4">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Departemen</span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
            value={deptId}
            disabled={Boolean(lockedDepartmentId) || departments.length <= 1}
            onChange={(e) => {
              setDeptId(e.target.value);
              if (!lockedStaffId) setStaffId("all");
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
          <span className="text-xs text-ink-muted">Tahun</span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
            value={periodYear}
            onChange={(e) => changePeriodYear(Number(e.target.value))}
          >
            {annualYears.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Periode</span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
            value={yearPeriodOptions.includes(period) ? period : yearPeriodOptions[0]}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {yearPeriodOptions.map((item) => (
              <option key={item} value={item}>
                {formatScorePeriodLabel(item)}
              </option>
            ))}
          </select>
        </label>
        <div className="text-sm">
          <span className="text-xs text-ink-muted">Karyawan</span>
          <StaffLookup
            staff={deptStaff}
            value={selectedStaffId}
            disabled={Boolean(lockedStaffId)}
            onChange={setStaffId}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="text-sm text-ink-muted">
          Periode{" "}
          <strong>{formatScorePeriodLabel(period)}</strong>
          {" · "}
          {filtered.length} karyawan
          {avgOverall != null ? (
            <>
              {" · "}rata-rata skor{" "}
              <strong className="text-brand">{avgOverall}</strong>
            </>
          ) : null}
        </p>
        <p className="text-[11px] text-ink-muted">
          Skor fungsi = rata-rata indikator yang ada nilainya. Total = bobot MAJU.
          Indikator atau fungsi tanpa nilai tidak dihitung. Huruf sebelum syarat ambang.
        </p>
      </div>

      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-bg-elevated/70 text-xs text-ink-muted uppercase">
                <th className="px-3 py-2.5 font-medium">Karyawan</th>
                {functionColumns.map((f) => (
                  <th key={f.id} className="px-3 py-2.5 font-medium">
                    {f.name}
                    <span className="mt-0.5 block font-normal normal-case text-[10px]">
                      {majuGroup(f.groupCode, majuGroups).code} · {f.weightPercent}%
                    </span>
                  </th>
                ))}
                <th className="px-3 py-2.5 font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={functionColumns.length + 2}
                    className="px-4 py-10 text-center text-sm text-ink-muted"
                  >
                    Belum ada data skor untuk filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const byFn = new Map(
                    r.functions.map((f) => [f.functionId, f]),
                  );
                  return (
                    <tr key={r.staffId} className="border-b border-line">
                      <td className="px-3 py-3">
                        <p className="font-medium">{r.staffName}</p>
                        <p className="text-xs text-ink-muted">
                          {r.employeeCode}
                          {r.position ? ` · ${r.position}` : ""}
                        </p>
                      </td>
                      {functionColumns.map((f) => {
                        const cell = byFn.get(f.id);
                        return (
                          <td key={f.id} className="px-3 py-3">
                            {cell?.score != null ? (
                              <>
                                <span className="font-semibold text-brand">
                                  {formatScore(cell.score)}
                                </span>
                                {cell.source ? (
                                  <span className="mt-0.5 block text-[10px] text-ink-muted">
                                    {SOURCE_LABEL[cell.source]}
                                  </span>
                                ) : null}
                              </>
                            ) : (
                              <span className="text-ink-muted">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-3">
                        {r.overall != null ? (
                          <span className="text-base font-semibold text-brand">
                            {formatScore(r.overall)}
                            {kpiGrade(r.overall) ? (
                              <span className="ml-1">{kpiGrade(r.overall)?.letter}</span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

