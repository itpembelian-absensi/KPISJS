import { NextRequest, NextResponse } from "next/server";
import {
  canAccessDepartment,
  canViewDepartmentKpi,
  SESSION_COOKIE,
} from "@/lib/auth";
import { importActivitiesFromUpload } from "@/lib/activity-import";
import { getUserBySessionToken } from "@/lib/store";
import type { KpiActivityFrequency } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canViewDepartmentKpi(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const form = await req.formData();
    const file = form.get("file");
    const departmentId = String(form.get("departmentId") || "");
    const frequency = String(form.get("frequency") || "daily") as KpiActivityFrequency;
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Unggah file Excel (.xlsx) atau Word (.docx)" },
        { status: 400 },
      );
    }
    if (!departmentId) {
      return NextResponse.json({ error: "Pilih departemen dulu" }, { status: 400 });
    }
    if (!canAccessDepartment(user, departmentId)) {
      return NextResponse.json(
        { error: "Tidak punya akses ke departemen ini" },
        { status: 403 },
      );
    }
    const name = file.name.toLowerCase();
    if (
      !name.endsWith(".xlsx") &&
      !name.endsWith(".xls") &&
      !name.endsWith(".docx")
    ) {
      return NextResponse.json(
        { error: "File harus berupa Excel .xlsx atau Word .docx" },
        { status: 400 },
      );
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const imported = await importActivitiesFromUpload(buffer, file.name, {
      departmentId,
      frequency,
      defaultAssigneeStaffId:
        user.username?.trim().toLowerCase() === "wisnu"
          ? user.staffId ?? null
          : null,
    });
    if (imported.error) {
      return NextResponse.json(
        { error: imported.error, warnings: imported.warnings, skipped: imported.skipped },
        { status: 400 },
      );
    }
    return NextResponse.json({
      ok: true,
      activities: imported.activities,
      skipped: imported.skipped,
      warnings: imported.warnings,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal mengimpor kegiatan";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
