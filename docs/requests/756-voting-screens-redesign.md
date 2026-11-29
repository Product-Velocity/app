---
issue: 756
status: done
logged: 2026-11-28
done: 2026-11-28
title: Redesign shared voting screens, 4-pill initiative cards, start screens and voter emails
---
Ashu, 2026-11-28: redesign the MoSCoW voting screen and share the layout across all voting methods, start screens and voter emails:
- Fix stretched company logo height in voter emails and remove the duplicate company name text beside the logo in both emails and the voter header when a logo image is present.
- Slim down the bottom bar by removing the top sticky progress bar and extra footer sentence, placing live progress inside the disabled button (`0 of 3 chosen`, etc.) until complete (`Submit my vote` / `Next: duels`).
- Keep scroll position locked in place when clicking choices on any initiative (no jump to top).
- Remove the `"More about this initiative"` toggle so full initiative text is visible immediately, and display four vote-button-coloured pills below each initiative name in order: Business Line, Business Value Type, Business Value (12m run-rate) and Effort.
- Update the start-voting screens (all four methods) and voter invitation/reminder emails to warm, engaging second-person copy, with invitation subject `<firstname>, help us decide what comes first: <alignment session name>`.
