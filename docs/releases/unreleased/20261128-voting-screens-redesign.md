---
bump: minor
type: improved
---
**Redesigned voting screens, initiative pills, start screens and voter emails.** All four voting methods (MoSCoW, 100 coins, ICE sliders and Top 5 with duels) now share a slimmer mobile-first layout: live progress sits directly inside the submit button until complete (`0 of 3 chosen` → `Submit my vote`), clicking choices keeps scroll position locked in place, the "More about this initiative" toggle is replaced by full initiative text and up to four vote-button-coloured pills below each initiative name (Business Line, Business Value Type, Business Value 12m run-rate and Effort, snapshotted via migration `20261128190100_alignment_voter_value_type.sql`), start-voting screens welcome voters with a quick-read guide for each method, and branded voter emails keep the company logo's natural aspect ratio without repeating the company name beside it.
