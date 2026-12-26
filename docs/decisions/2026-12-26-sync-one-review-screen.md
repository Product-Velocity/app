---
date: 2026-12-26
by: Ashu
request: 808
status: built in part (#808 slice 2)
---
**Sync becomes one review screen for GitHub, Jira and Confluence.** When built (`docs/requests/808-sync-one-review-screen.md`):

- An unchosen conflict no longer blocks the confirm button; it stays open for the next sync (changes `docs/21-SYNC-WITH-GITHUB.md` section 7 step 5).
- One button also writes to Confluence; each write keeps its own preview token (changes `2026-11-26-sync-dialog-confluence-and-outgoing-links.md`).
- The Sync window shows no commercial-text warning and ticks Confluence pages like any other update; everything is internal. The document's own publish dialog is unchanged, and so is rule 2 for tracker payloads.
