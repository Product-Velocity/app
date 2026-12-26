---
issue: 829
status: done
logged: 2026-12-26
done: 2026-12-26
title: Sync screen: clearer sections, summary line, changes per row, the brand's loader
---
From Ashu (2026-12-26), after using the one review screen (#808): it works, but it is not clear what is created new, what is updated and where; some labels are unclear ("In step"); progress could be clearer, with a small animation; checking is slow. Then: rename "In step" to "No updates", do the screen changes first, and use the existing PV icon animation from the brand book.

Built: a summary line with counts that show one section alone; sections named by action and place ("New in GitHub", "Changes going to GitHub and Jira", "New to Product Velocity", "Can't sync", "No updates"); each update row names what changes; a progress bar with a real count and the brand book's Rank loader (after 300 ms, at least 400 ms, with words, still under reduced motion).

Not built yet: the speed-up (ask the trackers only for what changed since the last sync). It changes how sync behaves and needs its own request.
