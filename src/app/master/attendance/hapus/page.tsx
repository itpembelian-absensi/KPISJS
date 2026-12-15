import Link from "next/link";
import { AttendanceDelete } from "@/components/master/AttendanceDelete";
import { listAttendancePeriods } from "@/lib/attendance-ops";
import { requireMasterAccess } from "@/lib/session";
import { listDepartments, listStaff } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function AttendanceDeletePage({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string; period?: string }>;
}) {
  await requireMasterAccess();
  const query = await searchParams;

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
          Hapus data kedisiplinan
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Halaman ini terpisah dari skor absensi supaya penghapusan tidak
          tertukar dengan filter.
        </p>
        <Link
          href="/master/attendance"
          className="mt-3 inline-block text-sm font-medium text-brand hover:underline"
        >
          Kembali ke Absensi & Kedisiplinan
        </Link>
      </div>
      <AttendanceDelete
        departments={listDepartments(true)}
        staff={listStaff()}
        periods={listAttendancePeriods()}
        initialDepartmentId={query.dept || "all"}
        initialPeriod={query.period || ""}
      />
    </div>
  );
}
