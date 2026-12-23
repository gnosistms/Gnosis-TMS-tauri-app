# Keep long chapters responsive while scrolling

1. Measure a full pass down and back through a local fixture matching the
   chapter's multilingual text and image distribution. Track frame delays,
   mounted rows and repeat preview mounts.
2. Limit work during scrolling to the changing part of the virtual window.
   Preserve row edits, focus and undo, layout invalidation, glossary highlights
   and the existing scroll anchor and resize compensation rules.
3. Cover repeat scrolling and image reuse with browser regressions. Compare
   the same workload before and after, then run editor, build and unit checks.

## Findings

The first benchmark used three languages, 216 active rows, 49 deleted rows
and 22 image positions from the local chapter. It substituted 3200 × 2400
JPEGs for network images. On the upward pass the old renderer mounted 746
cards and generated 85 preview load events in both WebKit and Chromium.

There was also a timing-dependent failure. The virtualizer put a layout
anchor in the shared pending slot before checking whether wheel input had
superseded it. Refusing the restore left that row pinned. Because the DOM
range spans the first and last requested index, jumping to the bottom then
mounted all 120 rows in a separate browser regression. Keep the layout pin
local to the render and check the scroll generation before selecting rows.

## Results

The moving window now preserves overlapping cards and renders one extra
row on either side. It reuses the chapter model until an input changes.
Image loads that keep the same row height skip the layout restore.

On the return to the top, using 350 px steps and two animation frames per
step, both engines showed the following changes.

| Measurement | Before | After |
| --- | ---: | ---: |
| Cards mounted over the pass | 746 | 234 |
| Preview load events | 85 | 22 |
| Most cards present at once | 4 | 6 |
| Samples with an empty viewport | 0 | 0 |

The separate wheel-during-load test leaves fewer than ten cards mounted
at the end of the 120-row chapter. The benchmark used local test images
and a fixture glossary. It does not measure network latency or native
Windows WebView2 performance.

## Review follow-up

1. Reproduce a delayed image loading entirely above the viewport and a
   save returning a merged caption and a different author in browser tests.
2. Let the virtualizer compensate for changes above the viewport exactly once.
   Refresh the affected row on save while preserving active edits and previews.
3. Run both regressions, the related editor suites and the chapter benchmark
   in Chromium and WebKit. Check the unit suite and production build.

The wider suite exposed another retained-card update in grouped subtitles.
An update to a non-leading fragment could reach the patcher with the member
ID and miss the displayed group. Resolve member IDs before deduplicating
patches and assert that the existing test actually patched the visible card.

The delayed-image regression reproduced an 82 px shift before the fix.
The test now verifies that the offscreen card shrinks and the visible row
stays within 1 px. Save tests cover the merged caption, the displayed author,
unchanged preview identity and load count, and focus under an active search.
All 24 focused tests passed in each engine. A repeat of the chapter benchmark
after the fixes matched the return-pass counts above in both engines.
