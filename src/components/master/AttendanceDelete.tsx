"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatDisciplinePeriodLabel,
  resolveDisciplineDeleteRange,
  type DisciplineDeleteUnit,
} from "@/lib/discipline-period";
import type { Department, StaffMember } from "@/lib/types";

export function AttendanceDelete({
  departments,
  staff,
  periods,
  initialDepartmentId,
  initialPeriod,
}: {
  departments: Department[];
  staff: StaffMember[];
  periods: string[];
  initialDepartmentId: string;
  initialPeriod: string;
}) {
  const router = useRouter();
  const [departmentId, setDepartmentId] = useState(
    departments.some((item) => item.id === initialDepartmentId)
      ? initialDepartmentId
      : "all",
  );
  const [scope, setScope] = useState<"staff" | "all">("staff");
  const [staffId, setStaffId] = useState("");
  const [unit, setUnit] = useState<DisciplineDeleteUnit>(
    initialPeriod ? "period" : "day",
  );
  const [date, setDate] = useState("");
  const [month, setMonth] = useState("");
  const [period, setPeriod] = useState(
    periods.includes(initialPeriod) ? initialPeriod : "",
  );
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const staffOptions = useMemo(() => {
    const list =
      departmentId === "all"
        ? staff
        : staff.filter((member) => member.departmentId === departmentId);
    return [...list].sort((a, b) => a.name.localeCompare(b.name, "id"));
  }, [staff, departmentId]);

  const selectedStaff = staffOptions.find((member) => member.id === staffId) ?? null;
  const selectedDept = departments.find((item) => item.id === departmentId) ?? null;
  const anchor =
    unit === "month" ? month : unit === "period" ? period : date;
  const preview = useMemo(() => {
    if (!anchor) return null;
    const range = resolveDisciplineDeleteRange(unit, anchor);
    return "error" in range ? null : range;
  }, [unit, anchor]);

  const whoLabel =
    scope === "all"
      ? selectedDept
        ? `semua staf ${selectedDept.name}`
        : "semua staf"
      : selectedStaff
        ? `${selectedStaff.name} (${selectedStaff.employeeCode})`
        : "";

  async function submitDelete() {
    setError(null);
    setMessage(null);
    if (!preview) {
      setError("Pilih tanggal, minggu, bulan, atau periode yang akan dihapus.");
      return;
    }
    if (scope === "staff" && !selectedStaff) {
      setError("Pilih staf yang datanya akan dihapus.");
      return;
    }
    const ok = window.confirm(
      `Hapus data kedisiplinan ${whoLabel} pada ${preview.label}?\n\nBaris absensi pada rentang itu akan dihapus. Skor periode dan penilaian Kedisiplinan & Kehadiran dihitung ulang. Tindakan ini tidak bisa dibatalkan.`,
    );
    if (!ok) return;

    setDeleting(true);
    const res = await fetch("/api/master/attendance/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope,
        staffId: scope === "staff" ? staffId : undefined,
        departmentId: scope === "all" && departmentId !== "all" ? departmentId : undefined,
        unit,
        anchor,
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
      setMessage(`Tidak ada data absensi pada ${result?.label || preview.label}.`);
      return;
    }
    const removed = [
      deletedRecords ? `${deletedRecords} baris absensi` : "",
      deletedSummaries ? `${deletedSummaries} ringkasan skor` : "",
    ]
      .filter(Boolean)
      .join(" dan ");
    setMessage(
      `Terhapus ${removed} · ${result?.staffCount ?? 0} staf · ${result?.label || preview.label}. Skor periode dihitung ulang.`,
    );
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="panel space-y-4 p-4 sm:p-5">
        <p className="text-sm text-ink-muted">
          Pilih siapa dan rentang waktunya. Baris absensi pada rentang itu
          dihapus, lalu skor periode (tanggal 21–20) dihitung ulang. Minggu
          dihitung Senin–Minggu. Bulan kalender adalah tanggal 1 sampai akhir
          bulan.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="text-xs text-ink-muted">Departemen</span>
            <select
              className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setStaffId("");
              }}
            >
              <option value="all">Semua departemen</option>
              {departments.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} — {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-xs text-ink-muted">Siapa</span>
            <select
              className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
              value={scope}
              onChange={(e) =>
                setScope(e.target.value === "all" ? "all" : "staff")
              }
            >
              <option value="staff">Satu staf</option>
              <option value="all">
                {selectedDept ? `Semua staf ${selectedDept.name}` : "Semua staf"}
              </option>
            </select>
          </label>
          {scope === "staff" ? (
            <label className="text-sm">
              <span className="text-xs text-ink-muted">Staf</span>
              <select
                className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
              >
                <option value="">Pilih staf</option>
                {staffOptions.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.employeeCode} — {member.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="self-end rounded-xl border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm text-danger">
              {selectedDept
                ? `Semua staf ${selectedDept.name} pada rentang ini akan terhapus.`
                : "Semua staf pada rentang ini akan terhapus."}
            </p>
          )}
          <label className="text-sm">
            <span className="text-xs text-ink-muted">Rentang</span>
            <select
              className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
              value={unit}
              onChange={(e) => setUnit(e.target.value as DisciplineDeleteUnit)}
            >
              <option value="day">Satu hari</option>
              <option value="week">Satu minggu</option>
              <option value="month">Satu bulan kalender</option>
              <option value="period">Satu periode disiplin (21–20)</option>
            </select>
          </label>
          {unit === "month" ? (
            <label className="text-sm sm:col-span-2">
              <span className="text-xs text-ink-muted">Bulan</span>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
              />
            </label>
          ) : unit === "period" ? (
            <label className="text-sm sm:col-span-2">
              <span className="text-xs text-ink-muted">Periode disiplin</span>
              <select
                className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              >
                <option value="">Pilih periode</option>
                {periods.map((item) => (
                  <option key={item} value={item}>
                    {formatDisciplinePeriodLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="text-sm sm:col-span-2">
              <span className="text-xs text-ink-muted">
                {unit === "week" ? "Tanggal di dalam minggu" : "Tanggal"}
              </span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5"
              />
            </label>
          )}
        </div>

        <div className="rounded-xl border border-line bg-bg-elevated px-4 py-3 text-sm">
          <p className="text-xs text-ink-muted">Yang akan dihapus</p>
          <p className="mt-1 font-medium">
            {whoLabel || "Belum memilih staf"}
            {preview ? ` · ${preview.label}` : " · belum memilih rentang"}
          </p>
        </div>

        {message ? <p className="text-sm text-ok">{message}</p> : null}
        {error ? <p className="text-sm text-danger">{error}</p> : null}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void submitDelete()}
            disabled={deleting}
            className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger disabled:opacity-60"
          >
            {deleting ? "Menghapus..." : "Hapus data"}
          </button>
          <Link
            href="/master/attendance"
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-bg-elevated"
          >
            Kembali ke skor
          </Link>
        </div>
      </div>
    </div>
  );
}
