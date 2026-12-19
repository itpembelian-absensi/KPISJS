import { NextRequest, NextResponse } from "next/server";
import {
  canAccessDepartment,
  canViewDepartmentKpi,
  getEffectiveDepartmentScope,
  isStaffDeptKpiLimited,
  SESSION_COOKIE,
} from "@/lib/auth";
import type { SessionUser } from "@/lib/types";
import { getUserBySessionToken, listStaff } from "@/lib/store";
import {
  deleteKpiActivity,
  getKpiActivity,
  listKpiActivities,
  parseCollaboratorStaffIds,
  upsertKpiActivity,
} from "@/lib/kpi-ops";
import { syncActivityScoreActuals } from "@/lib/kpi-indicator-actuals-ops";
import { listKpiScoreIndicators } from "@/lib/kpi-score-ops";
import type { KpiActivityFrequency, KpiActivityStatus } from "@/lib/types";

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
  assigneeStaffId: string | null,
  previous: string[] | undefined,
): { ids: string[] } | { error: string } {
  if (raw === undefined) {
    return { ids: previous ?? [] };
  }
  const ids = parseCollaboratorStaffIds(
    Array.isArray(raw) ? raw.map((item) => String(item)) : [],
  );
  if (raw != null && !Array.isArray(raw)) {
    return { error: "Daftar karyawan terlibat tidak valid" };
  }
  const staff = listStaff(true);
  const byId = new Map(staff.map((member) => [member.id, member]));
  const next: string[] = [];
  for (const id of ids) {
    if (assigneeStaffId && id === assigneeStaffId) continue;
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

function collaboratorDepartmentIds(
  departmentId: string,
  collaboratorStaffIds: string[],
): string[] {
  const ids = new Set<string>([departmentId]);
  const staff = listStaff(true);
  for (const staffId of collaboratorStaffIds) {
    const member = staff.find((item) => item.id === staffId);
    if (member?.departmentId) ids.add(member.departmentId);
  }
  return [...ids];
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
  return NextResponse.json({ activities: listKpiActivities(departmentId) });
}

export async function POST(req: NextRequest) {
  try {
    const gate = requireDeptKpi(req);
    if ("error" in gate && gate.error) return gate.error;
    const body = await req.json();
    if (body.deleteId) {
      const existing = listKpiActivities().find(
        (a) => a.id === String(body.deleteId),
      );
      if (!existing) {
        return NextResponse.json(
          { error: "Kegiatan tidak ditemukan" },
          { status: 404 },
        );
      }
      const denied = assertDeptAccess(gate.user, existing.departmentId);
      if (denied) return denied;
      const result = deleteKpiActivity(String(body.deleteId));
      if ("error" in result) {
        return NextResponse.json({ error: result.error }, { status: 404 });
      }
      try {
        const deptIds = collaboratorDepartmentIds(
          existing.departmentId,
          existing.collaboratorStaffIds ?? [],
        );
        for (const id of deptIds) {
          syncActivityScoreActuals({ departmentId: id });
        }
      } catch (error) {
        console.error("Skor kegiatan gagal diakumulasi", error);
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
    }
    const assigneeStaffId = body.assigneeStaffId
      ? String(body.assigneeStaffId)
      : null;
    const previous = body.id ? getKpiActivity(String(body.id)) : null;
    const collaboratorResult = normalizeCollaborators(
      body.collaboratorStaffIds,
      departmentId,
      assigneeStaffId,
      previous?.collaboratorStaffIds,
    );
    if ("error" in collaboratorResult) {
      return NextResponse.json(
        { error: collaboratorResult.error },
        { status: 400 },
      );
    }
    const result = upsertKpiActivity({
      id: body.id,
      title: String(body.title),
      departmentId,
      projectId: body.projectId || null,
      kpiFunctionId,
      scoreIndicatorId: scoreIndicatorId || null,
      description: String(body.description || ""),
      status: (body.status || "in_progress") as KpiActivityStatus,
      frequency: (body.frequency || "daily") as KpiActivityFrequency,
      assigneeStaffId,
      collaboratorStaffIds: collaboratorResult.ids,
      activityDate: body.activityDate || null,
      detail: body.detail ?? undefined,
    });
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    try {
      const deptIds = collaboratorDepartmentIds(
        departmentId,
        [
          ...(previous?.collaboratorStaffIds ?? []),
          ...result.collaboratorStaffIds,
        ],
      );
      for (const id of deptIds) {
        syncActivityScoreActuals({ departmentId: id });
      }
    } catch (error) {
      console.error("Skor kegiatan gagal diakumulasi", error);
    }
    return NextResponse.json({ activity: result });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal menyimpan kegiatan";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
