# Toggle diff markup in AI Review

1. Add the Assistant-style Hide diff and Show diff control beside Apply, above the review modes. Render the reviewed text and attachments without change markings while the diff is hidden.
2. Save the view with the current review result. Restore clickable changes when the diff is shown, and start new results with the diff visible.
3. Verify the toggle for regular translations and grouped subtitles, including Apply, keyboard activation, and the layout at the minimum window width.

## Verification

The production build, 3,595 frontend tests, and 26 workflow tests passed. Six focused browser tests passed in each of Chromium and WebKit, including the minimum-width layout, focus after toggling, restoring the same result after reopening the file, and applying grouped suggestions from the clean preview.
