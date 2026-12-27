---
date: 2026-12-26
by: Ashu ("Build all changes"), details by Claude
request: 831
status: built, to confirm
---
**A company address is the company's: a member cannot swap it for a private one without an admin, and pages for admins are for admins.**

## Why
A Creator could change the sign-in address to a private one and keep the role, without an admin knowing. "Restrict invites to authorized domains" was only checked at the invitation.

## Decision
1. **Locked for** everybody who is not an admin, at an authorized domain that works. Admins are not locked: they could allow it themselves, and the last admin must not get stuck. Consultants and guests at another domain keep control of their own address.
2. **An admin allows, the person changes.** The first idea was that an admin changes the address. That would let an admin point somebody's account, an Approver's included, at their own mailbox. So the admin allows one change for 7 days and the person makes it with their own password.
3. **The database enforces it**, because the sign-in service can be called without the app.
4. **Linked addresses** outside the company's domains no longer open a managed account.
5. **"New workspace"** is hidden and refused in the app for a managed address. This is a product rule, not a security limit: `create_tenant` itself does not refuse.
6. **Members and Initiative Groups are for admins**; everybody else has People. This reverses that part of issue #286.

## Known limits
- A connected Google or GitHub account still opens a managed account. Removing the person's membership ends access to the workspace in every case.
- Members can still read each other's addresses through `tenant_directory`, which the person pickers use. The People page does not show them. Closing it is separate work.
