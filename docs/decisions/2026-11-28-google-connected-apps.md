---
date: 2026-11-28
by: Ashu (asked how to list the PV MCP server in the Gemini connector store and chose scope, terms jurisdiction and reviewer provisioning), built in Antigravity
status: built; ready for domain token in Vercel and submission in Google Connected Console
---
**Product Velocity's MCP server (`/mcp`) is prepared for submission to the Google Connected Console (`developers.google.com/connected-apps`) for the Gemini app and Google Search.**

### Scope & choices confirmed by Ashu (2026-11-28)
1. **Target surface for this slice:** **Google Connected Console only** (Gemini web/mobile app and Google Search Connected Apps), leaving the standalone Gemini CLI gallery repository and Antigravity Marketplace plugin packaging out of this slice.
2. **Terms of Service (`/terms`) provider & governing law:** Name **Product Velocity** (matching `/privacy`, with formal legal entity review before commercial go-live tracked in `docs/14-GO-LIVE-CHECKLIST.md`) governed by the **laws of the Netherlands**.
3. **Seeded Google reviewer account:** Provision a dedicated `google-review@productvelocity.app` account as **Admin** in the fictional **Meridian Media** workspace (`234c7363-de28-43a5-be79-faa06102dcd1`) with 2FA disabled, storing its password only in a local untracked file outside git.

### What was built and verified
- **Domain verification route (`/.well-known/google-connected-apps`):** `apps/web/src/app/.well-known/google-connected-apps/route.ts` (`apps/web/src/lib/mcp/google-connected-apps.ts`) reads `GOOGLE_CONNECTED_APPS_TOKENS` and serves `{"verification_tokens":[...]}` as `application/json` with HTTP `200`, `Access-Control-Allow-Origin: *`, `Cache-Control: no-store` and no redirect (or `404` when unset). `/.well-known/` is also added to `robots.ts` so Google's verifier is not blocked by `robots.txt`.
- **Public Terms of Service (`/terms`):** `apps/web/src/app/terms/page.tsx` covers accounts, workspace isolation, customer ownership of content, no AI model training, MCP connector delegation and human-in-the-loop guardrails, connected trackers, acceptable use, logged time-limited platform support access, early-access liability cap, and Dutch governing law. Linked from `PublicPage`, `/connector`, `/privacy`, homepage footers, `sitemap.xml`, `robots.txt` and `llms.txt`.
- **Connector & privacy docs updated for Gemini:** `/connector` now documents both Claude and Gemini setup while preserving the generated 28-tool table and Claude directory checks; `/privacy` names Anthropic, Google and OpenAI as example assistant providers.
- **512x512 circular SVG brand mark:** `apps/web/public/brand/pv-connected-app-icon.svg` meets Google Connected Console's `>= 500x500` circular SVG branding requirement (`#2270ED` circle with the 15 white pills centered inside).
- **Reviewer account in production Supabase (`Provelo`, `tnhlivowltvwvjhbknrc`):** Created `google-review@productvelocity.app` (`2cb3ce65-cd19-4c15-9f81-1662ce2619f5`), confirmed email, zero MFA factors, active `admin` in `Meridian Media` (`created_via = 'import'`), and verified under `role authenticated` that RLS exposes **only** `Meridian Media`.
- **Submission pack:** `docs/33-GOOGLE-CONNECTED-APPS.md`.
