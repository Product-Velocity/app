---
issue: 760
status: done
logged: 2026-11-28
done: 2026-11-29
link: issue #760
title: Google Connected Console readiness for the Product Velocity MCP server (Gemini app & Google Search)
---
Ashu, 2026-11-28: asked how to get the Product Velocity MCP listed in the Gemini connector store, then asked to work on the missing items.

Decisions from Ashu (2026-11-28, `docs/decisions/2026-11-28-google-connected-apps.md`):
1. Scope this slice to **Google Connected Console only** (Gemini web/mobile app and Google Search Connected Apps).
2. State the provider on `/terms` as **Product Velocity** (matching `/privacy`, pending formal legal entity review before go-live) governed by the **laws of the Netherlands**.
3. Provision a dedicated `google-review@productvelocity.app` Admin account in the fictional **Meridian Media** workspace (2FA off) and keep its password only in a local untracked file outside git.

Built in this slice: `/.well-known/google-connected-apps` (`GOOGLE_CONNECTED_APPS_TOKENS`), public `/terms` page, Claude + Gemini updates on `/connector` and `/privacy`, `512x512` circular SVG brand mark (`/brand/pv-connected-app-icon.svg`), `google-review@productvelocity.app` in Supabase `Provelo`, and the submission pack in `docs/33-GOOGLE-CONNECTED-APPS.md`.
