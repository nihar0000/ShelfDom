/**
 * Route-level authorization (SPEC.md §2.2, §6.3). Row-level ownership lives in
 * every query, not here.
 * - `session`: any signed-in account (pending, member, suspended, admin).
 * - `suspended-ok`: onboarded accounts, including suspended ones.
 * - `member`: active members and admins.
 * - `admin`: active admins; everyone else gets `404` so admin routes stay hidden.
 */
import type { MiddlewareHandler } from "hono";
import type { AppEnv, AuthState } from "../env.ts";
import { AppError } from "../lib/app-error.ts";

export type RoleRequirement = "session" | "suspended-ok" | "member" | "admin";

export function requireRole(requirement: RoleRequirement): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    checkRole(c.get("auth"), requirement);
    await next();
  };
}

export function checkRole(auth: AuthState | null, requirement: RoleRequirement): AuthState {
  if (requirement === "admin") {
    if (auth?.user.role === "admin" && auth.user.status === "active") return auth;
    throw new AppError("NOT_FOUND");
  }
  if (!auth) throw new AppError("UNAUTHENTICATED");
  if (requirement === "session") return auth;
  const { status } = auth.user;
  if (status === "pending_onboarding") throw new AppError("ONBOARDING_REQUIRED");
  if (status === "suspended" && requirement === "member") throw new AppError("ACCOUNT_SUSPENDED");
  if (status === "deleted") throw new AppError("UNAUTHENTICATED");
  return auth;
}

/** The signed-in account in a handler behind `requireRole`. */
export function authOf(auth: AuthState | null): AuthState {
  if (!auth) throw new AppError("UNAUTHENTICATED");
  return auth;
}

/** On public routes: the signed-in active member with a location, or null (visitor view). */
export function memberOrNull(auth: AuthState | null) {
  return auth && auth.user.status === "active" && auth.user.fsa ? auth.user : null;
}
