---
bump: minor
type: new
---
**Admins and approvers now need a strong sign-in.** That is a passkey or an authenticator app. You have 14 days; the app shows the date and takes you to the set-up, which needs about a minute. Admins can require it for everybody in the workspace, and can accept Google and GitHub as strong enough, under Workspace settings, General & access. People who use only a passkey can now make recovery codes too. Migration `20261226135109_require_strong_sign_in.sql`.
