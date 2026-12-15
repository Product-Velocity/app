---
bump: patch
type: improved
---
**Faster switching between the Grid, Cards, Gantt and Reports.** The roadmap's data is now read in one parallel batch instead of about fourteen requests one after another, sign-in checks run once per page instead of twice, and a loading skeleton appears the moment you click a tab. Open any page with `?perf=1` to see a small readout of how long each screen took (page, data and the slowest request); the same anonymous timings are written to the server log.
