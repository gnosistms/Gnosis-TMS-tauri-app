# Collapsed Projects drawing

The reported case is the 33 project headers with all file lists closed.
The prior measurements ruled out virtualization for this case. Animation
callbacks alone cannot say when newly exposed pixels are available.

1. Reproduce this page with synthetic projects. Separate scroll and sync work
   from drawing cost and check which styles dominate on WebKit.
2. Compare targeted changes against the same fixture, including the visual
   result, and keep changes specific to the collapsed page.
3. Verify header actions, expansion, notices, and scrolling in both rendering
   engines. Document any remaining limits on reproducing native scrolling.

## Findings

Native WebKit could show bare background at the incoming edge with all 33
headers mounted throughout, no sync in progress and no virtualizer. Removing
the list's scroll listener or card shadows did not eliminate the symptom.
Promoting each card individually made the gaps worse. The observed problem
is consistent with native scrolling getting ahead of WebKit's painting.

Give the entire items container a single `will-change: transform` hint only
when every item is a header and the page is rendering the complete list.
It requests a separate compositing layer without changing the layout or
taking over native scrolling. WebKit still decides which pixels to retain.
The existing virtualizer and the expanded file layout are unchanged.

## Native comparison

A temporary Swift harness loaded the app's Projects fixture into a macOS
WKWebView at 1485 × 820 points and 2× display scale. It sent pixel scroll
events directly to the test view. ScreenCaptureKit sampled just that window.
The test counted a frame when a vertical strip of bare background exceeded
75 points down the center of the list. Normal card gaps were about 18 points.
This measures the presented result, which can differ from the DOM and from
the timing of JavaScript animation callbacks.

The final comparison toggled only the container's hint. For each condition,
three runs of six round trips used 165-point steps about 8 ms apart.

| Hint | Frames with gaps / captured frames | Share |
| --- | --- | --- |
| Off | 30 / 290 | 10.3% |
| On | 3 / 262 | 1.1% |

In a more extreme test at 260 points per step there were still 22 / 83
frames with gaps, compared with 42 / 91 without the hint. These are synthetic
fast scrolls on one Mac. Physical trackpad speeds and WebView2 may differ.

## Verification

All 3,658 frontend tests, 26 workflow tests, and 50 Projects browser cases
in WebKit and Chromium passed. The new browser test checks the shared hint,
its removal on expansion, and header position on collapse. Screenshot
comparisons at three positions showed slight color differences with no
layout change. Rename opened on the last project in both engines. The
unused-code audit matched the previous findings.
