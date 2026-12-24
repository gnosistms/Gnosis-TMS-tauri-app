# Expanded project scrolling

1. Save the current implementation as the comparison. Measure cold and
   repeated scrolls, split row creation and layout costs, and isolate file
   controls and painting in the native WebKit fixture.
2. Test targeted changes with matching loads. Keep the approach that
   reduces missing content without compromising interaction, scroll
   anchoring, or the mounted row limit.
3. Repeat the native matrix, buffer and spacer controls, browser and
   threshold checks, and frontend verification. Record results and limits.

## Where the time went

The starting point was the six-row buffer and shared layer in the
[previous drawing test](card-drawing-and-editor-measurement.md). A short
file row occupies about 48 points. Scrolling 2,000 points down and back
three times brought 231 rows into the window in two instrumented stress
runs. Generating the HTML took 8–10 ms in total. Removing old nodes and
parsing new ones took 38–45 ms. Updating spacers, measuring and laying
out the new rows took another 63–85 ms. These are elapsed times inside
the window update, excluding later painting and composition.

Removing selects or SVGs in the test fixture still left gaps in 29 / 64
and 30 / 64 captured frames respectively. Even replacing all file actions
with an empty area of the same height left 21 / 62. The real controls,
selection behavior and visual styles are preserved.

## Where to draw the boundaries

With eight projects of 16 files, the first comparison found gaps in
37 / 67 frames for individual row patches. Rounding the range to whole
projects on a shared layer gave 35 / 66. Mounting a whole project in
a stable wrapper with its own compositing hint gave 20 / 58. Keeping
detached wrappers in a cache gave 19 / 63, too little evidence to justify
holding onto extra controls. These were exploratory runs at 125 points
per step. Repeated counts vary.

For 24 files, grouping each header with its files gave 8 / 59 frames
with gaps, compared with 17 / 60 for groups of 13 rows and 28 / 61 for
individual rows. With 300 files, a single project was smooth to scroll
within once fully mounted, but crossing the boundary mounted 602 rows
including 1,200 selects. A single update took up to 133 ms. Splitting
the project into groups of 16 rows brought that peak down to 9 ms and
left 48 rows mounted at the start of the same trip.

## Painting the next group

TanStack still tracks each row's height and key. Its range extractor
extends the mounted window to stable project boundaries. Each group
contains up to 25 items, combining small adjacent projects where they
fit. Longer projects advance 16 rows at a time until the remaining rows
fit. The controller only adds and removes entire wrappers. A row's group
and position inside it are known, so measuring an arriving file no longer
requires a selector search through all the controls.

Grouping alone had a drawback. Over 8,000 points down and back through
24-file projects, it reduced the number of window patches from 206 to 24
and time in spacer updates, measurement and layout from 163 to 71 ms.
But 7 / 339 frames had gaps at 40 points per step where previously there
were none. Even retaining two additional groups, enough to eliminate
every DOM patch over a shorter repeated path, left visible gaps at speed.
A separate diagnostic with red spacers found bare background without
any red bands. This is consistent with WebKit delaying work on a layer
whose edge has yet to reach the viewport.

Extending the paint bounds of each group improved the result. Tests with
negative margins and matching padding, a transparent outline, and two
transparent vertical shadows all removed the 40-point gaps in the
eight-project comparison. The shadows leave layout, hit testing and
the horizontal bounds alone. They are a rendering hint and WebKit can
change how it handles them.

The chosen CSS uses two fully transparent shadows offset by 300 px
vertically. The layer still covers the same controls and no extra rows
are created by the CSS. With those shadows, two round trips at 125 points
per step showed 0 / 59 gaps for 16 files, 0 / 59 for 24 files and 2 / 54
for 300 files. All three cases had zero gaps at 40 points per step.
The controller requests 12 rows of overscan on each side before rounding
out to whole groups. Collapsed headers retain six. Lists below 120 items
remain fully mounted.

## Repeat of the native tests

These tables count captured frames with a gap over 75 points, divided by
total captured frames. The [native audit](virtualized-pages-scroll-audit.md)
describes the 1485 × 820 macOS WKWebView fixture and the three round trips
per speed. As in the previous rerun, the test window reported itself
visible to WebKit. The red spacer column comes from a separate diagnostic
run that colored the empty spacers. It counts only the red bands.

