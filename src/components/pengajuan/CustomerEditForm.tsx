"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { MasterCustomer } from "@/lib/types";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-line bg-bg-elevated px-3 py-2.5 outline-none focus:border-brand";

export function CustomerEditForm({
  customer,
  sales,
  customerTypes,
  terms,
}: {
  customer: MasterCustomer;
  sales: string[];
  customerTypes: string[];
  terms: string[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const fd = new FormData(e.currentTarget);
      const res = await fetch(
        `/api/pengajuan/customer/${encodeURIComponent(customer.code)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: fd.get("name"),
            customerType: fd.get("customerType"),
            phone: fd.get("phone"),
            email: fd.get("email"),
            npwp: fd.get("npwp"),
            ktp: fd.get("ktp"),
            picName: fd.get("picName"),
            salesName: fd.get("salesName"),
            bankAccount: fd.get("bankAccount"),
            bankName: fd.get("bankName"),
            address: fd.get("address"),
            creditLimit: fd.get("creditLimit"),
            termOfPayment: fd.get("termOfPayment"),
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Gagal menyimpan");
        return;
      }
      router.push("/pengajuan/customer?sheet=data");
      router.refresh();
    } catch {
      setError("Koneksi gagal — coba lagi");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="panel space-y-4 p-5 md:p-6">
      <div className="rounded-xl border border-line bg-bg px-3 py-2.5">
        <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
          Kode customer
        </span>
        <p className="mt-1 text-sm font-semibold tracking-wide">{customer.code}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block md:col-span-2">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Nama customer
          </span>
          <input
            name="name"
            required
            defaultValue={customer.name}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Tipe
          </span>
          <select
            name="customerType"
            required
            defaultValue={customer.customerType}
            className={inputClass}
          >
            <option value="">Pilih</option>
            {customerTypes.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Telepon
          </span>
          <input
            name="phone"
            required
            defaultValue={customer.phone}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Email (opsional)
          </span>
          <input
            name="email"
            defaultValue={customer.email}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            NPWP (opsional)
          </span>
          <input name="npwp" defaultValue={customer.npwp} className={inputClass} />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            No KTP (opsional)
          </span>
          <input name="ktp" defaultValue={customer.ktp} className={inputClass} />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Nama PIC
          </span>
          <input
            name="picName"
            required
            defaultValue={customer.picName}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Nama sales
          </span>
          <select
            name="salesName"
            required
            defaultValue={customer.salesName}
            className={inputClass}
          >
            <option value="">Pilih</option>
            {sales.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          {sales.length === 0 ? (
            <p className="mt-1 text-xs text-ink-muted">
              Belum ada sales aktif. Isi dulu di Master Sales.
            </p>
          ) : null}
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Nomor rekening
          </span>
          <input
            name="bankAccount"
            required
            defaultValue={customer.bankAccount}
            placeholder="Nomor rekening bank customer"
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Nama bank
          </span>
          <input
            name="bankName"
            required
            defaultValue={customer.bankName}
            placeholder="Contoh: BCA, Mandiri, BRI"
            className={inputClass}
          />
        </label>
        <label className="block md:col-span-2">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Alamat
          </span>
          <textarea
            name="address"
            required
            rows={3}
            defaultValue={customer.address}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Limit yang diberikan
          </span>
          <input
            name="creditLimit"
            required
            defaultValue={customer.creditLimit}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            Term of Payment
          </span>
          <select
            name="termOfPayment"
            required
            defaultValue={customer.termOfPayment}
            className={inputClass}
          >
            <option value="">Pilih</option>
            {terms.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {saving ? "Menyimpan..." : "Simpan perubahan"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/pengajuan/customer?sheet=data")}
          className="rounded-xl border border-line px-4 py-2.5 text-sm"
        >
          Batal
        </button>
      </div>
    </form>
  );
}
