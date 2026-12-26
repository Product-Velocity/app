import { beforeEach, describe, expect, it, vi } from "vitest";

const startSync = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, account: "acme", received: [], send: [] }));
vi.mock("@/app/(workspace)/portfolio/sync", () => ({ startSync: (...a: unknown[]) => startSync(...a) }));
const { POST } = await import("./route");

const call = (origin: string | null, body: unknown) => POST(new Request("https://app.example/api/sync/check", { method: "POST", headers: { host: "app.example", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) }));

describe("POST /api/sync/check", () => {
  beforeEach(() => startSync.mockClear());
  it("checks the batch for a call from the app's own page", async () => {
    const r = await call("https://app.example", { ids: ["a", "b"] });
    expect(r.status).toBe(200);
    expect(startSync).toHaveBeenCalledWith(["a", "b"], { board: false });
  });
  it("refuses a call from another site, or without an origin, before anything is read", async () => {
    for (const origin of ["https://evil.example", null]) expect((await call(origin, { ids: ["a"] })).status).toBe(403);
    expect(startSync).not.toHaveBeenCalled();
  });
  it("passes no ids on for a body it cannot read (the check itself then refuses)", async () => {
    await call("https://app.example", { ids: [1] });
    expect(startSync).toHaveBeenCalledWith([], { board: false });
  });
});
