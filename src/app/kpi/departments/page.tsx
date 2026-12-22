import { DepartmentKpiWorkspace } from "@/components/DepartmentKpiWorkspace";
import {
  getEffectiveDepartmentScope,
  isAssessmentUnrestricted,
  isStaffDeptKpiLimited,
} from "@/lib/auth";
import {
  ensureDisciplineKpiFunctions,
  listAttendanceSummaries,
} from "@/lib/attendance-ops";
import { getCompanyName } from "@/lib/branding";
import { listEntities } from "@/lib/entity-ops";
import { requireMenu } from "@/lib/session";
import {
  listAgents,
  listDepartments,
  listItTeam,
  listKpiFunctions,
  listStaff,
  listTickets,
  listUsers,
  listAdminStaffIds,
} from "@/lib/store";
import {
  listKpiActivities,
  listKpiAssessments,
  listKpiProjects,
} from "@/lib/kpi-ops";
import { listMeetingNotes } from "@/lib/meeting-ops";
import { listKpiWaReports } from "@/lib/wa-report-ops";
import { listKpiIndicatorActuals, syncAutoScoreActualsIfStale } from "@/lib/kpi-indicator-actuals-ops";
import {
  ensureDepartmentScoreRules,
  listKpiScoreIndicators,
} from "@/lib/kpi-score-ops";
import { listMajuGroups } from "@/lib/kpi-maju-ops";
import { listJabatan } from "@/lib/jabatan-ops";
import { redirect } from "next/navigation";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

export default async function DepartmentKpiPage() {
  const user = await requireMenu("/kpi/departments");

  const staffLimited = isStaffDeptKpiLimited(user.role);
  const deptScope = getEffectiveDepartmentScope(user);
  if (deptScope !== "all" && deptScope.length === 0) redirect("/");

  if (!staffLimited) {
    ensureDisciplineKpiFunctions();
    ensureDepartmentScoreRules();
    syncAutoScoreActualsIfStale();
  }

  const allDepartments = listDepartments(true);
  const departments =
    deptScope === "all"
      ? allDepartments
      : allDepartments.filter((d) => deptScope.includes(d.id));

  if (departments.length === 0) redirect("/");

  const defaultDepartmentId =
    deptScope !== "all"
      ? departments[0]?.id || ""
      : user.role === "admin" || user.role === "it_staff"
        ? departments.find((d) => d.code === "IT")?.id || departments[0]?.id || ""
        : user.departmentId || departments[0]?.id || "";

  const deptId = defaultDepartmentId;

  const managerStaffIds = listUsers()
    .filter((u) => u.active && u.role === "manager" && u.staffId)
    .map((u) => u.staffId as string);
  const adminStaffIds = listAdminStaffIds();

  return (
    <div className="space-y-5 print:space-y-0">
      <div className="print:hidden">
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Multi-department KPI
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          KPI Departemen
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-ink-muted">
          {staffLimited
            ? "Input project dan kegiatan untuk departemen Anda."
            : "Project, kegiatan, penilaian, dan kedisiplinan (absensi/lembur dari Excel) sesuai standar masing-masing departemen. Fungsi KPI dikelola di Master Data."}
        </p>
      </div>

      <Suspense
        fallback={
          <p className="text-sm text-ink-muted">Memuat workspace KPI...</p>
        }
      >
        <DepartmentKpiWorkspace
          departments={departments}
          allDepartments={allDepartments}
          functions={listKpiFunctions(true)}
          projects={
            staffLimited
              ? listKpiProjects().filter(
                  (project) =>
                    project.departmentId === deptId ||
                    Boolean(
                      user.staffId &&
                        (project.collaboratorStaffIds ?? []).includes(
                          user.staffId,
                        ),
                    ),
                )
              : listKpiProjects()
          }
          activities={
            staffLimited
              ? listKpiActivities().filter(
                  (activity) =>
                    activity.departmentId === deptId ||
                    Boolean(
                      user.staffId &&
                        (activity.collaboratorStaffIds ?? []).includes(
                          user.staffId,
                        ),
                    ),
                )
              : listKpiActivities()
          }
          meetings={
            staffLimited
              ? listMeetingNotes().filter((meeting) => {
                  const inDept =
                    meeting.departmentIds.includes("*") ||
                    meeting.departmentIds.includes(deptId) ||
                    meeting.departmentId === deptId;
                  const ownsItem = [...meeting.items, ...meeting.linkedItems].some(
                    (item) =>
                      Boolean(user.staffId) &&
                      item.ownerStaffIds.includes(user.staffId as string),
                  );
                  return inDept || ownsItem;
                })
              : listMeetingNotes()
          }
          initialWaReports={
            listKpiWaReports(staffLimited ? deptId : undefined, undefined, user)
          }
          assessments={staffLimited ? [] : listKpiAssessments()}
          disciplineSummaries={
            staffLimited ? [] : listAttendanceSummaries()
          }
          scoreIndicators={
            staffLimited
              ? listKpiScoreIndicators().filter(
                  (indicator) => indicator.departmentId === deptId,
                )
              : listKpiScoreIndicators()
          }
          indicatorActuals={staffLimited ? [] : listKpiIndicatorActuals()}
          tickets={staffLimited ? [] : listTickets()}
          agents={staffLimited ? [] : listAgents()}
          itTeam={staffLimited ? [] : listItTeam(true)}
          staff={listStaff(true)}
          entities={listEntities(true)}
          defaultDepartmentId={defaultDepartmentId}
          companyName={getCompanyName() || "PT SAHABAT JAYA SUKSES"}
          assessorName={user.name}
          sessionUser={{
            id: user.id,
            username: user.username,
            name: user.name,
            role: user.role,
            departmentId: user.departmentId,
            staffId: user.staffId,
            departmentScope: user.departmentScope,
            assessmentStaffIds: user.assessmentStaffIds,
          }}
          staffLimited={staffLimited}
          managerStaffIds={managerStaffIds}
          adminStaffIds={adminStaffIds}
          majuGroups={listMajuGroups()}
          jabatanScoreMethods={Object.fromEntries(
            listJabatan(true, false).map((item) => [item.id, item.scoreMethod]),
          )}
          assessmentUnrestricted={isAssessmentUnrestricted(user.role)}
          assessorHomeDepartmentId={user.departmentId}
          assessmentExtraStaffIds={user.assessmentStaffIds ?? []}
        />
      </Suspense>
    </div>
  );
}
