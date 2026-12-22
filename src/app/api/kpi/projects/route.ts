import { NextRequest, NextResponse } from "next/server";
import {
  canAccessDepartment,
  canViewDepartmentKpi,
  getEffectiveDepartmentScope,
  isStaffDeptKpiLimited,
  SESSION_COOKIE,
} from "@/lib/auth";
import { getUserBySessionToken, listStaff } from "@/lib/store";
import {
  deleteKpiProject,
  getKpiProject,
  listKpiProjects,
  parseCollaboratorStaffIds,
  resolveAssignedStaffId,
  upsertKpiProject,
} from "@/lib/kpi-ops";
import {
  PROJECT_DIFFICULTY_LEVEL,
  PROJECT_WORK_CATEGORY,
  validateWorkAssessment,
} from "@/lib/work-kpi";
import type { KpiProjectStatus, SessionUser } from "@/lib/types";

export const runtime = "nodejs";

function requireDeptKpi(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!canViewDepartmentKpi(user.role)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { user };
}

function normalizeCollaborators(
  raw: unknown,
  departmentId: string,
  ownerStaffId: string | null,
  previous: string[] | undefined,
): { ids: string[] } | { error: string } {
  if (raw === undefined) {
    return { ids: previous ?? [] };
  }
  if (raw != null && !Array.isArray(raw)) {
    return { error: "Daftar karyawan terlibat tidak valid" };
  }
  const ids = parseCollaboratorStaffIds(
    Array.isArray(raw) ? raw.map((item) => String(item)) : [],
  );
  const staff = listStaff(true);
  const byId = new Map(staff.map((member) => [member.id, member]));
  const next: string[] = [];
  for (const id of ids) {
    if (ownerStaffId && id === ownerStaffId) continue;
    const member = byId.get(id);
    if (!member) {
      return { error: "Ada karyawan terlibat yang tidak ditemukan" };
    }
    if (member.departmentId === departmentId) {
      return { error: "Karyawan terlibat harus dari departemen lain" };
    }
    next.push(id);
  }
  return { ids: next };
}

function assertDeptAccess(user: SessionUser, departmentId: string) {
  if (!canAccessDepartment(user, departmentId)) {
    return NextResponse.json(
      { error: "Tidak punya akses ke departemen ini" },
      { status: 403 },
    );
  }
  return null;
}

export async function GET(req: NextRequest) {
  const gate = requireDeptKpi(req);
  if ("error" in gate && gate.error) return gate.error;
  let departmentId =
    req.nextUrl.searchParams.get("departmentId") || undefined;
  const scope = getEffectiveDepartmentScope(gate.user);
  if (scope !== "all") {
    if (scope.length === 1) departmentId = scope[0];
    else if (departmentId && !scope.includes(departmentId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else if (isStaffDeptKpiLimited(gate.user.role)) {
    departmentId = gate.user.departmentId || undefined;
  }
  return NextResponse.json({ projects: listKpiProjects(departmentId) });
}

export async function POST(req: NextRequest) {
  try {
    const gate = requireDeptKpi(req);
    if ("error" in gate && gate.error) return gate.error;
    const body = await req.json();
    if (body.deleteId) {
      const existing = listKpiProjects().find((p) => p.id === String(body.deleteId));
      if (!existing) {
        return NextResponse.json({ error: "Project tidak ditemukan" }, { status: 404 });
      }
      const denied = assertDeptAccess(gate.user, existing.departmentId);
      if (denied) return denied;
      const result = deleteKpiProject(String(body.deleteId));
      if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    }
    if (!body.title || !body.departmentId) {
      return NextResponse.json(
        { error: "Judul dan departemen wajib" },
        { status: 400 },
      );
    }
    const departmentId = String(body.departmentId);
    const denied = assertDeptAccess(gate.user, departmentId);
    if (denied) return denied;
    const previous = body.id ? getKpiProject(String(body.id)) : null;
    const assigned = resolveAssignedStaffId({
      role: gate.user.role,
      sessionStaffId: gate.user.staffId,
      departmentId,
      requestedStaffId: body.ownerStaffId ? String(body.ownerStaffId) : null,
      previousStaffId: previous ? previous.ownerStaffId : undefined,
    });
    if ("error" in assigned) {
      return NextResponse.json({ error: assigned.error }, { status: 400 });
    }
    const ownerStaffId = assigned.staffId;
    const collaboratorResult = normalizeCollaborators(
      body.collaboratorStaffIds,
      departmentId,
      ownerStaffId,
      previous?.collaboratorStaffIds,
    );
    if ("error" in collaboratorResult) {
      return NextResponse.json(
        { error: collaboratorResult.error },
        { status: 400 },
      );
    }
    const status = (body.status || "planned") as KpiProjectStatus;
    const workCategory = PROJECT_WORK_CATEGORY;
    const difficultyLevel = PROJECT_DIFFICULTY_LEVEL;
    const dueDate =
      body.endDate != null ? String(body.endDate) : previous?.endDate || "";
    const completedDate =
      body.completedDate != null
        ? String(body.completedDate)
        : previous?.completedDate || "";
    const delayCause =
      body.delayCause != null
        ? String(body.delayCause)
        : previous?.delayCause || "";
    const qualityScore =
      body.qualityScore === undefined
        ? previous?.qualityScore
        : body.qualityScore == null || body.qualityScore === ""
          ? null
          : Number(body.qualityScore);
    const assessmentError = validateWorkAssessment({
      workCategory,
      difficultyLevel,
      dueDate,
      completedDate,
      delayCause,
      status,
    });
    if (assessmentError) {
      return NextResponse.json({ error: assessmentError }, { status: 400 });
    }
    const result = upsertKpiProject({
      id: body.id,
      title: String(body.title),
      departmentId,
      kpiFunctionId: body.kpiFunctionId || null,
      description: String(body.description || ""),
      status,
      ownerStaffId,
      collaboratorStaffIds: collaboratorResult.ids,
      startDate: body.startDate || null,
      endDate: body.endDate || null,
      startTime: body.startTime != null ? String(body.startTime) : previous?.startTime,
      endTime: body.endTime != null ? String(body.endTime) : previous?.endTime,
      priority: body.priority != null ? String(body.priority) : previous?.priority,
      unit: body.unit != null ? String(body.unit) : previous?.unit,
      workCategory,
      difficultyLevel,
      completedDate,
      delayCause,
      qualityScore,
      progressPercent: Number(body.progressPercent ?? 0),
    });
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({ project: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal menyimpan project";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
