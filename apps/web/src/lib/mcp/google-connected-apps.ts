import { NextResponse } from "next/server";

/**
 * Domain ownership verification for the Google Connected Apps Console (`/.well-known/google-connected-apps`).
 * Google fetches this exact path (no `.json` suffix, HTTP 200, no redirect) and checks `verification_tokens`.
 * Tokens come from `GOOGLE_CONNECTED_APPS_TOKENS` (comma- or whitespace-separated); when none are configured the route returns 404.
 */
export function parseGoogleConnectedAppsTokens(raw: string | undefined = process.env.GOOGLE_CONNECTED_APPS_TOKENS): string[] {
  if (!raw) return [];
  return raw
    .split(/[\s,]+/)
    .map((t) => t.replace(/[\u0000-\u001f\u007f]/g, "").trim())
    .filter((t) => t.length > 0 && t.length <= 512);
}

export function googleConnectedAppsResponse(raw: string | undefined = process.env.GOOGLE_CONNECTED_APPS_TOKENS): NextResponse {
  const tokens = parseGoogleConnectedAppsTokens(raw);
  if (tokens.length === 0) return new NextResponse("Not found", { status: 404 });
  return NextResponse.json(
    { verification_tokens: tokens },
    {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      },
    },
  );
}
