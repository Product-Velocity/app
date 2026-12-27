import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addressChangeNotice, planAuthEmail, verifyHookSignature } from "../auth-hook";
import { MACRO_CATALOG, macrosIn, renderMacros, validateMacros, validatePlainText } from "./macros";
import { EMAIL_TEMPLATES, previewTemplate, renderTemplate, templateForAction } from "./registry";

describe("macros", () => {
  it("refuses unknown macros and macros the template does not allow", () => {
    expect(validateMacros("Hi {{name}}", ["name"])).toEqual([]);
    expect(validateMacros("Hi {{nmae}}", ["name"])).toEqual(["Unknown macro {{nmae}}."]);
    expect(validateMacros("Code {{code}}", ["name"])).toEqual(["{{code}} is not available in this email."]);
    expect(validateMacros("Oops {{name", ["name"]).length).toBe(1);
  });
  it("uses the fallback for a missing value, so no raw placeholder is ever sent", () => {
    for (const v of [undefined, null, "", "   "]) expect(renderMacros("Hi {{name}}", { name: v }, "text")).toBe("Hi there");
    expect(renderMacros("Hi {{unknown}} {{ name }} {{", {}, "text")).toBe("Hi  there ");
  });
  it("escapes values for HTML and leaves plain text alone", () => {
    expect(renderMacros("{{workspace}}", { workspace: `<b>"A&B"</b>` }, "html")).toBe("&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;");
    expect(renderMacros("{{workspace}}", { workspace: "A&B" }, "text")).toBe("A&B");
  });
  it("a template cannot contain HTML, a script or a typed link", () => {
    expect(validatePlainText("Plain words.")).toEqual([]);
    for (const bad of ["<script>x</script>", "<b>hi</b>", "see https://evil.example", "www.evil.example", "javascript:alert(1)", "<img src=x>"]) expect(validatePlainText(bad).length, bad).toBeGreaterThan(0);
  });
  it("finds every macro used", () => expect(macrosIn("{{a}} {{ b }} {{a}}")).toEqual(["a", "b"]));
});

