---
issue: 787
status: done
done: 2026-12-02
logged: 2026-12-02
link: issue #787
title: Brand by plan: the platform owner decides app and voting use
---
Ashu, 2026-12-02: the Brand stays in Company profile (admin sets and confirms); Word and PowerPoint files are brand sources and, mainly, templates for documents Claude generates (already built); whether the brand may be used for the interface and/or voting is the platform owner's decision through the plan. Decision and build plan: `docs/decisions/2026-12-02-brand-by-plan.md`. Built 2026-12-02: keys `branding_app` and `branding_voting` read where the brand is used (interface, voting pages, voter screens and emails), switches show "Not part of your plan" and keep their value, template wording, tests. No migration. The console editor for the keys is request #790.
