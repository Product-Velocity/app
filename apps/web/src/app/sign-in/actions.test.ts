import { beforeEach, describe, expect, it, vi } from "vitest";

const signInWithOtp = vi.fn();
const verifyOtp = vi.fn();
const signUpFn = vi.fn();
const after = vi.fn();
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signInWithOtp, verifyOtp, signUp: signUpFn } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/site-url", () => ({ siteUrl: async () => "https://app.example" }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((to: string) => { throw new Error(`redirect:${to}`); }) }));
vi.mock("@/lib/auth/after-email-proof", async (orig) => ({ ...(await orig<typeof import("@/lib/auth/after-email-proof")>()), afterEmailProof: (_s: unknown, next: string) => after(next) }));
const later: (() => unknown)[] = [];
const tell = vi.fn();
vi.mock("next/server", () => ({ after: (f: () => unknown) => { later.push(f); } }));
vi.mock("@/lib/auth/existing-account", () => ({ tellExistingAccount: (...a: unknown[]) => tell(...a) }));
vi.mock("@/lib/session", () => ({ rememberTenant: vi.fn() }));

import { sendSignInLink, signInWithCode, signUp } from "./actions";

const form = (email: string, next = "/") => {
  const f = new FormData();
  f.set("email", email);
  f.set("next", next);
  return f;
};

describe("sendSignInLink (emailed one-time link)", () => {
  beforeEach(() => {
    signInWithOtp.mockReset();
    rpc.mockReset();
    rpc.mockResolvedValue({ data: null });
  });

  it("never creates an account", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    await sendSignInLink(null, form("Ada@Example.com"));
    const arg = signInWithOtp.mock.calls[0]![0];
    expect(arg.options.shouldCreateUser).toBe(false);
    expect(arg.email).toBe("ada@example.com");
  });

  it("answers the same for a known address, an unknown address, a send error and a rate limit", async () => {
    const answers = [];
    for (const result of [{ error: null }, { error: { status: 422, message: "Signups not allowed for otp" } }, { error: { status: 429 } }]) {
      signInWithOtp.mockResolvedValueOnce(result);
      const r = await sendSignInLink(null, form("someone@example.com"));
      answers.push({ sent: r?.sent, email: r?.email, error: r?.error });
    }
    signInWithOtp.mockRejectedValueOnce(new Error("network"));
    const r = await sendSignInLink(null, form("someone@example.com"));
    answers.push({ sent: r?.sent, email: r?.email, error: r?.error });
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(answers[0]).toEqual({ sent: true, email: "someone@example.com", error: undefined });
  });

  it("sends nothing for an address that is not an email", async () => {
    const r = await sendSignInLink(null, form("not-an-email"));
    expect(r?.sent).toBe(false);
    expect(r?.error).toBeTruthy();
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("signs a verified linked address in as the person's own address", async () => {
    rpc.mockResolvedValue({ data: "main@example.com" });
    signInWithOtp.mockResolvedValue({ error: null });
    await sendSignInLink(null, form("alias@example.com"));
    expect(signInWithOtp.mock.calls[0]![0].email).toBe("main@example.com");
  });

  it("only returns to a same-site path", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    await sendSignInLink(null, form("a@example.com", "https://evil.example/steal"));
    expect(signInWithOtp.mock.calls[0]![0].options.emailRedirectTo).toBe(
      "https://app.example/auth/callback?next=%2Fapp",
    );
  });
});

describe("signInWithCode (the code from the email)", () => {
  const codeForm = (email: string, code: string, next = "/join") => { const f = form(email, next); f.set("code", code); return f; };
  beforeEach(() => {
    verifyOtp.mockReset();
    after.mockReset();
    after.mockImplementation(async (next: string) => next);
    rpc.mockReset();
    rpc.mockResolvedValue({ data: null });
  });

  it("checks the code for that address and goes on; spaces and dashes are fine", async () => {
    verifyOtp.mockResolvedValue({ error: null });
    await expect(signInWithCode(null, codeForm("Ada@Example.com", "123 4-56"))).rejects.toThrow("redirect:/join");
    expect(verifyOtp).toHaveBeenCalledWith({ email: "ada@example.com", token: "123456", type: "email" });
  });

  it("never leaves our own site", async () => {
    verifyOtp.mockResolvedValue({ error: null });
    await expect(signInWithCode(null, codeForm("a@b.test", "123456", "https://evil.test/x"))).rejects.toThrow(/^redirect:\/(?!\/)/);
  });

  it("asks nothing of the server for something that is not a code", async () => {
    for (const bad of ["", "12345", "abcdef", "12345678901"]) expect((await signInWithCode(null, codeForm("a@b.test", bad)))?.error).toContain("Enter the code");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("gives one answer for a wrong, expired or unknown code, and signs nobody in", async () => {
    verifyOtp.mockResolvedValue({ error: { status: 403, message: "Token has expired or is invalid" } });
    expect((await signInWithCode(null, codeForm("a@b.test", "000000")))?.error).toContain("That code is not right");
    expect(after).not.toHaveBeenCalled();
  });
});

describe("signUp", () => {
  it("answers the same for a new and an existing address", async () => {
    const f = form("new@example.com");
    f.set("password", "Correct-horse-battery-9");
    signUpFn.mockResolvedValue({ error: null, data: { user: { identities: [] } } });
    const a = await signUp(null, f);
    signUpFn.mockResolvedValue({ error: null, data: { user: { identities: [{}] } } });
    expect(await signUp(null, f)).toEqual(a);
    expect(a).toEqual({ message: "sent" });
  });

  it("looks for an existing account only after the answer, for every address alike, and not when the sign-up failed", async () => {
    later.length = 0;
    const f = form("Ada@Example.com", "/join");
    f.set("password", "Correct-horse-battery-9");
    signUpFn.mockResolvedValue({ error: null, data: {} });
    await signUp(null, f);
    expect(tell).not.toHaveBeenCalled();
    expect(later).toHaveLength(1);
    await later[0]!();
    expect(tell).toHaveBeenCalledWith("ada@example.com", "/join");
    signUpFn.mockResolvedValue({ error: { status: 429 } });
    await signUp(null, f);
    expect(later).toHaveLength(1);
  });
});
