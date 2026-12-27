---
issue: 833
status: done
logged: 2026-12-27
done: 2026-12-27
title: Redesign Connect an AI assistant, Company profile, Confluence, Documents and Access settings
---
From Ashu (2026-12-27), after the list of pages that could use the Account redesign: "do also 1 to 5 above", then "pr and merge when done".

Built: one header (`components/settings-header.tsx`) and one line per setting (`SettingRow`) on all five pages; sections have their own address (`?tab=`), the first one keeps the page's old address, and `#brand` links still open the brand. No database change, and no change in who may do what.

Changed on purpose: the two AI switches are one button each instead of a tick box and Save; everyone's connections sit under Workspace rules, which only admins see; Confluence's permission names moved under "Technical details".
