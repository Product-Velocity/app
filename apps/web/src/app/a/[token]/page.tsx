import { METHODS, voterStartCopy, type Method as AlignmentMethod } from "@/lib/alignment";
import { resolveLink, sameBrowser } from "@/lib/alignment-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { finalResults } from "@/lib/alignment-results";
import { cleanProgress, type BallotItem, type Method } from "@/lib/alignment-ballot";
import { cardRows } from "@/lib/voter-card";
import { Ballot } from "./ballot";
import { LinkButton } from "./join-form";
import { VoterShell, type VoterBrand } from "./voter-shell";
import { VoterStartPanel } from "./voter-start";
import { loadVoterBrand, loadVoterBrandForParticipant } from "@/lib/brand/voter-brand-server";
import type { VoterBrandView } from "@/lib/brand/voter-brand";

export const dynamic = "force-dynamic";

function Shell({ title, eyebrow, children, brand }: { title: string; eyebrow?: string; children: React.ReactNode; brand?: VoterBrand | null }) {
  return <VoterShell title={title} eyebrow={eyebrow} brand={brand}>{children}</VoterShell>;
}

/** The brand as the shell wants it (issue #750): name, logo address and the checked colours, or null for the Product Velocity look. */
const shellBrand = (v: VoterBrandView | null): VoterBrand | null => (v ? { name: v.name, logoSrc: v.logoPath, vars: v.vars } : null);

/** The tab title names the company when the session is branded, and Product Velocity otherwise. */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolveLink(token);
  const admin = createAdminClient({ via: "system" });
  const brand = link.kind === "ok" ? await loadVoterBrand(admin, link.participant.tenant_id, link.session.id) : link.kind === "replaced" ? await loadVoterBrandForParticipant(admin, link.participantId) : null;
  return { title: brand ? `Your vote · ${brand.name}` : "Your vote · Product Velocity", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
}

