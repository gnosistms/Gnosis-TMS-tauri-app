# Virtualized page scroll audit

Both Projects and Translate briefly showed bare background during fast
scrolls on macOS. Two things can produce this symptom. A flick can expose
the space reserved for rows outside the rendered window. WebKit can also
fall behind on drawing when every row already exists, as in the
[33 collapsed projects](collapsed-projects-drawing.md) case.

The clearest improvement from keeping additional rows mounted was for
collapsed headers. For open projects and Translate, investigate the cost of
drawing and measuring rows before changing overscan across the app. The
results do not identify a defect in TanStack Virtual.

## Screen inventory

Of the 12 screens registered in `src-ui/main.js`, two have a virtual list.
The source review covered TanStack imports, list controllers, scroll and
intersection handlers, spacer elements, and CSS content visibility.

| Screen | What is windowed | Threshold | Extra items on each side during scrolling |
| --- | --- | --- | --- |
| Projects | Active project headers and the file, control, and status rows exposed by expansion | 120 combined items | 2 |
| Translate | Editor content rows after filters and subtitle grouping | 25 displayed rows | 1 |

Projects search results and the separate deleted projects section use other
renderers. Deleted **files** expanded inside an active project count towards
the threshold. The 33 collapsed Gnosis VN headers stay fully mounted.
Translate Preview renders a separate document. Replace, standard subtitles
and grouped subtitles use the same editor list as ordinary text.

Start, AI Key, Teams, Users, Glossaries, Glossary Editor, QA, QA List Editor,
Glossary Research Report and Glossary Research Studio do not use a virtual
list. This inventory does not establish how quickly those screens paint.

The thresholds live in `src-ui/app/projects-list-model.js` and
`src-ui/app/editor-virtualization-shared.js`. Both have a 600 px allowance for
the initial HTML. The live controllers in `src-ui/app/projects-virtual-list.js`
and `src-ui/app/editor-virtual-list.js` use the item counts in the table.

## Native check

A temporary Swift harness mounted synthetic fixtures through the app's debug
API in a nonpersistent macOS WKWebView, 1485 × 820 points. It sent continuous
pixel wheel events to that view and sampled only that window with
ScreenCaptureKit. Each pass made three round trips between scroll offsets 750
and 2750 with a requested 8 ms delay between events and 180 ms between legs.
The route stays away from the document edges and the subtitle controls.

The probe counted a gap when over 75 consecutive vertical points matched
the bare background at 18 or more of 20 horizontal samples inside the list.
Normal editor spacing including toolbars was about 55 points. The figures
count captured frames with visible gaps. They cannot measure dropped frames,
predict a particular trackpad's speed, or establish native Windows behavior.

### Captured frames with gaps / total frames

| List and synthetic data | 16 pt steps | 40 pt steps | 125 pt steps |
| --- | ---: | ---: | ---: |
| Projects, 150 collapsed headers | 0 / 410 | 6 / 172 | 34 / 59 |
| Projects, 8 open projects with 16 files each | 0 / 399 | 21 / 177 | 47 / 57 |
| Translate, 180 short rows | 0 / 414 | 8 / 172 | 40 / 64 |
| Translate, 180 variable-length rows | 0 / 411 | 2 / 172 | 37 / 70 |
| Translate, Replace with 180 matches | 0 / 417 | 2 / 170 | 33 / 60 |
| Translate, 180 subtitle cues | 0 / 410 | 4 / 169 | 41 / 58 |
| Translate, same cues grouped into 60 sentences | 0 / 416 | 3 / 179 | 41 / 63 |

The table uses a repeat of Replace and standard subtitles. The first Replace
pass recorded only 114 frames at the slowest speed, stopped at 1742 instead
of 750, and showed gaps even in its last captured frame. The following
subtitle pass also had 19 / 387 slow frames with gaps. Both completed normally
in a fresh window. The cause of that interruption is unknown. The faster
passes reproduced gaps across every layout.

### What appears before the cards

A separate 125 pt pass colored only the top and bottom virtual spacers red
with a temporary stylesheet. Red in the viewport proves that a frame showed
the virtual placeholder. A band of normal background alone cannot identify
which rows existed at that instant. The two counts can overlap. The marker
changes the paint workload, so these runs are diagnostic only.

| List | Frames with a red band | Frames with bare background | Captured |
| --- | ---: | ---: | ---: |
| Collapsed headers | 37 | 21 | 65 |
| Open projects | 37 | 56 | 70 |
| Short editor rows | 11 | 39 | 70 |
| Variable-length editor rows | 6 | 35 | 64 |
| Replace | 24 | 27 | 59 |
| Subtitle cues | 29 | 16 | 45 |
| Grouped subtitles | 29 | 19 | 44 |

### Same content with different amounts mounted

A separate local server changed the overscan values in memory or bypassed
windowing for the same synthetic content. The full list of collapsed headers
had its shared compositing hint turned off to match the virtualized view.
All three columns below used 125 pt steps. These are short diagnostic runs
and small differences are inconclusive.

| List | Current | Triple overscan | Fully mounted |
| --- | ---: | ---: | ---: |
| 150 collapsed headers | 34 / 59 | 15 / 65 | 8 / 61 |
| 8 open projects with 16 files each | 47 / 57 | 48 / 65 | 40 / 58 |
| 180 short editor rows | 40 / 64 | 39 / 62 | 31 / 54 |

Extra coverage helped the compact headers most. With every editor row mounted,
the gap rate was still substantial. Keeping every row mounted also leaves
initial rendering cost and memory use to consider. Neither cost was measured.

Both controllers keep overlapping rows and schedule window updates with
`requestAnimationFrame`. Projects measures newly inserted items. Translate
measures **all mounted cards** when the range changes and can repeat that
measurement if the range shifts. At the starting offset the wider buffer
raised the number of mounted editor cards from five to eight. A larger
buffer gives more distance before a placeholder reaches the viewport, but
can also increase work on each update. These tests measure visible gaps
and do not establish whether earlier tests of scroll smoothness would change.

## Browser checks

In both WebKit and Chromium, a temporary browser probe checked 119 and 120
items for collapsed and expanded Projects, plus 24 and 25 rows for ordinary,
filtered and grouped subtitle content in Translate. All 20 cases used the
expected rendering mode. After six animation frames at each of three scroll
positions, the mounted rows covered both edges of the viewport. This checks
where the rows end up. The native measurements above capture what appears
on the way there.

All 36 selected Playwright cases passed, 18 per engine, from
`projects-page.spec.js`, `editor-regression.spec.js`, and
`editor-srt-grouping.spec.js`. Coverage included long rows, row edits,
illustrations, switching to Preview and back, and scrolling under subtitle
controls. Windows platform emulation in browser tests does not exercise
native WebView2.
