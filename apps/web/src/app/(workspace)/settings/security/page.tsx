import { requireUser } from "@/lib/session";
import { Passkeys } from "./passkeys";
import { TwoFactor } from "./two-factor";

export const metadata = { title: "Security · Product Velocity" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const { supabase } = await requireUser("/settings/security");
  const [{ data }, { data: left, error }, { data: trusted }] = await Promise.all([supabase.auth.mfa.listFactors(), supabase.rpc("recovery_codes_left"), supabase.rpc("my_trusted_methods")]);
  const hasPasskey = ((trusted ?? []) as { kind: string }[]).some((t) => t.kind === "passkey");
  const factors = (data?.totp ?? []).map((f) => ({ id: f.id, name: f.friendly_name ?? "Authenticator app" }));

  return (
    <div className="page-narrow">
      <h1>Security</h1>
      {status === "recovered" && factors.length === 0 && (
        <p className="notice" role="status">
          <strong>You are back in.</strong> Set up your new authenticator app below; you get a new set of recovery codes with it. If you lost a
          phone that had a passkey, remove that passkey too.
        </p>
      )}
      <h2>Passkeys</h2>
      <div className="card stack"><Passkeys /></div>
      <h2>Two-factor sign-in</h2>
      <div className="card stack"><TwoFactor hasPasskey={hasPasskey} factors={factors} codesLeft={error ? null : Number(left ?? 0)} /></div>
    </div>
  );
}
