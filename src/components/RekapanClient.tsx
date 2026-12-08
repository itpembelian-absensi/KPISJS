"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import { StatCard } from "@/components/StatCard";
import {
  filterFleetReports,
  issueItems,
  openIssueCount,
  type FleetReport,
  type FleetSnapshot,
} from "@/lib/fleet-filter";

type SortKey =
  | "tanggal-desc"
  | "tanggal-asc"
  | "waktu-desc"
  | "waktu-asc"
  | "nopol-asc"
  | "nopol-desc"
  | "sopir-asc"
  | "sopir-desc";

const LAPORAN_TEMPLATE = `Tgl:
Hari:
No Pol:
Supir:
Tipe Kendaraan:
Kendala:
1.
2.
3.
4.
5.
Besok ada jadwal kirim ke:
1.
2.
3.
4.`;

export function RekapanClient({ initial }: { initial: FleetSnapshot }) {
  const [data, setData] = useState(initial);
  const [pesan, setPesan] = useState(LAPORAN_TEMPLATE);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dari, setDari] = useState(todayKey);
  const [sampai, setSampai] = useState(todayKey);
  const [nopol, setNopol] = useState("");
  const [sopir, setSopir] = useState("");
  const [urut, setUrut] = useState<SortKey>("tanggal-desc");
  const [page, setPage] = useState(1);
  const [layar, setLayar] = useState<"kendala" | "tambah">("kendala");
  const [isiEkspor, setIsiEkspor] = useState<"penuh" | "sisa">("penuh");

  const plates = useMemo(() => {
    const values = new Set(
      data.rows.map((row) => row.plate.trim()).filter(Boolean),
    );
    return [...values].sort((a, b) => a.localeCompare(b, "id"));
  }, [data.rows]);

  const drivers = useMemo(() => {
    const values = new Set(
      data.rows.map((row) => row.driver.trim()).filter(Boolean),
    );
    return [...values].sort((a, b) => a.localeCompare(b, "id"));
  }, [data.rows]);

  function exportHref(format: "xlsx" | "pdf") {
    const params = new URLSearchParams({ format, urut });
    if (dari) params.set("dari", dari);
    if (sampai) params.set("sampai", sampai);
    if (nopol) params.set("nopol", nopol);
    if (sopir) params.set("sopir", sopir);
    if (isiEkspor === "sisa") params.set("isi", "sisa");
    return `/api/kpi/rekapan?${params}`;
  }

  const visible = useMemo(
    () =>
      filterFleetReports(data.rows, { dari, sampai, nopol, sopir, urut }),
    [data.rows, dari, sampai, nopol, sopir, urut],
  );

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visible.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  useEffect(() => {
    setPage(1);
  }, [dari, sampai, nopol, sopir, urut]);

  function addFiles(list: FileList | File[]) {
    const next = [...list].filter((file) => file.size > 0).map(toPending);
    if (!next.length) return;
    setFiles((current) => [...current, ...next]);
  }

  function removeFile(index: number) {
    setFiles((current) => {
      const item = current[index];
      if (item?.url) URL.revokeObjectURL(item.url);
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  }

  function clearFiles() {
    setFiles((current) => {
      current.forEach((item) => {
        if (item.url) URL.revokeObjectURL(item.url);
      });
      return [];
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const body = new FormData();
    body.set("pesan", pesan);
    files.forEach((item) => body.append("files", item.file));
    try {
      const response = await fetch("/api/kpi/rekapan", { method: "POST", body });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error || "Gagal menyimpan.");
        return;
      }
      setData(payload.snapshot);
      setPesan(LAPORAN_TEMPLATE);
      clearFiles();
      setNotice(payload.message || "Laporan tersimpan.");
      setLayar("kendala");
    } catch {
      setError("Gagal menyimpan laporan.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleIssue(row: FleetReport, key: string) {
    const currentDone = row.issueDone ?? [];
    const issueDone = currentDone.includes(key)
      ? currentDone.filter((item) => item !== key)
      : [...currentDone, key];
    const previous = data;
    setData((current) => withIssueDone(current, row.id, issueDone));
    setError("");
    try {
      const response = await fetch(`/api/kpi/rekapan/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issueDone }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setData(previous);
        setError(payload.error || "Gagal menandai kendala.");
        return;
      }
      const saved = payload.row as FleetReport | undefined;
      if (saved) setData((current) => withIssueDone(current, row.id, saved.issueDone));
    } catch {
      setData(previous);
      setError("Gagal menandai kendala.");
    }
  }

  async function remove(row: FleetReport) {
    if (!window.confirm(`Hapus laporan ${row.plate || "ini"}?`)) return;
    setError("");
    const response = await fetch(`/api/kpi/rekapan/${row.id}`, { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(payload.error || "Gagal menghapus.");
      return;
    }
    const next = await fetch("/api/kpi/rekapan").then((item) => item.json());
    setData(next);
    setNotice(payload.message || "Laporan dihapus.");
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total laporan" value={String(data.total)} />
        <StatCard label="Masuk hari ini" value={String(data.hariIni)} tone="brand" />
        <StatCard label="Kendaraan" value={String(data.kendaraan)} />
        <StatCard
          label="Kendala hari ini"
          value={String(data.kendalaHariIni)}
          tone={data.kendalaHariIni ? "warn" : "ok"}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 lg:hidden">
        <button
          type="button"
          className={layar === "kendala" ? TAB_ON : TAB_OFF}
          onClick={() => setLayar("kendala")}
        >
          Kendala
        </button>
        <button
          type="button"
          className={layar === "tambah" ? TAB_ON : TAB_OFF}
          onClick={() => setLayar("tambah")}
        >
          Tambah
        </button>
      </div>
      {notice ? <p className="text-sm text-ok lg:hidden">{notice}</p> : null}

      <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
        <form
          onSubmit={onSubmit}
          className={`panel order-2 space-y-3 p-4 xl:order-1 ${
            layar === "tambah" ? "block" : "hidden lg:block"
          }`}
          onPaste={(event) => {
            const images = imageFilesFromClipboard(event.clipboardData);
            if (!images.length) return;
            event.preventDefault();
            addFiles(images);
          }}
        >
          <div>
            <h2 className="text-base font-semibold">Tambah laporan hari ini</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Pilih gambar WhatsApp dari galeri, atau tempel teks laporannya.
            </p>
          </div>
          <input
            id="rekapan-gambar"
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(event) => {
              if (event.target.files) addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <label
            htmlFor="rekapan-gambar"
            className="flex min-h-12 w-full cursor-pointer items-center justify-center rounded-xl bg-brand px-4 text-base font-medium text-white lg:hidden"
          >
            Pilih gambar WhatsApp
          </label>
          <div
            className="hidden rounded-xl border border-dashed border-brand/50 bg-brand-soft/40 px-4 py-4 text-center outline-none focus:ring-2 focus:ring-brand lg:block"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              addFiles(event.dataTransfer.files);
            }}
            tabIndex={0}
          >
            <p className="text-sm font-medium">Tempel gambar di kotak ini</p>
            <p className="mt-1 text-xs text-ink-muted">
              Klik kotak ini, lalu tekan Ctrl+V. Bisa juga seret gambar ke sini.
            </p>
            <label
              htmlFor="rekapan-gambar"
              className="mt-3 inline-block cursor-pointer rounded-xl border border-line bg-surface px-3 py-2 text-sm"
            >
              Pilih file
            </label>
          </div>
          {files.length > 0 ? (
            <div className="grid grid-cols-1 gap-2">
              {files.map((item, index) => (
                <figure
                  key={`${item.file.name}-${item.file.size}-${index}`}
                  className="overflow-hidden rounded-lg border border-line bg-surface"
                >
                  {item.url ? (
                    <img
                      src={item.url}
                      alt={item.file.name || "Pratinjau gambar"}
                      className="max-h-64 w-full bg-bg-elevated object-contain"
                    />
                  ) : (
                    <div className="px-3 py-6 text-center text-sm text-ink-muted">
                      {item.file.name || "Berkas"}
                    </div>
                  )}
                  <figcaption className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="truncate">{item.file.name || "gambar"}</span>
                    <button
                      type="button"
                      className="shrink-0 py-1 text-danger"
                      onClick={() => removeFile(index)}
                    >
                      Hapus
                    </button>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : null}
          <label className="block text-base lg:text-sm">
            Tempel teks dari WhatsApp
            <textarea
              value={pesan}
              onChange={(event) => setPesan(event.target.value)}
              rows={14}
              placeholder="Tgl, No Pol, Sopir, Kendala, Jadwal kirim..."
              className="mt-1 min-h-72 w-full rounded-xl border border-line bg-surface px-3 py-3 text-base lg:text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="min-h-12 w-full rounded-xl bg-brand px-4 py-3 text-base font-medium text-white disabled:opacity-60"
          >
            {saving ? "Menyimpan..." : "Simpan ke rekapan"}
          </button>
          {notice ? <p className="hidden text-sm text-ok lg:block">{notice}</p> : null}
          {error ? <p className="text-sm text-danger">{error}</p> : null}
        </form>

        <section
          className={`panel order-1 min-w-0 p-4 xl:order-2 ${
            layar === "kendala" ? "block" : "hidden lg:block"
          }`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Isi rekapan</h2>
                <p className="text-xs text-ink-muted">
                  Centang kendala yang sudah ditangani.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 text-sm">
                <select
                  value={isiEkspor}
                  onChange={(event) =>
                    setIsiEkspor(event.target.value === "sisa" ? "sisa" : "penuh")
                  }
                  aria-label="Isi export"
                  className="rounded-lg border border-line bg-surface px-2 py-1.5"
                >
                  <option value="penuh">Semua</option>
                  <option value="sisa">Belum dikerjakan</option>
                </select>
                <a
                  href={exportHref("xlsx")}
                  className="rounded-lg bg-brand px-3 py-1.5 font-medium text-white"
                >
                  Excel
                </a>
                <a
                  href={exportHref("pdf")}
                  className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium"
                >
                  PDF
                </a>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
              <FilterField label="Dari">
                <input
                  type="date"
                  value={dari}
                  onChange={(event) => setDari(event.target.value)}
                  className={FILTER_INPUT}
                />
              </FilterField>
              <FilterField label="Sampai">
                <input
                  type="date"
                  value={sampai}
                  onChange={(event) => setSampai(event.target.value)}
                  className={FILTER_INPUT}
                />
              </FilterField>
              <FilterField label="No pol">
                <select
                  value={nopol}
                  onChange={(event) => setNopol(event.target.value)}
                  className={FILTER_INPUT}
                >
                  <option value="">Semua</option>
                  {plates.map((plate) => (
                    <option key={plate} value={plate}>
                      {plate}
                    </option>
                  ))}
                </select>
              </FilterField>
              <FilterField label="Sopir">
                <select
                  value={sopir}
                  onChange={(event) => setSopir(event.target.value)}
                  className={FILTER_INPUT}
                >
                  <option value="">Semua</option>
                  {drivers.map((driver) => (
                    <option key={driver} value={driver}>
                      {driver}
                    </option>
                  ))}
                </select>
              </FilterField>
              <FilterField label="Urutkan" className="col-span-2 sm:col-span-1">
                <select
                  value={urut}
                  onChange={(event) => setUrut(event.target.value as SortKey)}
                  className={FILTER_INPUT}
                >
                  <option value="tanggal-desc">Tanggal terbaru</option>
                  <option value="tanggal-asc">Tanggal terlama</option>
                  <option value="waktu-desc">Waktu terbaru</option>
                  <option value="waktu-asc">Waktu terlama</option>
                  <option value="nopol-asc">No pol A–Z</option>
                  <option value="nopol-desc">No pol Z–A</option>
                  <option value="sopir-asc">Sopir A–Z</option>
                  <option value="sopir-desc">Sopir Z–A</option>
                </select>
              </FilterField>
            </div>
          </div>

          <div className="mt-3 space-y-3 lg:hidden">
            {pageRows.length === 0 ? (
              <p className="py-6 text-sm text-ink-muted">
                Belum ada laporan untuk filter ini.
              </p>
            ) : (
              pageRows.map((row) => (
                <ReportCard
                  key={row.id}
                  row={row}
                  onToggle={toggleIssue}
                  onRemove={remove}
                />
              ))
            )}
          </div>

          <div className="mt-3 hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="text-xs text-ink-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">Waktu</th>
                  <th className="px-2 py-2 font-medium">Tanggal</th>
                  <th className="px-2 py-2 font-medium">Waktu laporan</th>
                  <th className="px-2 py-2 font-medium">No Pol</th>
                  <th className="px-2 py-2 font-medium">Sopir</th>
                  <th className="px-2 py-2 font-medium">Tipe</th>
                  <th className="px-2 py-2 font-medium">Kendala</th>
                  <th className="px-2 py-2 font-medium">Jadwal</th>
                  <th className="px-2 py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-2 py-6 text-ink-muted">
                      Belum ada laporan untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  pageRows.map((row) => (
                    <tr key={row.id} className="border-t border-line align-top">
                      <td className="px-2 py-2 whitespace-nowrap">{row.notedAt}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{row.reportDate}</td>
                      <td className="px-2 py-2">{row.reportTime}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{row.plate}</td>
                      <td className="px-2 py-2">{row.driver}</td>
                      <td className="px-2 py-2">{row.vehicleType}</td>
                      <td className="max-w-[280px] px-2 py-2">
                        <IssueChecks row={row} onToggle={toggleIssue} />
                      </td>
                      <td className="max-w-[220px] px-2 py-2 whitespace-pre-wrap">
                        {row.schedule}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <Link
                          href={`/kpi/rekapan/${row.id}/edit`}
                          className="text-brand"
                        >
                          Ubah
                        </Link>
                        <button
                          type="button"
                          className="ml-2 text-danger"
                          onClick={() => remove(row)}
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {visible.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className="text-ink-muted">
                {(currentPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentPage * PAGE_SIZE, visible.length)} dari{" "}
                {visible.length}
              </p>
              {pageCount > 1 ? (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    className="rounded-lg border border-line px-3 py-2 disabled:opacity-40"
                    disabled={currentPage <= 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Sebelumnya
                  </button>
                  {Array.from({ length: pageCount }, (_, index) => index + 1).map(
                    (number) => (
                      <button
                        key={number}
                        type="button"
                        className={`min-w-9 rounded-lg border px-2 py-2 ${
                          number === currentPage
                            ? "border-brand bg-brand text-white"
                            : "border-line"
                        }`}
                        onClick={() => setPage(number)}
                      >
                        {number}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    className="rounded-lg border border-line px-3 py-2 disabled:opacity-40"
                    disabled={currentPage >= pageCount}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Berikutnya
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

    </div>
  );
}

const PAGE_SIZE = 8;
const TAB_ON = "min-h-11 rounded-xl bg-brand text-sm font-medium text-white";
const TAB_OFF = "min-h-11 rounded-xl border border-line bg-surface text-sm font-medium";

type PendingFile = { file: File; url: string };

function isImageFile(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    /\.(png|jpe?g|gif|webp|bmp|tiff?)$/i.test(file.name)
  );
}

function toPending(file: File): PendingFile {
  const url = isImageFile(file) ? URL.createObjectURL(file) : "";
  return { file, url };
}

function imageFilesFromClipboard(data: DataTransfer): File[] {
  const direct = [...data.files].filter(isImageFile);
  if (direct.length) return direct;
  const fromItems: File[] = [];
  for (const item of data.items) {
    if (item.kind !== "file") continue;
    if (item.type && !item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (file && isImageFile(file)) fromItems.push(file);
  }
  return fromItems;
}

function todayKey(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function withIssueDone(
  snapshot: FleetSnapshot,
  id: string,
  issueDone: string[],
): FleetSnapshot {
  const rows = snapshot.rows.map((row) =>
    row.id === id ? { ...row, issueDone } : row,
  );
  const today = todayKey();
  return {
    ...snapshot,
    rows,
    kendalaHariIni: rows
      .filter((row) => row.notedAt.startsWith(today))
      .reduce((sum, row) => sum + openIssueCount(row.issue, row.issueDone), 0),
  };
}

function IssueChecks({
  row,
  onToggle,
  roomy = false,
}: {
  row: FleetReport;
  onToggle: (row: FleetReport, key: string) => void;
  roomy?: boolean;
}) {
  const items = issueItems(row.issue);
  if (!items.length) return <p className="text-sm text-ink-muted">Tidak ada kendala.</p>;
  const done = new Set(row.issueDone ?? []);
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const checked = done.has(item.key);
        return (
          <li key={item.key}>
            <label
              className={
                roomy
                  ? "flex min-h-11 items-center gap-3 rounded-lg px-1 py-1.5 active:bg-bg-elevated"
                  : "flex items-start gap-2"
              }
            >
              <input
                type="checkbox"
                className={roomy ? "h-5 w-5 shrink-0" : "mt-0.5"}
                checked={checked}
                aria-label={`Tandai sudah ditangani: ${item.text}`}
                onChange={() => onToggle(row, item.key)}
              />
              <span
                className={`${roomy ? "text-base leading-snug" : ""} ${
                  checked ? "text-ink-muted line-through" : ""
                }`}
              >
                {item.text}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

const FILTER_INPUT =
  "mt-1 w-full max-w-full rounded-lg border border-line bg-surface px-2 py-2";

function FilterField({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block min-w-0 text-xs text-ink-muted ${className}`}>
      {label}
      {children}
    </label>
  );
}

function ReportCard({
  row,
  onToggle,
  onRemove,
}: {
  row: FleetReport;
  onToggle: (row: FleetReport, key: string) => void;
  onRemove: (row: FleetReport) => void;
}) {
  const meta = [row.driver, row.vehicleType, row.reportTime].filter(Boolean).join(" · ");
  return (
    <article className="rounded-xl border border-line bg-surface p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold">{row.plate || "Tanpa no pol"}</p>
          <p className="truncate text-sm text-ink-muted">{meta || "—"}</p>
        </div>
        <p className="shrink-0 text-right text-sm">
          <span className="block font-medium">{row.reportDate || "—"}</span>
          <span className="text-xs text-ink-muted">{row.notedAt}</span>
        </p>
      </div>
      <div className="mt-2 border-t border-line pt-2">
        <IssueChecks row={row} onToggle={onToggle} roomy />
      </div>
      {row.schedule ? (
        <p className="mt-2 whitespace-pre-wrap text-sm text-ink-muted">
          <span className="font-medium text-ink">Jadwal. </span>
          {row.schedule}
        </p>
      ) : null}
      <div className="mt-2 flex gap-4 text-sm">
        <Link href={`/kpi/rekapan/${row.id}/edit`} className="py-1 text-brand">
          Ubah
        </Link>
        <button type="button" className="py-1 text-danger" onClick={() => onRemove(row)}>
          Hapus
        </button>
      </div>
    </article>
  );
}
