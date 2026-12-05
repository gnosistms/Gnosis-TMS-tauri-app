# Improve fluency in the Review tab

1. Add the agreed button and tooltip to the row Review tab. Use the existing Review provider, loading state, diff, and Apply action for fluency suggestions.
2. Send the current translation and source sections to the agreed fluency prompt. Use the review response contract for body text, numbered footnotes, and captions. Read grouped subtitles as a sentence and interpret empty suggestions as no edit for the corresponding cue.
3. Verify the prompt, button, clean result, and Apply workflow for standard rows and grouped subtitles with mocked model replies.

## Review panel layout

1. Use compact buttons labeled Full review, Grammar, and Fluency. Keep their tooltip copy and fit the controls inside the sidebar at the app’s minimum window width.
2. Place Apply above the mode buttons when a suggestion is available. Keep the mode buttons aligned while a review is running.
3. Verify the button layout before, during, and after a review in the browser fixture.
