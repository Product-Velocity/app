---
bump: minor
type: security
---
**Two-factor sign-in is now enforced everywhere, and passkeys need no code.** If you use an authenticator app, a password alone no longer opens anything, not even through the API. Signing in with a passkey skips the code, because it already proves it is you. A passkey added from a sign-in that did not prove enough shows as "Not confirmed" on the Security page. Migration `20261226113526_sign_in_strength.sql`.
