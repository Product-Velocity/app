---
issue: 810
status: in progress
logged: 2026-12-26
title: Safer and easier sign-in, and joining a company workspace
---
Ashu, 2026-12-26: "how would you further improve the user login and authentication ... increase security but also make it easier for the user to login ... forcing 2FA unless the user sets passkeys". After Claude's review: "ok, do all these changes but also review and add: how a user from a company with their company email address can become part of an existing company account. How does it work today and how can we make this easier and safer at the same time as well."

Slices, one PR each (details in the issue):
1. Two-factor enforced by the database; a trusted passkey needs no code. Done (PR 813).
2. Joining a company: no DNS record (Ashu, 2026-12-26: "Do not implement DNS record proving. Implement also an email to the company workspace new self-register where the user gets an email with link/code to confirm ownership of the email address"). The newcomer confirms the address with a link or code; a listed domain works only while an admin has an address there. Done (PR 815).
3. Recovery codes, admin reset (Ashu, 2026-12-26: "ok, do the admin reset that way": an admin only for people in that workspace alone, staff for the rest), emails when a sign-in method changes. Done (PR 818).
4. Easier sign-in: passkey prompt after signing in, page order (passkey, Google or GitHub, email), "Last used" on this device. The code in the sign-in email came with slice 2. Done (PR 823).
5. Require it: staff from 2026-12-29, admins and approvers with 14 days, a workspace setting for the rest, a setting to accept Google and GitHub. Done (PR 825).
6. How long a sign-in lasts: idle browsers signed out, a recent sign-in for roles, tools and sign-in rules. Done (PR 826). It does not need Supabase Pro. Exporting is left out for now (see the decision), to confirm by Ashu.
7. An email to somebody who signs up with an address that already has an account (Ashu, 2026-12-26: "Add that email", after signing up again and waiting for an email that never came); "Last used" as the shared green pill (Ashu, same day). **This PR.**
8. Bot check and Microsoft sign-in. Wait for Ashu: a bot-check key and a Microsoft app registration. Supabase Pro is needed only for the leaked-password check.
