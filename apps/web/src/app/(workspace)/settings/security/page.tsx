import { requireUser } from "@/lib/session";
import { Passkeys } from "./passkeys";
import { TwoFactor } from "./two-factor";

export const metadata = { title: "Security · Product Velocity" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const { supabase } = await requireUser("/settings/security");
  const [{ data }, { data: left, error }] = await Promise.all([supabase.auth.mfa.listFactors(), supabase.rpc("recovery_codes_left")]);
  const factors = (data?.totp ?? []).map((f) => ({ id: f.id, name: f.friendly_name ?? "Authenticator app" }));

  return (
    <div className="page-narrow">
      <h1>Security</h1>
      {status === "recovered" && factors.length === 0 && (
        <p className="notice" role="status">
          <strong>You are back in. Two-factor sign-in is off.</strong> Set up your new authenticator app below; you get a new set of recovery codes with it. If you lost a
          phone that had a passkey, remove that passkey too.
        </p>
      )}
      <h2>Passkeys</h2>
      <div className="card stack"><Passkeys /></div>
      <h2>Two-factor sign-in</h2>
      <div className="card stack"><TwoFactor factors={factors} codesLeft={error ? null : Number(left ?? 0)} /></div>
    </div>
  );
}
