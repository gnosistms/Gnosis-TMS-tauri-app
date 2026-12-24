# Scrolling outside Projects and Translate

1. Check the remaining screen renderers and their scroll containers. Separate
   long lists from fixed forms and short pages.
2. Exercise the actual renderers with synthetic data in a temporary local
   harness. Reuse the native macOS wheel and frame tests, checking the
   background detector against the resting layout for each screen.
3. Compare paint hints where there are visible gaps. Keep changes limited
   to supported cases and preserve the Glossary and QA pairing.
4. Recheck scroll behavior, layout, hit testing and relevant automated
   tests. Record results, limits and any remaining concerns.

## Screen inventory

The [virtualization inventory](virtualized-pages-scroll-audit.md) identified
Projects and Translate as the two screens that replace rows during scroll.
These are the remaining ten entries in the screen registry in `src-ui/main.js`.

| Screen | Content in the test | Scrolling surface |
| --- | --- | --- |
| Teams | 36 teams with owner actions | Page of cards |
| Users (Members) | 36 members with role controls | Page of cards |
| Glossaries | 36 bilingual glossaries | Page of cards |
| QA | 36 QA lists | Page of cards |
| Glossary Editor | 500 bilingual entries with multiple terms | One table |
| QA List Editor | 500 entries with notes | One table |
| Glossary Research Report | 10 draft entries | Report cards |
| Glossary Research Studio | 60 saved studies, then 80 passages in an open sample | History page, then inner content pane |
| Start | Sign-in screen | No scrolling at 1485 × 820 |
| AI Key (AI Settings) | Detailed configuration, five actions | 80 px of travel at 1485 × 820 |

Both term editors filter their arrays and generate all matching HTML when
the search query changes. This can make opening and filtering large
collections expensive. The scrolling test starts after mounting and font
loading, so it measures a different operation.

## Measurement

The temporary harness used the app's development build, real renderers
and synthetic data in an isolated macOS WKWebView. It sampled only the
test window. As in the [Translate tests](translate-group-drawing.md),
each speed used three round trips from 750 to 2,750 points, roughly 8 ms
between wheel events and 180 ms between directions. The 1,485 × 820
window stayed at the same size throughout. Start and AI Settings did
not have enough scroll travel for that route.

The card test counts captured frames with a band of bare background
over 75 points high at 18 of 20 horizontal samples. A separate check for
text sampled every fifth horizontal point inside the content. This helps
catch an empty table even if its surface was painted. It also handles
Studio history, where bare page background is normally visible behind
the entries. The two measures can overlap and are never added together.

## Original screens

The cells count frames showing a gap over total captured frames. For
tables and Studio, the gap is a band over 75 points tall without dark
text or controls. On the slow pass, these bands reached at most 40 points
in the tables and 64 in Studio. The cards and report use the original
bare-background test because their normal spacing between text can
already exceed 75 points.

| View | 16 pt | 40 pt | 125 pt |
| --- | ---: | ---: | ---: |
| Teams | 0 / 418 | 0 / 169 | 1 / 60 |
| Users | 0 / 421 | 1 / 167 | 1 / 59 |
| Glossaries | 0 / 416 | 2 / 170 | 2 / 60 |
| QA | 0 / 417 | 1 / 173 | 1 / 58 |
| Glossary Editor | 0 / 418 | 0 / 169 | 3 / 54 |
| QA List Editor | 0 / 418 | 0 / 168 | 2 / 56 |
| Research Report | 0 / 417 | 0 / 172 | 1 / 58 |
| Studio history | 0 / 419 | 1 / 173 | 4 / 56 |
| Studio passages | 0 / 278 | 0 / 121 | 7 / 45 |

In the two term editors, the fast runs also showed three and two frames
respectively with a band of bare page background. Studio's passage pane
showed no bare page background, yet five captured frames had gaps in the
text over 150 points tall. The largest was 306 points. The panel can
remain visible while WebKit catches up with painting its content.

## Comparing layers

At 165 points per event the same route covers 1,980 points each way.
The shared option set `will-change: transform` on the list's existing
parent. The grouped option kept all the content in the DOM, wrapped it
in groups of roughly one viewport and gave each wrapper a separate
layer with the 300 px transparent shadows used on Translate.

| View | Original | Shared | Grouped | Items per group |
| --- | ---: | ---: | ---: | ---: |
| Teams | 6 / 47 | 4 / 44 | 1 / 45 | 6 |
| Users | 12 / 46 | 2 / 45 | 4 / 48 | 6 |
| Glossaries | 9 / 48 | 2 / 43 | 4 / 46 | 6 |
| QA | 13 / 47 | 3 / 44 | 3 / 43 | 6 |
| Glossary Editor | 5 / 42 | 0 / 45 | 5 / 45 | 16 |
| QA List Editor | 8 / 43 | 1 / 45 | 3 / 48 | 16 |
| Research Report | 10 / 47 | 3 / 44 | 7 / 42 | 2 |
| Studio history | 5 / 43 | 1 / 42 | — | — |
| Studio passages | 10 / 30 | 5 / 37 | 1 / 39 | 6 |

The four card lists together showed 40 / 188 with the original styles,
11 / 176 with a shared layer and 12 / 182 with groups. A shared layer
also gave the lowest counts on the term editors and report. The shared
approach leaves the hierarchy intact, including row borders and tab
order. The number of compositing hints stays constant as the list grows.

### Where to put the Studio layer

