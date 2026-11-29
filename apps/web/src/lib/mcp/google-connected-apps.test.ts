import { describe, expect, it } from "vitest";
import { googleConnectedAppsResponse, parseGoogleConnectedAppsTokens } from "./google-connected-apps";

describe("Google Connected Apps domain verification (/.well-known/google-connected-apps)", () => {
  it("returns 404 when no verification token is set", async () => {
    expect(parseGoogleConnectedAppsTokens(undefined)).toEqual([]);
    expect(parseGoogleConnectedAppsTokens("   , \n ")).toEqual([]);
    const res = googleConnectedAppsResponse("");
    expect(res.status).toBe(404);
  });

  it("serves verification_tokens as JSON with HTTP 200 and no redirect when configured", async () => {
    const res = googleConnectedAppsResponse("token-one, token-two\ntoken-three");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("location")).toBeNull();
    expect(await res.json()).toEqual({
      verification_tokens: ["token-one", "token-two", "token-three"],
    });
  });
});
