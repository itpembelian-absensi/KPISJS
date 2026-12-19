import { NextRequest, NextResponse } from "next/server";
import {
  canAccessDepartment,
  canViewKpi,
  SESSION_COOKIE,
} from "@/lib/auth";
import { recalculateKpiScores } from "@/lib/kpi-indicator-actuals-ops";
import { getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!canViewKpi(user.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      departmentId?: unknown;
    };
    const departmentId = String(body.departmentId || "").trim();
    if (departmentId && !canAccessDepartment(user, departmentId)) {
      return NextResponse.json(
        { error: "Tidak punya akses ke departemen ini" },
        { status: 403 },
      );
    }

    const result = recalculateKpiScores(
      departmentId ? { departmentId } : undefined,
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menghitung ulang skor KPI";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
