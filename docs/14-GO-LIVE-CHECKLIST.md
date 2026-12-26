# Go-live checklist

Living list of things that must be done before real customers or real data. Owner: Ashu. Add items here (and a line in `docs/REQUESTS.md`) whenever one comes up. Tick with date when done.

## Hosting and repo (decided 2026-10-22: free plans for now)
- [ ] **Make the GitHub repo private.** Today it is public because the free Vercel and Supabase plans need it (Ashu's finding; not re-verified by Claude). Switching means upgrading the paid plans that support private organisation repos. Do this before go-live, not after.
- [ ] Upgrade **Vercel** to the plan that supports a private organisation repo, commercial use, and the function limits we need (check spike S6 results in `docs/08`).
- [ ] Upgrade **Supabase** (backups, no pausing, SAML later; check S7 results).
- [ ] Separate **production** Vercel and Supabase projects from previews and tests; production secrets only in environment variables.
- [ ] Decide **hosting region** (EU data residency) before the production database is created: it cannot be moved cheaply later.
- [ ] Custom domain, email sending domain (invitations, magic links), SPF/DKIM.

## While the repo is public (until the items above are done)
- Never commit secrets, real customer or voter data, or real commercial numbers. Docs such as `docs/09-PRICING-AND-PITCH.md` are visible to everyone: treat them as public.
- Use GitHub secret scanning and Dependabot (alert #1 still open, R-001).
- Before making the repo private, run a secret scan over the full git history; rotate any key that was ever committed.

## One-off migrations that must never be re-run
- [ ] `packages/db/migrations/0042_reset_saved_views.sql` deleted every saved view in every workspace (R-97, 2026-10-27, test data only). It is applied once, forward-only. **Never re-run, copy or replay it against a database that holds real customer data** (a restore from a dump or a new environment built from the migrations folder is fine only while no real views exist).

## Security and compliance
- [ ] Dependabot alerts cleared; dependency audit in CI.
- [ ] Penetration-style review of tenant isolation (two-tenant RLS tests pass on every table, including the production database).
- [ ] 2FA on for all admins; GitHub App private key and webhook secret stored in production env only.
- [ ] Legal wording reviewed before real customers or participants are invited (consent, retention, "no delivery promises"); not needed for the fictional-data prototype (decided 2026-10-21).
- [ ] Prototype link "anyone with the link": remove or restrict once any real data is shown.

- [ ] **Jira user names (issue #472): decide retention and tell workspace admins.** Product Velocity now keeps, per status change of a Jira issue linked to an initiative, the Jira user's display name (table `jira_status_changes`, read from Jira's own history; no email, no account id), and shows it in the Jira user column of the Changes report. It is personal data of people who may not be Product Velocity users. Before real customers: (a) decide how long to keep it (today: as long as the workspace exists; the daily check also fills in past changes the first time an issue's history is read); (b) say so in the privacy notice and to workspace admins; (c) a way to remove a person's name on request (today only by deleting the rows through the database); (d) confirm the name is never counted, ranked or grouped per person (CLAUDE.md rule 8: it is on a row only, and Group by has no person option).

## Platform admin access and audit (R-111, 0.46.0)
- [ ] **Apply migrations 0050, 0051 and 0052** to the production database (forward-only; they add columns and tables, drop nothing). Then create the **first platform admin** with the service role: `insert into platform.admins (user_id) select id from auth.users where email = '<your email>';` (the person must have signed up and confirmed that email). Add others from Platform > Access settings.
- [ ] **Deleting an account** (0054) does not remove its files in storage or its GitHub App installation: add that cleanup (and decide on a waiting period or soft delete) before real customers.
- [ ] Platform admins **must use two-factor**: today it applies only if the admin enrolled. Make enrolment mandatory for platform admins before the pilot.
- [ ] Decide the **audit log retention period** and export format (CSV up to 5,000 rows today); the log is append-only, so a retention job needs its own migration and a documented exception.
- [ ] State in the terms and privacy policy that platform admins can enter customer accounts, that every entry and every change is logged in the platform's own log and, by Ashu's decision of 2026-12-02, **not shown to the account's admins**; staff may also change roles and members to give support and recover access (`docs/decisions/2026-12-02-platform-staff-access.md`).
- [ ] Decide whether read-only should become the platform default before real customers (today it is read & write, as the issue asked); Platform > Access settings changes it without a deployment.
- [ ] Linked emails: decide how two existing accounts that own the same address are merged (today a person asks support; nothing merges silently).
- [x] Domain claims (R-110, issue #810): no DNS proof (Ashu, 2026-12-26). A listed domain works only while an active admin has a confirmed address at it. A domain that two workspaces list, each with such an admin, still offers both.

## Staff access (see `docs/15`)
- [ ] Terms and privacy policy state plainly that Product Velocity staff can access customer data (open content access), why, that every access is logged internally, and that it is **not shown to customer admins** (decision 2026-12-02). Decide how a customer can ask for its own staff-access history before the first one does.
- [ ] Staff access log kept by the platform (no longer visible to workspace admins, decision 2026-12-02); staff accounts require 2FA; at least two super-admins.
- [ ] Before the first staff member who should not see customer data: access grants and `content_access_mode = grant_required` are built and tested.
- [ ] Enterprise security answer prepared: who can access data, how it is logged, how it is restricted.

## Product and commercial
- [ ] Validate draft prices (`docs/09`) with 3–5 buyer conversations; no invented competitor claims in any copy.
- [ ] Billing (Stripe) built; seats and AI usage tracked from day one (Phase 9, pilot first).
- [ ] Pilot plan: one team, one quarter, success measures from the PRD §7.
- [ ] Onboarding and first-run flow designed and built (issue #106; board 31 still to be designed).
- [ ] Notifications designed and built (design note `docs/19-NOTIFICATIONS.md` first; issue #104; Slack is #154).
- [ ] Open product questions answered: AI agents as capacity, engineers split across two teams.

## GitHub App
- [ ] Production GitHub App registered under the company organisation, with the minimum permissions from `docs/04` and the Projects permission only if spike S2b says it is needed.
- [ ] Non-owner install and approval flow tested on a real enterprise organisation.

## Trash
- [ ] **Usage rollup job (issue #773):** confirm the pg_cron job `pv-daily-stats` is active in production (`select * from cron.job`) and that `select max(day) from platform.tenant_daily_stats` is yesterday. If pg_cron is ever unavailable, call `select platform.run_daily_rollup()` from a daily cron route with the service role.
- [ ] Schedule `select public.purge_old_trash(30)` daily (Vercel cron calling a route that uses the service role, or Supabase pg_cron on a paid plan). Until it runs, deleted items stay in the Trash past 30 days. The function is only callable by the service role.

- [ ] **Remove the spike harness for #30** before real customers: `apps/web/src/app/spikes/github/`, `apps/web/src/app/api/spikes/github-webhook/`, `apps/web/src/lib/spikes/`. Then point the GitHub App's webhook URL at the real webhook route and rotate the App private key and webhook secret that were used for the sandbox.

## Atlassian (see `docs/16`)
- [ ] Decide how the Atlassian app is distributed (private app for the customer vs Marketplace listing) and who approves it on the customer's site.
- [ ] Customer's real Jira data stays out of the repo, fixtures and screenshots; confirm data handling terms with the customer before the first read of their site.
- [ ] Token storage, revoke-on-disconnect and rate-limit handling reviewed.
- [ ] **Create the real GitHub App** (not the sandbox one) with least privilege (`docs/04`), its own webhook secret and private key, the Setup URL `/api/github/setup` and webhook URL `/api/github/webhook` on the production domain; put its variables in Vercel Production and rotate the sandbox App's key and secret (the sandbox App's key has been pasted into a Claude Code environment). Owner approval for permission changes applies to every customer install.
- [ ] Decide whether `GITHUB_APP_WEBHOOK_SECRET` should stay the key for install-state tokens or get its own variable before many customers use it.


## Website (see `docs/17`)
- [ ] Domain, legal entity name and contact in the footer; legal pages reviewed.
- [ ] Draft prices in `docs/09` are public while the repo is public: decide before go-live whether to keep them in the repo.
- [ ] Every site claim checked against the claims rules in the brand guide.
- [ ] **Prune `sync_events`** (the sync log) after a retention period, for example 90 days, and decide the production Cron schedule (the free plan allows once a day; Pro allows every minute, which suits reconciliation). Two daily crons exist (`/api/cron/github`, `/api/cron/jira`): the free plan's limit of two is reached; the Jira daily check needs a real run on a Jira site before go-live.

- [ ] Re-check the Vercel function region (`apps/web/vercel.json`, `dub1`) against where the customers and the paid Supabase project are; a multi-region setup needs a paid Vercel plan.
- [ ] Scaling (`docs/18-SCALING.md`): partition `audit_log` by month with archiving, prune `sync_events` (90 days), move syncs to a per-customer queue, use the Supabase pooler (transaction mode), re-measure size and speed on real data, and add server-side paging to the Incoming list before Jira ships.
- [ ] Supabase Auth: switch on "Enable Manual Linking" (Authentication > Sign In / Providers) so people can add or remove Google and GitHub on the account page; test it with a real Google and a real GitHub account.
- [ ] Invitation emails (`docs/11`): verify the sending domain at Resend (SPF and DKIM), set `RESEND_API_KEY` and `EMAIL_FROM`, add the Resend webhook for delivered, bounced and complained (`RESEND_WEBHOOK_SECRET`), turn open and click tracking off, then send a test invitation to an outside address and check it arrives (not in spam).

- [ ] Authorized email domains (issues #216, #673, #810): in Supabase Auth keep **Confirm email** switched on (joining a company relies on it), and check in an outside inbox that the sign-up, sign-in and "confirm your work email" messages show the code as well as the link, and that the access-request, domain-join (new Viewer) and approval emails arrive. If the Send Email hook is ever switched off, Supabase's own templates hold only the link: add the code there first.
- [ ] Alignment emails (0.24.0): the Resend sender domain is verified and `RESEND_WEBHOOK_SECRET` is set (bounces and spam marks of participants arrive through the same webhook as invitations); `CRON_SECRET` is set so the daily job clears participants' personal data after the retention time.
- [ ] Alignment participants: the join page wording (`CONSENT_LINES` in `apps/web/src/lib/alignment.ts`) is reviewed by whoever answers for privacy, the consent version is bumped when it changes, and a rate limit in front of `/a/*` (Vercel firewall) is switched on before real voters.

- [ ] Files (0.28.0): put a rate limit in front of `/f/*` (Vercel firewall), check the Storage bucket `item-files` is private in Supabase, decide on a virus scan for uploads, and decide whether share links should expire.

- [ ] Claude connections (0.36.0): after the live test of S8b, confirm in Supabase that `revokeGrant` ends the client's sessions, and that `client_id` is in OAuth access tokens (else the fallback in `docs/08` S8b). A connected person's OAuth token can also call Supabase's REST API directly with that person's own rights; the write source and the Value, Decision, Stack Rank and Approver triggers still apply, but revoke and the workspace switch are enforced in `/mcp`, not on direct REST calls. Slice 4 (write tools) must decide whether to add a database-side check before any real customer uses write tools.

- [ ] AI assistants (`docs/27`): apply migration `20261030091015_document_ai_tool_model.sql` before deploying the code (documents are read with the new columns); run the live tests S8c (ChatGPT Developer mode, Gemini CLI, Gemini Enterprise); decide the write-source rename (request #230 step 2); check the Document submissions page with a real account admin and a platform admin (it shows names, project, initiative and document titles, never the text).

- [ ] Jira (issue #67): the Atlassian app in the Developer Console is **shared** (Distribution settings; may ask for a privacy policy and vendor details). By default only the app's owner can approve it, so customers' site admins cannot connect Jira until this is done. Set `ATLASSIAN_TOKEN_KEY` (back it up with the other secrets) and decide how long saved Jira sign-ins are kept after a disconnect; Atlassian has no revoke call for the app, so tell customers they can remove it under connected apps in their Atlassian account. Confirm in Atlassian's documentation the refresh token's lifetime and inactivity expiry (not verified).

- [ ] Jira webhooks (spike J3, `docs/decisions/2026-11-03-jira-webhooks.md`): apply migration `jira_webhooks` before deploying; run the J3 probe on `/spikes/atlassian` against the sandbox site and compare with `docs/08`; add the scope `manage:jira-webhook` to the Atlassian app; set `JIRA_WEBHOOKS=1` and `JIRA_WEBHOOK_ORIGIN=https://<deployment>`; each workspace admin signs in to Jira once more (older connections lack the scope; their webhooks show `needs_scope`); remove the throwaway `/api/spikes/jira-webhook` and the probes on the spike page.

- [ ] Migrations before code (issue #330): the project had no migration recorded after 20261104090819 and 0.98 went live without its three migrations, so every Jira and GitHub link read failed for a day. Before each release that adds a migration, apply it to the project first (`pnpm db:migrate`, or the SQL editor in order) and compare `list_migrations` with `packages/db/migrations`; record the applied ones in `pv_meta.schema_migrations`. The deploy check (issue #344) does this: apply `schema_migrations_status`, record the hand-applied migrations (`pnpm db:backfill-sql`) and set `MIGRATION_CHECK=enforce` on Vercel Production (`docs/11`).

- [ ] Audit log size and speed (after the bell timeout fix, `20261123112418_fix_change_counts_timeout`): before real customers, check `audit_log` row count and size in production and the slowest queries that read it (the bell's `change_counts()`, the Changes report, undo). On 2026-11-23 it held 62,000 rows (18 MB), about 435 a day, and `change_counts()` needed a rewrite and a partial index to stay under the statement timeout. Act when it passes about 5 million rows, in this order: (1) stop auditing bookkeeping fields nobody reads (`last_edited_at`, `last_synced_at`, `gh_synced_at`, `last_edited_by`: about a third of the rows); (2) partition `audit_log` by month; (3) set a retention rule per workspace and archive older months as encrypted, per-tenant files in private storage (a compliance copy only: undo and "who changed this" keep working from the database for the retained period). Never move audit rows to loose CSV files: they sit outside row-level security and break undo.

- [ ] Auth emails (#357, `apps/web/email-templates/README.md`): upgrade Supabase to Pro if template editing is still plan-locked (verify on the current plan page), paste the three branded templates and subjects, set Email OTP expiration to 3600 and the production Site URL, set up custom SMTP (Resend, same verified domain as invitations) because the built-in sender is for testing only, then test a sign-up confirmation, an emailed sign-in link and a password reset to an outside inbox (arrives, not in spam, link works in another browser). The emailed sign-in link is limited by Supabase to one email per address per minute and a project hourly cap: check the cap fits expected sign-ins.

- [ ] Auth email rate limit (issue #370, spike S10): raise Supabase Authentication > Rate Limits > "Rate limit for sending emails" from the default to a value that fits sign-ups (for example 100 per hour), and check the per-address pause. The default blocked a Forgot password request after two sign-in links.

- [ ] Passkeys (issue #386, `docs/29-MOBILE.md`): in Supabase open Authentication > Passkeys, switch on **Enable Passkey authentication** and set the Relying Party ID to the production domain (a bare domain such as `example.com`; **do not change it later, every registered passkey stops working**), the display name "Product Velocity" and the origins (`https://` plus the production host, and the preview host if previews should work). Supabase marks passkeys experimental, so re-read the docs before go-live and test sign-in on an iPhone and an Android phone. Until this is done the "Sign in with a passkey" button answers "Passkeys are not switched on" and Security says the same. A confirmed passkey needs no two-factor code (issue #810).

- [ ] Installable app and share sheet (issue #386): after go-live, install the app on an Android phone and share a link from Chrome to check it opens quick add prefilled; Safari on iPhone installs it but does not list it in the share sheet.

- [x] Claude Connectors Directory (`docs/30-DIRECTORY-SUBMISSION.md`, `docs/decisions/2026-11-17-connector-directory.md`): submitted by Ashu and **approved; the connector is live in the directory (2026-11-18).**
- [ ] Google Connected Console for Gemini & Google Search (`docs/33-GOOGLE-CONNECTED-APPS.md`, `docs/decisions/2026-11-28-google-connected-apps.md`): set `GOOGLE_CONNECTED_APPS_TOKENS` in Vercel Production, test `/mcp` in `gemini.google.com/devmode` with `google-review@productvelocity.app`, and submit in `developers.google.com/connected-apps`. After Google's review completes, rotate the password of `google-review@productvelocity.app` (or delete the user) and have `/terms` reviewed alongside `/privacy` once the legal entity name and address are finalised.
- [ ] After the directory approval: rotate the password of `anthropic-review@productvelocity.app` (or delete the user) and decide whether Meridian Media stays as the demo workspace; keep `/connector` and `/privacy` true as the tools and the product change (any change to the Claude tools, prompts or flows also updates the Help page). Before real customers: legal review of `/privacy`, the legal entity name and address, and the gaps listed in the decision (stored files of a deleted workspace, retention of the audit log and sync logs).
- [ ] Public homepage (issue #498, `docs/decisions/2026-11-18-public-homepage.md`): set `NEXT_PUBLIC_GTM_ID` in Vercel (production only) once Ashu gives the Tag Manager id; configure a consent banner (Consent Mode v2) in the container before any analytics tag fires, because the page defaults every consent type to denied; make sure `RESEND_API_KEY` and `EMAIL_FROM` are set so the early-access form can send; decide where early-access requests are kept (they are only an email today); submit `https://productvelocity.app/sitemap.xml` in Google Search Console; replace the placeholder Claude burst icon with the official asset; the production page must say nothing that is not true on launch day (check each claim against what has shipped). New homepage (issue #574, `docs/decisions/2026-11-21-new-homepage.md`): after the deploy re-submit the sitemap, check `/` in the Rich Results test and `/classic` for `noindex`, check "agentic product management platform" as a trademark and a claim, and delete `/classic` when nobody needs it.
- [ ] Security review 2026-11-23 (`docs/decisions/2026-11-23-security-review-spike-removal.md`): rotate the GitHub App private key and webhook secret (the removed `/spikes/github` console could mint installation tokens for any customer); enable "Leaked password protection" in Supabase Auth (Pro plan); make sure `NEXT_PUBLIC_E2E_HARNESS` is NOT set in Vercel production (it opens the `/dev/*` harness pages); set `SITE_URL` in production so links in emails never come from a request header; `uuid` (via `exceljs`) has a moderate advisory (GHSA-w5hq-g745-h8pq, not reachable: no `buf` argument) until exceljs updates.

- [ ] **Personal emails from Ashu (issue #634).** Confirm the wording of "Personal welcome from Ashu" and "Personal follow-up from Ashu" in the platform Emails console (the claim "built for our own use" and the stop line), then switch each from Paused to Active in the platform Emails console (Status column). Until then neither is sent. Check the sender domain, the SPF/DKIM records and the reply-to address first, and update the privacy page before any open tracking is switched on.

- [ ] **Open and usage tracking (issue #634).** Ashu confirms the new "Email opens" and "How the product is used" paragraphs of the privacy page (`/privacy`) before merging. Check that Resend's own open tracking stays OFF for the domain (the app's image is the only one, and it is never in alignment or sign-in emails). Know that opens are a floor (blocked or preloaded images). `EMAIL_OPEN_TRACKING=off` is the stop switch.

- [ ] **Confluence connection (issue #693).** Confluence has its **own connection**, separate from Jira's (Settings, Integrations, Confluence; `docs/decisions/2026-11-26-document-home-in-confluence.md`). (1) In the Atlassian developer console, open the Product Velocity app, Permissions, **Confluence API**, and use the **granular** permissions `read:space:confluence`, `read:page:confluence` and `write:page:confluence` (the removal of Confluence's v1 interface leaves only v2, which is meant for these; the older classic `...confluence-content` permissions got a 401 "scope does not match" on the first real site). Without them the consent screen refuses the sign-in. (2) A workspace admin chooses **Connect Confluence**; the customer's Atlassian admin may need to approve it. (3) **Test connection** on that page lists the spaces or shows Atlassian's own reason. (4) Make the first publish in the first customer project and write the result into `docs/08` (J7). (5) Tell the customer that page permissions stay in Confluence, that a published document may hold commercial text (the preview warns), and that Product Velocity reads and writes Confluence with the one account that connected, so connect with an account that sees only what should be used.

- [ ] **People named without an account (issue #691).** The directory stores a name and optionally an email for people who have not consented (`people`, editors and admins only see the email). Before real customers: add this to the privacy page ("people your colleagues name on initiatives before inviting them"), confirm the retention rule (removed with the person, admins only; deleted with the workspace) and that a data-deletion request also removes the person.

- [ ] **Confluence folders (issue #718, `docs/decisions/2026-11-26-confluence-folders.md`).** In the Atlassian developer console, Confluence API, add the granular permissions `read:folder:confluence` and `read:hierarchical-content:confluence`; then reconnect Confluence (Settings, Integrations, Confluence) and open the page tree of a space that keeps pages in folders (the Product space). Confirmed working on the Product space (2026-11-26). Still to check: publish a test page with a folder as its parent (issue #722). If Atlassian refuses a scope or a folder call, write what it said into the decision and fix the scope list in `oauth.ts`.

- [ ] **Jira assignee lookup (issue #733, `docs/decisions/2026-11-27-jira-one-list-and-id-label.md`).** A new Jira issue gets the Product Manager as its assignee: the server sends the Product Manager's email (or, for a person in the people directory with no email, their exact name) to the customer's own Jira user search (`/user/search`, scope `read:jira-user`, already requested) and keeps no Jira account id. Add one sentence to the privacy page ("the email of the initiative's Product Manager is sent to your Jira site to find their account"), and tell the customer that the connecting Jira account needs "Browse users and groups" (without it the assignee stays empty and the preview says so).

- [ ] **Company branding is a paid-plan feature (issue #750, `docs/decisions/2026-11-28-company-brand.md`, Ashu 2026-11-28).** Until plans exist the database function `tenant_has_feature(tenant, 'branding')` answers yes for every workspace. When plans are built (Phase 9), make it answer by plan (paid only) and check that a workspace that falls back to a free plan keeps working: the voting screens and the interface return to the Product Velocity look and the stored brand stays for when it upgrades.
