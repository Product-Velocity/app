---
issue: 758
status: done
logged: 2026-11-28
done: 2026-11-28
title: Redesign alignment session setup into numbered steps, fix inputs, add combined open & invite, and improve mailing composer
---
Ashu, 2026-11-28: fix the alignment session setup page and the write-invitation/send page:
- Fix broken input positioning and nested borders (`textarea` base styles, `.field` labels above inputs, `fieldset.stack` reset, multi-line checkbox alignment).
- Replace the long single-scroll page with numbered steps (`1. Setup`, `2. Preview`, `3. People & launch`, plus `4. Results` once open) and a compact status header.
- Keep the 4 initiative pill checkboxes (`Business Line`, `Business Value Type`, `Business Value (12m run-rate)`, `Effort`) and remove any leftover `"More"` wording.
- Fix launch ordering with a combined `Open session & write invitation…` button once participants are added, and redesign `/alignment/[id]/mail/[mid]` with a side-by-side live branded email preview, placeholder insertion, automatic saving of edits on confirm, and an inline `Open session, confirm and send` button when opened on a draft session.
