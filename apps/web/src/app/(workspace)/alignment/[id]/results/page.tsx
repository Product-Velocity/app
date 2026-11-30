import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/session";
import { computeResults, finalResults, teamPlaces, type ResultsSnapshot } from "@/lib/alignment-results";
import { createAdminClient } from "@/lib/supabase/admin";
import { METHODS } from "@/lib/alignment";
import { MOSCOW_LABEL, MOSCOW_ORDER } from "@pv/domain";
import { RANK_STATUS } from "@/lib/alignment-rank";
import { loadSuggestion } from "@/lib/alignment-rank-server";
import { SuggestedOrder } from "./suggested-order";
import { loadMoscow } from "@/lib/alignment-moscow-server";
import { MOSCOW_STATUS } from "@/lib/alignment-moscow";
import { MoscowApply } from "./moscow-apply";
import { applyMoscow, applyVote, undoMoscow, undoVote } from "./actions";

export const metadata = { title: "Alignment results · Product Velocity" };
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ResultsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string }> }) {
  const { id } = await params;
  const { status } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supabase, active } = await requireWorkspace(`/alignment/${id}/results`);
  // admins see every session and all of this page; everyone else gets only a closed session that allows results (the database returns no other row)
  // and a read-only view: no invited count, no names, no export and nothing to apply (issue #392)
  const isAdmin = active.role === "admin";
  if (isAdmin) await supabase.rpc("alignment_close_due", { p_tenant: active.tenantId });
  const { data: s } = await supabase.from("alignment_sessions").select("id, name, status, method, weighting, closes_at, show_group_result").eq("tenant_id", active.tenantId).eq("id", id).maybeSingle();
  if (!s) notFound();
  if (!isAdmin && s.status !== "closed" && s.status !== "archived") notFound();
  if (s.status === "draft") {
    return <div className="page-narrow"><p><Link href={`/alignment/${id}`}>← {s.name}</Link></p><h1>Results</h1><p className="muted">The session has not opened yet.</p></div>;
  }
  const final = s.status === "closed" || s.status === "archived";
  // an open session shows a provisional count to admins; a closed one shows the copy stored at the close
  const snap: ResultsSnapshot | null = final ? await finalResults(id) : await computeResults(createAdminClient({ via: "system" }), id);
  if (!snap) notFound();
  const { results: r } = snap;
  const team = await teamPlaces(id);
  const name = new Map(snap.items.map((i) => [i.id, i.name]));
  const contested = new Map(r.contested.map((c) => [c.itemId, c]));
  const method = METHODS.find((m) => m.value === s.method)!;
  // the order the vote suggests for the Stack Rank, and what was applied before (closed sessions only; admins only, as the whole page is)
  const isMoscow = s.method === "moscow";
  const suggestion = final && isAdmin && !isMoscow ? await loadSuggestion(supabase, active.tenantId, id, snap) : null;
  // the MoSCoW vote is set on the field instead of the Stack Rank (issue #746): the rows to set, and what was set before with the reasons (admins only)
  const moscowRows = final && isAdmin && isMoscow ? await loadMoscow(supabase, active.tenantId, id, snap) : null;
  const { data: moscowApplied } = moscowRows
    ? await supabase.from("alignment_moscow_applications").select("id, created_at, created_by, changed, changes, undone_at").eq("tenant_id", active.tenantId).eq("session_id", id).order("created_at", { ascending: false })
    : { data: [] };
  const moscowApplications = (moscowApplied ?? []) as { id: string; created_at: string; created_by: string | null; changed: number; changes: { item: string; from: string | null; to: string; reason?: string }[]; undone_at: string | null }[];
  const moscowNames = new Map((moscowRows?.rows ?? []).map((x) => [x.itemId, `${x.code} ${x.name}`]));
  const { data: applied } = final && isAdmin
    ? await supabase.from("alignment_rank_applications").select("id, created_at, created_by, moved, scope, undone_at").eq("tenant_id", active.tenantId).eq("session_id", id).order("created_at", { ascending: false })
    : { data: [] };
  const applications = (applied ?? []) as { id: string; created_at: string; created_by: string | null; moved: number; scope: string; undone_at: string | null }[];
  // why each application differs from the vote (admins only: the table is not readable by anyone else), with the initiatives' codes
  const { data: reasonRows } = applications.length > 0
    ? await supabase.from("alignment_rank_reasons").select("application_id, item_id, from_rank, to_rank, crowd_rank, reason").eq("tenant_id", active.tenantId).in("application_id", applications.map((a) => a.id)).order("to_rank")
    : { data: [] };
  const reasons = (reasonRows ?? []) as { application_id: string; item_id: string; from_rank: number; to_rank: number; crowd_rank: number; reason: string }[];
  const { data: reasonItems } = reasons.length > 0
    ? await supabase.from("items").select("id, item_code, initiative_name").eq("tenant_id", active.tenantId).in("id", [...new Set(reasons.map((r) => r.item_id))])
    : { data: [] };
  const itemName = new Map(((reasonItems ?? []) as { id: string; item_code: string; initiative_name: string }[]).map((i) => [i.id, `${i.item_code} ${i.initiative_name}`]));
  const who = new Map(isAdmin ? ((await supabase.rpc("tenant_directory", { p_tenant: active.tenantId })).data as { user_id: string; email: string }[] | null ?? []).map((m) => [m.user_id, m.email]) : []);
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="page-wide">
      <p>{isAdmin ? <Link href={`/alignment/${id}`}>← {s.name}</Link> : <Link href="/alignment">← Alignment</Link>}</p>
      <h1>{isAdmin ? "Results" : s.name}</h1>
      <p><strong>{final ? "Final results" : "Provisional: the session is still open"}</strong> · {method.label} · {s.weighting === "equal" ? "groups count equally" : "groups count by headcount"}</p>
      <p>{isAdmin ? <>{snap.voters} of {snap.invited} invited {snap.invited === 1 ? "person has" : "people have"} voted</> : <>{snap.voters} {snap.voters === 1 ? "person" : "people"} voted</>}{final ? "" : ", and a vote can still change"}. {final ? `Stored ${new Date(snap.computedAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}; it does not change.` : ""}</p>
      {isAdmin && status && (isMoscow ? MOSCOW_STATUS[status] : RANK_STATUS[status]) && <p role="status" className="notice">{isMoscow ? MOSCOW_STATUS[status] : RANK_STATUS[status]}</p>}
      {snap.voters === 0 && <p className="notice">Nobody has voted yet.</p>}
      {r.groupsNote && <p className="notice">{r.groupsNote}</p>}
      {s.show_group_result && <p className="notice">This session shows each group its own result to the people in that group, including groups under 5 voters. This page and the export still show only groups of 5 or more.</p>}

      {r.moscow && (
        <section aria-labelledby="moscow-suggested">
          <h2 id="moscow-suggested">Suggested MoSCoW</h2>
          <p className="muted">The most chosen bucket wins. When two are level, the more cautious one is suggested and the initiative is marked contested, as it is when someone chose Must and someone chose Won&rsquo;t. Shares follow the group weighting above; the numbers in brackets are people. {isAdmin ? "A person sets the final MoSCoW; nothing here changes it." : ""}</p>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Suggested MoSCoW by initiative</caption>
              <thead><tr><th scope="col">Initiative</th><th scope="col">Suggested</th>{MOSCOW_ORDER.map((m) => <th scope="col" key={m}>{MOSCOW_LABEL[m]}</th>)}<th scope="col">Note</th></tr></thead>
              <tbody>
                {r.moscow.map((m) => (
                  <tr key={m.itemId}>
                    <td>{name.get(m.itemId)}</td>
                    <td><strong>{snap.voters === 0 ? "–" : MOSCOW_LABEL[m.suggested]}</strong></td>
                    {MOSCOW_ORDER.map((k) => <td key={k}>{m.shares[k].toFixed(0)}% <span className="muted">({m.counts[k]})</span></td>)}
                    <td>{m.tied ? <strong>Contested: level, the more cautious choice is suggested</strong> : m.contested ? <strong>Contested: Must and Won&rsquo;t both chosen</strong> : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">Results by initiative</caption>
          <thead>
            <tr>
              <th scope="col">Crowd</th><th scope="col">Initiative</th><th scope="col">Score (top = 100)</th><th scope="col">Team (Stack Rank)</th><th scope="col">Gap</th>
              {r.groups?.map((g) => <th scope="col" key={g.id}>{g.name} <span className="muted">(n={g.voters})</span></th>)}
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {r.joint.map((p) => {
              const t = team.get(p.itemId);
              const gap = t ? t - p.place : null;
              const c = contested.get(p.itemId);
              return (
                <tr key={p.itemId}>
                  <td>{p.tied ? "=" : ""}{p.place}{p.tied && <span className="sr-only"> (tied)</span>}</td>
                  <td>{name.get(p.itemId)}</td>
                  <td><span className="score-bar" aria-hidden="true"><span style={{ width: `${p.score}%` }} /></span> {p.score.toFixed(1)}</td>
                  <td>{t ?? "–"}</td>
                  <td>{gap === null ? "–" : gap === 0 ? "Same" : gap > 0 ? `▲ crowd ranks it ${gap} higher` : `▼ crowd ranks it ${-gap} lower`}</td>
                  {r.groups?.map((g) => { const x = g.scores.find((z) => z.itemId === p.itemId)!; return <td key={g.id}>{x.tied ? "=" : ""}{x.place}</td>; })}
                  <td>{c ? <strong>Contested: {c.highGroup} high, {c.lowGroup} low</strong> : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted">Equal scores share a place and are shown as tied. Gap compares the crowd&rsquo;s place with the team&rsquo;s Stack Rank among these initiatives. Groups with fewer than 5 voters are never shown on their own. A person decides the Stack Rank; nothing here changes it.</p>
      {moscowRows && (
        <section aria-labelledby="moscow-set">
          <h2 id="moscow-set">Set the MoSCoW</h2>
          <p className="muted">The vote is advice. A person decides: nothing changes until you press the last button, a value that is set now is overwritten only for the initiatives you leave ticked, and Claude can never set it. You can undo it below until someone changes a value again.</p>
          <MoscowApply sessionId={id} rows={moscowRows.rows} skipped={moscowRows.skipped} apply={applyMoscow} />
          {moscowApplications.length > 0 && (
            <>
              <h3>Set before</h3>
              <ul>
                {moscowApplications.map((a) => (
                  <li key={a.id}>
                    {when(a.created_at)} by {a.created_by ? who.get(a.created_by) ?? "a member" : "the system"}: {a.changed} {a.changed === 1 ? "initiative" : "initiatives"} changed.{" "}
                    <ul>
                      {a.changes.map((c) => (
                        <li key={c.item}><strong>{moscowNames.get(c.item) ?? "An initiative"}</strong>: {c.from ?? "not set"} → {c.to}{c.reason ? `. Reason: ${c.reason}` : ""}</li>
                      ))}
                    </ul>
                    {a.undone_at ? <span className="muted">Undone {when(a.undone_at)}.</span> : (
                      <form action={undoMoscow} className="inline-form">
                        <input type="hidden" name="session" value={id} /><input type="hidden" name="application" value={a.id} />
                        <button type="submit" className="btn btn-link">Undo this change</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {suggestion && (
        <section aria-labelledby="suggested-order">
          <h2 id="suggested-order">Order for the Stack Rank</h2>
          <p className="muted">The vote is advice. A person decides: nothing changes until you apply it, and Claude can never apply it.</p>
          <SuggestedOrder sessionId={id} rows={suggestion.rows} skipped={suggestion.skipped} apply={applyVote} />
          {applications.length > 0 && (
            <>
              <h3>Applied before</h3>
              <ul>
                {applications.map((a) => (
                  <li key={a.id}>
                    {when(a.created_at)} by {a.created_by ? who.get(a.created_by) ?? "a member" : "the system"}: {a.moved} {a.moved === 1 ? "initiative" : "initiatives"} moved ({a.scope === "all" ? "all of the vote" : "a selection"}).{" "}
                    {reasons.some((r) => r.application_id === a.id) && (
                      <ul>
                        {reasons.filter((r) => r.application_id === a.id).map((r) => (
                          <li key={r.item_id}><strong>{itemName.get(r.item_id) ?? "An initiative"}</strong>: the vote suggested #{r.crowd_rank}, decided #{r.to_rank}. Reason: {r.reason}</li>
                        ))}
                      </ul>
                    )}
                    {a.undone_at ? <span className="muted">Undone {when(a.undone_at)}.</span> : (
                      <form action={undoVote} className="inline-form">
                        <input type="hidden" name="session" value={id} /><input type="hidden" name="application" value={a.id} />
                        <button type="submit" className="btn btn-link">Undo this change</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {(isAdmin || (active.role === "creator" && final)) && (
        <div className="row-form">
          {isAdmin && <Link className="btn" href={`/alignment/${id}/results/export`} prefetch={false}>Export results (CSV)</Link>}
          <Link className="btn" href={`/alignment/${id}/names`}>Show who voted what…</Link>
        </div>
      )}
    </div>
  );
}
