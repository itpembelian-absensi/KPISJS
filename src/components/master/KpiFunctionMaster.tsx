"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { compareByMaju, groupKpiFunctions, type MajuGroup } from "@/lib/kpi-maju";
import type { Department, KpiFunction } from "@/lib/types";

function resolveDeptFilter(
  raw: string | null,
  departments: Department[],
): string {
  if (raw === "all") return "all";
  if (raw && departments.some((d) => d.id === raw)) return raw;
  return departments[0]?.id ?? "all";
}

export function KpiFunctionMaster({
  initial,
  departments,
  majuGroups,
}: {
  initial: KpiFunction[];
  departments: Department[];
  majuGroups: MajuGroup[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const deptFilter = resolveDeptFilter(params.get("departmentId"), departments);

  function setDeptFilter(value: string) {
    const next = new URLSearchParams(params.toString());
    next.set("departmentId", value);
    router.push(`/master/kpi-functions?${next.toString()}`);
  }

  const filtered = useMemo(
    () =>
      (deptFilter === "all"
        ? items
        : items.filter((f) => f.departmentId === deptFilter)
      ).slice().sort((a, b) => compareByMaju(a, b, majuGroups)),
    [items, deptFilter, majuGroups],
  );

  const activeTotal = useMemo(
    () =>
      filtered
        .filter((f) => f.active)
        .reduce((sum, f) => sum + f.weightPercent, 0),
    [filtered],
  );

  const listQuery =
    deptFilter !== "all"
      ? `?departmentId=${encodeURIComponent(deptFilter)}`
      : "?departmentId=all";

  const addHref =
    deptFilter !== "all"
      ? `/master/kpi-functions/new?departmentId=${encodeURIComponent(deptFilter)}`
      : "/master/kpi-functions/new";

  async function remove(f: KpiFunction) {
    if (
      !confirm(
        `Hapus fungsi KPI "${f.name}"?\n\nJika masih dipakai perintah kerja atau penilaian, penghapusan akan ditolak.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      const res = await fetch("/api/master/kpi-functions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteId: f.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal menghapus");
        return;
      }
      setItems((prev) => prev.filter((x) => x.id !== f.id));
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-end justify-between gap-3 p-3 sm:p-4">
        <label className="block min-w-[200px] flex-1 text-sm">
          <span className="text-xs text-ink-muted">Filter departemen</span>
          <select
            className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5 sm:max-w-sm"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
          >
            <option value="all">Semua departemen</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <Link
            href="/kpi/function-report?departmentId=all"
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-bg-elevated"
          >
            Laporan
          </Link>
          <a
            href={`/api/kpi/function-report/export?format=xlsx&departmentId=${encodeURIComponent(deptFilter)}`}
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-bg-elevated"
          >
            Excel
          </a>
          <a
            href={`/api/kpi/function-report/export?format=pdf&departmentId=${encodeURIComponent(deptFilter)}`}
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-bg-elevated"
          >
            PDF
          </a>
          <Link
            href={`/kpi/function-report?departmentId=${encodeURIComponent(deptFilter)}&print=1`}
            className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-bg-elevated"
          >
            Cetak
          </Link>
          <Link
            href={addHref}
            className="rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white"
          >
            Add
          </Link>
        </div>
      </div>

      {error ? (
        <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <h2 className="font-semibold">Daftar fungsi KPI</h2>
            <p className="text-xs text-ink-muted">
              Fungsi dikelompokkan MAJU:{" "}
              {majuGroups
                .filter((group) => group.active)
                .map((group) => `${group.name} ${group.weightPercent}%`)
                .join(", ")}
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={`text-sm font-semibold ${
                Math.abs(activeTotal - 100) < 0.01 ? "text-ok" : "text-warn"
              }`}
            >
              Total aktif filter:{" "}
              {activeTotal.toFixed(activeTotal % 1 ? 1 : 0)}%
            </p>
            {deptFilter !== "all" ? (
              <Link
                href={`/master/kpi-score-rules?departmentId=${encodeURIComponent(deptFilter)}`}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium hover:border-brand hover:text-brand"
              >
                Lihat aturan skor departemen
              </Link>
            ) : null}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-muted">
            Belum ada fungsi untuk filter ini.{" "}
            <Link href={addHref} className="font-medium text-brand hover:underline">
              Add fungsi
            </Link>
          </p>
        ) : (
          <FunctionTables
            departments={
              deptFilter === "all"
                ? departments.filter((department) =>
                    filtered.some((item) => item.departmentId === department.id),
                  )
                : departments.filter((department) => department.id === deptFilter)
            }
            functions={filtered}
            majuGroups={majuGroups}
            showAllGroups={deptFilter !== "all"}
            listQuery={listQuery}
            onDelete={remove}
          />
        )}
      </div>
    </div>
  );
}

function FunctionTables({
  departments,
  functions,
  majuGroups,
  showAllGroups,
  listQuery,
  onDelete,
}: {
  departments: Department[];
  functions: KpiFunction[];
  majuGroups: MajuGroup[];
  showAllGroups: boolean;
  listQuery: string;
  onDelete: (item: KpiFunction) => void;
}) {
  return (
    <div className="space-y-6">
      {departments.map((department) => {
        const rows = functions.filter((item) => item.departmentId === department.id);
        const groups = groupKpiFunctions(rows, majuGroups).filter(
          (entry) => showAllGroups || entry.items.length > 0,
        );
        return (
          <div key={department.id} className="overflow-x-auto">
            <p className="px-4 pt-3 text-xs text-ink-muted">
              {department.code} — {department.name}
            </p>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-bg-elevated/70 text-xs text-ink-muted uppercase">
                  <th className="px-4 py-2.5 font-medium">Fungsi</th>
                  <th className="w-24 px-4 py-2.5 font-medium">Bobot</th>
                  <th className="px-4 py-2.5 font-medium">Fokus standar</th>
                  <th className="px-4 py-2.5 font-medium">Aturan</th>
                  <th className="px-4 py-2.5 font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(({ group, items }) => (
                  <Fragment key={`${department.id}-${group.code}`}>
                    <tr className="border-b border-line bg-bg-elevated/80">
                      <td className="px-4 py-2.5 font-semibold">
                        {group.code} — {group.name}
                        <span className="ml-2 font-normal text-ink-muted">
                          {group.subtitle}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-md bg-brand px-2 py-0.5 text-xs font-semibold text-white">
                          {group.weightPercent}%
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-ink-muted">
                        {items.length === 0
                          ? "Belum ada fungsi di grup ini"
                          : `${items.length} fungsi`}
                      </td>
                      <td />
                      <td />
                    </tr>
                    {items.map((item) => (
                      <tr key={item.id} className="border-b border-line">
                        <td className="px-4 py-3 pl-8 font-medium">
                          {item.name}
                          {item.active ? null : (
                            <span className="ml-2 rounded-md bg-line px-2 py-0.5 text-[11px] font-normal text-ink-muted">
                              Nonaktif
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-deep">
                            {item.weightPercent}%
                          </span>
                        </td>
                        <td className="px-4 py-3 text-ink-muted">{item.focus || "—"}</td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/master/kpi-score-rules?departmentId=${encodeURIComponent(item.departmentId)}`}
                            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium hover:border-brand hover:text-brand"
                          >
                            Lihat aturan
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            <Link
                              href={`/master/kpi-functions/${item.id}/edit${listQuery}`}
                              className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium hover:bg-bg-elevated"
                            >
                              Change
                            </Link>
                            <button
                              type="button"
                              onClick={() => onDelete(item)}
                              className="rounded-lg border border-danger/30 px-2.5 py-1 text-xs text-danger hover:bg-danger/5"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
