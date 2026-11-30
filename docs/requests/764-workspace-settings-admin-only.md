---
issue: 764
status: done
logged: 2026-11-30
done: 2026-11-30
link: issue #764
title: Workspace settings page is admin-only
---
Ashu, 2026-11-30 (workspace admin review, step 1 of 5): non-admins could open `/settings/workspace` by address and read domains, sign-up rules and gate approvers. The page now shows an admin-only notice and loads nothing for anyone but Account Admins and platform staff inside the account (`canOpenWorkspaceSettings`). `/settings/members` stays the read-only directory. Writes were already refused server-side. Later steps (entitlements, metrics, hub redesign, consolidation) are tracked separately; Platform Owner role powers need their own decision file first.
