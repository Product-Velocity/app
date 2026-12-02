---
issue: 786
status: open
logged: 2026-12-02
link: issue #786
title: Platform staff access: full access, logging stays internal
---
Ashu, 2026-12-02: staff need unrestricted access to all accounts for support and recovery; chosen: full access, staff actions logged only in the platform's own log (not shown to the account's admins). Decision and amended rule 10: `docs/decisions/2026-12-02-platform-staff-access.md`. **Open: the build** (stop writing staff entries into the account audit log, `platform_set_member_role`, hide staff labelling from workspace admins, tests, `docs/15` in line). Needs a migration and Ashu's go. Also open before real customers: the terms and privacy sentence (`docs/14`).
