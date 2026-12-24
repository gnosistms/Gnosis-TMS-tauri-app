# Shared and grouped layers on Projects and Translate

1. Check what the earlier experiments changed and which layers the
   current screens request.
2. In a temporary WKWebView harness, move just the compositing hint.
   Keep the same grouping, rendering code, paint bounds and overscan
   for virtualized expanded projects and Translate.
3. Check the original 33 collapsed headers separately. Compare with
   rendering the full list on a shared layer as an additional control.
4. Validate the measurements and report gaps, variation and limitations.
   Leave application behavior unchanged during this comparison.

## What we knew

The [early comparison](card-drawing-and-editor-measurement.md) requested
one shared layer for the mounted rows on both screens. The [collapsed
Projects test](collapsed-projects-drawing.md) found a benefit with all
33 headers present. Today's collapsed list still uses that approach,
including when it crosses the 120-item virtualization threshold.

The [expanded Projects](expanded-projects-drawing.md) and [Translate
experiments](translate-group-drawing.md) then changed both how rows
entered the document and how WebKit was asked to composite them. The
results favored groups overall, but the before and after runs also had
different overscan. Further, earlier fully mounted controls left the
compositing hint off.

## Isolating the layer placement

The new test uses the current frontend. In the first two conditions
the only CSS difference is which element gets `will-change: transform`.
WebKit decides how to implement the hint. These are requests for
compositing, not measurements of the number of GPU layers.

- **Shared** places the hint on the container of mounted rows and sets
  the groups to `auto`. Both virtual spacers remain outside the container.
- **Grouped** keeps the current separate hint on each mounted group.
  The 300 px transparent shadows stay on the groups in both conditions.
- **Shared without shadows** removes those transparent shadows while
  keeping the same group wrappers and virtual range.
- **Full shared** renders all the rows without virtualization and puts
  one hint on their container, like the long lists on the [other
  pages](other-pages-scroll-audit.md). This changes how much work is
  done up front and during scrolling.

The virtualized cases keep 12 extra project rows or two extra Translate
rows on either side before rounding out to whole groups. Measurements
still use individual rows. The expanded fixture has eight projects with
16 files each. Translate has 180 rows or cues, including a layout that
combines three subtitle cues into one displayed row.

The harness used a 1,485 × 820 macOS WKWebView. It sent pixel wheel
events directly to the test view at roughly 8 ms intervals and captured
only that window. Each case used three round trips from 750 to 2,750
points at 125 points per event. A second pass reversed the order of all
conditions. An early pilot reused the editor height cache. It was excluded
and the harness cleared the cache before each fixture. The checks included
computed styles, mounted counts, initial bounds, completed scroll offsets,
visibility and errors. The app files were unchanged.

## Fast scrolls

Each cell counts frames showing a band of bare background more than
75 points tall over total captured frames. At least 18 of 20 samples
across the list must match its background at every height in the band.
The columns combine both passes.

| Layout | Shared | Grouped | Shared without shadows | Full shared |
| --- | ---: | ---: | ---: | ---: |
| Expanded Projects | 38 / 124 | 4 / 117 | 40 / 124 | 2 / 113 |
| Translate, short text | 16 / 119 | 4 / 117 | 29 / 117 | 3 / 112 |
| Translate, variable text | 19 / 115 | 10 / 110 | 21 / 111 | 4 / 108 |
| Translate, Replace | 15 / 104 | 8 / 104 | 16 / 108 | 3 / 110 |
| Translate, subtitles | 14 / 118 | 1 / 114 | 25 / 115 | 2 / 108 |
| Translate, grouped subtitles | 22 / 113 | 4 / 113 | 19 / 115 | 3 / 110 |
| All Translate layouts | 86 / 569 | 27 / 558 | 110 / 566 | 15 / 548 |

Moving just the hint from the groups to their shared parent raised the
gap rate from 3.4% to 30.6% on expanded Projects and from 4.8% to 15.1%
across Translate. The grouped version had fewer gaps in every layout
when both passes were combined. The fully mounted shared version also
scrolled well, at 1.8% and 2.7% respectively. Differences of a few
frames are too small to establish a consistent winner between full
mounting and grouped virtualization.

The first grouped-subtitle fixture had a 60 px larger estimated spacer
below the mounted rows. This happened with the grouped hint in the main
test and the shared hint in a separate repeat. The nine mounted rows
had the same bounds and scroll endpoints in both cases. The repeat
recorded 13 / 115 frames with gaps on shared and 3 / 116 on grouped.
Those frames are excluded from the table.

## Cost of mounting the full list

A separate Playwright WebKit check timed fixture creation, rendering and
forced layout through the first scrollHeight read. The timer stopped
before waiting for pixels. Each number is the median of six warm runs
with the order varied. Counts are for the initial view at the top.

| Layout | Shared | Grouped | Full shared | Rows mounted, virtual / full | DOM descendants, virtual / full |
| --- | ---: | ---: | ---: | ---: | ---: |
| Expanded Projects | 46 ms | 48 ms | 78 ms | 34 / 136 | 1,410 / 5,632 |
| Translate, short text | 26 ms | 27 ms | 291 ms | 6 / 180 | 1,100 / 32,940 |

For each layout the two virtual versions matched at 32 scroll positions
in a separate round trip with three animation frames to settle per step.
The check compared scroll offsets, scroll heights, mounted row counts
and the bounds of the first and last mounted rows. A MutationObserver
on the items container counted eight batches of changes for each virtual
version, with 68 inserted rows on Projects and 12 on Translate. Full
mounting needed no insertions while scrolling.

This points to a cost in WebKit's painting or compositing when a shared
container changes. Giving stable groups their own hints may let WebKit
reuse the visible content while adjacent groups change. Confirming that
mechanism would require a paint trace.

## Collapsed Projects

A separate faster test used 165-point events, three round trips and two
passes in opposite test order. It covered 0 to 1,815 points for 33
headers and 750 to 2,730 for 150. The current app uses one shared hint
without wrappers. The two experimental middle columns wrap headers in
tens with the same transparent shadows. At 150 headers both round the
virtual range out to whole groups after the usual six rows of overscan.

| Headers | Current | Groups of ten, shared hint | Groups of ten, separate hints | Full shared, no wrappers |
| --- | ---: | ---: | ---: | ---: |
| 33 | 2 / 76 | 5 / 75 | 9 / 80 | Same as current |
| 150 | 15 / 99 | 41 / 102 | 6 / 96 | 3 / 90 |

Keep the simple shared container for the original 33-header case.
For 150 virtualized headers, separate group hints look promising.
The current version had 12 / 48 frames with gaps on one pass and
3 / 51 on the other. It started with 22 mounted headers compared
with 30 for both grouped experiments. The lists in regular use are
smaller, so keep the existing threshold and shared layer for all
collapsed lists.

These synthetic scrolls on one Mac measure visible background gaps.
Real Gnosis VN content, trackpad input and Windows WebView2 remain
untested in this comparison. No application changes were made.
