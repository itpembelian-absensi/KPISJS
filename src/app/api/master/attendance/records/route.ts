import { NextRequest, NextResponse } from "next/server";
import { canManageMaster, SESSION_COOKIE } from "@/lib/auth";
import { listAttendanceRecords } from "@/lib/attendance-ops";
import { getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canManageMaster(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const staffId = String(req.nextUrl.searchParams.get("staffId") || "").trim();
  const periodLabel = String(req.nextUrl.searchParams.get("period") || "").trim();
  if (!staffId || !/^\d{4}-\d{2}$/.test(periodLabel)) {
    return NextResponse.json(
      { error: "Pilih staf dan periode." },
      { status: 400 },
    );
  }

  const records = listAttendanceRecords({
    staffId,
    periodLabel,
    limit: 400,
  });
  return NextResponse.json({ records });
}
