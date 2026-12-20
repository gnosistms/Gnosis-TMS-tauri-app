# Faster individual Review edits

1. Build the sidebar from the same filtered editor model as the full screen. Skip row and preview HTML generation during sidebar-only renders. Keep the existing synchronous focus and scroll handling.
2. Use the normal save renderer for individual Review edits. Preserve the applying state, row updates, pending history, error reporting and remaining suggestions. Keep whole-review and grouped subtitle saves unchanged.
3. Cover sidebar output and partial saves with regression tests. Run the frontend suite and focused browser checks, including keyboard navigation, rapid clicks, and pending saves. Repeat the WebKit timing measurement with the mock write paused.

## Verification

The production frontend build, 3,610 frontend tests, and 26 workflow tests passed. The launcher checks required local server access. The unused-code audit reported findings outside the changed files.

The 53 selected browser cases passed in WebKit and Chromium across the initial run and focused reruns. The two-click test uses mouse clicks to check that the editor retains focus. The tone menu test uses Option-Tab for button navigation on macOS WebKit. Three repeats of all three Fluency checks passed in each browser. Additional checks covered saving during a tab switch and a simulated write failure.

The first version also suppressed sidebar redraws during a partial save. An isolated WebKit comparison with 40 clicks per configuration measured a median saving of 6 ms on 50 rows and 10 ms on 500 rows. We removed that extra callback logic and kept the shared sidebar model that avoids building hidden previews and row HTML.
