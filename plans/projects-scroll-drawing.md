# Projects page scrolling and background draws

Gnosis VN has 33 cached projects, with up to 48 files in a project. The page
used to switch to virtualization at 60 flattened rows. A few expanded
projects can change which scroll path is active.

1. Measure scrolling, anchor reads, DOM changes and background render cost on
   synthetic collapsed, partially expanded and very large lists in WebKit and
   Chromium. Keep real project data out of fixtures.
2. Reduce work during scrolling and background refreshes, keeping native
   scrolling for modest lists where measurements support it. Preserve anchored
   navigation, live controls, query ownership and bounded DOM for large lists.
3. Cover the observed problems with browser regressions and verify both scroll
   paths, refresh completion and expand/collapse. Repeat the measurements and
   run the frontend checks.

## Changes

- Keep fewer than 120 rows mounted. A resize observer tracks their layout,
  including wrapping and notices. Scroll events use binary search over those
  positions to keep the per-team anchor current.
- For longer lists, use the virtualizer's first and last items and total size
  to set spacers. Avoid walking the whole list each time an edge row changes.
- Skip the full HTML comparison during background progress. At completion the
  existing render key still covers all rows. Only a mounted export needs the
  separate comparison of the page and the dialog.

## Measurements

The synthetic probe used 33 projects, four glossary options, a 1440 × 900
viewport at 2× scale and 48 steps of 190 px, reversing at the ends. Every
fourth step requested a background render during refresh. Counts below
exclude initial mount. Frame gaps are illustrative headless WebKit results,
not a measure of native trackpad latency.

| Expanded files | Row measurements before → after | Insertions before → after | WebKit p95 frame gap before → after |
| --- | --- | --- | --- |
| 0 | 586 → 0 | 0 → 0 | 35 → 37 ms |
| 20 | 1,216 → 0 | 0 → 0 | 35 → 34 ms |
| 48 | 188 → 0 | 140 → 0 | 44 → 34 ms |
| 75 | 193 → 0 | 145 → 0 | 55 → 34 ms |

With 660 expanded files, the list stayed virtualized and the median cost of
an in-progress background render fell from 15 ms to under 1 ms in WebKit.
The final check for changed content still depends on the expanded list size.

## Verification

- All 3,650 frontend and 26 workflow tests passed. The production frontend
  build, targeted ESLint and whitespace checks passed. The unused-code audit
  had the same findings in isolated copies with and without the change.
- All 74 Chromium Projects and export cases and 18 WebKit scrolling cases
  passed across runs. A live development reload interrupted three checks,
  which passed in both engines using an isolated server.
- Native Tauri trackpad scrolling and Windows WebView2 were not tested.
