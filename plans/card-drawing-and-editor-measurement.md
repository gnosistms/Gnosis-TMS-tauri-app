# Projects and Translate drawing costs

The [first audit](virtualized-pages-scroll-audit.md) found two sources of
missing cards. Native scrolling can outrun both the virtual list's mounted
window and WebKit's drawing of rows already in the document. This follow-up
separates the costs of building a row, measuring it and displaying it.

## What costs time

The initial file row contained 52 descendant elements, including 23 SVG
elements and 11 select or option elements. A two-language editor row
contained 205 descendant elements, including 50 buttons and 80 SVG elements.
Some controls are hidden until a field is active. They still cost time to
parse and create when a row enters the window.

A temporary browser probe inserted ten copies of the same row into an
offscreen container and read its height to force layout. Each variant ran
16 times. These are approximate WebKit costs per row for parsing and layout.
They exclude painting and the application's generation of the HTML.

| Original markup | With controls | Without SVGs | Without selects |
| --- | ---: | ---: | ---: |
| Project file | 0.63–0.66 ms | 0.46 ms | 0.41 ms |
| Editor row | 1.52–1.70 ms | 0.89 ms | No selects |

The omissions were temporary diagnostics. All controls remain available.
Project file icons combine strokes into one path per action. Translate
defines its three marker masks once per editor, avoiding repeated SVG
subtrees and duplicate IDs when adding rows. Rows and history use the same
masks. Most of a file row is controls, and a flick can bring in several file
rows at once.

## Native drawing experiments

With the original code at 80 points per step, flattening backgrounds and
removing shadows, rounded corners and clip paths left gaps in 52 / 62 frames
for expanded files and 18 / 63 for text. The two unchanged runs produced
52 / 59 and 48 / 57 for files, 11 / 63 and 18 / 65 for text. This gave little
reason to strip out the visual styling.

The more effective change was a single `will-change: transform` hint on
the mounted rows. The tall empty spacers and individual cards stay outside
the promotion request. WebKit decides how to composite the rows. With
this hint, the original markup and the same 80 point steps, overscan had
opposite effects depending on the list.

| Layout | Original buffer | Three times as many extra rows |
| --- | ---: | ---: |
| Projects, headers | 4 / 89 | 0 / 93 |
| Projects, open files | 56 / 93 | 23 / 92 |
| Translate, short text | 0 / 89 | 15 / 87 |

Six short rows on each side give Projects about 300 points of extra
coverage. A single editor card already covers roughly that distance.
Translate stays at one extra row. These settings leave the virtualization
thresholds unchanged. The 33 collapsed Gnosis VN projects still use the
[fully mounted header treatment](collapsed-projects-drawing.md).

## Editor measurements

Translate now measures all cards on initial layout and forced refresh, then
only new cards in either pass of a moving window. Deleted-group separators
are excluded as before. Edits, resized images and other explicit row
invalidations retain their own measurement and anchor handling. Anchor
capture stops at the first visible row in document order and falls back to
the deleted group only if there is no visible card.

In a separate instrumented scroll, 35 steps down and 35 up at 120 px per
step inserted 28 editor cards. Both Playwright engines reported the same
counts before and after.

| Work over the same path | Before | After |
| --- | ---: | ---: |
| Editor height reads | 224 | 28 |
| Editor anchor position reads | 364 | 140 |
| SVG elements per editor card | 80 | 57 |
| SVG elements per file row | 23 | 12 |

The two kinds of reads fell from 588 to 168 combined. These counts do not
imply that each read forced a layout. Projects already measured only arriving
rows, with 161 reads for 161 insertions before and 163 for 163 after.

## Repeat of the native audit

The fixture dimensions, wheel inputs, three round trips per layout and
75 point gap criterion match the first audit. macOS sometimes marked the
translucent test window as occluded and stopped animation callbacks. Those
runs were discarded. For repeatability the temporary test window reported
itself as visible to WebKit. The app's windows were unchanged.

