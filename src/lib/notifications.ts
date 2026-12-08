import { randomUUID } from "crypto";
import { getDb } from "./db";

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  href: string;
  read: boolean;
  createdAt: string;
};

type Notice = {
  userIds: string[];
  title: string;
  body: string;
  href: string;
  kind: string;
  refKey: string;
};

function cleanIds(ids: string[]): string[] {
  return [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
}

export function pushNotification(input: Notice) {
  const userIds = cleanIds(input.userIds);
  if (!userIds.length) return;
  const db = getDb();
  const now = new Date().toISOString();
  const exists = db.prepare(
    `SELECT 1 AS ok FROM notifications WHERE user_id = ? AND ref_key = ?`,
  );
  const insert = db.prepare(
    `INSERT INTO notifications (
      id, user_id, title, body, href, kind, ref_key, read_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
  );
  const save = db.transaction(() => {
    for (const userId of userIds) {
      if (exists.get(userId, input.refKey)) continue;
      insert.run(
        randomUUID(),
        userId,
        input.title,
        input.body,
        input.href,
        input.kind,
        input.refKey,
        now,
      );
    }
  });
  save();
}

export function itTeamUserIds(exceptUserIds: string[] = []): string[] {
  const skip = new Set(cleanIds(exceptUserIds));
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT u.id AS id
       FROM users u
       WHERE u.active = 1
         AND (
           u.role IN ('admin', 'it_staff')
           OR u.staff_id IN (SELECT staff_id FROM it_team WHERE active = 1)
         )`,
    )
    .all() as Array<{ id: string }>;
  return rows.map((row) => row.id).filter((id) => !skip.has(id));
}

export function userIdsForStaff(staffId: string | null | undefined): string[] {
  const id = staffId?.trim() ?? "";
  if (!id) return [];
  const rows = getDb()
    .prepare(`SELECT id FROM users WHERE staff_id = ? AND active = 1`)
    .all(id) as Array<{ id: string }>;
  return rows.map((row) => row.id);
}

export function notifyTicketCreated(ticket: {
  id: string;
  code: string;
  title: string;
  requesterName: string;
  requesterStaffId: string | null;
}) {
  pushNotification({
    userIds: itTeamUserIds(userIdsForStaff(ticket.requesterStaffId)),
    title: `Tiket baru ${ticket.code}`,
    body: `${ticket.requesterName}: ${ticket.title}`,
    href: `/tickets/${ticket.id}`,
    kind: "ticket_new",
    refKey: `ticket:${ticket.id}:new`,
  });
}

export function notifyTicketFinished(ticket: {
  id: string;
  code: string;
  title: string;
  requesterStaffId: string | null;
  resolvedAt: string | null;
}) {
  pushNotification({
    userIds: userIdsForStaff(ticket.requesterStaffId),
    title: `Tiket ${ticket.code} selesai`,
    body: ticket.title,
    href: `/tickets/${ticket.id}`,
    kind: "ticket_done",
    refKey: `ticket:${ticket.id}:done:${ticket.resolvedAt ?? ""}`,
  });
}

export function notifyPengajuanCreated(item: {
  id: string;
  code: string;
  typeLabel: string;
  title: string;
  requesterName: string;
  requesterStaffId: string | null;
  href: string;
}) {
  pushNotification({
    userIds: itTeamUserIds(userIdsForStaff(item.requesterStaffId)),
    title: `Pengajuan baru ${item.code}`,
    body: `${item.typeLabel} — ${item.requesterName}: ${item.title}`,
    href: item.href,
    kind: "pengajuan_new",
    refKey: `pengajuan:${item.id}:new`,
  });
}

export function notifyPengajuanFinished(item: {
  id: string;
  code: string;
  title: string;
  requesterStaffId: string | null;
  href: string;
  outcome: "approved" | "rejected";
  reviewedAt: string | null;
}) {
  const approved = item.outcome === "approved";
  pushNotification({
    userIds: userIdsForStaff(item.requesterStaffId),
    title: approved
      ? `Pengajuan ${item.code} selesai`
      : `Pengajuan ${item.code} ditolak`,
    body: item.title,
    href: item.href,
    kind: approved ? "pengajuan_done" : "pengajuan_rejected",
    refKey: `pengajuan:${item.id}:${item.outcome}:${item.reviewedAt ?? ""}`,
  });
}

export function listNotifications(userId: string, limit = 30): AppNotification[] {
  const rows = getDb()
    .prepare(
      `SELECT id, title, body, href, read_at, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(userId, limit) as Array<{
    id: string;
    title: string;
    body: string;
    href: string;
    read_at: string | null;
    created_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    href: row.href,
    read: Boolean(row.read_at),
    createdAt: row.created_at,
  }));
}

export function unreadNotificationCount(userId: string): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL`,
    )
    .get(userId) as { total: number };
  return row.total;
}

export function markNotificationRead(userId: string, id: string) {
  getDb()
    .prepare(
      `UPDATE notifications
       SET read_at = ?
       WHERE id = ? AND user_id = ? AND read_at IS NULL`,
    )
    .run(new Date().toISOString(), id, userId);
}

export function markAllNotificationsRead(userId: string) {
  getDb()
    .prepare(
      `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`,
    )
    .run(new Date().toISOString(), userId);
}
