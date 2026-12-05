# Apply individual AI Review changes

1. Build clickable changes from the editor's structured diff. Pair adjacent deletions and insertions, preserve inline markup and footnote markers, and show “Click to apply this part of the changes.” on each actionable change.
2. Reuse the review Apply save paths for body text, individual footnotes, captions, and grouped subtitles. Validate the displayed comparison before writing, then keep the remaining suggestions available. Keep Apply above the review modes for accepting the whole remaining suggestion.
3. Verify the tooltip, keyboard activation, successive partial saves, and Apply for the remaining changes in the review sidebar.

## Verification

The production build, 3,595 frontend tests, and 26 workflow tests passed. Eight focused tests passed in Chromium and eight in WebKit. They covered clicks on both sides of a replacement, the tooltip, keyboard activation, grouped subtitle edits, and applying the remaining suggestions together.
