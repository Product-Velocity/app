---
date: 2026-12-01
by: Claude (proposal, nothing decided); Ashu to decide
request: 779
status: superseded by 2026-12-02-platform-staff-access.md
---
**Decided 2026-12-02 (Ashu): superseded.** Ashu chose full staff access with internal logging; none of the safeguards below is built. See `2026-12-02-platform-staff-access.md`. This note stays as the record of the options and of what the code did on 2026-12-01.

**What may the Platform Owner do about a workspace's Account Admins?** The workspace admin review (step 4, People & roles) asked whether you should be able to set up or rescue an account's admin. This note records what the code already allows, the options, and a recommendation. **Nothing here is built.** The People & roles slice waits for your answer; the other step 4 slices do not.

## 1. What is true today (checked in the code, 2026-12-01)

- **Staff can already invite any role, Admin included.** `platform_invite_member(tenant, email, role, token)` (migration `20261122153043_platform_accounts_console.sql`, decision `2026-11-22-platform-accounts-console.md`) accepts every role the invitations table allows: viewer, commenter, creator, **admin**, leadership. It refuses only Approver (`is_approver` is always false), service accounts and read-only entries. It needs write access and a sign-in within 15 minutes (`PV020`), and is logged to `platform.config_log` and to the account's audit log as a Platform admin.
- **Staff can also** list people, renew or cancel an invitation, and pause, resume, revoke or restore a person (`platform_set_member_status`). The last active admin is protected (`PV003`).
- **Staff cannot** change the role of an existing member, grant Approver, touch service accounts, or write members any other way (`PV022` on every other path; `docs/15` section 5c).
- **The review was partly wrong** about this: it said the console cannot "assign or recover an Account Admin". Inviting one is possible today. What is missing is only changing the role of someone who is already a member.
- **The customer is not told.** Nothing emails the workspace's own admins when staff invite someone, and there is no reason field. The account's audit log shows the entry, but only if an admin looks.

## 2. The real exposure

Today one platform login, with write access and a fresh sign-in, can invite **any email address as an Admin of any customer account**, without a reason and without the customer's admins hearing about it. An admin may change settings, invite people, read the account's content and connect assistants. That is the largest power staff hold over customer data, and it sits beside the promise in `docs/15` section 5.5 that staff access is explicit and visible to workspace admins (rule 10). A compromised or careless staff account is the risk, not you.

## 3. Options

**A. Routine co-administration (the review's idea).** Staff set and change roles in People & roles next to the customer's admin, whenever they like. **Not recommended.** It makes staff part of the customer's day-to-day access control, widens the compromised-login risk above, and contradicts "who has access is the customer's decision".

**B. Leave it as it is, add safeguards (recommended, small).** Keep inviting as Admin possible, because it is the only way to rescue an account whose admin left, and make it visible and deliberate:
  1. **A reason is required** to invite an Admin (a few words, kept in both logs). Other roles keep the optional reason.
  2. **Every other active human admin is emailed** when staff invite or revoke anyone as or from Admin ("Product Velocity support invited a@b.com as an Admin of <workspace>. Reason: …"). No email goes out when the workspace has no active admin (nobody to tell); the audit log still records it.
  3. **The People & roles tab shows a "Product Velocity support access" list** at the bottom: every entry and every member action by staff in the last 90 days (who, when, what, reason), read from data that already exists (`platform.entries` and the `platform_access` rows of the audit log). This is the staff access log promised in `docs/15` section 5.5.
  4. **Optional, your call:** only allow inviting an Admin when the workspace has no active admin, or an admin asked (a typed "requested by" name). This is stricter than 1 and 2 but blocks nothing urgent, since a customer who asks can simply be given the reason.

**C. B plus a narrow break-glass role change.** Add `platform_set_member_role(member, 'admin')` for the case where an existing member must become the admin (the customer asked, or the only admin is gone). Same guards as B (reason required, other admins emailed, 15-minute sign-in, write level), allowed **only to promote someone to Admin when the workspace has no active human admin**, never to demote and never for Approver. A migration, a database function, a test file and a console button. **Only worth building if you meet this case**; inviting an admin by link already covers a workspace with nobody left, at the price of one extra step for the person.

## 4. Recommendation

**B now, C only if you meet a case B cannot solve.** B closes the real gap (silent admin invitations) with no new power. It needs no migration beyond the optional reason being stored and the notification being sent from the existing invite route. C adds power and a migration for a case that has a workaround.

## 5. Rules kept in every option

- Rule 3: staff never hold Approver and never decide a gate; Claude never does either.
- Rule 10: staff access is explicit, logged, visible to the customer's admins; no loosening of tenant RLS; impersonation, sending and secrets stay out of reach.
- A workspace can never lose its last admin (`PV003`).
- Staff actions stay marked as "Platform admin" in the account's audit log.

## 6. Questions for you

1. **Safeguards (B1 to B3):** yes to all three? (They are needed before real customers either way; B2 sends one email per other admin.)
2. **B4:** should inviting an Admin also be limited to "no active admin, or the customer asked"? My view: not needed once 1 to 3 exist.
3. **C:** build the break-glass role change now, later when needed, or never? My view: later.
4. **Customer wording:** should the terms and the privacy text name this power plainly ("Product Velocity staff can invite an administrator to your workspace at your request or to recover access, and your administrators are told")? My view: yes, listed in `docs/14` before real customers.

## 7. What it would change if you say yes to B

A reason field in the console's invite form, one change to `platform_invite_member` to require it for Admin and store it, a notification email template (`platform.email_template_*`) sent from the existing invite action, a read-only list on People & roles, tests for each, and the same text in `docs/15` sections 5c and 5.5 plus a line in `docs/14`. No change to who may decide gates, no new tables.

## 8. Not decided here

Seat limits and billable roles, staff levels and capabilities (`docs/15` section 5.2), "View as" a member, two-person approval for staff actions.
