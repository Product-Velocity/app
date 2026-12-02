---
date: 2026-12-02
by: Ashu (the decision); the wording and the build plan are Claude's, for Ashu to review
request: 786
---
**Platform staff have full access to every account, and their actions are recorded in the platform's own log, not shown to the account's admins.** Ashu, 2026-12-02: "as a platform owner, me and my team need unrestricted access to all accounts in order to offer support, address questions, recover lost data or access". Asked what "unrestricted" covers, Ashu chose *full access, logging stays internal*. This replaces the proposal in `2026-12-01-platform-owner-and-account-admins.md` (issue #779): none of its three safeguards (a required reason, an email to the other admins, a staff access list on People & roles) is built, and routine co-administration is allowed.

## What staff may do (once built)

- Enter any account (as today), including a paused one, at the level the platform sets.
- **Change members and roles in any account, Admin included**, invite anyone as any role, pause, restore or remove people, and recover access when the last admin has gone. No reason field. No email to the account's admins.
- Read, correct and recover data in the account (open content access; `docs/15` section 5).
- Change plan, limits and per-account settings (plans engine, issue #768).

## What stays out of reach, and why

This is the part of "unrestricted" Ashu did **not** choose (the "truly everything" option), so rules 3 and 10 stand for it:
1. **Staff never hold Approver and never decide, request or move a gate** (rule 3). A staff entry is not a person who approves product decisions.
2. **Staff never send as the customer**: no alignment emails to voters, no GitHub or Jira writes, no invitations sent in the customer's name by an assistant (rule 3, sending needs the customer's own confirmation). Staff may use the console's own invitation links.
3. **Staff never read integration secrets** (tokens, webhook secrets, credentials) (rule 10).
4. **Tenant row-level security is not loosened for staff**: access stays by entry, through the same helpers that members use (rule 1, rule 10).

## What changes in the rules and the docs

- **CLAUDE.md rule 10** is amended: staff access is explicit and logged in the platform's own log; it is **no longer shown to workspace admins**; staff may change roles and members; the limits in the list above stay.
- **`docs/15`**: sections 5, 5.5 and 5c no longer promise that every entry and change is visible to the account's admins, and no longer say staff cannot change a role. Stated there as decided, with the build still to do.
- **`docs/14` (go-live)**: the terms and privacy policy must say plainly that Product Velocity staff can access customer data and change an account's people and roles, why (support, recovery), that access is logged internally, and **that it is not shown to the customer**. Without that sentence the go-live items about "visible to customer admins" are wrong and are replaced. Ashu decides before real customers whether a customer can ask for its own staff-access history (a data-subject request will).

## Not changed yet: the code

Today staff entries and member actions are still written to the account's audit log as "Platform admin" and the console still refuses role changes (`PV022`). **Nothing in the product changes until the build step**, which needs a migration:
1. Stop writing staff entries and actions into the account's audit log (`platform_access` rows) and write them only to `platform.config_log` and `platform.entries`; the existing rows are kept and hidden from the account's admins, not deleted.
2. Add `platform_set_member_role(member, role)` with the existing guards (write level, a sign-in within 15 minutes), allowing every role except giving Approver; the last active admin stays protected (`PV003`).
3. Remove the "Platform admin" labelling from what workspace admins see, keep the staff list for platform admins.
4. Tests for each, and `docs/15` brought in line with what is built.

## Risk Ashu accepted

A compromised staff login can add an Admin to any customer account without the customer hearing of it. The remaining protection is the 15-minute re-sign-in, two-factor for platform admins (go-live: make it mandatory), at least two super-admins, and `platform.config_log`. If a customer finds an unexplained change, the platform's own log is the only record.
