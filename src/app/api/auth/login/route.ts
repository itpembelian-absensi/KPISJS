import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_DAYS, homePathForRole, sessionCookieOptions } from "@/lib/auth";
import { getUserBySessionToken, login, logout } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (!username || !password) {
    return NextResponse.json(
      { error: "Username dan password wajib" },
      { status: 400 },
    );
  }

  const result = login(username, password);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 401 });
  }

  const res = NextResponse.json({
    user: result.user,
    home: homePathForRole(result.user.role),
  });
  res.cookies.set(SESSION_COOKIE, result.token, {
    ...sessionCookieOptions(),
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
  return res;
}
