import Link from "next/link";
import { loadMemberships, requireUser } from "@/lib/session";
import { companyWorkspaces } from "@/lib/access-requests";
import { joinCompany } from "./actions";
import { ConfirmWorkEmail } from "./form";

export const metadata = { title: "Join your company · Product Velocity", robots: { index: false } };

/** Joining the workspace of your own company (issue #810): confirm the work address when it is not confirmed by our email yet, then join or ask. */
export default async function JoinPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const { supabase, user } = await requireUser("/join");
  const [offers, memberships] = await Promise.all([companyWorkspaces(supabase), loadMemberships(supabase, user.id)]);
  const ready = offers.filter((o) => !o.needsCode);
  const toConfirm = offers.filter((o) => o.needsCode);
  const list = ready.length > 0 ? ready : toConfirm;
  const atOnce = ready.some((o) => o.joinsAtOnce);
  return (
    <main className="auth-page">
      <div className="card auth-card stack">
        <h1>{list.length > 0 ? "Join your company" : status === "asked" ? "Request sent" : "Nothing to join"}</h1>
        {list.length > 0 && (
          <>
            <p>Your company already uses Product Velocity:</p>
            <ul className="plain-list">
              {list.map((o) => (
                <li key={o.tenantId}><strong>{o.tenantName}</strong> <span className="muted">· {o.joinsAtOnce ? "you join as a Viewer" : "an admin approves your request"}</span></li>
              ))}
            </ul>
          </>
        )}
        {ready.length > 0 && (
          <form action={joinCompany}>
            <button className="btn btn-primary" type="submit">{atOnce ? "Join" : "Ask to join"}{ready.length === 1 ? ` ${ready[0]!.tenantName}` : ""}</button>
          </form>
        )}
        {ready.length === 0 && toConfirm.length > 0 && <ConfirmWorkEmail email={user.email ?? ""} />}
        {list.length === 0 && (status === "asked"
          ? <p>We told the workspace&rsquo;s admins. You get an email as soon as you are approved.</p>
          : <p className="muted">No workspace for your company&rsquo;s email address is open to you. Ask a colleague to invite you.</p>)}
        <p><Link href={memberships.length > 0 ? "/portfolio" : "/onboarding?new=1"}>{memberships.length > 0 ? "Back to my roadmap" : "Create my own workspace instead"}</Link></p>
        {memberships.length === 0 && <form action="/auth/sign-out" method="post"><button className="btn" type="submit">Sign out</button></form>}
      </div>
    </main>
  );
}
