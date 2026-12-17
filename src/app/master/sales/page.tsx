import { SalesMaster } from "@/components/master/SalesMaster";
import { listSales } from "@/lib/sales-ops";
import { requireMasterAccess } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SalesPage() {
  await requireMasterAccess();
  const sales = listSales();

  return (
    <div className="space-y-5">
      <div>
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Master data
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Master Sales
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Kelola nama sales yang bisa dipilih saat menambah atau mengubah
          customer. Sales nonaktif tidak muncul di form baru.
        </p>
      </div>
      <SalesMaster initial={sales} />
    </div>
  );
}
