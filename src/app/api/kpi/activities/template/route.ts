import { NextRequest, NextResponse } from "next/server";
import {
  canAccessDepartment,
  canViewDepartmentKpi,
  SESSION_COOKIE,
} from "@/lib/auth";
import {
  activityTemplateKind,
  buildActivityImportTemplate,
  departmentTemplateLookup,
  templateFilename,
} from "@/lib/activity-import";
import { buildJobListTemplate } from "@/lib/job-list";
import { usesJobListTiming } from "@/lib/staff-timing";
import { getDepartment, getStaff, getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canViewDepartmentKpi(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const departmentId = req.nextUrl.searchParams.get("departmentId") || "";
  const department = departmentId ? getDepartment(departmentId) : null;
  if (!department) {
    return NextResponse.json({ error: "Departemen tidak ditemukan" }, { status: 404 });
  }
  if (!canAccessDepartment(user, department.id)) {
    return NextResponse.json(
      { error: "Tidak punya akses ke departemen ini" },
      { status: 403 },
    );
  }
  const staffId = req.nextUrl.searchParams.get("staffId") || user.staffId || "";
  const staff = staffId ? getStaff(staffId) : null;
  const lookup = departmentTemplateLookup(department.id);
  if (usesJobListTiming(staff, staff ? null : user)) {
    const buffer = buildJobListTemplate({
      kind: "kegiatan",
      departmentName: department.name,
      personName: staff?.name || user.name,
      projects: lookup.projects,
      scoreRules: lookup.scoreRules,
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="template-job-list-kegiatan.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const kind = activityTemplateKind(department);
  const variant =
    kind === "it" && user.username?.trim().toLowerCase() === "wisnu"
      ? "wisnu"
      : "default";
  const buffer = buildActivityImportTemplate(kind, variant, lookup);
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${templateFilename(kind, department, variant)}"`,
      "Cache-Control": "no-store",
    },
  });
}
