import { NextRequest, NextResponse } from "next/server";
import {
  canAccessDepartment,
  canViewDepartmentKpi,
  getEffectiveDepartmentScope,
  isStaffDeptKpiLimited,
  SESSION_COOKIE,
} from "@/lib/auth";
import { parseActivityExportDate } from "@/lib/activity-report";
import { buildProjectJobListReport } from "@/lib/job-list";
import { listKpiProjects } from "@/lib/kpi-ops";
import { listKpiScoreIndicators } from "@/lib/kpi-score-ops";
import { usesJobListTiming } from "@/lib/staff-timing";
import {
  getDepartment,
  getUserBySessionToken,
  listKpiFunctions,
  listStaff,
} from "@/lib/store";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canViewDepartmentKpi(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const from = parseActivityExportDate(req.nextUrl.searchParams.get("from"));
  const to = parseActivityExportDate(req.nextUrl.searchParams.get("to"));
  if (!from || !to) {
    return NextResponse.json(
      { error: "Tanggal awal dan tanggal akhir wajib diisi" },
      { status: 400 },
    );
  }
  if (from > to) {
    return NextResponse.json(
      { error: "Tanggal awal tidak boleh setelah tanggal akhir" },
      { status: 400 },
    );
  }

  let departmentId = req.nextUrl.searchParams.get("departmentId") || "";
  const scope = getEffectiveDepartmentScope(user);
  if (scope !== "all") {
    if (scope.length === 0) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!departmentId || !scope.includes(departmentId)) {
      departmentId = scope.length === 1 ? scope[0] : "";
    }
  } else if (isStaffDeptKpiLimited(user.role)) {
    departmentId = user.departmentId || departmentId;
  }
  if (!departmentId) {
    return NextResponse.json(
      { error: "Departemen wajib dipilih" },
      { status: 400 },
    );
  }
  if (!canAccessDepartment(user, departmentId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const staff = listStaff(true);
  const sessionStaff = user.staffId
    ? staff.find((member) => member.id === user.staffId) ?? null
    : null;
  const staffId = req.nextUrl.searchParams.get("staffId") || "";
  const targetStaff = staffId
    ? staff.find((member) => member.id === staffId) ?? sessionStaff
    : sessionStaff;

  let projects = listKpiProjects(departmentId).filter((project) => {
    const date = project.startDate || project.createdAt.slice(0, 10);
    return date >= from && date <= to;
  });
  if (targetStaff && usesJobListTiming(targetStaff, user)) {
    projects = projects.filter((project) => project.ownerStaffId === targetStaff.id);
  } else if (isStaffDeptKpiLimited(user.role) && user.staffId) {
    projects = projects.filter((project) => project.ownerStaffId === user.staffId);
  } else {
    projects = projects.filter((project) => {
      const owner = staff.find((member) => member.id === project.ownerStaffId);
      return usesJobListTiming(owner);
    });
  }

  const department = getDepartment(departmentId);
  const buffer = buildProjectJobListReport({
    projects,
    staff,
    functions: listKpiFunctions(),
    indicators: listKpiScoreIndicators(departmentId),
    departmentName: department?.name || "Accounting",
    personName: targetStaff?.name || user.name,
  });
  const filename = `job-list-project-${from}-${to}.xlsx`;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