/** The page behind a participant's personal link: no account, no sign-in. */
export default async function ParticipantPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolveLink(token);

  if (link.kind === "unknown") {
    return (
      <Shell title="This link is not valid">
        <p className="muted">The link may be mistyped, or the invitation was withdrawn. Ask the person who invited you to send it again.</p>
      </Shell>
    );
  }
  if (link.kind === "replaced") {
    const replacedBrand = shellBrand(await loadVoterBrandForParticipant(createAdminClient({ via: "system" }), link.participantId));
    return (
      <Shell title="A newer link was sent to you" brand={replacedBrand}>
        <p>Use the most recent email you received for this session. If you cannot find it, we can send a new link to the address you were invited on.</p>
        <LinkButton token={token} action="new" label="Email me a new link" />
      </Shell>
    );
  }

  const { participant: p, session: s } = link;
  const brand = shellBrand(await loadVoterBrand(createAdminClient({ via: "system" }), p.tenant_id, s.id));
  if (s.status === "draft") return <Shell title={s.name} brand={brand}><p>This session has not opened yet. Try again when you get the invitation.</p></Shell>;
  if (s.status !== "open") {
    // after the close: the anonymous results, only if the admin allowed it, and only to the browser the link belongs to
    const snap = s.show_results && p.consent_at && (await sameBrowser(p)) ? await finalResults(s.id) : null;
    if (!snap) {
      return (
        <Shell title={s.name} brand={brand}>
          <p>This session is closed. Thank you for taking part.</p>
          {s.show_results && <p className="muted">The anonymous results are shown to the browser where you opened your link.</p>}
        </Shell>
      );
    }
    const admin = createAdminClient({ via: "system" });
    const { data: ballot } = await admin.rpc("alignment_ballot_get", { p_participant: p.id });
    const bid = (ballot as { ballot_id: string }[] | null)?.[0]?.ballot_id;
    const { data: mineRows } = bid ? await admin.from("alignment_votes").select("alignment_item_id, rank, coins, impact, confidence, ease, moscow").eq("ballot_id", bid) : { data: [] };
    const mine = new Map(((mineRows ?? []) as { alignment_item_id: string; rank: number | null; coins: number | null; impact: number | null; confidence: number | null; ease: number | null; moscow: string | null }[]).map((v) => [v.alignment_item_id, v]));
    const names = new Map(snap.items.map((i) => [i.id, i.name]));
    // only when the session was set up to show each group its own result: this participant's group, never another one
    const own = s.show_group_result ? snap.results.ownGroups?.find((g) => g.id === p.group_id) ?? null : null;
    const yours = (id: string) => { const v = mine.get(id); if (!v) return ""; if (v.moscow) return `Your choice: ${v.moscow === "wont" ? "Won't" : v.moscow[0]!.toUpperCase() + v.moscow.slice(1)}`; if (v.rank) return `Your place: ${v.rank}`; if (v.coins) return `Your coins: ${v.coins}`; return v.impact ? `Your scores: ${v.impact} / ${v.confidence} / ${v.ease}` : ""; };
    return (
      <VoterShell title={`${s.name}: results`} brand={brand}>
          <p className="muted">What {snap.voters} {snap.voters === 1 ? "person" : "people"} decided. These results are anonymous.</p>
          <ol className="plain-list">
            {snap.results.joint.map((r) => (
              <li key={r.itemId}>
                <strong>{r.tied ? "= " : ""}{r.place}. {names.get(r.itemId)}</strong> · {r.score.toFixed(0)} / 100
                {yours(r.itemId) && <span className="muted"> · {yours(r.itemId)}</span>}
              </li>
            ))}
          </ol>
          <p className="muted">Equal scores share a place.</p>
          {own && (
            <>
              <h2>Your group: {own.name}</h2>
              <p className="muted">{own.voters} {own.voters === 1 ? "person" : "people"} in your group voted. Only your group sees this; no other group does.</p>
              <ol className="plain-list">
                {own.scores.map((r) => (
                  <li key={r.itemId}><strong>{r.tied ? "= " : ""}{r.place}. {names.get(r.itemId)}</strong> · {r.score.toFixed(0)} / 100</li>
                ))}
              </ol>
            </>
          )}
      </VoterShell>
    );
  }

  const mine = await sameBrowser(p);
  if (p.browser_hash && !mine) {
    return (
      <Shell title="This link was opened in another browser" brand={brand}>
        <p>For your privacy a personal link works in the browser where it was first opened. To continue here, we can send you a new link; it replaces the old one.</p>
        <LinkButton token={token} action="new" label="Email me a new link" />
      </Shell>
    );
  }

  const admin = createAdminClient({ via: "system" });
  if (!mine) {
    const { count } = await admin.from("alignment_items").select("id", { count: "exact", head: true }).eq("session_id", s.id);
    const methodVal = (METHODS.find((m) => m.value === s.method)?.value ?? "moscow") as AlignmentMethod;
    const startCopy = voterStartCopy(methodVal, { itemCount: count ?? 2, coinsTotal: s.coins_total, coinsMax: s.coins_max_per_item });
    return (
      <Shell title={s.name} eyebrow={startCopy.eyebrow} brand={brand}>
        <VoterStartPanel
          method={methodVal}
          itemCount={count ?? 2}
          coinsTotal={s.coins_total}
          coinsMax={s.coins_max_per_item}
          consentRequired={s.consent_required}
          showGroupResult={s.show_group_result}
          retentionMonths={s.retention_months}
          cta={<LinkButton token={token} action="join" label={s.consent_required ? "I agree, start voting" : "Start voting"} refresh wide />}
        />
      </Shell>
    );
  }

  const { data: rows } = await admin.from("alignment_items").select("id, shown_name, shown_summary, shown_value_proposition, shown_business_line, shown_value_type, shown_business_value, shown_effort").eq("session_id", s.id).order("position");
  const { data: tenant } = await admin.from("tenants").select("currency").eq("id", p.tenant_id).maybeSingle();
  const currency = (tenant as { currency: string | null } | null)?.currency ?? null;
  type Shown = { id: string; shown_name: string | null; shown_summary: string | null; shown_value_proposition: string | null; shown_business_line: string | null; shown_value_type: string | null; shown_business_value: number | string | null; shown_effort: string | null };
  const items: BallotItem[] = ((rows ?? []) as Shown[]).map((r) => ({
    id: r.id, name: r.shown_name ?? "Initiative", summary: r.shown_summary, value: r.shown_value_proposition,
    more: cardRows({ businessLine: r.shown_business_line, valueType: r.shown_value_type, businessValue: r.shown_business_value, effort: r.shown_effort }, currency),
  }));
  const { data: ballot } = await admin.rpc("alignment_ballot_get", { p_participant: p.id });
  const b = (ballot as { state: string; progress: unknown; revision: number }[] | null)?.[0];
  return (
    <VoterShell title={s.name} brand={brand}>
      <Ballot
        token={token}
        method={s.method as Method}
        items={items}
        coinsTotal={s.coins_total}
        coinsMax={s.coins_max_per_item}
        initial={cleanProgress(b?.progress, items)}
        initialRevision={b?.revision ?? 0}
        submitted={b?.state === "submitted"}
        closesAt={s.closes_at}
      />
    </VoterShell>
  );
}