| Fixture | 16 pt | 40 pt | 125 pt | Red spacers at 125 pt |
| --- | ---: | ---: | ---: | ---: |
| Projects, 150 collapsed headers | 0 / 651 | 0 / 271 | 0 / 108 | 0 / 93 |
| Projects, 8 × 16 files | 0 / 588 | 0 / 217 | 1 / 87 | 0 / 76 |
| Translate, short text | 0 / 628 | 0 / 285 | 2 / 86 | 3 / 85 |
| Translate, variable text | 0 / 570 | 0 / 253 | 5 / 86 | 4 / 91 |
| Translate, Replace | 0 / 634 | 0 / 253 | 6 / 81 | 0 / 91 |
| Translate, subtitles | 0 / 592 | 0 / 252 | 0 / 98 | 0 / 100 |
| Translate, grouped subtitles | 0 / 629 | 0 / 221 | 10 / 85 | 5 / 99 |

In the marked run, five expanded Projects frames still showed plain
background. No red bands were detected for this fixture. The test can
confirm a visible spacer but cannot rule out every late paint or mount.

### Buffer and full-list controls

The wider buffer triples the row count on each side before grouping, from
12 to 36 for expanded lists, six to 18 for collapsed lists, and one to
three for Translate. The fully mounted controls use the original ungrouped
layout without the layer hint. That comparison changes both the DOM and
the compositing strategy.

| Layout | Step | Chosen buffer | Triple buffer | Fully mounted |
| --- | ---: | ---: | ---: | ---: |
| Projects, 150 collapsed headers | 40 | 0 / 271 | 0 / 241 | 0 / 252 |
| Projects, 8 × 16 files | 40 | 0 / 217 | 0 / 263 | 7 / 176 |
| Translate, short text | 40 | 0 / 285 | 0 / 264 | 5 / 182 |
| Projects, 150 collapsed headers | 125 | 0 / 108 | 12 / 84 | 2 / 91 |
| Projects, 8 × 16 files | 125 | 1 / 87 | 2 / 77 | 39 / 72 |
| Translate, short text | 125 | 2 / 86 | 20 / 100 | 21 / 65 |

The separate 33-header test made six round trips at 165 points per step.
This time both the shared layer (0 / 134) and the control with the hint
disabled (0 / 131) avoided blank bands. Results varied even on unchanged
screens. This pass changes only the rendering of virtualized lists with
expanded projects.

### Matched expanded-project comparison

A snapshot from before this change ran in the same native fixture with the
same inputs. Both runs included a second pass of the eight-project layout,
a 120-project layout with 24 files each, 20 glossary choices, and three
projects with 300 files each. The last case starts at scroll offset 13,300
to approach the next project. The two ordinary 16-file passes are combined.

| Layout | 40 pt before | 40 pt after | 125 pt before | 125 pt after |
| --- | ---: | ---: | ---: | ---: |
| 16 files, two passes | 0 / 507 | 0 / 501 | 53 / 171 | 3 / 163 |
| 24 files | 0 / 256 | 0 / 255 | 31 / 82 | 4 / 80 |
| 16 files, 20 glossaries | 0 / 273 | 0 / 242 | 6 / 95 | 3 / 79 |
| 300 files, within a project | 0 / 270 | 0 / 265 | 5 / 98 | 1 / 93 |
| 300 files, near the next project | 0 / 300 | 0 / 263 | 30 / 87 | 0 / 97 |

The lengths of the missing bands also decreased in the two ordinary
16-file passes. The largest was 547 points before and 152 after. These
tests used synthetic projects on one Mac. They measure background gaps
in presented frames, which cannot establish the frame rate or predict
performance on the live Gnosis VN data or in Windows WebView2.

## Verification

In both Chromium and WebKit, the 35-step scroll down and back inserted
170 project rows and measured 170. The previous window inserted 163.
The improvement comes from fewer separate updates and earlier painting,
even when the number of individual rows inserted is slightly higher.
Translate still measured 28 inserted rows and read 140 anchor positions.
All 20 checks on either side of the Projects and Translate virtualization
thresholds passed.

At widths of 800 and 1,485 pixels, toggling the transparent shadows left
row positions, scroll dimensions and pointer targets unchanged at six
positions including both ends of the list. Screenshots spanning a project
boundary showed identical row positions with grouping on and off. Colors
differed slightly with compositing. The single-file screenshot matched in
WebKit and differed in 107 of 354,532 pixels in Chromium. The editor and
marker screenshots matched in both browsers.

The production build retained the transparent shadows and emitted the
existing bundle size warning. All 3,661 frontend and 26 workflow tests
passed. ESLint passed on the Projects changes. The unused code audit
returned the same report as before, with 348 unused files and 31 unused
exports.

All 119 targeted Playwright cases passed, including the previous 70 cases
and the new coverage for retaining controls across group changes, bounding
the DOM for a 300-file project and restoring a file after navigation.
The Vietnamese Telex test uses Chrome DevTools Protocol and ran only in
Chromium. The other cases ran in both Chromium and WebKit.
