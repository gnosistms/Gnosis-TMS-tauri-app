import { editorAiReviewTargetSections } from "./editor-ai-review-request.js";
import { editorAiReviewFootnoteSuggestions } from "./editor-ai-review-state.js";
import { editorFootnoteMarkerSequencesEqual, mergeEditorFootnoteCorrections } from "./editor-footnotes.js";

function simulateApply(row, code, result, mode, fullCueText) {
  if (result.reviewed) return row;
  const currentText = row.fields?.[code] ?? "";
  // Grouped Full review and Grammar return the complete cue, which may be intentionally empty.
  const text = fullCueText || result.suggestedText?.trim() ? result.suggestedText : currentText;
  const notes = mergeEditorFootnoteCorrections(row.footnotes?.[code], editorAiReviewFootnoteSuggestions(result, mode));
  if (!notes.ok || !editorFootnoteMarkerSequencesEqual(currentText, text)) {
    throw new Error("The AI review changed footnote markers, so its suggestion was not applied.");
  }
  return {
    ...row,
    fields: { ...row.fields, [code]: text },
    footnotes: { ...row.footnotes, [code]: notes.footnotes },
    imageCaptions: { ...row.imageCaptions, [code]: result.suggestedImageCaption?.trim()
      ? result.suggestedImageCaption : row.imageCaptions?.[code] ?? "" },
  };
}

function finalSuggestion(original, draft, rowId, fullCueText) {
  const bodyChanged = draft.latestTranslation !== original.latestTranslation;
  const suggestedText = fullCueText || bodyChanged ? draft.latestTranslation : "";
  const suggestedImageCaption = draft.imageCaption === original.imageCaption ? "" : draft.imageCaption;
  const suggestedFootnotes = draft.footnotes.filter((note, i) => note.text !== original.footnotes[i].text);
  return { rowId, suggestedText, suggestedImageCaption, suggestedFootnotes,
    reviewed: !bodyChanged && !suggestedImageCaption && suggestedFootnotes.length === 0 };
}

// reviewPass returns results in input order, including every cue of a grouped
// sentence. Only the final difference from the captured editor text is published.
export async function runEditorAiReviewPasses({ rows, code, mode, sentenceGroup = false }, reviewPass) {
  // Includes confirmation. See the live results in plans/editor-improve-fluency.md.
  const passLimit = mode === "fluency" ? 4 : 3;
  const fullCueText = sentenceGroup && mode !== "fluency";
  const sections = (drafts) => drafts.map((row) => editorAiReviewTargetSections(row, code, mode));
  let drafts = structuredClone(rows);
  const original = sections(drafts);
  let final = original;
  const seen = new Set([JSON.stringify(original)]);
  const prompts = [];
  for (let pass = 0; pass < passLimit; pass++) {
    const response = await reviewPass(drafts);
    if (response.promptText) prompts.push(response.promptText);
    drafts = drafts.map((row, i) => simulateApply(row, code, response.rows[i], mode, fullCueText));
    const next = sections(drafts);
    const key = JSON.stringify(next);
    if (seen.has(key)) break;
    seen.add(key);
    final = next;
  }
  return {
    rows: final.map((draft, i) => finalSuggestion(original[i], draft, rows[i].rowId, fullCueText)),
    promptText: prompts.join("\n\n"),
  };
}
