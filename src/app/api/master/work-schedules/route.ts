import { NextRequest, NextResponse } from "next/server";
import { canManageMaster, SESSION_COOKIE } from "@/lib/auth";
import { recalculateDepartmentClockMetrics } from "@/lib/attendance-ops";
import { saveDepartmentWorkSchedules } from "@/lib/talenta-schedule";
import { getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canManageMaster(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const rawItems = Array.isArray(body?.items) ? body.items : [];
  const items: Array<{
    departmentId: string;
    startTime: string;
    toleranceTime: string;
    endTime: string;
    overtimeAfterMinutes: number;
  }> = rawItems.map((item: { departmentId?: unknown; startTime?: unknown; toleranceTime?: unknown; endTime?: unknown; overtimeAfterMinutes?: unknown }) => ({
    departmentId: String(item?.departmentId || "").trim(),
    startTime: String(item?.startTime || "").trim(),
    toleranceTime: String(item?.toleranceTime || "").trim(),
    endTime: String(item?.endTime || "").trim(),
    overtimeAfterMinutes: Number(item?.overtimeAfterMinutes),
  }));
  if (items.length === 0) {
    return NextResponse.json({ error: "Tidak ada jadwal untuk disimpan." }, { status: 400 });
  }

  const saved = saveDepartmentWorkSchedules(items);
  if ("error" in saved) {
    return NextResponse.json({ error: saved.error }, { status: 400 });
  }
  for (const item of items) {
    recalculateDepartmentClockMetrics(item.departmentId);
  }
  return NextResponse.json({ ok: true });
}
