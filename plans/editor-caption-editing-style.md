# Caption editing style

1. Use the body field wrapper and textarea classes for media captions. Remove caption-specific size and padding overrides so text and its search highlight share the body field metrics.
2. Check the focused background for captions, individual footnotes, and quote attributions against the body field. Check that opening a saved caption keeps its text dark.
3. Run the affected editor browser tests, frontend tests, and build.

The saved-caption test reproduced the transparent focus background before the change.
After the change, seven Chromium checks and three macOS WebKit checks passed,
including the focused backgrounds for individual footnotes and quote attributions.
The production build, 3,576 frontend tests, and 26 workflow tests passed. The
unused-code audit reported findings outside the changed files.
