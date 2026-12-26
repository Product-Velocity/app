"use client";

import { refreshJiraNewItems, refreshNewItems } from "@/app/(workspace)/portfolio/new-items";
import { createClient } from "@/lib/supabase/browser";
import { loadEpicsFor } from "@/app/(workspace)/incoming/epics";
import type { EpicCoverage } from "@/features/incoming/load-epics";
import { SupabaseIncomingSource } from "@/features/incoming/supabase-source";
import { SupabaseJiraIncomingSource } from "@/features/incoming/supabase-jira-source";
import { GITHUB_TERMS, JIRA_TERMS, type IncomingSource, type IncomingTerms } from "@/features/incoming/types";

/** What the Sync screen needs for one tracker's new items: where to read them, where they can go and the same triage source the Incoming page uses. */
export type NewItemsConfig = {
  tracker: "github" | "jira";
  /** "GitHub" or "Jira", for the words on the screen. */
  name: string;
  terms: IncomingTerms;
  source: IncomingSource;
  /** Reads the tracker for what changed lately and keeps it in the list. May fail or be slow: the screen shows what it has meanwhile. A returned text is shown (for example: sign in to Jira again). */
  refresh?: () => Promise<string | void>;
  /** Projects an issue can be pulled into (those without a tracker, or linked to this one). */
  projects(): Promise<{ id: string; name: string }[]>;
  /** The epics and the initiatives they belong to. */
  epics?: () => Promise<EpicCoverage>;
  canEdit: boolean;
  canAdmin: boolean;
};

/** The real thing: Supabase, as the signed-in person (tenant-scoped by row-level security). */
export function supabaseNewItems(tenantId: string, role: string): NewItemsConfig {
  const client = createClient();
  return {
    tracker: "github", name: "GitHub", terms: GITHUB_TERMS,
    source: new SupabaseIncomingSource(client, tenantId),
    async refresh() { await refreshNewItems(); },
    epics: () => loadEpicsFor("github"),
    async projects() {
      const { data, error } = await client.from("projects").select("id, name").eq("tenant_id", tenantId).or("tracker.is.null,tracker.eq.github").order("name");
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; name: string }[];
    },
    canEdit: ["creator", "admin"].includes(role),
    canAdmin: role === "admin",
  };
}

/** The Jira twin: the issues read from the linked Jira projects that nobody has decided on (issue #67 C2b). Each goes into its own linked project. */
export function supabaseJiraNewItems(tenantId: string, role: string): NewItemsConfig {
  const client = createClient();
  return {
    tracker: "jira", name: "Jira", terms: JIRA_TERMS,
    source: new SupabaseJiraIncomingSource(client, tenantId),
    async refresh() {
      const r = await refreshJiraNewItems();
      if (r.ok && r.reconnect > 0) return "Jira needs a new sign-in, so the list below may be out of date. A workspace admin can sign in again under Settings > Integrations > Jira.";
    },
    epics: () => loadEpicsFor("jira"),
    async projects() {
      const { data, error } = await client.from("projects").select("id, name").eq("tenant_id", tenantId).eq("tracker", "jira").order("name");
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; name: string }[];
    },
    canEdit: ["creator", "admin"].includes(role),
    canAdmin: role === "admin",
  };
}
