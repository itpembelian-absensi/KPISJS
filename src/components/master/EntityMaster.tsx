"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { MasterEntity } from "@/lib/types";

type EntityItem = MasterEntity & { usageCount: number };

export function EntityMaster({ initial }: { initial: EntityItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function remove(item: EntityItem) {
    if (item.usageCount > 0) return;
    if (
      !window.confirm(
        `Hapus entity "${item.name}"?\n\nEntity ini belum dipakai di kegiatan.`,
      )
    ) {
      return;
    }
    setDeletingId(item.id);
    setError(null);
    try {
      const res = await fetch("/api/master/entities", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal menghapus");
        return;
      }
      setItems((prev) => prev.filter((row) => row.id !== item.id));
      router.refresh();
    } catch {
      setError("Koneksi gagal / server error. Coba lagi.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <h2 className="font-semibold">Daftar entity ({items.length})</h2>
          <p className="text-xs text-ink-muted">
            Hapus hanya untuk company yang belum pernah dipilih di kegiatan.
          </p>
        </div>
        <Link
          href="/master/entities/new"
          className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white"
        >
          Tambah entity
        </Link>
      </div>
      {error ? (
        <p className="border-b border-line px-4 py-3 text-sm text-danger">{error}</p>
      ) : null}
      {items.length === 0 ? (
        <p className="px-4 py-8 text-sm text-ink-muted">Belum ada entity.</p>
      ) : (
        items.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-0"
          >
            <div>
              <p className="font-medium">{item.name}</p>
              <p className="text-xs text-ink-muted">
                Urutan {item.sortOrder}
                {item.usageCount > 0
                  ? ` · dipakai di ${item.usageCount} kegiatan`
                  : " · belum dipakai"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] ${
                  item.active ? "bg-ok-soft text-ok" : "bg-line text-ink-muted"
                }`}
              >
                {item.active ? "Aktif" : "Nonaktif"}
              </span>
              <Link
                href={`/master/entities/${item.id}/edit`}
                className="rounded-lg border border-line px-2 py-1 text-xs"
              >
                Edit
              </Link>
              {item.usageCount === 0 ? (
                <button
                  type="button"
                  disabled={deletingId === item.id}
                  onClick={() => void remove(item)}
                  className="rounded-lg border border-danger/40 px-2 py-1 text-xs text-danger disabled:opacity-60"
                >
                  {deletingId === item.id ? "Menghapus..." : "Hapus"}
                </button>
              ) : null}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
