import { editorFootnotesPlainText, normalizeEditorFootnotes } from "./editor-footnotes.js";
import { normalizeSrtGroupText } from "./editor-srt-group-text.js";

// Build the same field identities and values for rendering and for validating
// a click. A grouped subtitle's separators belong to the UI, outside its cues.
export function assistantDraftFields(item, rowId, section, members = []) {
  const fields = [];
  const code = section.code;
  const first = members[0];
  const footnotes = normalizeEditorFootnotes(first ? first.footnotes?.[code] : section.footnotes ?? section.footnote);
  const add = (kind, before, after, options = {}) => {
    fields.push({ rowId, kind, marker: null, before: before ?? "", after, ...options });
  };
  if (item.draftTranslationText) {
    const parts = section.srtParts && normalizeSrtGroupText(item.draftTranslationText, section.srtMarkers).parts;
    if (parts && parts.length === members.length) {
      parts.forEach((after, index) => add("field", section.srtParts[index], after, {
        rowId: members[index].rowId,
        separator: index ? section.srtMarkers[index - 1] : "",
      }));
    } else {
      add("field", section.text, item.draftTranslationText, { invalidGroup: Boolean(section.srtParts) });
    }
  }
  if (item.draftTranslationFootnote?.trim()) {
    add("footnote", editorFootnotesPlainText(footnotes), item.draftTranslationFootnote, { fillOnly: true });
  }
  for (const { marker, text } of item.draftTranslationFootnotes ?? []) {
    add("footnote", footnotes.find((note) => note.marker === marker)?.text, text, { marker });
  }
  if (item.draftTranslationImageCaption?.trim()) {
    add("image-caption", first ? first.imageCaptions?.[code] : section.imageCaption,
      item.draftTranslationImageCaption, { fillOnly: item.details.replaceExistingCaption !== true });
  }
  for (const result of item.details.srtGroupDraft?.results ?? []) {
    const index = members.findIndex((member) => member.rowId === result.rowId);
    if (index < 0) continue;
    const member = members[index];
    const options = { rowId: member.rowId, cueNumber: index + 1, fillOnly: true };
    if (result.translatedFootnote?.trim()) {
      add("footnote", editorFootnotesPlainText(member.footnotes?.[code]), result.translatedFootnote, options);
    }
    if (result.translatedImageCaption?.trim()) {
      add("image-caption", member.imageCaptions?.[code], result.translatedImageCaption, options);
    }
  }
  return fields;
}

export function assistantDraftFieldPending(field) {
  if (field.fillOnly) return !field.before.trim();
  return field.before.replace(/\r\n?/g, "\n") !== field.after.replace(/\r\n?/g, "\n");
}
