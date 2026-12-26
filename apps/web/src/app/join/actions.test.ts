import { beforeEach, describe, expect, it, vi } from "vitest";

const signInWithOtp = vi.fn();
const sync = vi.fn();
const members = vi.fn();
const remember = vi.fn();
vi.mock("@/lib/session", () => ({
  requireUser: async () => ({ supabase: { auth: { signInWithOtp } }, user: { id: "u1", email: "ada@acme.test" } }),
  loadMemberships: () => members(),
  rememberTenant: (id: string) => remember(id),
}));
vi.mock("@/lib/access-requests", () => ({ syncDomainAccess: () => sync() }));
vi.mock("@/lib/site-url", () => ({ siteUrl: async () => "https://app.example" }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));

import { joinCompany, sendJoinCode } from "./actions";

describe("joining your company (issue #810)", () => {
  beforeEach(() => { vi.clearAllMocks(); members.mockResolvedValue([]); });

  it("mails the signed-in person's own address and creates no account", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    expect(await sendJoinCode()).toMatchObject({ sent: true, email: "ada@acme.test" });
    const arg = signInWithOtp.mock.calls[0]![0];
    expect(arg.email).toBe("ada@acme.test");
    expect(arg.options.shouldCreateUser).toBe(false);
    expect(arg.options.emailRedirectTo).toBe("https://app.example/auth/callback?next=%2Fjoin");
  });

  it("says so when the email could not be sent", async () => {
    signInWithOtp.mockResolvedValue({ error: { status: 429 } });
    expect(await sendJoinCode()).toMatchObject({ sent: false, error: expect.stringContaining("Wait a minute") });
  });

  it("opens the workspace that was joined", async () => {
    sync.mockResolvedValue([{ tenantId: "t1", tenantName: "Acme", joined: true }]);
    await expect(joinCompany()).rejects.toThrow("redirect:/portfolio");
    expect(remember).toHaveBeenCalledWith("t1");
  });

  it("waits when an admin has to approve, and says when there is nothing to join", async () => {
    sync.mockResolvedValue([{ tenantId: "t1", tenantName: "Acme", joined: false }]);
    await expect(joinCompany()).rejects.toThrow("redirect:/access-requested");
    members.mockResolvedValue([{ tenantId: "t0" }]);
    await expect(joinCompany()).rejects.toThrow("redirect:/join?status=asked");
    sync.mockResolvedValue([]);
    await expect(joinCompany()).rejects.toThrow("redirect:/join?status=none");
    expect(remember).not.toHaveBeenCalled();
  });
});
