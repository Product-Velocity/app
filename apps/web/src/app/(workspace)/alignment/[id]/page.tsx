import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/session";
import { type Group, type SessionState } from "@/lib/alignment";
import { voterBrandFor, type BrandRow } from "@/lib/brand/voter-brand";
import { brandUse } from "@/lib/entitlements";
import { cardRows } from "@/lib/voter-card";
import { SessionSteps, type SessionMailing, type SessionPerson, type StepId } from "./session-steps";

export const metadata = { title: "Alignment session · Product Velocity" };

const NOTICE: Record<string, string> = {
  open: "The session is open. Its settings are now locked.",
  closed: "The session is closed.",
  archived: "The session is archived.",
  failed: "We could not change the state.",
  "not-allowed": "Only admins can change a session.",
  "person-removed": "The person's personal data was cleared.",
  "mailing-cancelled": "The mailing was cancelled.",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveInitialStep(rawStep: string | undefined, state: SessionState, status: string | undefined): StepId {
  if (rawStep === "setup" || rawStep === "preview" || rawStep === "launch") return rawStep;
  if (status === "person-removed" || status === "mailing-cancelled" || status === "open") return "launch";
  return state === "draft" ? "setup" : state === "archived" ? "preview" : "launch";
}

export default async function AlignmentSessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; step?: string }>;
}) {
  const { id } = await params;
  const { status, step } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supabase, active } = await requireWorkspace(`/alignment/${id}`);
  await supabase.rpc("alignment_close_due", { p_tenant: active.tenantId });
  const { data: s } = await supabase.from("alignment_sessions").select("*").eq("tenant_id", active.tenantId).eq("id", id).maybeSingle();
  if (!s) notFound();

  const { data: itemRows } = await supabase
    .from("alignment_items")
    .select("item_id, position, shown_name, shown_summary, shown_value_proposition, shown_business_line, shown_value_type, shown_business_value, shown_effort, snapshot_at")
    .eq("tenant_id", active.tenantId)
    .eq("session_id", id)
    .order("position");
  const items = (itemRows ?? []) as {
    item_id: string | null;
    position: number;
    shown_name: string | null;
    shown_summary: string | null;
    shown_value_proposition: string | null;
    shown_business_line: string | null;
    shown_value_type: string | null;
    shown_business_value: number | string | null;
    shown_effort: string | null;
    snapshot_at: string | null;
  }[];

  const [{ data: tenantRow }, { data: brandData }, plan] = await Promise.all([
    supabase.from("tenants").select("currency, name").eq("id", active.tenantId).maybeSingle(),
    supabase
      .from("workspace_brand")
      .select("status, use_on_voting, display_name, primary_color, accent_color, logo_path, public_token")
      .eq("tenant_id", active.tenantId)
      .maybeSingle(),
    brandUse(supabase, active.tenantId),
  ]);
  const currency = (tenantRow as { currency: string | null } | null)?.currency ?? null;
  const tenantName = (tenantRow as { name?: string | null } | null)?.name ?? active.tenantName;
  const brandRow = (brandData as BrandRow | null) ?? null;
  const brandAvailable = plan.voting && brandRow?.status === "confirmed" && brandRow.use_on_voting === true && !!brandRow.primary_color;
  const useBrand = s.use_brand !== false;
  const brandView = voterBrandFor(brandRow, tenantName, useBrand, plan.voting);

  const voterFields = ((s.voter_fields as string[] | null) ?? []);
  // before the session opens the preview reads the initiatives live (customer-safe fields only); after, it shows the frozen snapshot
  let shown = items.map((i) => ({
    name: i.shown_name,
    summary: i.shown_summary,
    value: i.shown_value_proposition,
    id: i.item_id,
    more: cardRows(
      {
        businessLine: i.shown_business_line,
        valueType: i.shown_value_type,
        businessValue: i.shown_business_value,
        effort: i.shown_effort,
      },
      currency,
    ),
  }));
  if (s.status === "draft" && items.length > 0) {
    const { data: live } = await supabase
      .from("items")
      .select("id, initiative_name, summary, value_proposition, business_line, value_type, value_12m, effort")
      .eq("tenant_id", active.tenantId)
      .in("id", items.map((i) => i.item_id).filter((x): x is string => !!x));
    const by = new Map(
      ((live ?? []) as {
        id: string;
        initiative_name: string;
        summary: string | null;
        value_proposition: string | null;
        business_line: string | null;
        value_type: string | null;
        value_12m: number | string | null;
        effort: string | null;
      }[]).map((r) => [r.id, r]),
    );
    shown = items.map((i) => {
      const r = i.item_id ? by.get(i.item_id) : undefined;
      return {
        id: i.item_id,
        name: r?.initiative_name ?? null,
        summary: r?.summary ?? null,
        value: r?.value_proposition ?? null,
        more: cardRows(
          {
            businessLine: voterFields.includes("business_line") ? r?.business_line ?? null : null,
            valueType: voterFields.includes("business_value_type") ? r?.value_type ?? null : null,
            businessValue: voterFields.includes("business_value") ? r?.value_12m ?? null : null,
            effort: voterFields.includes("effort") ? r?.effort ?? null : null,
          },
          currency,
        ),
      };
    });
  }

  const state = s.status as SessionState;
  const isAdmin = active.role === "admin";
  const groups = s.groups as Group[];
  let people: SessionPerson[] = [];
  let mailings: SessionMailing[] = [];
  if (isAdmin) {
    const [{ data: pRows }, { data: ml }] = await Promise.all([
      supabase.rpc("alignment_participants_list", { p_session: id }),
      supabase
        .from("alignment_mailings")
        .select("id, kind, status, sent_count, failed_count, created_at")
        .eq("tenant_id", active.tenantId)
        .eq("session_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    people = (pRows ?? []) as SessionPerson[];
    mailings = (ml ?? []) as SessionMailing[];
  }

  const isKnownNotice = status && NOTICE[status];
  const isErrorStatus = status && (!NOTICE[status] || status === "failed" || status === "not-allowed");
  const notice = isKnownNotice && !isErrorStatus ? NOTICE[status] : null;
  const errorNotice = isErrorStatus ? (NOTICE[status] ?? decodeURIComponent(status)) : null;

  return (
    <div className="page-narrow">
      <p className="al-back"><Link href="/alignment">← All sessions</Link></p>
      <SessionSteps
        state={state}
        isAdmin={isAdmin}
        brandAvailable={brandAvailable}
        brandName={brandView?.name ?? null}
        brandVars={brandView?.vars ?? null}
        shown={shown}
        people={people}
        mailings={mailings}
        initialStep={resolveInitialStep(step, state, status)}
        notice={notice}
        errorNotice={errorNotice}
        session={{
          id: s.id,
          name: s.name,
          method: s.method,
          groups,
          weighting: s.weighting,
          excluded: s.excluded_groups,
          coinsTotal: s.coins_total,
          coinsMax: s.coins_max_per_item,
          showResults: s.show_results,
          retention: s.retention_months,
          closesAt: s.closes_at,
          voterFields,
          useBrand,
          showGroupResult: s.show_group_result === true,
          consentRequired: s.consent_required === true,
          namesAck: !!s.names_ack_at,
        }}
      />
    </div>
  );
}
