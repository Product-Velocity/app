import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/session";
import { FEATURES } from "@/lib/entitlements";
import { CELL_LABEL, CELL_STATES, EXCEPTION_LABEL, FEATURE_LABEL, cellFromRow, exceptionField, type CellState, type EntRow } from "@/lib/plan-matrix";
import { saveAccountExceptions } from "../../actions";

export const metadata = { title: "Feature exceptions · Platform · Product Velocity" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Ex = { feature: string; enabled: boolean; limit_value: number | null; mode: string; expires_at: string | null; note: string | null };

const NOTICE: Record<string, string> = {
  "exceptions-saved": "Saved. Every change is in the configuration log.",
  "nothing-changed": "Nothing was changed.",
  "bad-date": "The end date must be a date in the future.",
  failed: "That did not work. Please try again.",
};

/** One workspace's exceptions to its plan (issue #790): a feature switched on or off for this workspace only, with an optional end date (a buyer demo, a trial extension) and a note. */
export default async function AccountExceptionsPage({ params, searchParams }: { params: Promise<{ tenant: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [{ tenant }, { notice }] = await Promise.all([params, searchParams]);
  if (!UUID.test(tenant)) notFound();
  const { supabase } = await requirePlatformAdmin(`/platform/plans/accounts/${tenant}`);
  const [{ data: accounts }, { data: plans }, { data: exData }] = await Promise.all([
    supabase.rpc("platform_accounts", { p_search: null, p_limit: 2000 }),
    supabase.rpc("platform_plans"),
    supabase.rpc("platform_account_entitlements", { p_tenant: tenant }),
  ]);
  const account = ((accounts ?? []) as { tenant_id: string; name: string; plan: string }[]).find((a) => a.tenant_id === tenant);
  if (!account) notFound();
  const plan = ((plans ?? []) as { id: string; name: string }[]).find((p) => p.name.toLowerCase() === account.plan.toLowerCase());
  let planRows: Record<string, EntRow> = {};
  if (plan) {
    const { data } = await supabase.rpc("platform_plan_entitlements", { p_plan: plan.id });
    planRows = Object.fromEntries(((data ?? []) as EntRow[]).map((r) => [r.feature, r]));
  }
  const ex = new Map(((exData ?? []) as Ex[]).map((r) => [r.feature, r]));
  return (
    <div className="page-wide">
      <p><Link href="/platform">All accounts</Link> · <Link href="/platform/plans">Plans</Link></p>
      <h1>Feature exceptions: {account.name}</h1>
      <p className="muted">
        This workspace is on the <strong>{account.plan}</strong> plan. An exception beats the plan for this workspace only. Give it an end date and it falls back to the plan by itself
        (for example a buyer demo). Every change is written to the configuration log.
      </p>
      {notice && NOTICE[notice] && <p role="status" className={notice === "failed" || notice === "bad-date" ? "notice notice-error" : "notice"}>{NOTICE[notice]}</p>}
      <form action={saveAccountExceptions} className="stack">
        <input type="hidden" name="tenant" value={tenant} />
        <div className="table-wrap">
          <table className="data-table" data-testid="exceptions">
            <caption className="visually-hidden">Exceptions to the plan</caption>
            <thead><tr><th scope="col">Feature</th><th scope="col">The plan says</th><th scope="col">For this workspace</th><th scope="col">Ends (optional)</th><th scope="col">Note</th></tr></thead>
            <tbody>
              {FEATURES.map((f) => {
                const e = ex.get(f);
                const choice: "plan" | CellState = e ? cellFromRow(e) : "plan";
                return (
                  <tr key={f}>
                    <th scope="row">{FEATURE_LABEL[f]}<br /><span className="muted"><code>{f}</code></span></th>
                    <td>{CELL_LABEL[cellFromRow(planRows[f])]}</td>
                    <td>
                      <select name={exceptionField("choice", f)} defaultValue={choice} aria-label={`${FEATURE_LABEL[f]} for ${account.name}`}>
                        <option value="plan">{EXCEPTION_LABEL.plan}</option>
                        {CELL_STATES.map((s) => <option key={s} value={s}>{CELL_LABEL[s]}</option>)}
                      </select>
                    </td>
                    <td><input type="date" name={exceptionField("ends", f)} defaultValue={e?.expires_at ? e.expires_at.slice(0, 10) : ""} aria-label={`End date for ${FEATURE_LABEL[f]}`} /></td>
                    <td><input name={exceptionField("note", f)} defaultValue={e?.note ?? ""} maxLength={300} aria-label={`Note for ${FEATURE_LABEL[f]}`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div><button className="btn btn-primary" type="submit">Save exceptions</button></div>
      </form>
    </div>
  );
}
