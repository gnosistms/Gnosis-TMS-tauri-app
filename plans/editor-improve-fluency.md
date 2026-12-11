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

1. Save the selected tone in the existing local app settings under the active login. Use Direct when there is no saved choice or the saved value is unrecognized. Preserve every recognized choice, including Standard.
2. Read that preference for the menu and capture it when starting a fluency review. Keep it across chapter, project, and team changes.
3. Test a chapter refresh, a switch to another chapter, and a fresh app session. Verify that choosing Standard replaces a previous choice.

## Direct fluency convergence

1. Give Direct a concrete threshold for editing. Compare the previous and revised prompts on repeated live reviews of fluent and awkward translations under 60 words. Use an empty review as confirmation and count it in the five-pass test.
2. Inspect the revisions for meaning and unnecessary edits. If pass five proposes another edit, revise and rerun. Use the observed clean-pass counts to choose the limit for a single click.
3. Review temporary copies of the body, footnotes, caption, or grouped subtitle cues. Stop on a clean pass, repeated draft, or the limit. Present one original-to-final diff through the existing Apply action.
4. Verify the prompt, stop conditions, attachment handling, stale results, and editor preview and Apply behavior.

### Live results, 2026-12-11

The comparison used the production row prompt, OpenAI provider, structured response parser, and `gpt-6.2-sol`. The 12 synthetic passages had Spanish sources and English or Vietnamese translations of 6–53 whitespace-delimited words. Six translations were fluent controls and six contained awkward phrasing. Each prompt reviewed each passage three times independently, with up to five calls per run. Each subsequent call received the previous draft and the original source. A clean pass required an explicit clean verdict.

| First clean pass | Previous Direct | Revised Direct |
| --- | ---: | ---: |
| 1 | 17 | 18 |
| 2 | 13 | 16 |
| 3 | 4 | 2 |
| 4 or 5 | 0 | 0 |
| Still editing on pass 5 | 2 | 0 |

The revised prompt kept every fluent control on pass one and corrected every awkward passage. On the Vietnamese lamp passage, the previous prompt was still alternating wording on pass five in two runs. The revised prompt finished on passes three, three, and two. In the nod example, all three revised runs shortened “She gave a nod of her head.” to “She nodded.” and accepted that wording on the next pass.

The initial Direct implementation used **three passes**, including confirmation. The broader evaluation below sets the current limits. A clean or repeated draft ends the review early. If the cap is reached while the model is still editing, the preview shows the latest distinct validated draft. The editor computes one diff against the original. The live comparison covers this model and these paragraphs. Grouped cues, footnotes, captions, and Apply are exercised separately by editor tests.

The opt-in live test and inputs are in [review_eval.rs](../src-tauri/src/ai/review_eval.rs).

## Convergence across Review buttons

1. Give each fluency tone a stopping rule appropriate to its register. Ask Grammar and Full review to catch all concrete errors in one pass and preserve acceptable wording.
2. Test all seven choices through the production single-row and grouped-subtitle prompt builders and parsers. Record explicit clean verdicts, elapsed time, missed corrections, and pass-five failures on short passages.
3. Share the temporary-draft loop across the three Review buttons. Preserve QA context and each mode’s rules for empty cue text and numbered footnotes. Select the cap from the live results.
4. Verify cumulative diffs, stale drafts, early stops, cue clearing, and manual Apply.

## Final live results across all seven settings

On 2026-12-11 the production prompts and parsers ran against `gpt-6.2-sol`. Each setting reviewed five short Spanish-source translations as both a paragraph and a pair of subtitle cues. Each case ran three times from its original wording in each form, giving 30 trials per setting. The English and Vietnamese controls used wording appropriate to the selected tone. The other passages had planted spelling, agreement, meaning, or fluency problems. The longest target was 50 whitespace-delimited words.

Each pass reviewed the latest temporary text. The benchmark allowed up to five calls and required an explicit clean verdict, including a clean verdict for every subtitle cue. The timings cover all model calls and response parsing for one trial. They exclude editor preparation and saving.

| Review | Clean on 1 | Clean on 2 | Clean on 3 | Clean on 4 | Median | 95th percentile |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Grammar | 12 | 18 | 0 | 0 | 3.3 s | 5.2 s |
| Full review | 12 | 18 | 0 | 0 | 3.3 s | 5.4 s |
| Standard | 12 | 8 | 10 | 0 | 4.4 s | 9.7 s |
| Direct | 12 | 8 | 8 | 2 | 3.3 s | 9.2 s |
| Conversational | 12 | 8 | 10 | 0 | 3.5 s | 8.6 s |
| Formal | 12 | 7 | 7 | 4 | 3.4 s | 12.5 s |
| Poetic | 12 | 13 | 4 | 1 | 3.5 s | 9.6 s |

All 84 clean-control trials passed immediately. All 126 trials with planted problems produced edits and reached a clean verdict. Across the 210 trials the median was 3.4 seconds, the 95th percentile was 9.3 seconds, and the maximum was 14.3 seconds.

In the pilot, Full review caught a difference between “gently” in the source and “quietly” in the English control. The final comparison uses a source and translation that agree in both meaning and politeness. On the longer Vietnamese lamp passage, earlier Standard and Poetic prompts each needed five passes once. Both prompts were tightened and all 30 cases for each setting were rerun. The table uses the final prompt for every setting.

One click allows **three passes for Grammar and Full review**, leaving room for the extra correction users have observed, and **four for Fluency**. The confirming review counts toward each limit. A clean verdict or repeated draft ends the loop early. A repeat keeps the last distinct draft. If the last permitted pass still finds a correction, the preview includes that validated correction. Only an explicit Apply action writes the text.

To repeat the comparison, set `OPENAI_API_KEY` and `GNOSIS_FLUENCY_MODEL`, then run `cargo test --manifest-path src-tauri/Cargo.toml --lib live_review_modes -- --ignored --nocapture`. Each trial logs its drafts, clean-pass number, and wall-clock seconds.
