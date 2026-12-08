import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  unreadNotificationCount,
} from "@/lib/notifications";
import { getUserBySessionToken } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    items: listNotifications(user.id),
    unread: unreadNotificationCount(user.id),
  });
}

export async function POST(req: NextRequest) {
  const user = getUserBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (body?.all === true) {
    markAllNotificationsRead(user.id);
  } else if (typeof body?.id === "string" && body.id.trim()) {
    markNotificationRead(user.id, body.id.trim());
  } else {
    return NextResponse.json({ error: "Permintaan tidak valid" }, { status: 400 });
  }
  return NextResponse.json({
    items: listNotifications(user.id),
    unread: unreadNotificationCount(user.id),
  });
}
