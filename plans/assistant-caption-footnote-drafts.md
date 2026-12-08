# AI Assistant drafts for captions and footnotes

1. Extend the Assistant response contract to carry body text, a caption, and revisions keyed by existing footnote markers. Let the model ask which footnote to revise when the request is ambiguous.
2. Show caption and footnote revisions in the Assistant's draft card with the existing diff and Apply controls. Include those drafts in follow-up chat context and save edits through the editor's normal row write path.
3. Verify caption-only and footnote-only rewrites through the editor with mocked model responses. Check marker validation, body drafts, and the provider response schema.

## Verification

Chromium and WebKit passed the caption and numbered footnote Apply regression. The test checks the diff, both saved fields, the body text, and the neighboring footnote. A unit test checks that Apply rejects a removed footnote marker before editing the row.

The production build, 3,589 frontend tests, 26 workflow tests, and 10 focused browser checks passed on the pull request branch. The browser tests used mocked model responses. The unused-code audit reported findings outside the changed files.

## Apply individual draft changes

1. Share the Review tab’s clickable diff with Assistant drafts. Use the current target text and keep each numbered footnote, caption, and subtitle cue identifiable.
2. Save the clicked change through the existing Assistant Apply path. Check the displayed text against the current field before writing, refresh the remaining changes, and keep the whole-draft Apply action available.
3. Exercise successive clicks, a stale click, and applying the remaining changes with editor fixtures.
