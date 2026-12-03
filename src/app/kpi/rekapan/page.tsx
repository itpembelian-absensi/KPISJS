import { RekapanClient } from "@/components/RekapanClient";
import { listFleetReports } from "@/lib/fleet-rekap";
import { requireMenu } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function RekapanPage() {
  await requireMenu("/kpi/rekapan");
  const snapshot = listFleetReports();
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p
            className="text-sm text-brand"
            style={{ fontFamily: "var(--font-accent), serif" }}
          >
            Operasional harian
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Rekapan armada
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-ink-muted">
            Tempel gambar WhatsApp atau teks laporan kendaraan. Data tersimpan
            di database ITSUPPORT yang sama. Excel dan PDF mengikuti filter
            tanggal, no pol, dan sopir yang sedang dipilih.
          </p>
        </div>
      </div>
      <RekapanClient initial={snapshot} />
    </div>
  );
}
