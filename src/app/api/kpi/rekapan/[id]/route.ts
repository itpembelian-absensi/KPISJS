import { NextRequest, NextResponse } from "next/server";
import { canAccessMenu, SESSION_COOKIE } from "@/lib/auth";
import { deleteFleetReport, updateFleetReport } from "@/lib/fleet-rekap";
import { getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

async function requireFleet(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!canAccessMenu(user, "/kpi/rekapan")) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { user };
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const gate = await requireFleet(req);
  if ("error" in gate && gate.error) return gate.error;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "Data tidak lengkap." }, { status: 400 });
  }
  try {
    const row = updateFleetReport(id, {
      reportDate: stringField(body.reportDate),
      reportTime: stringField(body.reportTime),
      plate: stringField(body.plate),
      driver: stringField(body.driver),
      vehicleType: stringField(body.vehicleType),
      km: stringField(body.km),
      issue: stringField(body.issue),
      schedule: stringField(body.schedule),
      note: stringField(body.note),
      issueDone: doneField(body.issueDone),
    });
    return NextResponse.json({ ok: true, row, message: "Laporan diperbarui." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menyimpan.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const gate = await requireFleet(req);
  if ("error" in gate && gate.error) return gate.error;
  const { id } = await ctx.params;
  try {
    deleteFleetReport(id);
    return NextResponse.json({ ok: true, message: "Laporan dihapus." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menghapus.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function doneField(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => String(item)).filter(Boolean);
}
