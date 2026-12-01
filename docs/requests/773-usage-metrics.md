---
issue: 773
status: done
logged: 2026-12-01
done: 2026-12-01
link: issue #773
title: Usage metrics: daily rollups, workspace and platform views (workspace admin review, step 3)
---
Ashu, 2026-12-01: start step 3; keep 13 months; use pg_cron. Design in `docs/decisions/2026-12-01-usage-metrics.md`. Built: `platform.tenant_daily_stats`, the nightly rollup (pg_cron job `pv-daily-stats`), `workspace_admin_stats()` on Settings, Workspace and `platform_ops_stats()` on Platform, Usage. Not built (later steps): a Usage tab in the redesigned hub, alert thresholds, plan gauges.
