import { requirePlatformAdmin } from "@/lib/session";
import { FEATURES } from "@/lib/entitlements";
import { CELL_LABEL, CELL_STATES, FEATURE_LABEL, cellField, cellFromRow, type EntRow } from "@/lib/plan-matrix";
import { createPlan, renamePlan, retirePlan, savePlanMatrix } from "./actions";

export const metadata = { title: "Plans · Platform · Product Velocity" };

type PlanRow = { id: string; key: string; name: string; sort: number; retired: boolean; workspaces: number };

const NOTICE: Record<string, string> = {
  "matrix-saved": "Saved. Every change is in the configuration log.",
  "nothing-changed": "Nothing was changed.",
  "plan-created": "Plan created. Every feature starts On.",
  "plan-renamed": "Plan renamed. The label on its workspaces follows.",
  "plan-retired": "Plan retired. It can no longer be chosen; workspaces already on it stay.",
  "plan-restored": "Plan restored.",
  "plan-exists": "A plan with that name already exists.",
  "bad-plan-name": "Give the plan a name of 1 to 40 characters that starts with a letter.",
  "trial-fixed": "Trial is where new workspaces start, so it cannot be retired.",
  failed: "That did not work. Nothing further was saved. Please try again.",
};

/**
 * Plans (issue #790): which feature each plan includes. On: included. Off, tracked only: switched off but nothing is blocked, the pilot setting to see what would be hit.
 * Off, blocked: the feature is refused for workspaces on that plan. A workspace's own exception (the account's page) wins over its plan. Platform admins only.
 */
export default async function PlatformPlansPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { notice } = await searchParams;
  const { supabase } = await requirePlatformAdmin("/platform/plans");
  const { data } = await supabase.rpc("platform_plans");
  const plans = (data ?? []) as PlanRow[];
  const current: Record<string, Record<string, EntRow | undefined>> = {};
  for (const p of plans) {
    const { data: rows } = await supabase.rpc("platform_plan_entitlements", { p_plan: p.id });
    current[p.id] = Object.fromEntries(((rows ?? []) as EntRow[]).map((r) => [r.feature, r]));
  }
  const active = plans.filter((p) => !p.retired);
  const retired = plans.filter((p) => p.retired);
  const columns = [...active, ...retired];
  return (
    <div className="page-wide">
      <h1>Plans</h1>
      <p className="muted">
        What each plan includes. <strong>On</strong>: included. <strong>Off, tracked only</strong>: switched off in the plan, but nothing is blocked; use it while piloting to see what would be hit.
        <strong> Off, blocked</strong>: the feature is refused for every workspace on that plan. A workspace&rsquo;s own exception (Manage an account, then Feature exceptions) wins over its plan.
        Every change is written to the configuration log.
      </p>
      {notice && NOTICE[notice] && <p role="status" className={notice === "failed" || notice === "bad-plan-name" || notice === "plan-exists" || notice === "trial-fixed" ? "notice notice-error" : "notice"}>{NOTICE[notice]}</p>}

      <form action={savePlanMatrix} className="stack">
        <div className="table-wrap">
          <table className="data-table" data-testid="plan-matrix">
            <caption className="visually-hidden">Which features each plan includes</caption>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                {columns.map((p) => <th key={p.id} scope="col">{p.name}{p.retired ? <span className="muted"> (retired)</span> : null}<br /><span className="muted">{p.workspaces} workspace{p.workspaces === 1 ? "" : "s"}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {FEATURES.map((f) => (
                <tr key={f}>
                  <th scope="row">{FEATURE_LABEL[f]}<br /><span className="muted"><code>{f}</code></span></th>
                  {columns.map((p) => (
                    <td key={p.id}>
                      <select name={cellField(p.id, f)} defaultValue={cellFromRow(current[p.id]?.[f])} aria-label={`${FEATURE_LABEL[f]} on ${p.name}`}>
                        {CELL_STATES.map((s) => <option key={s} value={s}>{CELL_LABEL[s]}</option>)}
                      </select>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div><button className="btn btn-primary" type="submit">Save plans</button></div>
      </form>

      <h2>The plans themselves</h2>
      <div className="table-wrap">
        <table className="data-table" data-testid="plan-list">
          <caption className="visually-hidden">The plans</caption>
          <thead><tr><th scope="col">Plan</th><th scope="col">Workspaces</th><th scope="col">Rename</th><th scope="col"></th></tr></thead>
          <tbody>
            {plans.map((p) => (
              <tr key={p.id}>
                <td>{p.name} <span className="muted"><code>{p.key}</code>{p.retired ? " · retired" : ""}</span></td>
                <td>{p.workspaces}</td>
                <td>
                  <form action={renamePlan} className="row-form">
                    <input type="hidden" name="plan" value={p.id} />
                    <label className="visually-hidden" htmlFor={`rn-${p.id}`}>New name for {p.name}</label>
                    <input id={`rn-${p.id}`} name="name" defaultValue={p.name} maxLength={40} required />
                    <button className="btn" type="submit">Rename</button>
                  </form>
                </td>
                <td>
                  {p.key === "trial" ? <span className="muted">New workspaces start here</span> : (
                    <form action={retirePlan}>
                      <input type="hidden" name="plan" value={p.id} />
                      <input type="hidden" name="retire" value={p.retired ? "0" : "1"} />
                      <button className="btn" type="submit">{p.retired ? "Restore" : "Retire"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form action={createPlan} className="row-form" aria-label="New plan">
        <div className="field">
          <label htmlFor="new-plan">New plan</label>
          <input id="new-plan" name="name" maxLength={40} placeholder="Design Partner" required />
        </div>
        <button className="btn" type="submit">Create plan</button>
      </form>
      <p className="muted">A plan is never deleted: workspaces and the log point to it. Retire one to stop it being chosen.</p>
    </div>
  );
}
