---
bump: minor
type: new
---
**Document themes and brand tools for Claude.** Company profile, Brand now takes one PowerPoint and one Word theme file (up to 10 MB each); colours and fonts in them are proposed for an admin to confirm. Claude can read the confirmed brand with `get_brand` (including download links for the theme files) and uses it when it writes slides and documents, can propose a brand with `propose_brand` (an admin still confirms), and has a new `pv-brand` prompt. Migration `workspace_brand_files`.
