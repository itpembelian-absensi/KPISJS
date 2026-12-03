import { notFound } from "next/navigation";
import { RekapanEditForm } from "@/components/RekapanEditForm";
import { getFleetReport } from "@/lib/fleet-rekap";
import { requireMenu } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function EditRekapanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireMenu("/kpi/rekapan");
  const { id } = await params;
  const report = getFleetReport(id);
  if (!report) notFound();

  const title = [report.plate, report.driver].filter(Boolean).join(" — ");

  return (
    <div className="space-y-5">
      <div>
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Rekapan armada
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Ubah laporan
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          {title || "Laporan kendaraan"}
          {report.reportDate ? ` · ${report.reportDate}` : ""}
        </p>
      </div>
      <RekapanEditForm report={report} />
    </div>
  );
}
