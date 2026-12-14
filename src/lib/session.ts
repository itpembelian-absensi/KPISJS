import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import {
  canAccessMenu,
  canAccessSop,
  canManageMaster,
  getSafeRedirect,
  homePathForRole,
  SESSION_COOKIE,
} from "./auth";
import { ensureDepartmentScoreRules } from "./kpi-score-ops";
import { getUserBySessionToken } from "./store";
import type { SessionUser, UserRole } from "./types";

let scoreRulesApplied = false;

/** Sekali tiap proses, termasuk health check /login saat deploy. */
function applyDepartmentScoreRules() {
  if (scoreRulesApplied) return;
  scoreRulesApplied = true;
  try {
    ensureDepartmentScoreRules();
  } catch (error) {
    scoreRulesApplied = false;
    throw error;
  }
}

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  applyDepartmentScoreRules();
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  return getUserBySessionToken(token);
});

export async function requireUser(
  allowed?: UserRole[],
): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    const headerList = await headers();
    const target = headerList.get("x-target");
    const safeTarget = getSafeRedirect(target, "/");
    if (safeTarget !== "/") {
      redirect(`/login?next=${encodeURIComponent(safeTarget)}`);
    }
    redirect("/login");
  }
  if (allowed && !allowed.includes(user.role)) redirect(homePathForRole(user.role));
  return user;
}

export async function requireMenu(href: string): Promise<SessionUser> {
  const user = await requireUser();
  if (!canAccessMenu(user, href)) redirect(homePathForRole(user.role));
  return user;
}

export async function requireMasterAccess(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canManageMaster(user.role)) redirect(homePathForRole(user.role));
  return user;
}

/** SOP — semua role (menu allowlist + canAccessSop) */
export async function requireSopAccess(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canAccessSop(user.role) || !canAccessMenu(user, "/master/sops")) {
    redirect(homePathForRole(user.role));
  }
  return user;
}

/** Master + menu spesifik (allowlist per-user) */
export async function requireMasterMenu(href: string): Promise<SessionUser> {
  const user = await requireMasterAccess();
  if (!canAccessMenu(user, href)) redirect(homePathForRole(user.role));
  return user;
}
