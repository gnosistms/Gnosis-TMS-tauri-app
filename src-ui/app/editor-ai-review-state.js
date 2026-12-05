import { mergeEditorFootnoteCorrections, normalizeEditorFootnotes, serializeEditorFootnotesForLegacy } from "./editor-footnotes.js";
import { EDITOR_AI_REVIEW_MODE_FLUENCY, normalizeEditorRowAiReviewMode } from "./editor-ai-review-request.js";
import { readPersistentValue, removePersistentValue, writePersistentValue } from "./persistent-store.js";
import { scopedTeamStorageKey, teamCacheKey } from "./team-cache.js";
import { createEditorAiReviewState } from "./state.js";

function comparableText(value) {
  return String(value ?? "").replace(/\r\n/g, "\n");
}

// Providers may echo unchanged fields alongside a correction to another field.
function correctedText(suggested, source) {
  return suggested.trim() && comparableText(suggested) !== comparableText(source) ? suggested : "";
}

export function editorAiReviewFootnoteSuggestions(response, mode) {
  const notes = Array.isArray(response?.suggestedFootnotes) ? response.suggestedFootnotes : [];
  return mode === EDITOR_AI_REVIEW_MODE_FLUENCY
    ? notes.filter((note) => typeof note?.text === "string" && note.text.trim())
    : notes;
}

function normalizeEditorAiReviewState(aiReview) {
  return {
    ...createEditorAiReviewState(),
    ...(aiReview && typeof aiReview === "object" ? aiReview : {}),
    rowId: typeof aiReview?.rowId === "string" ? aiReview.rowId : null,
    languageCode: typeof aiReview?.languageCode === "string" ? aiReview.languageCode : null,
    requestKey: typeof aiReview?.requestKey === "string" ? aiReview.requestKey : null,
    sourceText: typeof aiReview?.sourceText === "string" ? aiReview.sourceText : "",
    sourceFootnote: typeof aiReview?.sourceFootnote === "string" ? aiReview.sourceFootnote : "",
    sourceImageCaption: typeof aiReview?.sourceImageCaption === "string" ? aiReview.sourceImageCaption : "",
    suggestedText: typeof aiReview?.suggestedText === "string" ? aiReview.suggestedText : "",
    suggestedFootnote: typeof aiReview?.suggestedFootnote === "string" ? aiReview.suggestedFootnote : "",
    suggestedFootnotes: Array.isArray(aiReview?.suggestedFootnotes)
      ? aiReview.suggestedFootnotes.map((entry) => ({
        marker: Number.parseInt(String(entry?.marker ?? ""), 10),
        text: typeof entry?.text === "string" ? entry.text : String(entry?.text ?? ""),
      }))
      : [],
    suggestedImageCaption: typeof aiReview?.suggestedImageCaption === "string" ? aiReview.suggestedImageCaption : "",
    diffHidden: aiReview?.diffHidden === true,
    promptText: typeof aiReview?.promptText === "string" ? aiReview.promptText : "",
    reviewMode: normalizeEditorRowAiReviewMode(aiReview?.reviewMode),
    reviewed: typeof aiReview?.reviewed === "boolean" ? aiReview.reviewed : null,
  };
}

export function editorAiReviewStorageKey(team, projectId, chapterId) {
  const teamKey = teamCacheKey(team);
  return teamKey && projectId && chapterId
    ? scopedTeamStorageKey(`gnosis-tms-editor-review:${JSON.stringify([teamKey, projectId, chapterId])}`)
    : null;
}

function selectionKey(rowId, languageCode, group) {
  return JSON.stringify(group
    ? [rowId, languageCode, group.sourceCode, ...group.memberRowIds]
    : [rowId, languageCode]);
}

export function currentEditorAiReviewForSelection(chapter, rowId, languageCode, group = null) {
  const key = selectionKey(rowId, languageCode, group);
  const review = chapter?.aiReviews?.[key]
    ?? (chapter?.aiReviewStorageKey && readPersistentValue(`${chapter.aiReviewStorageKey}:${key}`));
  return normalizeEditorAiReviewState(review);
}

export function setEditorAiReview(chapter, review) {
  const key = selectionKey(review.rowId, review.languageCode, review.group);
  return { ...chapter, aiReviews: { ...chapter.aiReviews, [key]: review } };
}

