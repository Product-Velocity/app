---
date: 2026-12-02
by: Ashu (the decisions); the build plan is Claude's, for Ashu to review
request: 787
---
**The Brand stays in Company profile, set and confirmed by the workspace admin; whether it may be used in the interface and on voting is decided by the platform owner through the plan.** Ashu, 2026-12-02. This replaces the idea in the workspace admin review of moving the Brand card into Workspace settings (`Brand & defaults`): nothing moves.

1. **Identity is the workspace's.** The workspace admin sets the brand identity (name, colours, fonts, logo) and approves it, the same way as the company profile today: Claude may propose, never confirm, and a brand does nothing until an admin confirms it (`2026-11-28-company-brand.md`, items 1 to 3). It is a second part of the Company profile page, as built.
2. **Word and PowerPoint files have two jobs.** They are a **source** for the brand (colours and fonts are proposed from a theme, never applied without an admin) and, mainly, **templates** for the documents and presentations that Claude and other assistants generate: `get_brand` returns the confirmed brand and download links to the uploaded files, and the document and slide skills say to start from them (`2026-11-28-company-brand.md`, items 11 and 12, built in #750 part 4). No new feature is needed for this; the page's wording should say "template" so the purpose is clear (small, part of the build).
3. **Use is the platform owner's call.** Whether a confirmed brand may be used for **the Product Velocity interface** and/or for **voting screens and emails** is set per plan, with a per-account exception, in the entitlements engine (`2026-11-30-entitlements-engine.md`). Two feature keys, `branding_app` and `branding_voting`, are read where the brand is used. The admin's two switches ("In the Product Velocity interface", "On voting screens and emails") stay, but a switch only takes effect when the plan allows it, and the Brand card says so ("Not part of your plan") instead of silently doing nothing. A key nobody configured is on, so nothing changes for any workspace until the platform owner switches one off.
4. **The existing `branding` key keeps its meaning**: the brand itself (identity, detection, template files). The two new keys gate only the use.
5. **Where the plan is edited:** until the `/platform/plans` matrix editor exists (review step 5, not built), the platform owner sets the keys with `platform_set_plan_entitlement` and `platform_set_account_entitlement`. The build includes that editor if Ashu wants the setting reachable from the console.

## Build plan (not started)
- Add the two keys to `FEATURES`; read `branding_app` in the workspace layout and `branding_voting` in the alignment pages, the voter screens (`voter-brand-server`), and the public logo address; the guard stays on `branding`.
- Brand card: show each switch as unavailable with a plan note when its key is off; word the file upload as templates.
- Tests: a workspace with the key off gets no brand on voting or in the app although the admin switched it on; the other workspace is unaffected; the brand stays editable.
- No migration (an unconfigured key is on); the console editor, if built, is a separate PR.
