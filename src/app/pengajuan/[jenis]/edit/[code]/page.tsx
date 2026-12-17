import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CustomerEditForm } from "@/components/pengajuan/CustomerEditForm";
import { getCustomerByCode } from "@/lib/customer-ops";
import { CUSTOMER_TYPE_OPTIONS, TOP_OPTIONS } from "@/lib/pengajuan";
import { listSales } from "@/lib/sales-ops";
import { requireMenu } from "@/lib/session";

export const dynamic = "force-dynamic";

function withCurrent(options: readonly string[], current: string): string[] {
  const value = current.trim();
  if (!value || options.includes(value)) return [...options];
  return [value, ...options];
}

export default async function EditCustomerPage({
  params,
}: {
  params: Promise<{ jenis: string; code: string }>;
}) {
  const { jenis, code } = await params;
  if (jenis !== "customer") notFound();

  const user = await requireMenu("/pengajuan/customer");
  if (user.role !== "admin") redirect("/pengajuan/customer");
  const customer = getCustomerByCode(decodeURIComponent(code));
  if (!customer) notFound();

  const sales = withCurrent(
    listSales(true).map((item) => item.name),
    customer.salesName,
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Master customer
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Edit customer
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          {customer.code} — {customer.name}. Kode customer tetap. Perubahan
          langsung tersimpan di master.
        </p>
        <Link
          href="/pengajuan/customer?sheet=data"
          className="mt-3 inline-block text-sm text-brand-deep hover:underline"
        >
          ← Kembali ke data customer
        </Link>
      </div>
      <CustomerEditForm
        customer={customer}
        sales={sales}
        customerTypes={withCurrent(CUSTOMER_TYPE_OPTIONS, customer.customerType)}
        terms={withCurrent(TOP_OPTIONS, customer.termOfPayment)}
      />
    </div>
  );
}
