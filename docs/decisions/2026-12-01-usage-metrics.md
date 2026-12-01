---
date: 2026-12-01
by: Ashu (13 months of history, pg_cron); the shape below is Claude's proposal, for Ashu to review
request: 773
---
**Usage is rolled up once a night from tables that already exist; nothing is counted on the hot path.** Step 3 of the workspace admin review. The earlier idea of a statement-level counter on every table was dropped: it would add a write to every write and a hot row per workspace, and Supabase limits are CPU, IOPS, egress and size, not trigger counts.

1. **One row per workspace per day** (`platform.tenant_daily_stats`): recorded changes (one audit-log row per changed field, platform entries left out), how many different people made them, the split by source (UI, MCP, API, GitHub webhook, import, system), AI calls and items, emails, and sync events and errors (GitHub and Jira together). Days with no activity have no row. **Kept 13 months** (Ashu, 2026-12-01); older rows are deleted by the nightly job.
2. **`platform.rollup_daily_stats(from, to)`** reads the audit log one workspace at a time through its `(tenant_id, at)` index, so it never scans the table and adds no index to it. It replaces the days it is given, so running it twice is safe. History to date is filled by the migration.
3. **`platform.run_daily_rollup()`** rolls up the last seven finished days (a missed night heals itself) and deletes rows older than 13 months. **Scheduled with pg_cron** (Ashu, 2026-12-01) at 02:10 UTC as `pv-daily-stats`; the migration enables the extension and schedules it only where `pg_cron` is available, so a plain Postgres (the test database) still works and the function can be run by hand.
4. **Two views.** `workspace_admin_stats(tenant)`, for admins of that workspace and platform staff who entered it: people by role, signed in and changed something in 30 days (counts, never names), pending invitations and access requests, line items per project (live, trashed, linked to GitHub or Jira), documents, alignment sessions by status, AI connections and today's use against the daily limit, and changes per day. Shown on Settings, Workspace. `platform_ops_stats(tenant?, days)`, platform staff only: the per-day rows with the source split, shown on Platform, Usage as "Write pressure".
5. **Rule 8 holds:** only counts; no person is named, listed or ranked. A test pins that the workspace view contains no user id and no email.

**Known limits:** today is not in the charts until the night's run. "Changes" are audited field changes, not database trigger firings; it is a proxy for write pressure, labelled as such. Per-day source split covers audited writes only (reads are not counted).

**Not in this step:** a workspace-admin Usage tab in the redesigned hub (step 4), per-account alert thresholds, a percentage-of-plan gauge (needs the first hard limit).

**Parity:** sync events and errors count GitHub and Jira alike.
