---
date: 2026-12-26
by: Ashu ("Add that email"), details by Claude
request: 810
status: built
---
**Signing up with an address that already has an account sends its owner an email.**

- **Why:** Supabase sends nothing in that case and the screen may not say so, so the person waits for an email that never comes.
- **What it says:** you already have an account, no new one was made, the password typed was not saved, sign in here. It has no code and no one-time link: whoever filled in the form did not prove anything.
- **The screen** says the same for every address: "a link and a code, or a note that you already have an account". The check runs after the page has answered, so its speed says nothing either.
- **At most one per person in 12 hours**, counted in the database, so the form cannot be used to flood somebody. The count is per account; no address is stored.
- **Only confirmed accounts.** An unconfirmed one gets the normal confirmation email again.
- **Not covered:** an extra address linked to an account. Supabase sees it as new and sends the normal confirmation email.
