---
date: 2026-12-15
by: Claude (decided under "decide, and write it down"; Ashu can reverse it)
---
**Screen load times are measured in the browser and written to the server log as anonymous lines; nothing is stored in the database.** Ashu felt switching between the Grid, Cards, Gantt and Reports was slow and asked for tracking that separates the screen (server render) from the data load.

1. **What is measured**, once per screen opened: `navMs` (click on a link to the new address committing: the server render and its transfer), `dataMs` (the browser fetching the roadmap, with one duration per request under a fixed step name: items, computed, tags, attachments, relations, teams, item_teams, directory, members, github_links, jira_links, jira_epics, projects, crowd), `totalMs` (click, or the start of the load, to a usable screen) and the number of items. `navMs` is empty when the screen was not opened from a link (first load, reload, back).
2. **Where it goes.** The browser sends the record with `sendBeacon` to `POST /api/perf` (signed-in browsers only, 2 KB limit). The route keeps only known screen and step names and finite numbers, and writes one JSON line `{"perf":"screen-load",...}` with `console.log`. Vercel's log search or a log drain reads it; no table, no migration, no RLS. If Ashu wants history and charts in the app, the next step is a table with the same columns, rolled up like `platform.tenant_daily_stats` (2026-12-01-usage-metrics.md).
3. **Privacy.** No account, person, item, document or address appears in a record (the screen is one of four fixed names, else "other"). Rule 8 holds: nothing is counted or ranked per person, and a test pins that unknown fields and names are dropped.
4. **In the app.** Open any page with `?perf=1` to show a small readout of the last loads (screen, total, page, data, slowest request); `?perf=0` hides it. The choice stays in that browser only.
5. **Why not Vercel Speed Insights / a vendor.** It adds a dependency with a cost and a third-party script; it also cannot see the per-request steps of our own data load.

**What was changed alongside, from reading the code (not yet measured on production):** the grid's data load read about fourteen tables one after another from the browser, now all at once; the workspace layout and the page each signed the person in and read their accounts again on every navigation, now once per request; the layout's two header counts ran after its other queries, now in the same batch; and the workspace had no `loading.tsx`, so the old screen stayed frozen until the new one was ready. The `?perf=1` numbers are how to confirm the effect.

**Not done (and why):** Grid, Cards, Gantt and Reports each still load the whole roadmap again when opened. Sharing one loaded roadmap between them is the larger win left, but it changes how edits and undo are held, so it waits for the numbers.
