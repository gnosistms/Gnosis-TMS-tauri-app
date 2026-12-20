# Apply individual AI Review changes

## Individual edits inside formatted passages

1. Reproduce independent replacements in long italic, bold and underlined
   footnotes. Check the text saved by a single click and the remaining edits.
2. In the review diff, compare the contents of matching formatting elements
   separately while retaining their original tags. Keep changes to the markup
   itself, links, ruby annotations and moved footnote markers safe. Leave
   conflict resolution unchanged.
3. Verify nested formatting and partial acceptance with unit tests. Exercise
   the Fluency sidebar in WebKit and Chromium and run the project checks.

All six long-footnote browser cases failed before the fix and passed
afterward. The tests check the saved note after clicking an insertion,
clicking a deletion and applying the remaining changes. All 30 selected
browser cases, 3,650 frontend tests, 26 workflow tests and the production
build passed. The unused-code report was unchanged.

## Original plan

1. Build clickable changes from the editor's structured diff. Pair adjacent deletions and insertions, preserve inline markup and footnote markers, and show “Click to apply this part of the changes.” on each actionable change.
2. Reuse the review Apply save paths for body text, individual footnotes, captions, and grouped subtitles. Validate the displayed comparison before writing, then keep the remaining suggestions available. Keep Apply above the review modes for accepting the whole remaining suggestion.
3. Verify the tooltip, keyboard activation, successive partial saves, and Apply for the remaining changes in the review sidebar.

## Verification

The production build, 3,595 frontend tests, and 26 workflow tests passed. Eight focused tests passed in Chromium and eight in WebKit. They covered clicks on both sides of a replacement, the tooltip, keyboard activation, grouped subtitle edits, and applying the remaining suggestions together.
