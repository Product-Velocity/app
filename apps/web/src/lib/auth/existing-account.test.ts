import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
const rpc = vi.fn();
vi.mock("@/lib/email/send", () => ({ sendLogged: (...a: unknown[]) => send(...a) }));
vi.mock("@/lib/email/override", () => ({ loadEmailOverride: async () => null }));
vi.mock("@/lib/site-url", () => ({ siteUrl: async () => "https://app.example" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

import { tellExistingAccount } from "./existing-account";

beforeEach(() => { send.mockReset(); rpc.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("the email to somebody who signs up again", () => {
  it("goes to that address and opens the sign-in page, with no code or one-time link in it", async () => {
    rpc.mockResolvedValue({ data: true });
    await tellExistingAccount("ada@acme.test", "/app");
    expect(rpc).toHaveBeenCalledWith("claim_existing_account_notice", { p_email: "ada@acme.test" });
    const [key, msg] = send.mock.calls[0]!;
    expect(key).toBe("app.existing-account");
    expect(msg.to).toBe("ada@acme.test");
    expect(msg.subject).toBe("You already have a Product Velocity account");
    expect(msg.text).toContain("https://app.example/sign-in?next=%2Fapp");
    expect(msg.text).not.toMatch(/\{\{|token_hash/);
  });
  it("is not sent when the database says no, and a failure stays quiet and out of the log's text", async () => {
    rpc.mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ data: null, error: { message: "x" } }).mockRejectedValueOnce(new Error("ada@acme.test"));
    for (let i = 0; i < 3; i++) await expect(tellExistingAccount("ada@acme.test", "/app")).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("ada@");
  });
});
