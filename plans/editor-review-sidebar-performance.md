# Faster individual Review edits

1. Build the sidebar from the same filtered editor model as the full screen. Skip row and preview HTML generation during sidebar-only renders. Keep the existing synchronous focus and scroll handling.
2. During an individual Review edit, let the final sidebar render show the remaining suggestions and the pending save together. Preserve the initial applying state, row updates, save queue, error reporting, and later history updates. Keep whole-review and grouped subtitle saves unchanged.
3. Cover sidebar output and partial saves with regression tests. Run the frontend suite and focused browser checks, including keyboard navigation, rapid clicks, and pending saves. Repeat the WebKit timing measurement with the mock write paused.

## Verification

The production frontend build, 3,610 frontend tests, and 26 workflow tests passed. The launcher checks required local server access. The unused-code audit reported findings outside the changed files.

The 53 selected browser cases passed in WebKit and Chromium across the initial run and focused reruns. The two-click test uses mouse clicks to check that the editor retains focus. The tone menu test uses Option-Tab for button navigation on macOS WebKit. Three repeats of all three Fluency checks passed in each browser. Additional checks covered saving during a tab switch and a simulated write failure.

In a 500-row WebKit fixture, the median time from a click until the remaining changes were interactive fell from 56 ms to 20.5 ms over ten clicks per version. The mock write was paused. Sidebar renders before the next click fell from five to two, and the hidden preview was no longer built.
