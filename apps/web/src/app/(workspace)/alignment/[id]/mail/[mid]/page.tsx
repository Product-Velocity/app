import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/session";
import type { SessionState } from "@/lib/alignment";
import { emailBrandFrom, voterBrandFor, type BrandRow } from "@/lib/brand/voter-brand";
import { siteUrl } from "@/lib/site-url";
import { brandUse } from "@/lib/entitlements";
import { MailingComposer } from "./mailing-composer";

export const metadata = { title: "Invitation · Product Velocity" };
/** Sending runs inside the request that confirms it; the rest is picked up with "Continue sending". */
export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAIL_NOTICES: Record<string, string> = {
  saved: "Draft saved.",
  "session-opened": "The session is now open and its settings are locked. Review your message below and confirm when ready to send.",
};

export default async function MailingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; mid: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { id, mid } = await params;
  const { notice, error } = await searchParams;
  if (!UUID.test(id) || !UUID.test(mid)) notFound();
  const { supabase, active } = await requireWorkspace(`/alignment/${id}/mail/${mid}`);
  if (active.role !== "admin") notFound();

  const [{ data: m }, { data: s }, { data: brandData }, site, plan] = await Promise.all([
    supabase.from("alignment_mailings").select("*").eq("tenant_id", active.tenantId).eq("session_id", id).eq("id", mid).maybeSingle(),
    supabase.from("alignment_sessions").select("name, status, closes_at, use_brand").eq("tenant_id", active.tenantId).eq("id", id).maybeSingle(),
    supabase
      .from("workspace_brand")
      .select("status, use_on_voting, display_name, primary_color, accent_color, logo_path, public_token")
      .eq("tenant_id", active.tenantId)
      .maybeSingle(),
    siteUrl(),
    brandUse(supabase, active.tenantId),
  ]);
  if (!m || !s) notFound();

  const brandView = voterBrandFor((brandData as BrandRow | null) ?? null, active.tenantName, s.use_brand !== false, plan.voting);
  const emailBrand = emailBrandFrom(brandView, site);
  const kind = m.kind as "invitation" | "reminder";
  const recipientCount = (m.recipient_ids as string[]).length;

  const cleanNotice = notice ? (MAIL_NOTICES[notice] ?? notice) : null;
  const cleanError = error ?? null;

  return (
    <div className="page-narrow">
      <MailingComposer
        sessionId={id}
        sessionName={s.name as string}
        sessionStatus={s.status as SessionState}
        closesAt={(s.closes_at as string | null) ?? null}
        mailingId={mid}
        kind={kind}
        mailingStatus={m.status as string}
        recipientCount={recipientCount}
        sentCount={(m.sent_count as number) ?? 0}
        failedCount={(m.failed_count as number) ?? 0}
        initialSubject={m.subject as string}
        initialBody={m.body as string}
        createdVia={(m.created_via as string | null) ?? null}
        emailBrand={emailBrand}
        notice={cleanNotice}
        errorNotice={cleanError}
      />
    </div>
  );
}
