import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/roles";
import { signInStatus } from "@/lib/auth/second-step";

import { TENANT_COOKIE, URL_TENANT_HEADER, URL_UX_HEADER } from "@/lib/session-keys";
import { withUxPrefix, type UxVersion } from "@/lib/account-path";

export { TENANT_COOKIE, URL_TENANT_HEADER, URL_UX_HEADER };

export type Membership = {
  tenantId: string;
  tenantName: string;
  role: Role;
  isApprover: boolean;
  lastLoginAt: string | null;
  /** The fixed, shared read-only account the public "See the demo" button signs visitors into (issue #559). Always role "viewer". */
  isDemoAccount: boolean;
};

/** A platform admin working inside a customer account (docs/15 section 5b). Not a membership: the person is hidden from the members grid. */
export type PlatformAccess = {
  level: "read_write" | "read_only";
  adminName: string;
  adminEmail: string;
  expiresAt: string;
};

export type ActiveWorkspace = Membership & {
  platform: PlatformAccess | null;
};

const signInUrl = (next: string) => `/sign-in?next=${encodeURIComponent(next)}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Which UX version the address asked for: default v2, or v1 when opened under `/v1`. */
export async function requestedUx(): Promise<UxVersion> {
  return (await headers()).get(URL_UX_HEADER) === "v1" ? "v1" : "v2";
}

/**
 * Who is signed in and whether 2FA is still due. The layout and the page both ask for it on every request, so it is read once per
 * request (React cache) instead of twice: each read is a round trip to Supabase Auth. Redirects stay in requireUser.
 */
const readSession = cache(async () => {
  const supabase = await createClient();
  // side by side: both are a round trip, and every page waits for them
  const [{ data, error }, status] = await Promise.all([supabase.auth.getUser(), signInStatus(supabase)]);
  if (error || !data.user) return { supabase, user: null, status };
  return { supabase, user: data.user, status };
});

/** The day this person will need a passkey or an authenticator app, when they have neither yet. */
export const strongSignInDue = async (): Promise<string | null> => (await readSession()).status.dueAt;

/**
 * Signed-in user (validated with Supabase) who finished signing in. `whileSettingUp` lets through somebody who still has to add a passkey or an
 * authenticator app, for the actions that add one; the database answers them nothing else.
 */
export async function requireUser(nextPath: string, { whileSettingUp = false } = {}) {
  const ux = await requestedUx();
  const targetNext = nextPath === "/app" && ux === "v1" ? "/v1" : withUxPrefix(nextPath, ux);
  const { supabase, user, status } = await readSession();
  if (!user) redirect(signInUrl(targetNext));
  if (status.state !== "ok" && !(whileSettingUp && status.state === "setup")) redirect(`/mfa?next=${encodeURIComponent(targetNext)}`);
  return { supabase, user, settingUp: status.state === "setup" };
}

/** The signed-in person's accounts, read once per request (the layout and the page both need them). */
const readMemberships = cache(async (userId: string) => loadMemberships((await readSession()).supabase, userId));

/** Which account the person is looking at: the address wins over the remembered choice. */
export async function requestedTenant(): Promise<{ id: string | null; fromUrl: boolean }> {
  const fromHeader = (await headers()).get(URL_TENANT_HEADER);
  if (fromHeader && UUID.test(fromHeader)) return { id: fromHeader.toLowerCase(), fromUrl: true };
  const fromCookie = (await cookies()).get(TENANT_COOKIE)?.value;
  return { id: fromCookie && UUID.test(fromCookie) ? fromCookie.toLowerCase() : null, fromUrl: false };
}

/**
 * requireUser plus a tenant: sends people without one to onboarding.
 * An account in the address that the person cannot open is "not found" for everybody (FR-5.3): no names, no counts.
 * A platform admin reaches a customer account only through an open entry (migration 0051); without one they see their own accounts.
 */
export async function requireWorkspace(nextPath: string) {
  const { supabase, user } = await requireUser(nextPath);
  const memberships = await readMemberships(user.id);
  const wanted = await requestedTenant();

  let active: ActiveWorkspace | undefined;
  const member = memberships.find((m) => m.tenantId === wanted.id);
  if (member) {
    active = { ...member, platform: null };
  } else if (memberships.length === 0 || wanted.id) {
    const entry = await currentPlatformEntry(supabase);
    if (entry && (!wanted.id || entry.tenantId === wanted.id)) {
      // read-only entries are treated as a viewer everywhere in the UI; the database refuses the writes in any case
      active = {
        tenantId: entry.tenantId, tenantName: entry.tenantName, role: entry.level === "read_write" ? "admin" : "viewer", isApprover: false, lastLoginAt: null, isDemoAccount: false,
        platform: { level: entry.level, adminName: entry.adminName, adminEmail: entry.adminEmail, expiresAt: entry.expiresAt },
      };
    }
  }
  if (!active) {
    // a member of an account the platform owner paused has no account in the list; tell them why instead of offering onboarding
    if (!(await isPlatformAdmin(supabase)) && (await hasPausedAccount(supabase))) redirect("/access-requested");
    if (wanted.fromUrl) notFound();
    if (memberships.length === 0) {
      redirect((await isPlatformAdmin(supabase)) ? "/platform" : "/onboarding");
    }
    // no usable address or cookie: the account used most recently (FR-1.4), else the oldest membership
    const recent = [...memberships].sort((a, b) => (b.lastLoginAt ?? "").localeCompare(a.lastLoginAt ?? ""))[0]!;
    active = { ...recent, platform: null };
  }
  return { supabase, user, memberships, active };
}

async function hasPausedAccount(supabase: Db): Promise<boolean> {
  const { data } = await supabase.rpc("my_access_requests");
  return Array.isArray(data) && (data as { status: string }[]).some((r) => r.status === "account_paused");
}

export async function loadMemberships(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<Membership[]> {
  const { data, error } = await supabase
    .from("tenant_members")
    // The embed names its foreign key: a table whose primary key covers (tenant_id, user_id) and that points at both tenants and tenant_members
// (tenant_gate_approvers, 0.98) is a second path for PostgREST and makes a bare `tenants(name)` ambiguous (HTTP 300 on every page, issue #335).
    .select("tenant_id, role, is_approver, last_login_at, is_demo_account, tenants!tenant_members_tenant_id_fkey(name)")
    .eq("user_id", userId)
    .eq("status", "active") // requested, paused and revoked people have no workspace (docs/15 section 3b)
    .order("created_at");
  if (error) throw new Error(`Could not load memberships: ${error.message}`);
  return (data ?? []).map((row) => {
    const t = row.tenants as unknown as { name: string } | { name: string }[] | null;
    return {
      tenantId: row.tenant_id as string,
      tenantName: (Array.isArray(t) ? t[0]?.name : t?.name) ?? "Workspace",
      role: row.role as Role,
      isApprover: row.is_approver as boolean,
      lastLoginAt: (row.last_login_at as string | null) ?? null,
      isDemoAccount: (row.is_demo_account as boolean | null) ?? false,
    };
  });
}

type Db = Awaited<ReturnType<typeof createClient>>;

export async function isPlatformAdmin(supabase: Db): Promise<boolean> {
  const { data } = await supabase.rpc("platform_is_admin");
  return data === true;
}

/** The platform admin's open entry into a customer account, if any. */
export async function currentPlatformEntry(supabase: Db) {
  const { data } = await supabase.rpc("platform_current_entry");
  const row = (Array.isArray(data) ? data[0] : data) as
    | { tenant_id: string; tenant_name: string; access_level: "read_write" | "read_only"; expires_at: string; admin_name: string; admin_email: string }
    | undefined;
  return row
    ? { tenantId: row.tenant_id, tenantName: row.tenant_name, level: row.access_level, expiresAt: row.expires_at, adminName: row.admin_name, adminEmail: row.admin_email }
    : null;
}

/** Platform admins only: the console and its actions. Everybody else gets "not found", so the console's existence is not confirmed. */
export async function requirePlatformAdmin(nextPath: string) {
  const { supabase, user } = await requireUser(nextPath);
  if (!(await isPlatformAdmin(supabase))) notFound();
  return { supabase, user };
}

/**
 * Actions that send something outward, approve, or read secrets are not available to a platform admin acting in a customer account
 * (CLAUDE.md rule 10, docs/15 section 5.5). The database already refuses member changes and the Approver flag.
 */
/** Last login is recorded at most once a minute per account (the database also enforces it). */
export function loginIsStale(lastLoginAt: string | null): boolean {
  return !lastLoginAt || Date.now() - Date.parse(lastLoginAt) > 60_000;
}

export function platformRefusal(active: { platform: PlatformAccess | null }): string | null {
  return active.platform ? "Platform admins cannot do this inside a customer account." : null;
}

/** The shared demo account (issue #559) cannot change its own account, export data, or do anything a normal viewer could not already. */
export function demoRefusal(active: { isDemoAccount: boolean }): string | null {
  return active.isDemoAccount ? "This is the shared read-only demo account. Sign up for your own workspace to do this." : null;
}

export async function rememberTenant(tenantId: string) {
  (await cookies()).set(TENANT_COOKIE, tenantId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}
