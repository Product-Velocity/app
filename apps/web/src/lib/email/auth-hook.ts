import { createHmac, timingSafeEqual } from "node:crypto";
import { firstNameOfUser } from "@/lib/founder-rules";
import { renderTemplate, templateByKey, templateForAction, type EmailKey, type EmailTemplate, type Rendered, type TemplateText } from "./registry/registry";

/**
 * Supabase Send Email hook (issue #370). Supabase signs hook calls with the Standard Webhooks scheme: headers webhook-id,
 * webhook-timestamp, webhook-signature ("v1,<base64 HMAC-SHA256 of id.timestamp.body>"), secret "v1,whsec_<base64>".
 * [SPIKE] unverified against current Supabase docs and a real project (docs/08, S10); the route stays off until the secret is set.
 */
export function verifyHookSignature(rawBody: string, h: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, now = Date.now()): boolean {
  if (!h.id || !h.timestamp || !h.signature || !secret) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false;
  const key = Buffer.from(secret.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${rawBody}`).digest();
  for (const part of h.signature.split(" ")) {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) continue;
    const given = Buffer.from(sig, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export type HookPayload = {
  user?: { email?: unknown; new_email?: unknown; user_metadata?: Record<string, unknown> };
  email_data?: { token?: unknown; token_hash?: unknown; redirect_to?: unknown; site_url?: unknown; email_action_type?: unknown; token_hash_new?: unknown; token_new?: unknown };
};

/** The `next` path of our own callback in the redirect Supabase hands over; an off-site or malformed redirect gives null. */
function nextOf(payload: HookPayload, base: string): string | null {
  try {
    const to = payload.email_data?.redirect_to;
    const r = typeof to === "string" ? new URL(to) : null;
    return r && r.origin === new URL(base).origin ? r.searchParams.get("next") : null;
  } catch {
    return null;
  }
}

/** Which email a hook call asks for. A sign-in link asked for on /join confirms a work address (issue #810), so it says that instead of "sign in". */
export function templateForPayload(payload: HookPayload, appUrl: string): EmailTemplate | undefined {
  const action = payload?.email_data?.email_action_type;
  if (typeof action !== "string") return undefined;
  if (action === "magiclink" && nextOf(payload, appUrl) === "/join") return templateByKey("auth.confirm-work-email");
  return templateForAction(action);
}

export type HookPlan = { ok: true; mails: { key: EmailKey; to: string; mail: Rendered }[] } | { ok: false; reason: "bad-payload" | "unsupported-action" };

/**
 * Whom to tell that a change of sign-in address was asked for (issue #831): the current address, unless Supabase already asks it to confirm.
 * Sent from the hook, so it also goes out when somebody calls the sign-in service without the app.
 */
export function addressChangeNotice(payload: HookPayload, mails: { to: string }[]): { email: string; name: string | null } | null {
  const email = payload.user?.email, name = payload.user?.user_metadata?.full_name;
  if (payload.email_data?.email_action_type !== "email_change" || typeof email !== "string" || mails.some((m) => m.to === email)) return null;
  return { email, name: typeof name === "string" ? name : null };
}

/**
 * Pure: payload in, emails out (one, or two for an email change that must be confirmed at both addresses). The link goes to our own
 * /auth/callback with the one-time token hash; an off-site redirect is ignored.
 * [SPIKE] which hash goes to which address on an email change (token_hash to the current address, token_hash_new to the new one) is
 * from memory of GoTrue and unverified (docs/08, S10).
 */
export function planAuthEmail(payload: HookPayload, appUrl: string, override?: Partial<TemplateText> | null): HookPlan {
  const to = payload.user?.email;
  const d = payload.email_data;
  const action = d?.email_action_type;
  if (typeof to !== "string" || !to.includes("@") || !d || typeof action !== "string") return { ok: false, reason: "bad-payload" };
  const t = templateForPayload(payload, appUrl);
  if (!t) return { ok: false, reason: "unsupported-action" };
  const base = appUrl.replace(/\/+$/, "");
  const next = nextOf(payload, base);
  const link = (hash: unknown): string | null => {
    if (typeof hash !== "string" || !hash || !t.linkType) return null;
    const u = new URL(`${base}/auth/callback`);
    if (next) u.searchParams.set("next", next);
    u.searchParams.set("token_hash", hash);
    u.searchParams.set("type", t.linkType);
    return u.toString();
  };
  const firstName = firstNameOfUser(payload.user?.user_metadata); // a new person has no name yet: the greeting says "Hi there,"
  const make = (address: string, buttonUrl: string | null, code: string | null): { key: EmailKey; to: string; mail: Rendered } => ({
    key: t.key,
    to: address,
    mail: renderTemplate(t, { values: { firstname: firstName, link: buttonUrl, code, expires: "60 minutes" }, siteUrl: base, buttonUrl, override }),
  });
  if (t.linkType) {
    const first = link(d.token_hash);
    if (!first) return { ok: false, reason: "bad-payload" };
    const mails = [];
    const newTo = payload.user?.new_email;
    if (action === "email_change" && typeof newTo === "string" && newTo.includes("@")) {
      // two addresses: the new one gets its own hash when Supabase sends one, otherwise the single hash goes to the new address only
      const second = link(d.token_hash_new);
      mails.push(make(newTo, second ?? first, null));
      if (second) mails.push(make(to, first, null));
    } else mails.push(make(to, first, t.macros.includes("code") && typeof d.token === "string" && d.token ? d.token : null)); // the same one-time token as the link, to type in
    return { ok: true, mails };
  }
  const code = typeof d.token === "string" ? d.token : null;
  if (t.macros.includes("code") && !code) return { ok: false, reason: "bad-payload" };
  return { ok: true, mails: [make(to, null, code)] };
}
