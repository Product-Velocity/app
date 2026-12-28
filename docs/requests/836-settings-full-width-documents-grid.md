---
issue: 836
status: done
logged: 2026-12-28
done: 2026-12-28
title: Settings pages at full width, the same buttons, and Documents as a grid like Members
---
From Ashu (2026-12-28), with screenshots: "Most pages used full width, which is good. Some don't, like Confluence and others. Buttons not always the same. Could the documents list be more like members, with maybe even accept buttons part of the grid?"

Built: every settings and platform page uses `.page-full` (running text and forms keep a readable width); `SettingRow` moved to `components/` and is now the connection card of Jira, GitHub and Confluence; Members, Initiative Groups, the audit pages and Incoming have the shared header; Documents is `documents-grid.tsx`. No database change.

Approve was left out of the first pull request, because `docs/28-DECISION-GATES.md` allowed approval only at a gate. Ashu then decided it the same day ("Add Approve to grid"): an Approver approves company documents here, and initiative documents stay with the gates (`docs/decisions/2026-12-28-approve-company-documents.md`).
