import type { SupabaseClient } from "@supabase/supabase-js";

/** Whose address it is (issue #831): the workspaces that manage it, and whether all of them allow a change right now. */
export type ManagedAddress = { workspaces: string[]; domains: string[]; locked: boolean; until: string | null };
type Row = { tenant_name: string; domains: string[]; allowed_until: string | null };

export function managedAddress(rows: Row[]): ManagedAddress {
  const locked = rows.some((r) => !r.allowed_until);
  const ends = rows.map((r) => r.allowed_until).filter((x): x is string => !!x).sort((a, b) => Date.parse(a) - Date.parse(b));
  // a linked address must suit every workspace that manages the account, as the database checks
  const domains = (rows[0]?.domains ?? []).filter((d) => rows.every((r) => r.domains.includes(d)));
  return { workspaces: rows.map((r) => r.tenant_name), domains, locked, until: locked ? null : ends[0] ?? null };
}

/** For the signed-in person. The database enforces the rule by itself, so a failed read only changes what the page offers. */
export async function loadManagedAddress(supabase: Pick<SupabaseClient, "rpc">): Promise<ManagedAddress> {
  const { data } = await supabase.rpc("my_managed_address");
  return managedAddress((data ?? []) as Row[]);
}
