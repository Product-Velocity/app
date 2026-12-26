"use client";

import { useMemo } from "react";
import { createClient } from "@/lib/supabase/browser";
import { IncomingRules } from "./incoming-rules";
import { SupabaseIncomingSource } from "./supabase-source";

/** The rules card of Settings, Integrations, GitHub: the signed-in person's own client, so row-level security applies. */
export function GithubRulesCard({ tenantId, canAdmin }: { tenantId: string; canAdmin: boolean }) {
  const source = useMemo(() => new SupabaseIncomingSource(createClient(), tenantId), [tenantId]);
  return <IncomingRules source={source} canAdmin={canAdmin} />;
}
