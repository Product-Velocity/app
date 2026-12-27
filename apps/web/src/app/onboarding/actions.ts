"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { rememberTenant } from "@/lib/session";
import { parseTenantName } from "@/lib/validation";
import { parseWorkspaceProfile } from "@/lib/workspace-profile";
import { loadManagedAddress } from "@/lib/managed-address";
import { domainOfEmail, isFreeMailDomain } from "@pv/domain";

export type OnboardingState = { error?: string } | null;

export async function createTenant(_prev: OnboardingState, form: FormData): Promise<OnboardingState> {
  const name = parseTenantName(form.get("name"));
  if (!name) return { error: "Enter a name of 1 to 120 characters." };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const managed = await loadManagedAddress(supabase);
  if (managed.workspaces.length > 0) return { error: `Your address is managed by ${managed.workspaces.join(", ")}, so it cannot start another workspace. Ask an admin there.` };
  const domain = auth.user?.email ? domainOfEmail(auth.user.email) : null;
  // a work address means at least one authorized domain (FR-1.2); a personal address may start without one
  const profile = parseWorkspaceProfile(form, { requireDomain: !!domain && !isFreeMailDomain(domain) });
  if ("error" in profile) return { error: profile.error };
  const { data, error } = await supabase.rpc("create_tenant", {
    p_name: name, p_country: profile.country, p_currency: profile.currency, p_time_zone: profile.timeZone, p_domains: profile.domains,
  });
  if (error || typeof data !== "string") return { error: "We could not create the workspace. Please try again." };
  // the optional company website (issue #269); the workspace is usable without it, so a failure here does not stop onboarding
  if (profile.companyUrl) await supabase.from("tenants").update({ company_url: profile.companyUrl }).eq("id", data);
  await rememberTenant(data);
  redirect("/onboarding/about"); // step 2; the owner notice goes out when the wizard is finished
}
