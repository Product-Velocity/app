import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { parseTab, SettingsHeader } from "@/components/settings-header";
import { AiHeader, aiTabs, ConnectionsTab, ConnectTab, RulesTab } from "@/app/(workspace)/settings/claude/view";
import { PROFILE_TABS, ProfileHeader, ProfileTab } from "@/app/(workspace)/settings/company-profile/view";
import { BrandCard } from "@/app/(workspace)/settings/company-profile/brand-card";
import { GithubConnectionCard } from "@/app/(workspace)/settings/integrations/github/connection-card";
import { ConfluenceView } from "@/app/(workspace)/settings/integrations/confluence/view";
import { HarnessDocuments } from "./documents";
import { ACCESS_TABS, AccessView } from "@/app/platform/settings/view";
import { CONFLUENCE_REQUIRED } from "@/lib/atlassian/oauth";
import { HarnessShell } from "../accounts/shell";

/** Test page for the settings pages of issue #833, with fictional data. ?page=ai|profile|confluence|github|documents|access, &tab=, &role=member, &approver=1, &empty=1. Only in the test build. */
export default async function SettingsHarness({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NEXT_PUBLIC_E2E_HARNESS !== "1") notFound();
  const q = await searchParams;
  const admin = q.role !== "member";
  const empty = q.empty === "1";
  const own = [{ id: "c1", clientId: "x", clientName: "Claude Desktop", who: "Meridian Media", createdAt: "2026-11-02T09:00:00Z", lastUsedAt: "2026-12-20T09:00:00Z", calls: 412 }];
  const page = () => {
    if (q.page === "profile") {
      const tab = parseTab(PROFILE_TABS, q.tab);
      const sections: Record<string, string> = empty ? {} : { industry: "Streaming media for sports fans.", products: "- **Meridian Live**: live matches\n- **Meridian Replay**: highlights", glossary: "Second screen: a phone used while watching." };
      return (
        <div className="page-full settings-page">
          <ProfileHeader profile={empty ? "none" : "draft"} brand={empty ? "none" : "confirmed"} current={tab} />
          {tab === "profile" && <ProfileTab url="https://www.meridian.test" canEdit={admin} profile={{ sections, version: empty ? null : 3, state: empty ? "none" : "draft", aiDraft: true, stale: false, confirmedOn: null, researchedOn: empty ? null : "1 Dec 2026" }} />}
          {tab === "brand" && <BrandCard tenantId="t" companyUrl="https://www.meridian.test" logoDataUrl={null} canEdit={admin} themes={empty ? [] : [{ kind: "pptx", file_name: "Meridian deck.pptx", theme: { colors: { accent1: "#113355", accent2: "#cc5500" }, fonts: { major: "Georgia", minor: "Arial" } } }]}
            brand={empty ? null : { display_name: "Meridian", primary_color: "#113355", accent_color: "#cc5500", heading_font: "Georgia", body_font: "Arial", source: "typed", source_note: null, status: "confirmed", ai_draft: false, version: 2, confirmed_at: "2026-12-01T09:00:00Z", use_on_voting: true, use_in_app: false, has_logo: false }} />}
        </div>
      );
    }
    if (q.page === "confluence") return <ConfluenceView configured canAdmin={admin} outcome={null} connection={empty ? null : { id: "c", sites: ["meridian"], scopes: CONFLUENCE_REQUIRED.join(" "), state: "connected", since: "3 Nov 2026" }} />;
    if (q.page === "github") return <div className="page-full settings-page"><SettingsHeader title="GitHub" base="/settings/integrations/github" /><GithubConnectionCard canAdmin={admin} connection={empty ? null : { id: "g", state: q.state === "installing" ? "installing" : "connected", installation_id: 1, account_login: "meridian-media", expected_account: "meridian-media", repository_selection: "selected", epic_type_available: true, repositories_synced_at: "2026-12-20T09:00:00Z" }} /></div>;
    if (q.page === "documents") {
      const kinds = ["Vision", "Strategy", "North star", "Weekly update"];
      const docs = empty ? [] : Array.from({ length: 12 }, (_, n) => ({ id: `d${n}`, title: `${kinds[n % 4]} ${n + 1}`, kind: kinds[n % 4]!, status: (["draft", "in_review", "approved"] as const)[n % 3]!, aiDraft: n % 3 === 0, version: n + 1, updated: "12 Dec 2026", confluence: n === 1 ? "Up to date" : null }));
      return <div className="page-full settings-page"><SettingsHeader title="Documents" base="/documents" /><HarnessDocuments canEdit={admin} isApprover={q.approver === "1"} profile={{ state: empty ? "none" : "confirmed", aiDraft: false, updated: empty ? null : "1 Dec 2026", version: empty ? null : 3 }} rows={docs} /></div>;
    }
    if (q.page === "access") return <AccessView tab={parseTab(ACCESS_TABS, q.tab)} defaultLevel="read_write" selfId="u1" notice={null} admins={[{ id: "u1", name: "Pat Owner", email: "pat@productvelocity.test", level: null }, { id: "u2", name: "Robin Support", email: "robin@productvelocity.test", level: "read_only" }]} log={[{ id: 1, when: "1 Dec 2026, 09:00", who: "Pat Owner", email: "pat@productvelocity.test", what: "Access of one admin", from: "default", to: "read only" }]} />;
    const tab = parseTab(aiTabs(admin), q.tab);
    return (
      <div className="page-full settings-page">
        <AiHeader enabled={!empty} notMigrated={false} count={empty ? 0 : 1} isAdmin={admin} current={tab} />
        {tab === "connect" && <ConnectTab url="https://pv.test/mcp" tenantName="Meridian Media" role={admin ? "admin" : "viewer"} enabled={!empty} isAdmin={admin} />}
        {tab === "connections" && <ConnectionsTab rows={empty ? [] : own} />}
        {tab === "rules" && <RulesTab tenantName="Meridian Media" enabled={!empty} singleOnly={false} notMigrated={false} hasSingleOnly usage={{ items: 12, itemLimit: 1000, mb: 0, mbLimit: 100, calls: 40 }} others={empty ? [] : [{ ...own[0]!, id: "c2", clientName: "ChatGPT", who: "sam@meridian.test" }]} />}
      </div>
    );
  };
  return (
    <HarnessShell>
      <div className="shell" data-ux="v2">
        <AppHeader tenantName="Meridian Media" accounts={[]} activeTenantId="t" isPlatformAdmin={q.page === "access"} canCreateWorkspace email="lena@meridian.test" roleLabel="Admin" isApprover={false} current="grid" showAudit />
        <main className="content">{page()}</main>
      </div>
    </HarnessShell>
  );
}
