import { describe, expect, it } from "vitest";
import { appBrandVarsFor, type AppBrandRow } from "./app-brand";

const base: AppBrandRow = {
  status: "confirmed",
  use_in_app: true,
  primary_color: "#0F766E",
  accent_color: "#F59E0B",
};

describe("appBrandVarsFor", () => {
  it("returns derived main and supporting CSS variables when confirmed, enabled in app, and allowed by plan", () => {
    const vars = appBrandVarsFor(base, true);
    expect(vars["--brand"]).toBe("#0f766e");
    expect(vars["--blue"]).toBe("#0f766e");
    expect(vars["--accent"]).toBe("#f59e0b");
    expect(vars["--on-brand"]).toBe("#ffffff");
    expect(vars["--accent-strong"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(vars["--health-good-bg"]).toBeUndefined();
  });

  it("returns empty object when draft, switched off for the app, disallowed by plan, or invalid", () => {
    expect(appBrandVarsFor(null, true)).toEqual({});
    expect(appBrandVarsFor(base, false)).toEqual({});
    expect(appBrandVarsFor({ ...base, status: "draft" }, true)).toEqual({});
    expect(appBrandVarsFor({ ...base, use_in_app: false }, true)).toEqual({});
    expect(appBrandVarsFor({ ...base, primary_color: null }, true)).toEqual({});
    expect(appBrandVarsFor({ ...base, primary_color: "not-a-hex" }, true)).toEqual({});
  });
});
