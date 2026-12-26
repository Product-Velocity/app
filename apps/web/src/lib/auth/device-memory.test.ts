import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmMethod, lastMethod, mayAskForPasskey, passkeyAskDeclined, tryMethod } from "./device-memory";

const DAY = 86_400_000;
let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("window", { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
});

describe("the last sign-in method on this device", () => {
  it("counts a method only once the person is in", () => {
    tryMethod("google");
    expect(lastMethod()).toBeNull();
    confirmMethod();
    expect(lastMethod()).toBe("google");
    tryMethod("password"); // failed, or closed the page
    expect(lastMethod()).toBe("google");
  });
  it("keeps the last one when the app is opened again without a new sign-in, and ignores odd values", () => {
    tryMethod("passkey"); confirmMethod(); confirmMethod();
    expect(lastMethod()).toBe("passkey");
    store.set("pv:sign-in-last", "<b>");
    expect(lastMethod()).toBeNull();
  });
});

describe("asking to add a passkey", () => {
  it("asks again once after 30 days, then never", () => {
    const t = 1_000 * DAY;
    expect(mayAskForPasskey(t)).toBe(true);
    passkeyAskDeclined(t);
    expect(mayAskForPasskey(t + 29 * DAY)).toBe(false);
    expect(mayAskForPasskey(t + 31 * DAY)).toBe(true);
    passkeyAskDeclined(t + 31 * DAY);
    expect(mayAskForPasskey(t + 900 * DAY)).toBe(false);
  });
});

it("never throws when storage is blocked", () => {
  vi.stubGlobal("window", { get localStorage() { throw new Error("blocked"); } });
  tryMethod("google"); confirmMethod(); passkeyAskDeclined();
  expect(lastMethod()).toBeNull();
  expect(mayAskForPasskey()).toBe(true);
});
