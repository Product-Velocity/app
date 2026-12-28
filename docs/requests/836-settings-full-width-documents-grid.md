---
issue: 836
status: done
logged: 2026-12-28
done: 2026-12-28
title: Settings pages at full width, the same buttons, and Documents as a grid like Members
---
From Ashu (2026-12-28), with screenshots: "Most pages used full width, which is good. Some don't, like Confluence and others. Buttons not always the same. Could the documents list be more like members, with maybe even accept buttons part of the grid?"

Built: every settings and platform page uses `.page-full` (running text and forms keep a readable width); `SettingRow` moved to `components/` and is now the connection card of Jira, GitHub and Confluence; Members, Initiative Groups, the audit pages and Incoming have the shared header; Documents is `documents-grid.tsx`. No database change.

Not built on purpose: an Approve button in the grid. `docs/28-DECISION-GATES.md` says a document is approved at a gate and nowhere else, so the grid offers Accept (an AI draft becomes the person's own) and Draft or In review only. An approved document keeps its status.
