"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { FleetReport } from "@/lib/fleet-filter";

export function RekapanEditForm({ report }: { report: FleetReport }) {
  const router = useRouter();
  const [edit, setEdit] = useState({
    reportDate: report.reportDate,
    reportTime: report.reportTime,
    plate: report.plate,
    driver: report.driver,
    vehicleType: report.vehicleType,
    km: report.km,
    issue: report.issue,
    schedule: report.schedule,
    note: report.note,
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/kpi/rekapan/${report.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(edit),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error || "Gagal menyimpan.");
        return;
      }
      router.push("/kpi/rekapan");
      router.refresh();
    } catch {
      setError("Gagal menyimpan perubahan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="panel space-y-4 p-4">
      <div className="grid gap-3 md:grid-cols-3">
        <Field
          label="Tanggal"
          value={edit.reportDate}
          onChange={(value) => setEdit({ ...edit, reportDate: value })}
        />
        <Field
          label="Waktu laporan"
          value={edit.reportTime}
          onChange={(value) => setEdit({ ...edit, reportTime: value })}
        />
        <Field
          label="No pol"
          value={edit.plate}
          onChange={(value) => setEdit({ ...edit, plate: value })}
        />
        <Field
          label="Sopir"
          value={edit.driver}
          onChange={(value) => setEdit({ ...edit, driver: value })}
        />
        <Field
          label="Tipe kendaraan"
          value={edit.vehicleType}
          onChange={(value) => setEdit({ ...edit, vehicleType: value })}
        />
        <Field
          label="KM"
          value={edit.km}
          onChange={(value) => setEdit({ ...edit, km: value })}
        />
      </div>
      <label className="block text-sm">
        Kendala
        <textarea
          value={edit.issue}
          onChange={(event) => setEdit({ ...edit, issue: event.target.value })}
          rows={5}
          className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        Jadwal kirim
        <textarea
          value={edit.schedule}
          onChange={(event) => setEdit({ ...edit, schedule: event.target.value })}
          rows={4}
          className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        Catatan
        <textarea
          value={edit.note}
          onChange={(event) => setEdit({ ...edit, note: event.target.value })}
          rows={3}
          className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
        />
      </label>
      {report.fullText ? (
        <div className="rounded-xl bg-bg-elevated px-3 py-2 text-sm">
          <p className="text-xs text-ink-muted">Teks asli</p>
          <p className="mt-1 whitespace-pre-wrap">{report.fullText}</p>
        </div>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {saving ? "Menyimpan..." : "Simpan perubahan"}
        </button>
        <Link
          href="/kpi/rekapan"
          className="rounded-xl border border-line px-4 py-2 text-sm"
        >
          Batal
        </Link>
      </div>
    </form>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2"
      />
    </label>
  );
}
