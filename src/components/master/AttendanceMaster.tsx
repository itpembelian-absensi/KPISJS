"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  disciplinePeriodFromDate,
  formatDisciplinePeriodLabel,
  formatIsoDateId,
  type DisciplineDeleteUnit,
} from "@/lib/discipline-period";
import {
  todayIsoJakarta,
  VIOLATION_LEVELS,
  type ViolationLevel,
} from "@/lib/discipline-score";
import type {
  AttendancePeriodSummary,
  AttendanceRecord,
  Department,
  StaffMember,
} from "@/lib/types";

type SummaryRow = AttendancePeriodSummary & { staff: StaffMember | null };

type SortKey =
  | "name"
  | "period"
  | "present"
  | "absent"
  | "late"
  | "overtime"
  | "score";

export function AttendanceMaster({
  departments,
  staff,
  initialSummaries,
  periods,
}: {
  departments: Department[];
  staff: StaffMember[];
  initialSummaries: SummaryRow[];
  periods: string[];
}) {
  const router = useRouter();
  const [summaries, setSummaries] = useState(initialSummaries);
  const [periodList, setPeriodList] = useState(periods);
  const [deptFilter, setDeptFilter] = useState("all");
  const [staffFilter, setStaffFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState(() =>
    disciplinePeriodFromDate(todayIsoJakarta()),
  );
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [savingViolationId, setSavingViolationId] = useState<string | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openClockId, setOpenClockId] = useState<string | null>(null);
  const [clockRows, setClockRows] = useState<
    Record<string, AttendanceRecord[] | "loading">
  >({});

  const staffOptions = useMemo(() => {
    const visibleIds = new Set(summaries.map((row) => row.staffId));
    return staff
      .filter(
        (member) =>
          (member.active || visibleIds.has(member.id)) &&
          (deptFilter === "all" || member.departmentId === deptFilter),
      )
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
  }, [staff, summaries, deptFilter]);

  const filtered = useMemo(() => {
    const rows = summaries.filter((row) => {
      if (deptFilter !== "all" && row.staff?.departmentId !== deptFilter) {
        return false;
      }
      if (staffFilter !== "all" && row.staffId !== staffFilter) {
        return false;
      }
      if (periodFilter !== "all" && row.periodLabel !== periodFilter) {
        return false;
      }
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    const value = (row: SummaryRow): string | number => {
      if (sortKey === "name") return row.staff?.name ?? "";
      if (sortKey === "period") return row.periodLabel;
      if (sortKey === "present") return row.presentDays;
      if (sortKey === "absent") return row.absentDays;
      if (sortKey === "late") return row.lateCount;
      if (sortKey === "overtime") return row.totalOvertimeMinutes;
      return row.disciplineScore;
    };
    return [...rows].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const compared =
        typeof left === "string" || typeof right === "string"
          ? String(left).localeCompare(String(right), "id")
          : left - right;
      if (compared !== 0) return compared * dir;
      const name = (a.staff?.name ?? "").localeCompare(b.staff?.name ?? "", "id");
      if (name !== 0) return name;
      return b.periodLabel.localeCompare(a.periodLabel);
    });
  }, [summaries, deptFilter, staffFilter, periodFilter, sortKey, sortDir]);

  const avgScore =
    filtered.length === 0
      ? null
      : filtered.reduce((sum, s) => sum + s.disciplineScore, 0) / filtered.length;

  async function toggleClocks(row: SummaryRow) {
    if (openClockId === row.id) {
      setOpenClockId(null);
      return;
    }
    setOpenClockId(row.id);
    if (clockRows[row.id] && clockRows[row.id] !== "loading") return;
    setClockRows((prev) => ({ ...prev, [row.id]: "loading" }));
    const params = new URLSearchParams({
      staffId: row.staffId,
      period: row.periodLabel,
    });
    const res = await fetch(`/api/master/attendance/records?${params}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Gagal memuat jam masuk dan pulang");
      setClockRows((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      setOpenClockId(null);
      return;
    }
    const records = (data.records || []) as AttendanceRecord[];
    setClockRows((prev) => ({
      ...prev,
      [row.id]: [...records].sort((a, b) => a.workDate.localeCompare(b.workDate)),
    }));
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(key === "name" || key === "period" ? "asc" : "desc");
  }

  const deleteHref = useMemo(() => {
    const params = new URLSearchParams();
    if (deptFilter !== "all") params.set("dept", deptFilter);
    if (periodFilter !== "all") params.set("period", periodFilter);
    const query = params.toString();
    return query
      ? `/master/attendance/hapus?${query}`
      : "/master/attendance/hapus";
  }, [deptFilter, periodFilter]);

  async function importFromDisk() {
    setImporting(true);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/master/attendance/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    setImporting(false);
    if (!res.ok) {
      setError(data.error || "Gagal impor template.xlsx");
      return;
    }
    applyImportResult(data.result);
  }

  async function importUpload(file: File) {
    setImporting(true);
    setError(null);
    setMessage(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/master/attendance/import", {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    setImporting(false);
    if (!res.ok) {
      setError(data.error || "Gagal unggah/impor Excel");
      return;
    }
    applyImportResult(data.result);
  }

  function applyImportResult(result: {
    totalRows: number;
    imported: number;
    updated: number;
    skipped: number;
    unknownCodes?: string[];
    periods?: string[];
    staffCount: number;
    staffCreated?: number;
    createdStaff?: Array<{ employeeCode: string; name: string }>;
  }) {
    const created =
      result.staffCreated && result.staffCreated > 0
        ? ` · ${result.staffCreated} staf baru: ${(result.createdStaff || [])
            .map((s) => s.employeeCode)
            .join(", ")}`
        : "";
    const unknown =
      result.unknownCodes && result.unknownCodes.length
        ? ` · tidak di Master Staf (dilewati): ${result.unknownCodes.join(", ")}`
        : "";
    setMessage(
      `Impor OK: ${result.totalRows} baris · ${result.imported} baru · ${result.updated} update · ${result.skipped} dilewati · ${result.staffCount} staf${created}${unknown}`,
    );
    if (result.periods?.length) {
      setPeriodList((prev) =>
        [...new Set([...result.periods!, ...prev])].sort().reverse(),
      );
      setPeriodFilter(result.periods[0]);
    }
    router.refresh();
    // reload summaries
    void refreshList(result.periods?.[0]);
  }

  async function refreshList(period?: string) {
    const q = new URLSearchParams();
    if (period) q.set("periodLabel", period);
    const res = await fetch(`/api/kpi/attendance?${q.toString()}`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setSummaries(data.summaries || []);
      if (data.periods) setPeriodList(data.periods);
    }
  }

  async function saveViolation(row: SummaryRow, level: ViolationLevel) {
    if (row.violationLevel === level) return;
    setSavingViolationId(row.id);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/master/attendance/violation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        staffId: row.staffId,
        periodLabel: row.periodLabel,
        violationLevel: level,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSavingViolationId(null);
    if (!res.ok || !data.summary) {
      setError(data.error || "Gagal menyimpan tingkat pelanggaran");
      return;
    }
    const saved = data.summary as AttendancePeriodSummary;
    setSummaries((prev) =>
      prev.map((item) =>
        item.id === row.id
          ? { ...item, ...saved, staff: item.staff }
          : item,
      ),
    );
    setMessage("Tingkat pelanggaran disimpan. Skor kedisiplinan dihitung ulang.");
    router.refresh();
  }

  async function deleteDiscipline(input: {
    scope: "staff" | "all";
    staffId?: string;
    unit: DisciplineDeleteUnit;
    anchor: string;
    who: string;
    label: string;
  }) {
    const who =
      input.scope === "all" ? "SEMUA staf" : input.who || "staf yang dipilih";
    const ok = window.confirm(
      `Hapus data kedisiplinan ${who} pada ${input.label}?\n\nBaris absensi pada rentang itu akan dihapus. Skor periode dan penilaian Kedisiplinan & Kehadiran dihitung ulang. Tindakan ini tidak bisa dibatalkan.`,
    );
    if (!ok) return;

    setDeleting(true);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/master/attendance/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: input.scope,
        staffId: input.staffId,
        unit: input.unit,
        anchor: input.anchor,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setDeleting(false);
    if (!res.ok) {
      setError(data.error || "Gagal menghapus data kedisiplinan");
      return;
    }
    const result = data.result as {
      deletedRecords?: number;
      deletedSummaries?: number;
      label?: string;
      staffCount?: number;
    };
    const deletedRecords = result?.deletedRecords ?? 0;
    const deletedSummaries = result?.deletedSummaries ?? 0;
    if (!deletedRecords && !deletedSummaries) {
      setMessage(
        `Tidak ada data absensi pada ${result?.label || input.label}.`,
      );
      return;
    }
    const removed = [
      deletedRecords ? `${deletedRecords} baris absensi` : "",
      deletedSummaries ? `${deletedSummaries} ringkasan skor` : "",
    ]
      .filter(Boolean)
      .join(" dan ");
    setMessage(
      `Terhapus ${removed} · ${result?.staffCount ?? 0} staf · ${result?.label || input.label}. Skor periode dihitung ulang.`,
    );
    router.refresh();
    void refreshList(periodFilter === "all" ? undefined : periodFilter);
  }

  return (
    <div className="space-y-4">
      <div className="panel space-y-3 p-4 sm:p-5">
        <h2 className="font-semibold">Impor absensi dari Excel</h2>
        <p className="text-sm text-ink-muted">
          Mendukung format export absensi HR (
          <strong>template.xlsx</strong> — sheet Export Attendance) dan template
          sederhana. Kolom utama: <strong>Employee ID / NIK</strong>,{" "}
          <strong>Date / Tanggal</strong>, Check In/Out, Schedule In/Out,
          Shift, Attendance Code, Time Off Code, Overtime. Hanya karyawan yang
          sudah ada di Master Staf yang diimpor. NIK yang tidak dikenal
          dilewati.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/master/attendance/template"
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-bg-elevated"
          >
            Download template sederhana
          </a>
          <button
            type="button"
            onClick={importFromDisk}
            disabled={importing}
            className="rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
          >
            {importing ? "Mengimpor..." : "Import template.xlsx"}
          </button>
          <label className="cursor-pointer rounded-xl border border-line px-4 py-2.5 text-sm hover:bg-bg-elevated">
            {importing ? "Mengunggah..." : "Unggah file Excel"}
            <input
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              disabled={importing}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importUpload(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        {message ? <p className="text-sm text-ok">{message}</p> : null}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </div>

      <div className="panel space-y-3 p-3 sm:p-4">
        <div className="grid gap-3 lg:grid-cols-3">
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Filter departemen</span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
            value={deptFilter}
            onChange={(e) => {
              const next = e.target.value;
              setDeptFilter(next);
              setStaffFilter((current) => {
                if (current === "all") return current;
                const member = staff.find((item) => item.id === current);
                if (!member || (next !== "all" && member.departmentId !== next)) {
                  return "all";
                }
                return current;
              });
            }}
          >
            <option value="all">Semua</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">Filter karyawan</span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
          >
            <option value="all">Semua karyawan</option>
            {staffOptions.map((member) => (
              <option key={member.id} value={member.id}>
                {member.employeeCode} — {member.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-xs text-ink-muted">
            Periode disiplin (tgl 21 – 20)
          </span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
            value={periodFilter}
            onChange={(e) => {
              setPeriodFilter(e.target.value);
              void refreshList(
                e.target.value === "all" ? undefined : e.target.value,
              );
            }}
          >
            <option value="all">Semua periode</option>
            {periodList.map((p) => (
              <option key={p} value={p}>
                {formatDisciplinePeriodLabel(p)}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-ink-muted">
            Tidak perlu menambah periode manual. Daftar sudah mencakup tahun
            lalu–depan (termasuk Agustus/Desember). Skor muncul setelah Anda
            impor Excel yang berisi tanggal di rentang periode itu.
          </p>
        </label>
        </div>
        <div className="flex justify-end">
          <Link
            href={deleteHref}
            className="rounded-xl border border-danger/30 px-4 py-2.5 text-sm font-medium text-danger hover:bg-danger/5"
          >
            Hapus data
          </Link>
        </div>
      </div>

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <h2 className="font-semibold">Skor kedisiplinan</h2>
            <p className="text-xs text-ink-muted">
              Rata-rata 4 komponen (25%): kehadiran, keterlambatan (skala per
              kali), laporan harian (skala persen), dan pelanggaran. Otomatis
              masuk penilaian KPI
              &quot;Kedisiplinan &amp; Kehadiran&quot;
            </p>
          </div>
          {avgScore != null ? (
            <p className="text-sm font-semibold text-brand">
              Rata-rata: {avgScore.toFixed(1)}
            </p>
          ) : null}
        </div>

        {filtered.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-muted">
            {summaries.length === 0
              ? "Belum ada data. Impor Excel absensi terlebih dahulu."
              : "Tidak ada data untuk filter ini."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-bg-elevated/70 text-xs text-ink-muted uppercase">
                  <SortHeader
                    label="Staf"
                    active={sortKey === "name"}
                    dir={sortDir}
                    onClick={() => toggleSort("name")}
                  />
                  <SortHeader
                    label="Periode"
                    active={sortKey === "period"}
                    dir={sortDir}
                    onClick={() => toggleSort("period")}
                  />
                  <SortHeader
                    label="Hadir"
                    active={sortKey === "present"}
                    dir={sortDir}
                    onClick={() => toggleSort("present")}
                  />
                  <SortHeader
                    label="Absen"
                    active={sortKey === "absent"}
                    dir={sortDir}
                    onClick={() => toggleSort("absent")}
                  />
                  <SortHeader
                    label="Telat"
                    active={sortKey === "late"}
                    dir={sortDir}
                    onClick={() => toggleSort("late")}
                  />
                  <th className="px-4 py-2.5 font-medium">Pelanggaran</th>
                  <SortHeader
                    label="Lembur"
                    active={sortKey === "overtime"}
                    dir={sortDir}
                    onClick={() => toggleSort("overtime")}
                  />
                  <SortHeader
                    label="Skor"
                    active={sortKey === "score"}
                    dir={sortDir}
                    onClick={() => toggleSort("score")}
                  />
                  <th className="px-4 py-2.5 font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <Fragment key={s.id}>
                  <tr className="border-b border-line">
                    <td className="px-4 py-3">
                      <p className="font-medium">{s.staff?.name ?? "—"}</p>
                      <p className="text-xs text-ink-muted">
                        {s.staff?.employeeCode}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs leading-snug">
                      {formatDisciplinePeriodLabel(s.periodLabel)}
                    </td>
                    <td className="px-4 py-3">
                      {s.presentDays}/{s.workDays}
                    </td>
                    <td className="px-4 py-3">{s.absentDays}</td>
                    <td className="px-4 py-3">
                      {s.lateCount}x · {s.totalLateMinutes} mnt
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={s.violationLevel || "none"}
                        disabled={
                          savingViolationId === s.id || deleting || importing
                        }
                        onChange={(e) =>
                          void saveViolation(s, e.target.value as ViolationLevel)
                        }
                        className="w-full min-w-[9.5rem] rounded-lg border border-line bg-bg-elevated px-2 py-1.5 text-xs"
                      >
                        {VIOLATION_LEVELS.map((item) => (
                          <option key={item.level} value={item.level}>
                            {item.label} ({item.score})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">{s.totalOvertimeMinutes} mnt</td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold ${
                          s.disciplineScore >= 80
                            ? "text-ok"
                            : s.disciplineScore >= 60
                              ? "text-warn"
                              : "text-danger"
                        }`}
                      >
                        {s.disciplineScore}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void toggleClocks(s)}
                          className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium hover:bg-bg-elevated"
                        >
                          {openClockId === s.id ? "Tutup jam" : "Jam masuk/pulang"}
                        </button>
                        <button
                          type="button"
                          disabled={deleting || importing}
                          onClick={() =>
                            void deleteDiscipline({
                              scope: "staff",
                              staffId: s.staffId,
                              unit: "period",
                              anchor: s.periodLabel,
                              who: s.staff
                                ? `${s.staff.name} (${s.staff.employeeCode})`
                                : "staf ini",
                              label: `periode disiplin ${formatDisciplinePeriodLabel(s.periodLabel)}`,
                            })
                          }
                          className="rounded-lg border border-danger/30 px-2.5 py-1.5 text-xs text-danger hover:bg-danger/5 disabled:opacity-60"
                        >
                          Hapus periode
                        </button>
                      </div>
                    </td>
                  </tr>
                  {openClockId === s.id ? (
                    <tr className="border-b border-line bg-bg-elevated/40">
                      <td colSpan={9} className="px-4 py-3">
                        <ClockTable rows={clockRows[s.id]} />
                      </td>
                    </tr>
                  ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = {
  present: "Hadir",
  absent: "Absen",
  sick: "Sakit",
  leave: "Cuti",
  holiday: "Libur",
  other: "Lainnya",
};

function attendanceDayLabel(code: string, status: string): string {
  const key = code.trim().toLowerCase();
  if (key === "i" || key === "ijin" || key === "izin") return "Ijin";
  if (key === "ct" || key === "cuti") return "Cuti";
  if (key === "s" || key === "sakit" || key === "skt") return "Sakit";
  if (key === "idt") return "IDT";
  if (key === "dlk") return "DLK";
  if (code.trim()) return code.trim();
  return STATUS_LABEL[status] || status;
}

function clockLabel(value: string | null) {
  if (!value) return "—";
  const match = value.match(/(\d{1,2}):(\d{2})/);
  if (!match) return value;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

function ClockTable({ rows }: { rows: AttendanceRecord[] | "loading" | undefined }) {
  if (!rows || rows === "loading") {
    return <p className="text-sm text-ink-muted">Memuat jam masuk dan pulang...</p>;
  }
  if (rows.length === 0) {
    return (
      <p className="text-sm text-ink-muted">
        Tidak ada baris harian pada periode ini.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead>
          <tr className="text-ink-muted uppercase">
            <th className="px-2 py-1.5 font-medium">Tanggal</th>
            <th className="px-2 py-1.5 font-medium">Absen masuk</th>
            <th className="px-2 py-1.5 font-medium">Absen pulang</th>
            <th className="px-2 py-1.5 font-medium">Status</th>
            <th className="px-2 py-1.5 font-medium">Telat</th>
            <th className="px-2 py-1.5 font-medium">Lembur</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-line">
              <td className="px-2 py-1.5">{formatIsoDateId(row.workDate)}</td>
              <td className="px-2 py-1.5 font-medium">{clockLabel(row.clockIn)}</td>
              <td className="px-2 py-1.5 font-medium">{clockLabel(row.clockOut)}</td>
              <td className="px-2 py-1.5">
                {attendanceDayLabel(row.absenceCode, row.status)}
              </td>
              <td className="px-2 py-1.5">
                {row.lateMinutes > 0 ? `${row.lateMinutes} mnt` : "—"}
              </td>
              <td className="px-2 py-1.5">
                {row.overtimeMinutes > 0 ? `${row.overtimeMinutes} mnt` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SortHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onClick: () => void;
}) {
  return (
    <th className="px-4 py-2.5 font-medium">
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center gap-1 uppercase hover:text-ink ${
          active ? "text-ink" : ""
        }`}
      >
        {label}
        <span aria-hidden="true">{active ? (dir === "asc" ? "↑" : "↓") : "↕"}</span>
      </button>
    </th>
  );
}
