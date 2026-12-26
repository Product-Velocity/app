---
date: 2026-12-26
by: Ashu (no DNS proof; an email with a link or code confirms the address), details by Claude
request: 810
status: built, to confirm
---
**Joining a company workspace: confirm the address by email, no DNS record.**

## What was wrong
- An admin could list any company's domain. People from that company who signed up were then added to a workspace of strangers as Viewers.
- Somebody who signed up with Google or GitHub joined without ever showing they can read mail at the address. A former employee's old GitHub address was enough.
- The check ran only for people without a workspace, so somebody with a workspace of their own never heard of the company's.

## Decision
1. **The newcomer confirms the address through our own email**, by link or by typing the code. With a password this is the sign-up email. With Google or GitHub the person is sent to `/join` first, which mails their own address (never one from the form).
2. **A listed domain works only while an active admin of that workspace has a confirmed address at it.** This replaces a DNS record: it needs nothing from the customer's IT, and a stranger cannot meet it. Settings show it per domain.
3. The workspace switch stays: join at once as Viewer (default) or ask an admin first. Pending invitations still win, and paused or revoked people are not let back in.
4. People who already have a workspace are offered the company's one on Account and on New account; nothing is joined without a click.
5. The same code also works on the sign-in email. Link and code are one token: using one ends the other.

## Accepted risk
- An admin who really works at a company can open a workspace for it that the company does not know about. DNS would have prevented that; the admin emails and the Members page are the control.
- If the only admin with an address at the domain leaves, the domain stops working and Settings say so. Existing members keep their access.
