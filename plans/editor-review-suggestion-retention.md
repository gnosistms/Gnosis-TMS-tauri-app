# Retain Review tab suggestions

1. Keep both review modes available beside completed results. Compare unapplied suggestions with the current translation when the user edits.
2. Store completed results locally for the signed-in account, team, project, file, row, and language. Replace a result when another review succeeds and clear it when applied. Keep grouped subtitle reviews tied to their original cues.
3. Exercise replacement, editing, navigation, persistence, and Apply through the review flow and browser editor. Verify that footnote corrections still target the correct markers.

## Verification

Chromium and macOS WebKit exercised both review modes, successive edits, and switching between two files that share row IDs. Returning to the first file restored its latest suggestion, and Apply saved it. Grouped subtitle checks covered editing before Apply, blank cues, and footnote corrections. The tests used a mock AI provider.

All 3,577 frontend tests and 26 workflow tests passed. The production build passed. The unused-code audit matched the pre-change output.
