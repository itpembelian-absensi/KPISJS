import { NextRequest, NextResponse } from "next/server";
import { canAccessMenu, SESSION_COOKIE } from "@/lib/auth";
import { updateCustomer } from "@/lib/customer-ops";
import { getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canAccessMenu(user, "/pengajuan/customer") || user.role !== "admin") {
    return NextResponse.json(
      { error: "Hanya Admin yang dapat mengubah data customer" },
      { status: 403 },
    );
  }

  const { code } = await context.params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  }
  const source = body as Record<string, unknown>;
  const result = updateCustomer({
    code: decodeURIComponent(code),
    name: String(source.name ?? ""),
    customerType: String(source.customerType ?? ""),
    phone: String(source.phone ?? ""),
    email: String(source.email ?? ""),
    npwp: String(source.npwp ?? ""),
    ktp: String(source.ktp ?? ""),
    picName: String(source.picName ?? ""),
    salesName: String(source.salesName ?? ""),
    bankAccount: String(source.bankAccount ?? ""),
    bankName: String(source.bankName ?? ""),
    address: String(source.address ?? ""),
    creditLimit: String(source.creditLimit ?? ""),
    termOfPayment: String(source.termOfPayment ?? ""),
  });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ customer: result });
}
