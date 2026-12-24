# Translate row drawing

1. Save the current frontend and repeat the macOS scroll tests. Check how
   the editor retains rows, measures heights and pins live edits.
2. Compare early painting alone, grouping alone, and both together across
   ordinary rows, long text, Replace and both subtitle layouts. Check
   whether extra mounting costs outweigh improvements in visible gaps.
3. Apply the best supported approach. Protect edits, anchors, deleted
   rows, image updates, row-scoped patches and bounded DOM size.
4. Repeat native scroll, buffer and spacer tests, browser and geometry
   checks, the production build and frontend checks. Record trade-offs.

## What changed

The [Projects experiment](expanded-projects-drawing.md) used a separate
layer for a project containing as many as 24 files. Translate cards are
taller and contain more controls. An editor group contains three adjacent
display rows. A grouped subtitle already counts as one display row.
A deleted section divider still gets its own index.

TanStack tracks the height and key of each row. The initial HTML and live
range calculation both include any pinned row and round out to the same
group boundaries. The live range asks for two extra rows at each edge
before rounding. Chapters with fewer than 25 display rows still render
as a plain list.

The editor keeps the overlapping groups in place, checks the live cards
inside them for patches and measures arriving cards. The grid gap is 24 px
both inside groups and between groups. Two transparent vertical shadows
extend each group's paint bounds by 300 px to give WebKit an opportunity
to paint before the group is visible. The empty spacers remain separate.

## Isolating the effects

A development-only variant compared these choices on macOS WKWebView
using three round trips at 125 points per wheel event. The table counts
captured frames with a band of background more than 75 points tall.
The baseline was run at the beginning and end of each series.

| Variant | Short text | Grouped subtitles |
| --- | ---: | ---: |
| Original editor, both trials combined | 26 / 122 | 18 / 124 |
| Extend the existing shared layer by 300 px | 26 / 60 | 25 / 61 |
| Groups of three, no extra paint area | 19 / 60 | 12 / 60 |
| Groups of three, 300 px extra paint area | 6 / 55 | 6 / 62 |
| Groups of four, 300 px extra paint area | 5 / 60 | 5 / 59 |
| Groups of three, 300 px extra paint area and two rows of overscan | 2 / 58 | 1 / 58 |
| Groups of four, 300 px extra paint area and two rows of overscan | 0 / 59 | 1 / 58 |

In the short-text probe the original window needed 31 updates and
inserted 42 cards. With three cards per group and two rows of overscan
it needed 16 updates and inserted 36 cards. It did mount more rows at
once, nine at the starting position compared with five. The longest
single update in that trial rose from about 5 ms to 10 ms. Three-card
groups limit that burst and the cost of loading illustrations. More
overscan did not reliably help.

## Checking the top row

The extra controls made the previous anchor search read positions above
the viewport more often. Over the same 35 steps down and back at 120 px,
the original editor made 140 position reads, while the first grouped
version made 283 in WebKit and 295 in Chromium. The final version checks
the first visible index reported by TanStack against the live card.
Only a card that actually crosses the top edge is accepted immediately.
A gap, a missing row, a divider or an out-of-date estimate still uses the
existing search in document order.

With that check the two engines each reported 134 anchor reads and
30 height reads for 30 inserted cards. The previous editor inserted and
measured 28 cards. Position reads and height reads are counts of calls.
They need not each cause a layout.

## Matched rerun

The [native test procedure](virtualized-pages-scroll-audit.md) uses a
1485 × 820 macOS WKWebView with synthetic chapters, repeating a 2,000
point path down and back three times at each speed. As in the Projects
rerun, the test window reported itself visible to WebKit. An earlier
capture stopped delivering frames when the display slept. The interrupted
series was discarded and the replay ran with display sleep inhibited.

The comparison below repeats the five Translate fixtures in forward and
reverse order, combining two runs per layout on each version. Results
are captured frames showing gaps over total captured frames. The frame
counts vary on the same Mac and cannot establish frame rate.

| Layout | 40 pt before | 40 pt after | 125 pt before | 125 pt after |
| --- | ---: | ---: | ---: | ---: |
| Translate, short text | 0 / 341 | 0 / 345 | 15 / 121 | 1 / 114 |
| Translate, variable text | 1 / 336 | 0 / 340 | 5 / 112 | 4 / 116 |
| Translate, Replace | 0 / 336 | 0 / 335 | 5 / 118 | 9 / 113 |
| Translate, subtitles | 0 / 340 | 0 / 340 | 12 / 118 | 2 / 116 |
| Translate, grouped subtitles | 0 / 340 | 0 / 341 | 17 / 119 | 1 / 118 |

At the fastest speed the combined Translate counts changed from 54 / 588
to 17 / 577. The largest improvements were in short text and the two
subtitle views. The variable-length text result was close. Replace
produced more gaps in this particular comparison.

