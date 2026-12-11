# Improve fluency in the Review tab

1. Add the agreed button and tooltip to the row Review tab. Use the existing Review provider, loading state, diff, and Apply action for fluency suggestions.
2. Send the current translation and source sections to the agreed fluency prompt. Use the review response contract for body text, numbered footnotes, and captions. Read grouped subtitles as a sentence and interpret empty suggestions as no edit for the corresponding cue.
3. Verify the prompt, button, clean result, and Apply workflow for standard rows and grouped subtitles with mocked model replies.

## Review panel layout

1. Use compact buttons labeled Full review, Grammar, and Fluency. Keep their tooltip copy and fit the controls inside the sidebar at the app’s minimum window width.
2. Place Apply above the mode buttons when a suggestion is available. Keep the mode buttons aligned while a review is running.
3. Verify the button layout before, during, and after a review in the browser fixture.

## Glossary context

1. Match glossary entries against the source of the body, footnotes, and captions being reviewed. Include the complete source sentence for grouped subtitles and the approved terms already highlighted in the translation.
2. Pass the matches to both Fluency prompts. Ask the model to keep applicable approved wording and use glossary notes when it makes a fluency edit.
3. Verify the single-row and grouped requests, prompt output, and a review with no matching terminology.

## Tone selector

1. Add a chevron to the Fluency button. Show the five requested tones with hover and keyboard-focus descriptions.
2. Send the selection only on Fluency checks for rows and grouped subtitles. Standard adds no tone guidance. Apply the requested guidance for the other choices while retaining the review's meaning, glossary, and output requirements.
3. Verify the selector, request routing, and prompt wording for both entry points.

## Remember the last tone locally

1. Save the selected tone in the existing local app settings under the active login. Use Standard for a new user or an unrecognized value.
2. Read that preference for the menu and capture it when starting a fluency review. Keep it across chapter, project, and team changes.
3. Test a chapter refresh, a switch to another chapter, and a fresh app session. Verify that choosing Standard replaces a previous choice.
