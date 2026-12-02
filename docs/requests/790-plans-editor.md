---
issue: 790
status: done
logged: 2026-12-02
done: 2026-12-02
link: issue #790
title: Platform console: plans editor and per-account feature exceptions (workspace admin review, step 5)
---
Ashu, 2026-12-02: "build the plans editor too". Built: `/platform/plans` (features by plans matrix with On / Off, tracked only / Off, blocked; create, rename and retire plans), and `/platform/plans/accounts/<account>` (per-account exceptions with an end date and a note, linked from the account drawer). Migration `20261202090000_plans_editor.sql` adds `platform_account_entitlements`, `platform_create_plan`, `platform_rename_plan`, `platform_retire_plan`. Not built: numeric limits (no feature reads one yet), the "soft" upgrade-note mode (stored, not offered until a screen shows the note), seat limits.
