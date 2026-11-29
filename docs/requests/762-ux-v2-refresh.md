---
issue: 762
status: done
logged: 2026-11-29
done: 2026-11-29
link: issue #762
title: Modernized v2 workspace UX as default, with v1 preserved at /v1
---
Ashu, 2026-11-29: reviewed before/after visual design mockups across Grid, Cards and Gantt (keeping all features, labels and keyboard shortcuts intact while supporting multi-tenant Company profile main and supporting brand colours), refined the options across six mockup rounds, and asked to ship the chosen v2 UX as the default while keeping the previous v1 UX available at `/v1`.

Decisions from Ashu (`docs/decisions/2026-11-29-ux-v2-and-v1-url.md`):
1. **Default v2 UX + `/v1` preservation:** `productvelocity.app` workspace routes (`/portfolio`, `/cards`, `/gantt`, `/w/{account}/...`) render `v2` (`data-ux="v2"`); `/v1` and `/v1/...` render the preserved `v1` UX (`data-ux="v1"`).
2. **Roomier single-line top 3 rows with `⋯` overflow:** Top bar (`52px`), view/filter sub-bar (`42px`), and universal action bar (`47px`) never wrap onto a second line on desktop; overflow tabs and tools move into `⋯` (`OverflowBar`).
3. **Consistent toolbar & status controls:** `Filter`, `Columns`/`Card fields`, `Group by`/`Swimlanes` and `FoldAllButton` sit on the left; `Search initiatives` sits immediately left of `Export` on the right, followed by inline autosave status and `[↶][↷][↻]` across Grid, Cards and Gantt.
4. **Grid hierarchy & balanced colour coding:** Single unbroken `#FFFFFF` surface across every cell of an Initiative row; distinct L0 (`#E9EEF5`) and L1 (`#F1F4F9`) group bands; whisper-quiet `#F8FAFC` linked issue rows with continuous multi-depth CSS trunk/elbow rails and hover-only key underlines; soft indigo tonal `Must`, teal-outlined `Phase`, colored-dot + text read-only `Build Status`, quiet `Tracker Status` chip, and solid `--brand` `Actions`.
5. **Multi-tenant Company profile colours:** Confirmed `workspace_brand` (`use_in_app = true`) main and supporting colours flow into `.shell` through WCAG AA `derivePalette()` + `appVars()`, while semantic health colours stay fixed.
