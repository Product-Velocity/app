---
date: 2026-12-26
by: Ashu (idle sign-out and a recent sign-in for sensitive changes), details by Claude
request: 810
status: built, to confirm
---
**A browser that is not used is signed out, and sensitive changes need a recent sign-in.**

## Why
Sign-ins never ended: 369 of 701 browser sessions in production had not been used for over 30 days. Anyone who gets hold of an old laptop is still in.

## Decision
1. **Idle browsers:** signed out after 30 days without use, 7 for Product Velocity staff. A nightly database job deletes the session. This does not need Supabase's paid plan. There is no limit for somebody who keeps using the browser.
2. **A sign-in of the last 12 hours** is needed to change a role or the Approver permission, invite an admin or approver, add or remove staff, connect or disconnect GitHub, Jira or Confluence, and change the workspace's sign-in rules. Twelve hours means at most once a working day. Any way of signing in counts, and so does the authenticator code.
3. **The database refuses** (`PV044`), so it also holds outside the app. For Jira and Confluence, connecting is finished by the server after Atlassian's screen, so the app checks before it sends the person there.
4. **Not changed:** gate decisions ask nothing extra (2026-11-09); staff actions in a customer's account keep their 15 minutes; assistants stay connected until removed.

## Left out: exporting
The plan listed exports too. An export is made in the browser from rows that are already on the screen, so a check would stop nobody who can see them, and would add a step to something people do often. To confirm by Ashu.

## Known limits
- After confirming, the person makes the change again; it is not carried over.
- Resetting somebody's two-factor is not on the list: it already needs a strong sign-in and tells the person by email.
