---
issue: 786
status: done
done: 2026-12-02
logged: 2026-12-02
link: issue #786
title: Platform staff access: full access, logging stays internal
---
Ashu, 2026-12-02: staff need unrestricted access to all accounts for support and recovery; chosen: full access, staff actions logged only in the platform's own log (not shown to the account's admins). Decision and amended rule 10: `docs/decisions/2026-12-02-platform-staff-access.md`. Built 2026-12-02 (migration `20261202100000_staff_audit_internal.sql`): staff actions go to `platform.staff_audit_log` and not to the account's audit log (existing rows moved), `platform_set_member_role` and a role control in the account drawer, customer-facing Help and audit page copy corrected, tests. **Still open before real customers:** the terms and privacy sentence (`docs/14`), and how a customer can ask for its own staff-access history.
