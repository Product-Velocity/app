# Google Connected Console submission pack (Gemini app & Google Search)

Status: **ready to submit** (code, public pages, circular SVG asset and reviewer account prepared 2026-11-28). Context and decisions: `docs/decisions/2026-11-28-google-connected-apps.md`. Counterpart to Anthropic's submission pack in `docs/30-DIRECTORY-SUBMISSION.md`.

Portals:
- Registration & submission: https://developers.google.com/connected-apps (**Google Connected Console**)
- Live MCP testing & payload inspector: https://gemini.google.com/devmode (**Gemini Apps Developer Mode**)

**No password, verification token or client secret belongs in this file** (the repo is public until go-live). The reviewer password for `google-review@productvelocity.app` lives only in Ashu's local untracked credentials file and goes only into the Console's review credentials field.

---

## Before you press Send for review

1. **Deploy `main` to production** and confirm these public URLs return `200` in a private browser window with no sign-in or redirect:
   - `https://productvelocity.app/connector`
   - `https://productvelocity.app/privacy`
   - `https://productvelocity.app/terms`
   - `https://productvelocity.app/brand/pv-connected-app-icon.svg`
   - `https://productvelocity.app/.well-known/oauth-protected-resource`
2. **Verify domain ownership (`/.well-known/google-connected-apps`):**
   - In the Google Connected Console, start domain verification for `productvelocity.app` and copy the token string from the downloaded `google-connected-apps.json`.
   - In **Vercel → Project Settings → Environment Variables**, set `GOOGLE_CONNECTED_APPS_TOKENS` (Secret, **Production**) to that token string (if Google gives multiple tokens, separate them with commas). Because the route is `force-dynamic` with `Cache-Control: no-store`, it takes effect as soon as Vercel applies the environment variable (redeploy `main` once if Vercel prompts you).
   - Confirm `curl -i https://productvelocity.app/.well-known/google-connected-apps` returns `HTTP/2 200`, `content-type: application/json`, and `{"verification_tokens":["<your-token>"]}` with **no `301`/`302` redirect**, then click **Verify** in the Console.
3. **Test in Gemini Apps Developer Mode (`https://gemini.google.com/devmode`):**
   - Choose **+ Create new** → enter `https://productvelocity.app/mcp`, complete OAuth as `google-review@productvelocity.app`, and run the example prompts below while checking the JSON-RPC inspector for clean `200` responses and simplified Gemini tool schemas.

---

## Console configuration step by step

### 1. App identity & target surfaces
- **App name:** `Product Velocity`
- **Target surfaces:** **Gemini app** and **Google Search** (Connected Apps)
- **Integration type:** **Remote MCP Server** (Streamable HTTP)
- **MCP endpoint URL:** `https://productvelocity.app/mcp`
  - Uses stateless Streamable HTTP `POST` (`GET` returns `405`, as Google expects).
  - Unauthenticated calls return `401` with `WWW-Authenticate: Bearer resource_metadata="https://productvelocity.app/.well-known/oauth-protected-resource/mcp"`.

### 2. Branding & legal URLs
- **Circular SVG logo (`>= 500x500`):** `https://productvelocity.app/brand/pv-connected-app-icon.svg` (`apps/web/public/brand/pv-connected-app-icon.svg`, `512x512` circular `#2270ED` badge with the 15 white pills).
- **Raster fallback (`512x512` PNG):** `https://productvelocity.app/icon.png` (`apps/web/src/app/icon.png`).
- **Website URL:** `https://productvelocity.app`
- **Documentation URL:** `https://productvelocity.app/connector`
- **Privacy Policy URL:** `https://productvelocity.app/privacy`
- **Terms of Service URL:** `https://productvelocity.app/terms`
- **Publisher / provider name:** `Product Velocity` (governed by the laws of the Netherlands; formal entity registration and legal review before commercial go-live are tracked in `docs/14-GO-LIVE-CHECKLIST.md`).
- **Primary & support contact:** Ashu Mathura, `ashu.mathura@gmail.com` (public pages route users through `https://productvelocity.app/contact`).

### 3. Listing copy

**Short description / one-liner (136 chars):**
```
One roadmap for humans and AI. Track, report on and co-write initiatives, discovery and PRDs with Gemini, in step with Jira and GitHub.
```

**Full description:**
```
One roadmap for humans and AI.

Product Velocity takes work from idea to delivery on one roadmap and one stack rank. Set up initiatives, connect them to OKRs, run them across the product life cycle and track delivery progress through Jira and GitHub.

This connector lets Gemini work inside that roadmap as you, with your role, in the workspaces you choose: track and report on initiatives, and co-write your discovery and product requirement documents. Initiatives stay in step with Jira and GitHub; commercial fields, customer names and document text stay in Product Velocity.

What Gemini can do
- Read initiatives and their fields, groups, projects, saved views, documents, files and company profile.
- Create initiatives and documents. Everything Gemini creates is marked AI draft until a person accepts it.
- Fill empty fields on existing initiatives. A field that already has a value comes back as a before-and-after that you confirm first.
- Write a PRD or a discovery document from a short brief, and keep every version with the AI tool and model that wrote it.
- Prepare the evidence for a decision gate: what is filled in, what is missing, the documents and past decisions.
- Undo its last change.

What Gemini cannot do
Gemini never approves a gate, never sets Stack Rank, Decision or Value, never deletes initiatives and never changes roles, members or settings. People decide; Gemini prepares.

How it works
You sign in to Product Velocity, choose one or several workspaces and approve on a consent screen that shows your role and the limits. Tools that change or remove something that exists are marked for confirmation. Every change is in the audit log with the AI name, and you can revoke the connection at any time.

Setup, tools, permissions and troubleshooting: https://productvelocity.app/connector. Privacy policy: https://productvelocity.app/privacy. Terms of service: https://productvelocity.app/terms.
```

