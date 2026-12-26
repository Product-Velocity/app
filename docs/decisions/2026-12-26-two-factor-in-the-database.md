---
date: 2026-12-26
by: Ashu (improve sign-in, "do all these changes"), design by Claude
request: 810
status: built, to confirm
---
**Two-factor is enforced by the database, and a passkey needs no code on top.**

- **One gate.** PostgREST runs `public.check_request_session()` before every Data API request (`pgrst.db_pre_request` on the `authenticator` role). A session that still owes the second step gets 403 `PV040` for everything except five harmless questions (is the step due, what does this invitation say, why does this AI connection not work). Before this, only the app's pages asked, so a stolen password was enough to read data through the API. Row-level security is unchanged. **The gate does not cover Storage or Realtime**: neither gives signed-in people anything today; a storage policy or a published table added later must call `session_needs_second_step()` itself.
- **Passkeys count as a finished sign-in** (device plus face, fingerprint or PIN), although Supabase labels them `aal1`.
- **Only a trusted method counts** (`identity.trusted_methods`). Supabase lets any session add a passkey, so a stolen password could add one and skip the code. A new passkey or app is trusted when it is the person's first, or when it was added from a sign-in that itself proved enough. An unconfirmed one shows "Not confirmed" on the Security page. Methods that existed before the migration are trusted.
- **AI assistants**: a live connection keeps working, because connecting one goes through the gate.
- **Password re-check** (changing email or password) uses a separate client. It used to sign the person in again, which replaced a finished two-factor session with a password-only one.
- **Rollback if ever needed:** `alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';`
