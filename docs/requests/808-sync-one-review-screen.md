---
issue: 808
status: done
logged: 2026-12-26
done: 2026-12-26
title: Sync: one review screen for GitHub, Jira and Confluence, grouped by what will happen
---
From Ashu (2026-12-26): the Jira, Confluence and GitHub sync works well but is confusing, the read and write steps seem off, and there are many steps. It should show: items in Product Velocity that need creating in X, items in X that need creating in Product Velocity, and items with updates on either side that need syncing, where X is Jira, Confluence or GitHub. Faster too, merging steps where possible.

Also from Ashu, same conversation: the commercial-text warning is not a concern because everything is internal. **In this new screen there is no commercial-text warning**, and a Confluence page is ticked like any other update. This changes the 2026-11-26 decision for the Sync window only; rule 2 (commercial fields never enter a tracker payload) is unchanged, and the warning in the document's own publish dialog is not touched by this request.

Clickable mock (private to Ashu, example data): https://claude.ai/artifact/JFHkzjrdwx8tZSHyg9XtyP

## The screen
One window, no numbered steps. It opens on the list and fills in as checks finish.

| Group | What is in it | Ticked at first |
|---|---|---|
| Needs your choice | Changed on both sides (tracker field or Confluence document) | No choice made |
| Create in GitHub, Jira or Confluence | Initiatives with no issue yet; documents asked to be published | Only rows the person selected before pressing Sync |
| Create in Product Velocity | New issues from all connected projects; pages asked to be imported | No |
| Updates | One row per item, with the direction in words and an arrow | Yes |
| Removed in Product Velocity | As today (label and close) | As today |

- One line above the list says what was already applied here because the tracker owns it, with "show". "In step (n)" is collapsed at the bottom.
- The place (GitHub, Jira, Confluence) is a label on each row and a filter, not a separate section or step.
- One button that says what it will do. Results show on the same rows.
- Nothing is written to a tracker or to Confluence without this preview and the person's press of the button (rule 3). Each Confluence write keeps its own preview token.

## Filtering and triage of new tracker items (Ashu, 2026-12-26; required)
"Create in Product Velocity" must keep the full filtered list, above all for a first sync or a newly connected repository with many items already there. "Filter and choose" opens it inside the Sync window; chosen rows return to the review screen as ticked rows.

- Filters, combinable: search (title, number, label), tracker, type, label, repository or Jira project, status, last activity (age). **Status is new:** the Jira workflow status, or open and closed on GitHub.
- Lists: New, Ignored (with reason, bring back), Already in (re-pull fills empty fields; GitHub only today, parity #365).
- Bulk: select all matching the filter (not only the rows on screen), invert, clear, untick single rows; then add to sync (project and ownership) or ignore (optional reason, undo).
- Kept from today's list: rules for future arrivals, "also ignore future issues like this", sub-issue notes and the offer to ignore sub-issues with their parent.
- It opens by itself when a connection has many undecided items (first sync or new repository).
- Slice 2 does not remove the current new-items step before this list is in the new screen.

## Changes to earlier decisions (confirmed by Ashu 2026-12-26, `docs/decisions/2026-12-26-sync-one-review-screen.md`)
1. An unchosen conflict no longer blocks the button; it stays open for the next sync (`docs/21` section 7 step 5 blocks today).
2. The one button also writes to Confluence (`docs/decisions/2026-11-26-sync-dialog-confluence-and-outgoing-links.md` gives Confluence its own button).

## Faster
- Check initiatives in parallel (today batches of five, one after another).
- Show the list at once from what Product Velocity already knows, then refresh rows. **Check first** that webhooks keep enough of it current.
- Changed items first, with "check everything" as an option.

Built (slice 3): three batches side by side, both trackers side by side, every initiative listed at once by name, edited ones checked first. Found when checking: the webhooks keep no descriptions, so differences cannot be shown from what Product Velocity holds; every initiative is therefore still checked and no "check everything" option is needed.

## Slices
1. Tick boxes on outgoing rows; a create is unticked unless the person selected that row. Today the outgoing list has no tick boxes and, with no rows selected, Sync takes every visible row (found by reading the code).
2. The one screen and one button.
3. Faster checking.
4. Incoming issues, Epics and Confluence creates open in this screen; ignore rules move to Settings.

Built (slice 4): the separate "new issues first" step is gone. New items are a group of the review screen; "Filter and choose" opens the full list (new, ignored, already in, and the epics) in the same window; chosen ones are ticked rows that the one button adds, with an Undo. It opens by itself above 25 new items. Documents asked to be published and pages asked to be imported are unticked rows. The GitHub ignore rules are in Settings, Integrations, GitHub. The Incoming page stays.

Parity: GitHub and Jira together. Jira has no saved ignore rules (it had none before): issue #820. Confluence rows reuse the states of the per-document panel (#803).