The first Studio test applied the hint to the open `details` element.
An additional trial compared that placement with the enclosing step,
still keeping the outline, header and actions outside the layer. Each
option ran twice, reversing the order on the second pass.

| Passage sample | 125 pt | 165 pt |
| --- | ---: | ---: |
| Original | 18 / 112 | 22 / 78 |
| Open details element | 2 / 115 | 13 / 89 |
| Groups of six | 0 / 110 | 3 / 74 |
| Enclosing step | 0 / 113 | 5 / 91 |

The enclosing step and groups both worked well. The step uses a single
existing element and matches the scrolling approach taken on the other
screens. The layer is requested only while the sample is open.

Refreshing the same study and step also closed the open sample and
returned its scroll position from 750 to 0 in both browser engines. It
was missing the key used by Studio to restore open sections during
progress renders. The sample now has its own key and the browser test
opens the disclosure and scrolls through the actual passages.

### Which lists get a hint

The CSS targets the immediate card stack at five cards and the term
table body at twelve rows. Those are approximate screenfuls at the
tested window size, chosen to skip short lists and filtered results.
The active and deleted stacks qualify independently. Studio history
starts at five studies and the research report at two entries. These
cutoffs control only the compositing hint. The browser still decides
when to paint and how much memory to use. Nothing here changes which
items are present, how they are selected, or how the app loads data.

## Rerun with the updated styles

| View | 16 pt | 40 pt | 125 pt |
| --- | ---: | ---: | ---: |
| Teams | 0 / 411 | 0 / 170 | 0 / 57 |
| Users | 0 / 420 | 0 / 167 | 0 / 56 |
| Glossaries | 0 / 419 | 0 / 168 | 0 / 57 |
| QA | 0 / 425 | 0 / 172 | 0 / 57 |
| Glossary Editor | 0 / 418 | 0 / 170 | 0 / 57 |
| QA List Editor | 0 / 424 | 0 / 173 | 0 / 55 |
| Research Report | 0 / 423 | 0 / 171 | 0 / 57 |
| Studio history | 0 / 425 | 0 / 173 | 0 / 57 |
| Studio passages | 0 / 332 | 0 / 115 | 1 / 45 |

At 125 points per event the card lists and term tables together went
from 10 / 347 to 0 / 339. Across all nine views the count went from
22 / 506 to 1 / 498. The remaining gap was 188 points tall inside the
Studio passage pane. At 40 points the combined result went from
5 / 1,482 to 0 / 1,479. Neither version had gaps at 16 points.

### Stress comparison

At 165 points per event the test ran each view twice in succession,
alternating which condition came first. For the control it temporarily
disabled the new CSS hint. The harness checked the actual computed style,
scroll limits, final offset, document visibility and mounted count.

| View | Hint disabled | Updated CSS |
| --- | ---: | ---: |
| Teams | 10 / 49 | 1 / 42 |
| Users | 6 / 49 | 4 / 44 |
| Glossaries | 15 / 45 | 2 / 44 |
| QA | 9 / 46 | 0 / 45 |
| Glossary Editor | 3 / 44 | 0 / 44 |
| QA List Editor | 8 / 43 | 0 / 45 |
| Research Report | 13 / 47 | 1 / 42 |
| Studio history | 9 / 43 | 1 / 44 |
| Studio passages | 8 / 39 | 2 / 36 |
| All views | 81 / 405 | 11 / 386 |

The combined gap rate fell from 20.0% to 2.8%. Users had the most
remaining gaps in this run. Individual counts vary, particularly on
these short routes. The counts say how often gaps appeared in captured
frames. They cannot establish frame rate or predict performance on a
different device. Native Windows WebView2 was not available.

## Browser and build checks

- The two browser engines at 1,024 and 1,485 px exercised 11 layouts
  each, including Start and detailed AI Settings. All 44 comparisons
  matched the original row geometry and scroll extents at five positions.
  The visible rows remained reachable by hit testing. No rows were
  replaced during scrolling. Opening and cancelling dialogs preserved
  the offset in all 24 checks. All eight term filtering checks passed.
- Screenshots showed small color differences with the layer hints.
  WebKit differed by at most 11 levels per color channel. Chromium
  showed more pronounced changes at text edges on the wider research
  screens. A separate check found corresponding dark pixels within two
  device pixels (one CSS pixel at 2×) in both directions.
- Both engines passed all 32 checks just below and at the layer cutoffs,
  plus six checks with three active and five deleted items. Refreshing
  Studio with an open sample retained its 750 px scroll position in both.
- In a separate Studio scrolling test, WebKit landed 0.5625 px below
  the intended padding on both the old and updated screens. The one-time
  reveal of the completed forms review now rounds its scroll target to
  the nearest pixel. Both widths passed with the original tolerance.
- The Translate glossary filter test previously assumed 1,500 px was
  enough to unmount the first row. It now scrolls by the mounted window's
  height, keeping the unmount and scroll restoration assertions intact.
- Of 96 selected Playwright tests, 95 passed, including all 12 new
  last-row dialog cases. The WebKit test for focus on the second
  paragraph citation after a saved split decision failed. Running the
  same case separately against the saved original frontend reproduced
  the same inactive button. The Chromium case passed. Citation focus
  behavior is unchanged.
- All 3,665 frontend tests and 26 workflow tests passed. Lint passed
  for the changed JavaScript. The production build retained all four
  CSS rules and reported the existing chunk size warning. The unused-code
  audit still reports 348 files and 31 exports, identical to the baseline.