At 16 points per step there were no qualifying gaps in 2,169 captured frames.
At 40 points per step there was one in 853. At 125 points per step there
were 82 in 330. The first audit saw 0 / 2,877, 46 / 1,211 and 273 / 431
respectively. Capture counts vary. The probe measures visible gaps and
cannot establish frame rate. All tests used synthetic data on
one Mac. They do not establish behavior in native Windows WebView2.

### Matched rerun

To check whether the window visibility change influenced the comparison,
the previous virtual list code from `4b2705f3` ran again with the same
test harness. The table counts frames with gaps over total captured frames.

| Virtual list | 40 pt before | 40 pt after | 125 pt before | 125 pt after |
| --- | ---: | ---: | ---: | ---: |
| Projects, 150 headers | 0 / 169 | 0 / 135 | 43 / 65 | 13 / 60 |
| Projects, 8 × 16 files | 29 / 174 | 0 / 137 | 57 / 64 | 26 / 53 |
| Translate, short text | 1 / 178 | 0 / 122 | 43 / 64 | 8 / 43 |
| Translate, variable lengths | 1 / 172 | 1 / 108 | 15 / 61 | 8 / 45 |
| Translate, Replace | 3 / 168 | 0 / 117 | 44 / 63 | 5 / 39 |
| Translate, subtitles | 7 / 168 | 0 / 120 | 40 / 69 | 7 / 46 |
| Translate, grouped subtitles | 2 / 173 | 0 / 114 | 33 / 60 | 15 / 44 |
| **Total** | **43 / 1,202** | **1 / 853** | **275 / 446** | **82 / 330** |

The editor baseline explicitly disabled the layer hint because the Vite
stylesheet imports still included it alongside the old JavaScript. With
that hint alone, short text showed gaps in 13 / 59 stress frames. This
suggests a substantial compositing effect. The incremental benefit of the
other changes varied by layout. The measurement savings are independently
verified by the geometry counts above.

The 33 fully mounted headers also passed a separate comparison with six
round trips at 165 points per step. Gaps appeared in 32 / 94 frames with
the existing hint disabled and 3 / 85 with it enabled.

### Buffer and placeholder checks

The following controls used the updated code. The full list controls did
not have the virtual window's compositing hint. The larger buffers were
18 items per side on Projects and three per side in Translate.

| Layout | Steps | Chosen settings | Larger buffer | Fully mounted |
| --- | ---: | ---: | ---: | ---: |
| Headers | 40 | 0 / 135 | 3 / 166 | 1 / 171 |
| Open files | 40 | 0 / 137 | 16 / 171 | 13 / 180 |
| Editor | 40 | 0 / 122 | 3 / 170 | 9 / 143 |
| Headers | 125 | 13 / 60 | 24 / 62 | 3 / 59 |
| Open files | 125 | 26 / 53 | 31 / 59 | 37 / 62 |
| Editor | 125 | 8 / 43 | 26 / 56 | 22 / 51 |

The colored spacer diagnostic still exposed placeholders under stress.
With 125 point steps, red bands appeared in 1 / 64 header frames,
23 / 60 open file frames and 18 / 61 short editor frames. In the editor,
bare background dropped from 39 / 70 to 11 / 61 while the spacer count
rose from 11 / 70. A captured frame can include both kinds of gaps.
The shared layer helps painting but cannot supply a card that has yet to
enter the rendered window.

## Verification

The browser tests now position a target row relative to the scroll pane
using bounding rectangles. With the new layer, the row's offset parent
can be the moving window and `offsetTop` can omit the top spacer. This
affected a test helper that jumped back to the first rows before editing.
Production scroll restoration already uses rectangles.

All 70 targeted Playwright cases passed, including the 36 original cases,
the new measurement regression and additional history, editing, image and
scroll restoration coverage. The 20 threshold and coverage checks also
passed across Chromium and WebKit. The
screenshots of file rows, editor cards and active markers had matching
dimensions, with small color differences at the icons and surfaces.
The frontend production build, 3,659 frontend tests and 26 workflow tests
passed. Launcher tests needed permission to open a local port. The unused
code audit matched the previous report. ESLint reported the existing
unused `editorReplace` argument and no errors in the changed app modules.
