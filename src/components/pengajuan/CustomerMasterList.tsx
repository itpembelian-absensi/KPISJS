"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { MasterCustomer } from "@/lib/types";

export function CustomerMasterList({ customers }: { customers: MasterCustomer[] }) {
  const [q, setQ] = useState("");
  const visible = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return customers;
    return customers.filter((customer) =>
      [
        customer.code,
        customer.name,
        customer.customerType,
        customer.salesName,
        customer.phone,
        customer.bankName,
        customer.bankAccount,
        customer.picName,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [customers, q]);

  return (
    <div className="space-y-3">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Cari kode, nama, sales, telepon, bank..."
        className="w-full rounded-xl border border-line bg-bg-elevated px-3 py-2 text-sm outline-none focus:border-brand sm:max-w-xs"
      />
      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-line text-xs tracking-wide text-ink-muted uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Kode</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Sales</th>
                <th className="px-4 py-3 font-medium">Rekening</th>
                <th className="px-4 py-3 font-medium">Telepon</th>
                <th className="px-4 py-3 font-medium print:hidden">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-ink-muted">
                    Belum ada customer pada pencarian ini.
                  </td>
                </tr>
              ) : (
                visible.map((customer) => (
                  <tr key={customer.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3 align-top font-medium">{customer.code}</td>
                    <td className="px-4 py-3 align-top">
                      <div className="font-medium">{customer.name}</div>
                      <div className="text-xs text-ink-muted">
                        {customer.customerType || "—"}
                        {customer.picName ? ` · PIC ${customer.picName}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">{customer.salesName || "—"}</td>
                    <td className="px-4 py-3 align-top">
                      <div>{customer.bankAccount || "—"}</div>
                      <div className="text-xs text-ink-muted">{customer.bankName}</div>
                    </td>
                    <td className="px-4 py-3 align-top">{customer.phone || "—"}</td>
                    <td className="px-4 py-3 align-top print:hidden">
                      <Link
                        href={`/pengajuan/customer/edit/${encodeURIComponent(customer.code)}`}
                        className="rounded-xl border border-line px-3 py-1.5 text-xs font-medium hover:border-brand"
                      >
                        Edit
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