export function applyEditorAiReviewLoading(chapter, request) {
  const prior = currentEditorAiReviewForSelection(chapter, request.rowId, request.languageCode, request.group);
  return setEditorAiReview(chapter, {
    ...request, status: "loading", previousResult: prior.status === "ready" ? prior : prior.previousResult,
  });
}

export function applyEditorAiReviewLoaded(chapter, review) {
  const result = normalizeEditorAiReviewState({ ...review, status: "ready" });
  if (chapter.aiReviewStorageKey) {
    const key = selectionKey(result.rowId, result.languageCode, result.group);
    writePersistentValue(`${chapter.aiReviewStorageKey}:${key}`, result);
  }
  return setEditorAiReview(chapter, result);
}

export function applyEditorAiReviewFailed(chapter, request, error) {
  const current = currentEditorAiReviewForSelection(chapter, request.rowId, request.languageCode, request.group);
  const prior = current.status === "ready" ? current : current.previousResult;
  return setEditorAiReview(chapter, prior ? { ...prior, error } : { ...request, status: "error", error });
}

// Apply may finish after navigation or after a newer review. Only consume the
// result that was actually applied, including its copy in the original file.
export function finishEditorAiReviewApply(chapter, origin, review, saved, error = "", remaining = null) {
  const key = selectionKey(review.rowId, review.languageCode, review.group);
  const result = remaining && normalizeEditorAiReviewState({ ...remaining, status: "ready", error: "" });
  if (saved && origin.aiReviewStorageKey) {
    const storageKey = `${origin.aiReviewStorageKey}:${key}`;
    if (readPersistentValue(storageKey)?.requestKey === review.requestKey) {
      if (result) writePersistentValue(storageKey, result);
      else removePersistentValue(storageKey);
    }
  }
  if (chapter?.chapterId !== origin.chapterId || chapter.projectId !== origin.projectId
    || chapter.aiReviewStorageKey !== origin.aiReviewStorageKey) return chapter;
  const current = chapter.aiReviews?.[key];
  if (current?.status !== "applying" || current.requestKey !== review.requestKey) return chapter;
  if (!saved) return setEditorAiReview(chapter, { ...review, error });
  if (result) return setEditorAiReview(chapter, result);
  const aiReviews = { ...chapter.aiReviews };
  delete aiReviews[key];
  return { ...chapter, aiReviews };
}

export function resolveVisibleEditorAiReview(
  chapterState,
  rowId,
  languageCode,
  currentText,
  currentFootnote = "",
  currentImageCaption = "",
  group = null,
) {
  const aiReview = currentEditorAiReviewForSelection(chapterState, rowId, languageCode, group);
  const completed = aiReview.status === "ready" || aiReview.status === "applying";
  const isStale = completed && (
    comparableText(aiReview.sourceText) !== comparableText(currentText)
    || comparableText(aiReview.sourceFootnote) !== comparableText(currentFootnote)
    || comparableText(aiReview.sourceImageCaption) !== comparableText(currentImageCaption)
  );
  const suggestedText = correctedText(aiReview.suggestedText, aiReview.sourceText);
  const suggestedImageCaption = correctedText(aiReview.suggestedImageCaption, aiReview.sourceImageCaption);
  const sourceNotes = normalizeEditorFootnotes(aiReview.sourceFootnote);
  const suggestedFootnotes = aiReview.suggestedFootnotes.filter((correction) =>
    sourceNotes.find((entry) => entry.marker === correction.marker)?.text !== correction.text);
  let suggestedFootnote = correctedText(aiReview.suggestedFootnote, aiReview.sourceFootnote);
  if (suggestedFootnotes.length) {
    const merged = mergeEditorFootnoteCorrections(currentFootnote, suggestedFootnotes);
    if (merged.ok) suggestedFootnote = serializeEditorFootnotesForLegacy(merged.footnotes);
  }
  const showSuggestion = completed && Boolean(suggestedText || suggestedFootnote || suggestedFootnotes.length || suggestedImageCaption);
  const reviewPassed = aiReview.status === "ready" && !isStale && !showSuggestion
    && Boolean(aiReview.reviewed || aiReview.suggestedText || aiReview.suggestedFootnote || aiReview.suggestedImageCaption);
  return {
    ...aiReview,
    suggestedText,
    suggestedFootnote,
    suggestedFootnotes,
    suggestedImageCaption,
    isStale,
    showLooksGoodMessage: reviewPassed,
    fullReviewPassed: reviewPassed && aiReview.reviewMode === "meaning",
    showSuggestion,
  };
}
