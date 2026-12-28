---
date: 2026-12-28
by: Ashu
request: 836
---
**An Approver approves company documents on the Documents page.** Company documents (vision, strategy, north star and others) belong to no initiative, so they never pass a decision gate and nothing in the app could approve them. Initiative documents do not change: they are approved at a gate, nowhere else (`docs/28-DECISION-GATES.md`).

- The person needs the Approver permission and a role that can edit (Creator or Admin). The database already enforced both, and refuses Claude (`PV004`); no migration.
- Approving an AI draft also accepts it. A later change to the text sends the document back to review.
- In the app only an Approver can take an approval back.