**Categories:** Project management, Productivity.

### 4. Authentication (OAuth 2.1 with PKCE)
- **Authentication model:** User-delegated **OAuth 2.1** (Authorization Code + mandatory `S256` PKCE).
- **Protected resource metadata:**
  - `https://productvelocity.app/.well-known/oauth-protected-resource`
  - `https://productvelocity.app/.well-known/oauth-protected-resource/mcp`
  - Resource indicator: `https://productvelocity.app/mcp`
  - Authorization server issuer: `https://tnhlivowltvwvjhbknrc.supabase.co/auth/v1`
- **Client registration choice:**
  1. **Dynamic Client Registration (preferred):** If Supabase OAuth Server's DCR endpoint accepts Google's registration request and Google's generated callback URL (`https://oauth-redirect.googleusercontent.com/r/<app-id>-...`), select Dynamic Client Registration.
  2. **Manual pre-registered OAuth client (fallback, and used in `gemini.google.com/devmode`):**
     - Copy the exact redirect URI generated by the Google Connected Console (`https://oauth-redirect.googleusercontent.com/r/<app-id>-...`).
     - Create a confidential OAuth client in Supabase (**Authentication → OAuth Server**) with **Client name set to `Google Gemini`** (important: `detectAssistant()` in `packages/domain/src/assistants.ts` matches `gemini` or `google` on the OAuth client name so the server serves Gemini's simplified JSON Schemas and records `gemini` in the audit log) and allowlist that exact redirect URI.
     - Paste the Client ID and Client Secret into the Google Connected Console (and under Additional Settings in `gemini.google.com/devmode`).
- **Least-privilege scopes:** Default minimal identity/session scopes (`openid`, `email`, `profile`); workspace selection and role enforcement happen on Product Velocity's consent screen (`/oauth/consent`) and row-level security.

### 5. Tools & safety annotations
- **28 tools** synced from `/mcp` (`toolsFor("gemini")`):
  - Schemas are automatically simplified for Gemini (`anyOf`, `const`, `additionalProperties`, `format`, `pattern` and `default` normalised; full validation enforced on the server).
  - Every tool carries `readOnlyHint` and `destructiveHint` so Gemini prompts for human-in-the-loop confirmation before mutating or removing existing data.
  - Tool results are wrapped in `DATA_ENVELOPE` so workspace content is never treated as instructions.

### 6. Critical User Journeys & example prompts (Meridian Media)

| Journey | Example prompt | Tools exercised |
|---|---|---|
| Check portfolio delivery status | `Which initiatives are in the Build phase, and what are their codes and names?` | `get_workspace_context`, `search_items`, `get_item` (`R-01`, `R-07`) |
| Prepare a decision gate | `What is missing before R-04 can pass its gate?` | `get_gate_pack`, `list_documents` (`R-04` is in Define; Gemini prepares the pack and cannot decide the gate) |
| Draft a PRD and initiative safely | `Write a short PRD for "Offline listening for podcasts" in group Content tools, project Meridian Streaming, and save it as a draft.` | `describe_fields`, `create_items` (dry run first, then AI draft), `create_document` |
| Propose a field edit and undo | `Change the summary of R-05, confirm the change, and then undo your last change.` | `update_items` (returns diff), `confirm_changes`, `undo_last` |

---

## Reviewer instructions (paste into the Console's review / test account box)

```
Product Velocity MCP connector — review instructions

1. Connect the Product Velocity MCP server (https://productvelocity.app/mcp) in Gemini and start the OAuth sign-in flow.
2. Sign in to Product Velocity with the dedicated seeded test account (2FA is disabled for review):
   Email: google-review@productvelocity.app
   Password: <enter from the local google-reviewer-credentials.txt file>
3. On the Product Velocity consent screen, the fictional workspace "Meridian Media" is selected. Choose Approve.
4. About the test account:
   - Admin of the isolated fictional workspace "Meridian Media" only (no real customer data; enforced by Postgres row-level security).
   - Seeded with initiatives R-01 through R-12+ across Discover, Define, Build, Test, Experiment, Roll-out and Completed (for example R-01 "Account switcher for shared households" and R-07 "Single sign-on for enterprise accounts" in Build; R-04 "Subscription pause and cancel flow" in Define; R-05 "Newsroom publishing dashboard" in Discover), plus sample PRD, discovery and research documents, relations, links and a company profile.
5. Suggested prompts to test read, write, confirmation and guardrails:
   - "Which initiatives are in the Build phase?" (read-only: search_items)
   - "What is missing before R-04 can pass its gate?" (read-only: get_gate_pack; verify Gemini cannot approve or move the gate)
   - "Create an initiative called Gemini review test in group Growth." (write: dry-run preview, then created as AI draft)
   - "Update the summary of R-05 to 'Updated summary for review'." (destructive write: update_items shows a before/after diff; confirm_changes applies it)
   - "Undo your last change." (undo_last reverts the last MCP write)
6. Docs: https://productvelocity.app/connector
   Privacy: https://productvelocity.app/privacy
   Terms: https://productvelocity.app/terms
   Support: https://productvelocity.app/contact
```
