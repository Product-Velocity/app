---
issue: 768
status: done
logged: 2026-11-30
done: 2026-11-30
link: issue #768
title: Entitlements engine: plans as data, track-first limits (workspace admin review, step 2)
---
Ashu, 2026-11-30: start step 2 of the workspace admin review. Design in `docs/decisions/2026-11-30-entitlements-engine.md`. Built: `platform.plans`, `plan_entitlements`, `account_entitlements`, one resolved row per workspace read by `tenant_has_feature()`, `tenant_limit()` and `tenant_feature_state()`; `platform_set_plan` takes a listed plan; `platform_plans`, `platform_set_plan_entitlement`, `platform_set_account_entitlement`, `platform_clear_account_entitlement`. The drawer's Plan field is a select. Not built (next steps): the `/platform/plans` matrix editor, metrics, seat limits, downgrade behaviour.
