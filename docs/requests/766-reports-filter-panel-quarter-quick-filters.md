---
issue: 766
status: done
logged: 2026-11-30
done: 2026-11-30
link: issue #766
title: Reports use the same Filter panel as the other screens, with more quick filters; "This quarter" and "Next quarter" quick filters everywhere
---
Ashu, 2026-11-30: after moving the Grid, Gantt and Cards to the v2 interface (cosmetic only; navigation and filters consistent across screens), validate that all three still work, and bring the same consistency to the reporting screens: move all the filters into the component with quick filters (Reports may need more quick filters than the other screens), and add "This quarter" and "Next quarter" to the quick filters, where this quarter follows the day we are in.

Done (decision `docs/decisions/2026-11-30-reports-filter-panel-and-quarter-quick-filters.md`):
1. Reports: the filter bar is now the shared `Filter` button and panel (quick filters, a picker per field, Include archived / AI drafts). Thirteen quick filters in five groups. Active filters show as chips in the page header; the status sits inline in v2, as on Cards and Gantt.
2. Grid, Gantt, Cards: two new quick filters, **This quarter** and **Next quarter**, built on two new relative operators for Planned Quarter (`this_quarter`, `next_quarter`) that are read against today's date, so a saved view never goes stale (the same idea as "this week").
3. Validation of the v2 screens: the browser-test harness rendered v2 markup without `data-ux="v2"` (so with v1 CSS); the harness shells now carry it, and the specs that looked for the retired status strip look at the inline status instead.