## Whole-suite rerun

A separate run exercised both Projects fixtures and all five Translate
views at 16, 40 and 125 points per event. The last column counts frames
showing the explicitly colored spacer in another fast run. A colored band
proves that part of the placeholder reached the viewport. Without that
band, there can still be a delay in painting an existing layer.

| Fixture | 16 pt | 40 pt | 125 pt | Red spacers at 125 pt |
| --- | ---: | ---: | ---: | ---: |
| Projects, 150 collapsed headers | 0 / 432 | 0 / 174 | 2 / 64 | 0 / 60 |
| Projects, 8 × 16 files | 0 / 448 | 0 / 173 | 2 / 60 | 0 / 63 |
| Translate, short text | 0 / 450 | 0 / 180 | 1 / 64 | 0 / 62 |
| Translate, variable text | 0 / 448 | 0 / 178 | 1 / 56 | 0 / 60 |
| Translate, Replace | 0 / 453 | 0 / 178 | 2 / 58 | 0 / 61 |
| Translate, subtitles | 0 / 447 | 0 / 177 | 3 / 59 | 0 / 63 |
| Translate, grouped subtitles | 0 / 451 | 0 / 183 | 0 / 62 | 0 / 66 |

Across Translate, this gave 0 / 2,249 at 16 points, 0 / 896 at 40 and
7 / 299 at 125. There were no qualifying red bands. The separate test
with 33 collapsed projects, six round trips and 165 point steps showed
0 / 90 blank frames with their shared layer and 5 / 98 with it disabled.

### Wider buffers and full lists

The wider buffer triples the extra rows requested at each edge before
rounding to groups. That takes Translate from two to six, collapsed
Projects from six to 18 and expanded Projects from 12 to 36. Fully
mounted controls use their normal ungrouped list without a layer hint.

| Layout | Step | Chosen buffer | Triple buffer | Fully mounted |
| --- | ---: | ---: | ---: | ---: |
| Projects, 150 collapsed headers | 40 | 0 / 174 | 0 / 184 | 0 / 184 |
| Projects, 8 × 16 files | 40 | 0 / 173 | 0 / 184 | 7 / 194 |
| Translate, short text | 40 | 0 / 180 | 0 / 177 | 7 / 152 |
| Projects, 150 collapsed headers | 125 | 2 / 64 | 14 / 63 | 0 / 62 |
| Projects, 8 × 16 files | 125 | 2 / 60 | 4 / 65 | 32 / 68 |
| Translate, short text | 125 | 1 / 64 | 4 / 57 | 18 / 53 |

### Replace follow-up

Because the mixed comparison showed more gaps in Replace, the old
and new editors also ran Replace in isolation at 125 points per step.
The first attempt at this extra comparison loaded the old JavaScript
with the new stylesheet. It was discarded. The saved frontend was
then served from its own directory, and the original shared layer
was verified in the recorded setup for each baseline run.

The short route combines three separate runs. The longer one covers
8,000 points in each direction and reverses the order of the two versions.
Each run includes three round trips. Spacer counts use separate passes.

| Route | Baseline | Grouped | Red spacers before | Red spacers after |
| --- | ---: | ---: | ---: | ---: |
| 2,000 points | 21 / 189 | 7 / 173 | 3 / 61 | 0 / 56 |
| 8,000 points | 8 / 233 | 2 / 229 | 15 / 228 | 0 / 222 |

Both standalone routes favored grouping. The difference in the initial
mixed run did not reproduce consistently. These samples do not establish
that Replace will always benefit.

## Verification

- All 3,665 frontend tests, 26 workflow tests and 143 selected Playwright
  tests passed. The browser runs used WebKit and Chromium and covered
  row edits, focus, images, subtitle grouping, navigation, scroll
  restoration and the final partial group. Native Windows WebView2
  remains untested.
- All 20 threshold checks passed across the two engines. Projects
  switched at 120 entries and Translate at 25 display rows, including
  filtered and grouped subtitle lists. No gaps remained after settling.
  A separate 56,742 range and pin checks passed.
- At widths of 800 and 1,485 px, toggling the transparent shadows at
  six positions left hit testing, scroll size and the 24 px gaps intact.
  At a fixed scroll offset across a group boundary, card positions
  and dimensions matched the old editor. WebKit screenshots matched
  pixel for pixel. In Chromium, at most 0.53% of pixels differed by
  more than five levels in any color channel. After jumping to the
  fourth row, all visible rows shifted together by at most 0.625 px
  relative to the original editor.
- The production build passed with the existing chunk size warning.
  ESLint reported the existing unused `editorReplace` parameter. The
  unused-code audit still fails with identical output to the earlier
  run (348 files, 31 exports and one configuration hint).
