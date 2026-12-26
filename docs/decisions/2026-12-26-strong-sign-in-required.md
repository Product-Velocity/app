---
date: 2026-12-26
by: Ashu (who must, 14 days, the settings), details by Claude
request: 810
status: built, to confirm
---
**A strong sign-in is required: staff first, admins and approvers after 14 days, everybody else where an admin says so.**

## What counts
A passkey, or any other sign-in plus the code of an authenticator app. The database decides (`identity.sign_in_state`), in front of every data request.

## Decision
1. **Product Velocity staff:** required from 2026-12-29 00:00 UTC. The plan said "at once"; two days were added because the only staff account has just a passkey and could not have recovery codes before this release. Losing it on day one would have locked out the one person who can reset others.
2. **Admins and approvers:** 14 days after they first became one in any workspace; people who already are one count from this release. Stepping down and coming back does not start a new 14 days.
3. **Everybody else:** a workspace setting, off by default. 14 days after it is switched on, or after the person joins.
4. **Google and GitHub** do not count by themselves, because we cannot see whether two-factor was used there. A workspace can accept them (off by default). Never for staff.
5. **One account, strictest workspace.** Sign-in is per person, not per workspace.
6. **Nobody is locked out by the date.** Without a method the person lands on `/set-up-sign-in`; the database answers only the functions that add one. A new passkey is used once straight away, which proves it works.
7. **Recovery codes also for a passkey** without an authenticator app, made only from a passkey sign-in. An admin or staff reset now also works for somebody with only a passkey: they can add a new one for 7 days.
8. **Exempt:** the shared demo account, service accounts, and the two app-store review accounts (`identity.strong_sign_in_exempt`).

## Known limits
- An assistant that was connected before the date keeps working until its connection is removed.
- Somebody with only a password after the date can be set up by whoever has that password first. The email about a new passkey or app tells the owner.
- After a reset the old passkey still works until the person removes it under Security.
