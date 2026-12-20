# Keep editor suggestions responsive during saves

1. Reproduce consecutive edits in Full review, Grammar, Fluency and AI Assistant.
   Use controlled row saves and history reads to cover completions during a press.
2. Separate history refreshes from suggestion rendering. Combine redundant updates,
   keep unchanged controls mounted and avoid moving a pressed control. Preserve the
   existing save queue, actual content changes, permission checks and error paths.
3. Verify the browser regressions on WebKit and Chromium, repeat the timing probe,
   and run the frontend tests and unused export audit before pushing to PR #475.
