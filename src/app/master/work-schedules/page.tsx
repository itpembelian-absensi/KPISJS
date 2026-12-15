import { WorkScheduleMaster } from "@/components/master/WorkScheduleMaster";
import { requireMasterMenu } from "@/lib/session";
import { listDepartmentWorkSchedules } from "@/lib/talenta-schedule";

export const dynamic = "force-dynamic";

export default async function WorkSchedulesPage() {
  await requireMasterMenu("/master/work-schedules");
  const schedules = listDepartmentWorkSchedules();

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
          Jadwal Kerja
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-ink-muted">
          Jam masuk, batas toleransi keterlambatan, jam pulang, dan ketentuan
          lembur untuk tiap departemen. Lembur dihitung setelah menit ketentuan
          lewat dari jam pulang.
        </p>
      </div>
      <WorkScheduleMaster initial={schedules} />
    </div>
  );
}
