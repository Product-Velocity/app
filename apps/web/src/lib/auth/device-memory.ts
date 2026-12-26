/**
 * What this browser remembers to make the next sign-in quicker (issue #810, slice 4). Conveniences only, never a security check, and no name or
 * address: just the kind of method and when the person last said "not now". Storage may be blocked, so every call is safe to fail.
 */
export const METHODS = ["passkey", "google", "github", "password", "link"] as const;
export type SignInMethod = (typeof METHODS)[number];

const TRY = "pv:sign-in-try";
const LAST = "pv:sign-in-last";
const ASK = "pv:passkey-ask";
const DAY = 86_400_000;

const read = (k: string): string | null => { try { return window.localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* blocked */ } };
const asMethod = (v: string | null): SignInMethod | null => ((METHODS as readonly string[]).includes(v ?? "") ? (v as SignInMethod) : null);

/** The person started signing in this way. It counts only once they are in (`confirmMethod`), so a wrong password or a cancelled prompt is never "last used". */
export const tryMethod = (m: SignInMethod) => write(TRY, m);
/** Called inside the app. */
export function confirmMethod() {
  const m = asMethod(read(TRY));
  if (m) { write(LAST, m); write(TRY, null); }
}
export const lastMethod = (): SignInMethod | null => asMethod(read(LAST));

/** Asked twice at most, 30 days apart: the person can always add a passkey under Security. */
export function mayAskForPasskey(now = Date.now()): boolean {
  const [times, at] = (read(ASK) ?? "0:0").split(":").map(Number);
  return !times || (times < 2 && now - (at || 0) > 30 * DAY);
}
export function passkeyAskDeclined(now = Date.now()) {
  const times = Number((read(ASK) ?? "0:0").split(":")[0]) || 0;
  write(ASK, `${times + 1}:${now}`);
}
