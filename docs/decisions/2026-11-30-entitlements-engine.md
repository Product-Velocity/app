---
date: 2026-11-30
by: Ashu (go-ahead for step 2 of the workspace admin review); the shape below is Claude's proposal, for Ashu to review
request: 768
---
**Plans become data, limits are tracked first and enforced later.** No plan is sold yet, so nothing may break for an existing workspace. This is the smallest engine that lets Ashu repackage plans without a deploy; it is step 2 of the workspace admin review and builds on `tenant_has_feature()` (migration `20261128131925_workspace_brand.sql`).

**Shape**
1. **Feature keys live in code** (`apps/web/src/lib/entitlements.ts`, `FEATURES`), so TypeScript and tests know every key. The database stores only keys that exist in a plan or an override. First keys: `branding` (what exists today). Numeric limits (`max_projects`, `ai_items_per_day`, ...) are added with the slice that first reads them, never ahead of it.
2. **`platform.plans`** (key, name, order, retired): editable by platform admins only, through audited functions (`platform.config_log`). Seeded: Trial, Team, Business, Enterprise. Seed entitlements: every feature on, mode `track`.
3. **`platform.plan_entitlements`** (plan, feature, enabled, limit, mode) and **`platform.account_entitlements`** (workspace, feature, enabled, limit, mode, optional expiry, note): the per-account exception wins over the plan, the plan wins over "on".
4. **Modes:** `track` (record who would be blocked, never block), `soft` (the UI shows an upgrade note, nothing blocked), `hard` (the database refuses with `PV031` and the UI shows a lock). Only `hard` ever changes behaviour; every seeded row is `track`.
5. **One resolved row per workspace** (`public.tenant_entitlements`, jsonb, with `valid_until` for the earliest override expiry), recomputed whenever a plan, a plan row, an override or a workspace's plan changes. `tenant_has_feature()` and the new `tenant_limit()` read only that row (`STABLE`, one primary-key lookup), because they may be asked from RLS and triggers on big tables (rule 1: no per-row multi-table lookups). A reader past `valid_until` falls back to the live computation.
6. **`tenants.plan` stays as the label** the console and the grid already show; a new `tenants.plan_id` is the link. `platform_set_plan(tenant, plan)` takes a plan name from the list and sets both; an unknown name is refused. Existing workspaces are matched by name, else Trial.

**Not in this step:** the `/platform/plans` screen (a read-only list first, the matrix editor next), usage metrics, billing, seat limits, downgrade behaviour (an over-limit workspace goes read-only, never loses data; decided when the first `hard` limit is switched on).

**Rules kept:** staff changes are logged to `platform.config_log` and, for one account, to that account's audit log; Approver and gates are untouched (rules 3 and 10); nothing here reaches a tracker payload (rule 2).

**Parity:** gating of tracker features (write sync, stealth, Confluence) will apply to GitHub and Jira identically when those keys are added.