describe("registry", () => {
  it("every email opens with a greeting by first name, with a fallback so it never reads \"Hi ,\"", () => {
    for (const t of EMAIL_TEMPLATES) {
      expect(t.body.startsWith("Hi {{firstname}},\n\n"), t.key).toBe(true);
      expect(t.macros, t.key).toContain("firstname");
      const r = renderTemplate(t, { values: {}, siteUrl: "https://x.test", buttonUrl: t.button ? "https://x.test/a" : null });
      expect(r.text, t.key).toContain("Hi there,");
      const named = renderTemplate(t, { values: { firstname: "Ana" }, siteUrl: "https://x.test", buttonUrl: t.button ? "https://x.test/a" : null });
      expect(named.text, t.key).toContain("Hi Ana,");
    }
  });
  it("every entry has a trigger, recipient, code path, unique key and only catalog macros", () => {
    expect(new Set(EMAIL_TEMPLATES.map((t) => t.key)).size).toBe(EMAIL_TEMPLATES.length);
    for (const t of EMAIL_TEMPLATES) {
      expect(t.trigger.length, t.key).toBeGreaterThan(5);
      expect(t.recipient.length, t.key).toBeGreaterThan(5);
      expect(t.path.length, t.key).toBeGreaterThan(5);
      for (const m of t.macros) expect(Object.keys(MACRO_CATALOG), t.key).toContain(m);
      for (const f of [t.subject, t.preheader, t.heading, t.body, t.note, t.button ?? ""]) {
        expect(validateMacros(f, t.macros), `${t.key}: ${f}`).toEqual([]);
        expect(validatePlainText(f), `${t.key}: ${f}`).toEqual([]);
      }
    }
  });
  it("each Supabase auth action maps to exactly one template", () => {
    for (const a of ["signup", "magiclink", "recovery", "reauthentication", "invite", "email_change"]) expect(EMAIL_TEMPLATES.filter((t) => t.authAction === a)).toHaveLength(1);
    expect(templateForAction("unknown")).toBeUndefined();
  });
  it("previews render with sample data, no raw macros, no scripts, one logo, tagline", () => {
    for (const t of EMAIL_TEMPLATES) {
      const r = previewTemplate(t);
      for (const s of [r.subject, r.html, r.text]) expect(s, t.key).not.toMatch(/\{\{|\}\}/);
      expect(r.html).not.toMatch(/<script/i);
      if (t.personal) { // a note from a person: no logo, no image, no frame, no button
        expect(r.html, t.key).not.toMatch(/<img|<table/i);
        expect(t.button, t.key).toBeNull();
        expect(t.fromName, t.key).toBeTruthy();
        continue;
      }
      expect([...r.html.matchAll(/src="([^"]+)"/g)].map((m) => m[1])).toEqual(["https://app.example/email/logo.png"]);
      expect(r.text).toContain("One roadmap for humans and AI.");
    }
  });
  it("previews use the right sample for how long a link or code works", () => {
    expect(previewTemplate(templateForAction("signup")!).text).toContain("60 minutes");
    expect(previewTemplate(EMAIL_TEMPLATES.find((t) => t.key === "app.invitation")!).text).toContain("7 days");
    expect(previewTemplate(EMAIL_TEMPLATES.find((t) => t.key === "app.link-code")!).text).toContain("15 minutes");
  });
  it("a published override changes the words only; a broken override value still sends no raw text", () => {
    const t = templateForAction("recovery")!;
    const r = renderTemplate(t, { values: { expires: "30 minutes" }, siteUrl: "https://x.test", buttonUrl: "https://x.test/auth/callback?a=1", override: { heading: "New <heading> {{product}}" } });
    expect(r.html).toContain("New &lt;heading&gt; Product Velocity");
    expect(r.html).toContain('href="https://x.test/auth/callback?a=1"');
    expect(r.text).toContain("30 minutes");
  });
});

describe("no send site without a registry entry", () => {
  const root = join(__dirname, "../../..");
  const files: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) files.push(p); } };
  walk(root);
  const src = files.map((f) => ({ f: f.slice(root.length + 1), s: readFileSync(f, "utf8") }));
  const keys = EMAIL_TEMPLATES.map((t) => t.key as string);

  it("only the logged wrapper talks to the email service", () => {
    expect(src.filter((x) => /\bsendEmail\(/.test(x.s) && x.f !== "lib/email/resend.ts").map((x) => x.f)).toEqual(["lib/email/send.ts"]);
  });
  it("every file that sends an email also loads the published wording, so an edit applies everywhere", () => {
    const senders = src.filter((x) => /sendLogged\(/.test(x.s) && !["lib/email/send.ts", "lib/alignment-send.ts", "app/platform/emails/[key]/actions.ts"].includes(x.f));
    expect(senders.length).toBeGreaterThan(4);
    for (const x of senders) expect(x.s, x.f).toContain("loadEmailOverride");
    expect(src.find((x) => x.f === "lib/alignment-send.ts")!.s).toContain("deps.override");
  });
  it("every sendLogged call names a key that is in the registry", () => {
    const used = src.filter((x) => x.f !== "lib/email/send.ts").flatMap((x) => [...x.s.matchAll(/sendLogged\(\s*"([^"]+)"/g)].map((m) => m[1]!));
    expect(used.length).toBeGreaterThan(4);
    for (const k of used) expect(keys, k).toContain(k);
  });
  it("every builder names a registry key, and every registry entry is sent by something", () => {
    const built = src.filter((x) => !x.f.startsWith("lib/email/registry/")).flatMap((x) => [...x.s.matchAll(/(?:buildEmail|templateByKey)\(\s*"([^"]+)"/g)].map((m) => m[1]!));
    for (const k of built) expect(keys, k).toContain(k);
    const alignment = ["alignment.invitation", "alignment.reminder"]; // chosen by the mailing kind in alignment-mail.ts and alignment-send.ts
    for (const t of EMAIL_TEMPLATES) {
      const sent = t.authAction !== undefined || built.includes(t.key) || (alignment.includes(t.key) && src.some((x) => x.f === "lib/alignment-send.ts" && x.s.includes(`"${t.key}"`)));
      expect(sent, `${t.key} has no sender`).toBe(true);
    }
  });
});

describe("Send Email hook", () => {
  const secret = "v1,whsec_" + Buffer.from("test-secret-bytes").toString("base64");
  const sign = (id: string, ts: number, body: string) => `v1,${createHmac("sha256", Buffer.from("test-secret-bytes")).update(`${id}.${ts}.${body}`).digest("base64")}`;
  const body = '{"a":1}';
  const now = Date.now();
  const ts = Math.floor(now / 1000);
  it("accepts a good signature and rejects bad, stale or missing ones", () => {
    expect(verifyHookSignature(body, { id: "m1", timestamp: String(ts), signature: sign("m1", ts, body) }, secret, now)).toBe(true);
    expect(verifyHookSignature(body + " ", { id: "m1", timestamp: String(ts), signature: sign("m1", ts, body) }, secret, now)).toBe(false);
    expect(verifyHookSignature(body, { id: "m1", timestamp: String(ts - 600), signature: sign("m1", ts - 600, body) }, secret, now)).toBe(false);
    expect(verifyHookSignature(body, { id: null, timestamp: null, signature: null }, secret, now)).toBe(false);
    expect(verifyHookSignature(body, { id: "m1", timestamp: String(ts), signature: sign("m1", ts, body) }, "", now)).toBe(false);
  });
  const payload = (action: string, extra = {}) => ({ user: { email: "a@b.test" }, email_data: { token: "123456", token_hash: "hash-1", redirect_to: "https://app.test/auth/callback?next=%2Finvite%2Fx", site_url: "https://proj.supabase.co", email_action_type: action, ...extra } });
  it("builds one email per auth action with a link to our own callback", () => {
    for (const [action, type] of [["signup", "signup"], ["magiclink", "email"], ["recovery", "recovery"], ["invite", "invite"], ["email_change", "email_change"]] as const) {
      const p = planAuthEmail(payload(action), "https://app.test/");
      expect(p.ok).toBe(true);
      if (!p.ok) continue;
      expect(p.mails).toHaveLength(1);
      expect(p.mails[0]!.to).toBe("a@b.test");
      const href = /href="([^"]+)"/.exec(p.mails[0]!.mail.html)![1]!.replace(/&amp;/g, "&");
      const u = new URL(href);
      expect(u.origin + u.pathname).toBe("https://app.test/auth/callback");
      expect(u.searchParams.get("token_hash")).toBe("hash-1");
      expect(u.searchParams.get("type")).toBe(type);
      expect(u.searchParams.get("next")).toBe("/invite/x");
    }
  });
  it("sign-up and sign-in emails carry the code next to the link; a link without a token still goes out", () => {
    for (const action of ["signup", "magiclink"]) {
      const p = planAuthEmail(payload(action), "https://app.test");
      expect(p.ok && p.mails[0]!.mail.text, action).toContain("123456");
      expect(p.ok && p.mails[0]!.mail.html, action).toContain("token_hash=hash-1");
      expect(planAuthEmail(payload(action, { token: undefined }), "https://app.test").ok).toBe(true);
    }
    const reset = planAuthEmail(payload("recovery"), "https://app.test");
    expect(reset.ok && reset.mails[0]!.mail.text).not.toContain("123456");
  });
  it("a sign-in link asked for on /join says it confirms the work address, and only from our own site (issue #810)", () => {
    const to = (redirect_to: string) => planAuthEmail(payload("magiclink", { redirect_to }), "https://app.test");
    const own = to("https://app.test/auth/callback?next=%2Fjoin");
    expect(own.ok && own.mails[0]!.key).toBe("auth.confirm-work-email");
    expect(own.ok && own.mails[0]!.mail.text).toContain("123456");
    const off = to("https://evil.test/auth/callback?next=%2Fjoin");
    expect(off.ok && off.mails[0]!.key).toBe("auth.sign-in-link");
  });
  it("the plan names the registry key of each email", () => {
    const p = planAuthEmail(payload("recovery"), "https://app.test");
    expect(p.ok && p.mails[0]!.key).toBe("auth.reset-password");
  });
  it("reauthentication sends the code and no link; an off-site redirect is ignored", () => {
    const p = planAuthEmail(payload("reauthentication"), "https://app.test");
    expect(p.ok && p.mails[0]!.mail.text).toContain("123456");
    expect(p.ok && p.mails[0]!.mail.html).not.toContain("<a ");
    const q = planAuthEmail(payload("magiclink", { redirect_to: "https://evil.test/x?next=%2Fowned" }), "https://app.test");
    expect(q.ok && q.mails[0]!.mail.html).not.toContain("evil.test");
    expect(q.ok && q.mails[0]!.mail.html).not.toContain("owned");
  });
  it("an email change goes to the new address with its own link, and to the current one when Supabase sends a second hash", () => {
    const one = planAuthEmail({ user: { email: "old@b.test", new_email: "new@b.test" }, email_data: { token_hash: "h1", email_action_type: "email_change" } }, "https://app.test");
    expect(one.ok && one.mails.map((m) => m.to)).toEqual(["new@b.test"]);
    // the current address is told, once
    const change = { user: { email: "old@b.test", new_email: "new@b.test", user_metadata: { full_name: "Ada Vos" } }, email_data: { email_action_type: "email_change" } };
    expect(addressChangeNotice(change, one.ok ? one.mails : [])).toEqual({ email: "old@b.test", name: "Ada Vos" });
    expect(addressChangeNotice(change, [{ to: "new@b.test" }, { to: "old@b.test" }])).toBeNull();
    expect(addressChangeNotice(payload("recovery"), [])).toBeNull();
    const two = planAuthEmail({ user: { email: "old@b.test", new_email: "new@b.test" }, email_data: { token_hash: "h1", token_hash_new: "h2", email_action_type: "email_change" } }, "https://app.test");
    expect(two.ok && two.mails.map((m) => m.to)).toEqual(["new@b.test", "old@b.test"]);
    expect(two.ok && two.mails[0]!.mail.html).toContain("token_hash=h2");
    expect(two.ok && two.mails[1]!.mail.html).toContain("token_hash=h1");
  });
  it("refuses an unhandled action or a broken payload without sending", () => {
    expect(planAuthEmail(payload("something_else"), "https://app.test")).toEqual({ ok: false, reason: "unsupported-action" });
    expect(planAuthEmail(payload("magiclink", { token_hash: "" }), "https://app.test")).toEqual({ ok: false, reason: "bad-payload" });
    expect(planAuthEmail({}, "https://app.test")).toEqual({ ok: false, reason: "bad-payload" });
  });
});

describe("app emails keep their current wording", () => {
  it("every existing app email still says what it said, now inside the branded frame", async () => {
    const { buildAccessRequestEmail, buildAccessApprovedEmail, buildLinkCodeEmail } = await import("../access");
    const { buildNewLinkEmail } = await import("../../alignment-mail");
    const req = buildAccessRequestEmail({ workspace: "Meridian", requester: "jo@example.test", link: "https://app.test/settings/members" });
    expect(req.subject).toBe("jo@example.test asked to join Meridian on Product Velocity");
    expect(req.text).toContain("They have no access until you approve them.");
    expect(req.text).toContain("If you do not know this person, leave the request or set it to Revoked.");
    expect(req.text).toContain("https://app.test/settings/members");
    const ok = buildAccessApprovedEmail({ workspace: "Meridian", link: "https://app.test/" });
    expect(ok.subject).toBe("You now have access to Meridian on Product Velocity");
    expect(ok.text).toContain("An admin approved your request.");
    const code = buildLinkCodeEmail({ code: "123456" });
    expect(code.subject).toBe("Your Product Velocity code: 123456");
    expect(code.text).toContain("It works for 15 minutes.");
    expect(code.html).not.toContain("<a ");
    const nl = buildNewLinkEmail({ name: null, session: "Q1", closesAt: null, link: "https://app.test/a/N" });
    expect(nl.subject).toBe("Your new link: Q1");
    expect(nl.text).toContain("Hi there,");
    expect(nl.text).toContain("The earlier link no longer works.");
    for (const m of [req, ok, code, nl]) expect(m.text + m.html).not.toMatch(/\{\{|\}\}/);
  });
});

describe("fallback to the code default (issue #370)", () => {
  it("returns the published wording only when it is valid; every failure gives null, never an error", async () => {
    const { resolveOverride } = await import("../override-core");
    const row = { subject: "Hi {{product}}", preheader: "", heading: "Hello", body: "Body {{expires}}", button: "Go", note: "Note" };
    const quiet = () => {};
    expect(await resolveOverride("auth.sign-in-link", async () => row, quiet)).toMatchObject({ heading: "Hello" });
    expect(await resolveOverride("auth.sign-in-link", async () => null, quiet)).toBeNull();
    expect(await resolveOverride("auth.sign-in-link", async () => { throw new Error("store off"); }, quiet)).toBeNull();
    expect(await resolveOverride("auth.sign-in-link", async () => ({ ...row, body: "<script>x</script>" }), quiet)).toBeNull();
    expect(await resolveOverride("auth.sign-in-link", async () => ({ ...row, body: "Hi {{nobody}}" }), quiet)).toBeNull();
  });
  it("with the store off, every auth email still renders from the code defaults", () => {
    for (const a of ["signup", "magiclink", "recovery", "reauthentication", "invite", "email_change"]) {
      const p = planAuthEmail({ user: { email: "a@b.test" }, email_data: { token: "123456", token_hash: "h", email_action_type: a } }, "https://app.test", null);
      expect(p.ok, a).toBe(true);
      if (p.ok) expect(p.mails[0]!.mail.subject.length).toBeGreaterThan(5);
    }
  });
});
