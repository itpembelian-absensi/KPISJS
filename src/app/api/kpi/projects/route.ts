import { NextRequest, NextResponse } from "next/server";
import {
  canAccessDepartment,
  canViewDepartmentKpi,
  getEffectiveDepartmentScope,
  isStaffDeptKpiLimited,
  SESSION_COOKIE,
} from "@/lib/auth";
import { getDepartment, getUserBySessionToken, listStaff } from "@/lib/store";
import { findEntityByName } from "@/lib/entity-ops";
import { activityCompanyName } from "@/lib/work-report";
import {
  deleteKpiProject,
  getKpiProject,
  listKpiProjects,
  parseCollaboratorStaffIds,
  resolveAssignedStaffId,
  upsertKpiProject,
} from "@/lib/kpi-ops";
import { listKpiScoreIndicators } from "@/lib/kpi-score-ops";
import {
  PROJECT_DIFFICULTY_LEVEL,
  PROJECT_WORK_CATEGORY,
  normalizeIsoDate,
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
    const status = (
      body.status || previous?.status || "planned"
    ) as KpiProjectStatus;
    const workCategory = PROJECT_WORK_CATEGORY;
    const difficultyLevel = PROJECT_DIFFICULTY_LEVEL;
    const dueDate =
      body.endDate != null ? String(body.endDate) : previous?.endDate || "";
    if (!normalizeIsoDate(dueDate)) {
      return NextResponse.json(
        { error: "Tanggal selesai project wajib diisi" },
        { status: 400 },
      );
    }
    const scoreIndicatorId = String(body.scoreIndicatorId || "").trim();
    let kpiFunctionId = body.kpiFunctionId ? String(body.kpiFunctionId) : null;
    if (scoreIndicatorId) {
      const indicator = listKpiScoreIndicators(departmentId).find(
        (item) => item.id === scoreIndicatorId && item.active,
      );
      if (!indicator) {
        return NextResponse.json(
          { error: "Aturan skor tidak ditemukan di departemen ini" },
          { status: 400 },
        );
      }
      kpiFunctionId = indicator.kpiFunctionId;
    } else if (body.scoreIndicatorId !== undefined) {
      kpiFunctionId = null;
    }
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
    const description = String(body.description || "");
    const department = getDepartment(departmentId);
    if (department?.code === "IT") {
      const company = activityCompanyName(description);
      const previousCompany = previous
        ? activityCompanyName(previous.description)
        : "";
      if (company && company.toLowerCase() !== previousCompany.toLowerCase()) {
        const entity = findEntityByName(company);
        if (!entity || !entity.active) {
          return NextResponse.json(
            { error: "Company harus dipilih dari master entity" },
            { status: 400 },
          );
        }
      }
    }
    const result = upsertKpiProject({
      id: body.id,
      title: String(body.title),
      departmentId,
      kpiFunctionId,
      scoreIndicatorId: scoreIndicatorId || null,
      description,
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
      progressPercent:
        body.progressPercent == null || body.progressPercent === ""
          ? (previous?.progressPercent ?? 0)
          : Number(body.progressPercent),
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
