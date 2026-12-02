---
bump: patch
type: fixed
---
**Fix: the personal follow-up and welcome emails now go once per workspace.** The send log marks an email Sent and then Delivered when the provider confirms it, and the "already sent" check only looked for Sent, so a delivered follow-up was forgotten and sent again every morning. Any status except Failed now counts as sent.
