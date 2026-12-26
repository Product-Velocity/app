---
date: 2026-12-26
by: Ashu (who may reset), details by Claude
request: 810
status: built, to confirm
---
**Lost authenticator app: recovery codes first, then a reset by an admin or by Product Velocity staff.**

## Why
Two-factor is enforced by the database since slice 1, so somebody who loses their phone is really locked out. There was no way back in without a change in the database.

## Decision
1. **Who may reset (Ashu, "ok, do the admin reset that way").** An account covers every workspace of the person. A workspace admin can therefore reset only somebody who belongs to **that workspace alone** (active or paused elsewhere counts as belonging, and Product Velocity staff are never reset by a customer). For everybody else Product Velocity staff do it from the platform console. Nobody resets their own, and an AI assistant can do none of it.
2. **A reset** removes the authenticator app and the recovery codes and signs the person out everywhere, connected AI assistants included. Passkeys, password and memberships stay. An admin's reset is in the workspace's audit log; a staff reset is in the platform's own log, as with every staff action.
3. **Recovery codes.** Ten codes, made when two-factor is switched on, shown once, stored only as hashes. Using one turns two-factor off, spends the whole set and signs out the other devices; the person lands on Security to set up a new app and gets new codes. Ten wrong tries lock the codes for 15 minutes. A new set can be made any time and cancels the old one.
4. **An email for every change** to how somebody signs in: app or passkey added or removed, password changed, new codes made, code used, reset. It cannot be paused.

## Not Supabase's own recovery codes
Supabase has started to offer them, marked experimental in its library and not described in its two-factor guide. Ours do not depend on that; switching later means people make new codes once.

## Known limits
- After a reset, two-factor is off until the person sets it up again. Requiring it is slice 5.
- An admin who shares a workspace with somebody can see "Reset by support", which tells them the person also uses Product Velocity elsewhere, not where.
- The passkey email is sent after the browser reports the change; somebody who talks to the sign-in service directly could avoid it.
