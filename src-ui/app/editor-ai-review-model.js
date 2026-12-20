import { invoke } from "./runtime.js";
import {
  buildEditorAiReviewBatchRequest,
  buildEditorAiReviewRequest,
  EDITOR_AI_REVIEW_MODE_FLUENCY,
  editorAiReviewTargetSections,
  isEditorAiReviewCommentMode,
} from "./editor-ai-review-request.js";
import { runEditorAiReviewPasses } from "./editor-ai-review-passes.js";
import { loadEditorAiReviewQaHints } from "./editor-ai-qa.js";
import { serializeEditorFootnotesForLegacy } from "./editor-footnotes.js";
import { editorFootnotesPlainText } from "./editor-utils.js";
import { combineSrtRows } from "./editor-srt-grouping.js";
import { runSrtGroupAiBatches } from "./editor-srt-group-ai.js";

async function reviewRow(options, row, checkCurrent) {
  const { reviewMode, sourceLanguageCode, targetLanguageCode } = options;
  const request = buildEditorAiReviewRequest({ ...options, row });
  if (reviewMode === "meaning" && sourceLanguageCode === targetLanguageCode) {
    const source = editorAiReviewTargetSections(options.rows[0], sourceLanguageCode, reviewMode);
    request.sourceText = source.latestTranslation;
    request.sourceFootnotes = source.footnotes;
    request.sourceImageCaption = source.imageCaption;
  }
  if (reviewMode !== EDITOR_AI_REVIEW_MODE_FLUENCY) {
    const hints = await loadEditorAiReviewQaHints({
      targetLanguageCode,
      rows: [{ rowId: row.rowId, text: request.latestTranslation,
        footnote: serializeEditorFootnotesForLegacy(request.footnotes), imageCaption: request.imageCaption }],
    });
    checkCurrent();
    request.qaHints = hints.get(row.rowId) ?? [];
  }
  const reply = await invoke("run_ai_review", { request });
  checkCurrent();
  return { rows: [reply], promptText: reply.promptText };
}

function reviewSentence(options, drafts, checkCurrent) {
  const { chapterState, sourceLanguageCode, targetLanguageCode: code, reviewMode, sentenceGroupRow } = options;
  const sentence = combineSrtRows(drafts, chapterState.languages);
  return runSrtGroupAiBatches(drafts, reviewMode, async (rows) => {
    checkCurrent();
    const qaHintsByRowId = reviewMode === EDITOR_AI_REVIEW_MODE_FLUENCY ? new Map() : await loadEditorAiReviewQaHints({
      targetLanguageCode: code,
      rows: rows.map((row) => ({ rowId: row.rowId, text: row.fields[code] ?? "",
        footnote: editorFootnotesPlainText(row.footnotes?.[code]), imageCaption: row.imageCaptions?.[code] ?? "" })),
    });
    checkCurrent();
    const request = buildEditorAiReviewBatchRequest({ ...options, rows, qaHintsByRowId, sentenceGroupRow: sentence });
    if (options.glossaryHints) request.glossaryHints = options.glossaryHints;
    request.subtitleCues = true;
    request.sentenceGroup = true;
    request.sentenceSourceText = sentenceGroupRow.fields[sourceLanguageCode];
    request.sentenceTargetText = sentence.fields[code];
    return invoke("run_ai_review_batch", { request });
  });
}

// Model work only. Loading, publishing, persistence and applying edits belong to
// an explicit review, even when the model was already working on this row.
export function runEditorAiReviewModel(options, checkCurrent) {
  const { rows, targetLanguageCode: code, reviewMode: mode, sentenceGroupRow } = options;
  const reviewPass = (drafts) => {
    checkCurrent();
    return sentenceGroupRow
      ? reviewSentence(options, drafts, checkCurrent)
      : reviewRow(options, drafts[0], checkCurrent);
  };
  return isEditorAiReviewCommentMode(mode)
    ? reviewPass(rows)
    : runEditorAiReviewPasses({ rows, code, mode, sentenceGroup: Boolean(sentenceGroupRow) }, reviewPass);
}
