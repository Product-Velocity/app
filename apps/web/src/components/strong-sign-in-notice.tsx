import Link from "next/link";
import { withUxPrefix, type UxVersion } from "@/lib/account-path";

/** "From 9 January you need a passkey or an authenticator app": shown to somebody who will need one and has none. */
export function StrongSignInNotice({ dueAt, ux }: { dueAt: string; ux: UxVersion }) {
  const day = new Date(dueAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  return (
    <div className="notice-box" role="status">
      <strong>From {day} your account needs a passkey or an authenticator app to sign in.</strong> It takes about a minute.{" "}
      <Link href={withUxPrefix("/account?tab=security", ux)}>Set it up now</Link>
    </div>
  );
}
