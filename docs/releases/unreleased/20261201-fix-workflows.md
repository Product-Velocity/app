---
bump: patch
type: fixed
---
**Fix the Migration gate and the nightly browser tests.** The Migration gate workflow file was not valid YAML (an unquoted colon in a step name), so GitHub could not run it; it is quoted now. The nightly browser tests failed before running anything because `ubuntu-latest` is now Ubuntu 26.04, which Playwright 1.56 cannot install a browser on; the job is pinned to Ubuntu 24.04.
