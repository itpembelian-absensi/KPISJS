"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { MasterEntity } from "@/lib/types";

export function EntityForm({
  initial,
  nextOrder,
}: {
  initial?: MasterEntity | null;
  nextOrder: number;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(initial?.id);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const fd = new FormData(e.currentTarget);
      const res = await fetch("/api/master/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: initial?.id,
          name: fd.get("name"),
          sortOrder: Number(fd.get("sortOrder")),
          active: fd.get("active") === "on",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal menyimpan");
        return;
      }
      router.push("/master/entities");
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="panel mx-auto max-w-xl space-y-3 p-5">
      <h2 className="font-semibold">
        {isEdit ? "Edit entity" : "Tambah entity"}
      </h2>
      <label className="block text-sm">
        <span className="text-xs text-ink-muted">Nama company</span>
        <input
          name="name"
          required
          defaultValue={initial?.name}
          className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
          placeholder="Contoh: SJS"
        />
      </label>
      <label className="block text-sm">
        <span className="text-xs text-ink-muted">Urutan</span>
        <input
          name="sortOrder"
          type="number"
          min={0}
          max={999}
          required
          defaultValue={initial?.sortOrder ?? nextOrder}
          className="mt-1 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          name="active"
          type="checkbox"
          defaultChecked={initial?.active ?? true}
        />
        Aktif — muncul di pilihan Company kegiatan
      </label>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {saving ? "Menyimpan..." : "Simpan"}
        </button>
        <Link
          href="/master/entities"
          className="rounded-xl border border-line px-4 py-2 text-sm"
        >
          Batal
        </Link>
      </div>
    </form>
  );
}
