import {
  currentEditorAiReviewForSelection,
  editorAiReviewFootnoteSuggestions,
  applyEditorAiReviewFailed,
  applyEditorAiReviewLoaded,
  applyEditorAiReviewLoading,
  finishEditorAiReviewApply,
  setEditorAiReview,
  resolveVisibleEditorAiReview,
} from "./editor-ai-review-state.js";
import {
  editorAiReviewFieldChanges,
  hasEditorAiReviewCorrections,
  remainingEditorAiReviewResult,
  resolveEditorAiReviewPart,
} from "./editor-ai-review-diff.js";
import {
  applyStoredSelectedTeamAiActionPreferences,
  ensureSharedAiActionConfigurationLoaded,
  openAiReviewMissingKeyModal,
  resolveAiReviewProviderAndModel,
} from "./ai-settings-flow.js";
import { ensureSelectedTeamAiProviderReady } from "./team-ai-flow.js";
import { findEditorRowById, hasActiveEditorField } from "./editor-utils.js";
import {
  editorFootnoteMarkerSequencesEqual,
  mergeEditorFootnoteCorrections,
  serializeEditorFootnotesForLegacy,
} from "./editor-footnotes.js";
import { selectedProjectsTeam, selectedProjectsTeamInstallationId } from "./project-context.js";
import {
  EDITOR_AI_REVIEW_MODE_FLUENCY,
  buildEditorAiReviewRequest,
  editorAiReviewTargetSections,
  editorReviewLanguageByCode,
  isEditorAiReviewCommentMode,
  normalizeEditorAiReviewMode,
  readEditorReviewRowFieldText,
  readEditorReviewRowImageCaption,
  selectedEditorReviewSourceLanguageCode,
} from "./editor-ai-review-request.js";
import { loadAssistantTargetLanguageHistory } from "./editor-ai-assistant-flow.js";
import { loadEditorAiReviewQaHints } from "./editor-ai-qa.js";
import { loadEditorFluencyTone } from "./editor-fluency-tone.js";
import { runEditorAiReviewPasses } from "./editor-ai-review-passes.js";
import { invoke } from "./runtime.js";
import { state } from "./state.js";
import { showNoticeBadge } from "./status-feedback.js";
import { renderEditorRowScoped } from "./editor-row-scoped-render.js";

function createAiReviewRequestKey(chapterId, rowId, languageCode) {
  const uniqueSuffix =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${chapterId}:${rowId}:${languageCode}:${uniqueSuffix}`;
}

function errorMeansMissingAiKey(message) {
  const normalizedMessage = String(message ?? "").trim().toLowerCase();
  return (
    normalizedMessage.includes("api key is saved yet")
    || normalizedMessage.includes("save one first")
  );
}

function maybeInstallationPayload() {
  const installationId = selectedProjectsTeamInstallationId();
  return installationId === null ? {} : { installationId };
}

function activeEditorReviewContext(chapterState = state.editorChapter) {
  if (!chapterState?.chapterId || !hasActiveEditorField(chapterState)) {
    return null;
  }

  const row = findEditorRowById(chapterState.activeRowId, chapterState);
  if (!row) {
    return null;
  }

  const languageCode = chapterState.activeLanguageCode;
  const sourceLanguageCode = selectedEditorReviewSourceLanguageCode(chapterState);
  return {
    chapterId: chapterState.chapterId,
    rowId: chapterState.activeRowId,
    row,
    sourceLanguageCode,
    languageCode,
    language: editorReviewLanguageByCode(chapterState, languageCode),
    text: readEditorReviewRowFieldText(row, languageCode),
    footnote: serializeEditorFootnotesForLegacy(row.footnotes?.[languageCode]),
    imageCaption: readEditorReviewRowImageCaption(row, languageCode),
  };
}

export async function runEditorAiReview(render, reviewMode = "grammar", fluencyTone = loadEditorFluencyTone().id) {
  if (state.offline?.isEnabled === true) {
    showNoticeBadge("This operation is not supported in offline mode", render);
    return;
  }

  const context = activeEditorReviewContext();
  if (!context) {
    return;
  }

  const mode = normalizeEditorAiReviewMode(reviewMode);
  const reviewLanguages = mode === "grammar" || context.sourceLanguageCode === context.languageCode
    ? [context.languageCode] : [context.sourceLanguageCode, context.languageCode];
  const snapshot = (row) => JSON.stringify(reviewLanguages.map((code) => editorAiReviewTargetSections(row, code, mode, context.sourceLanguageCode)));
  const originalSnapshot = snapshot(context.row);
  const installationId = selectedProjectsTeamInstallationId();
  if (mode === EDITOR_AI_REVIEW_MODE_FLUENCY && context.languageCode === context.sourceLanguageCode) {
    showNoticeBadge("Select a target language to improve fluency.", render);
    return;
  }
  const reviewRequest = {
    rowId: context.rowId,
    languageCode: context.languageCode,
    requestKey: createAiReviewRequestKey(context.chapterId, context.rowId, context.languageCode),
    reviewMode: mode,
    sourceText: context.text,
    sourceFootnote: context.footnote,
    sourceImageCaption: context.imageCaption,
  };
  if (!context.text.trim() && !context.footnote.trim() && !context.imageCaption.trim()) {
    state.editorChapter = applyEditorAiReviewFailed(state.editorChapter, reviewRequest, "There is no text to review yet.");
    render?.({ scope: "translate-sidebar" });
    return;
  }

  const previousAiReviewState = currentEditorAiReviewForSelection(state.editorChapter, context.rowId, context.languageCode);
  const isCurrent = () => state.editorChapter.chapterId === context.chapterId
    && currentEditorAiReviewForSelection(state.editorChapter, context.rowId, context.languageCode).requestKey === reviewRequest.requestKey;
  const showMissingKey = () => {
    if (!isCurrent()) return;
    state.editorChapter = setEditorAiReview(state.editorChapter, {
      ...previousAiReviewState, rowId: context.rowId, languageCode: context.languageCode,
    });
    openAiReviewMissingKeyModal();
    render?.({ scope: "translate-sidebar" });
  };
  state.editorChapter = applyEditorAiReviewLoading(state.editorChapter, reviewRequest);
  render?.({ scope: "translate-sidebar" });

  const usedStoredTeamActionPreferences = applyStoredSelectedTeamAiActionPreferences(render);
  try {
    await ensureSharedAiActionConfigurationLoaded(render);
  } catch (error) {
    if (selectedProjectsTeam()?.canDelete !== true && !usedStoredTeamActionPreferences) {
      if (!isCurrent()) return;
      state.editorChapter = applyEditorAiReviewFailed(state.editorChapter, reviewRequest, error instanceof Error ? error.message : String(error));
      render?.({ scope: "translate-sidebar" });
      return;
    }
  }

  const { providerId, modelId } = resolveAiReviewProviderAndModel();

  try {
    const ensureKeyResult = await ensureSelectedTeamAiProviderReady(render, providerId);
    if (!ensureKeyResult?.ok) {
      showMissingKey();
      return;
    }
  } catch (error) {
    if (!isCurrent()) return;
    state.editorChapter = applyEditorAiReviewFailed(state.editorChapter, reviewRequest, error instanceof Error ? error.message : String(error));
    render?.({ scope: "translate-sidebar" });
    return;
  }

  try {
    const targetLanguageHistory = reviewRequest.reviewMode === "meaning"
      ? await loadAssistantTargetLanguageHistory({
        chapterId: context.chapterId,
        rowId: context.rowId,
        targetLanguageCode: context.languageCode,
        targetText: context.text,
      })
      : [];
    if (!isCurrent()) return;
    const chapter = state.editorChapter;
    const checkSnapshot = () => {
      const row = findEditorRowById(context.rowId, state.editorChapter);
      if (!isCurrent() || selectedProjectsTeamInstallationId() !== installationId
        || !row || snapshot(row) !== originalSnapshot) {
        throw new Error("The text changed during review. Run the review again.");
      }
    };
    const reviewPass = async ([row]) => {
      checkSnapshot();
      const request = buildEditorAiReviewRequest({
        chapterState: chapter, row, installationId, providerId, modelId, reviewMode: mode, fluencyTone,
        sourceLanguageCode: context.sourceLanguageCode, targetLanguageCode: context.languageCode, targetLanguageHistory,
      });
      if (mode === "meaning" && context.sourceLanguageCode === context.languageCode) {
        const source = editorAiReviewTargetSections(context.row, context.sourceLanguageCode, mode);
        request.sourceText = context.text;
        request.sourceFootnotes = source.footnotes;
        request.sourceImageCaption = context.imageCaption;
      }
      if (mode !== EDITOR_AI_REVIEW_MODE_FLUENCY) {
        const hints = await loadEditorAiReviewQaHints({
          targetLanguageCode: context.languageCode,
          rows: [{ rowId: context.rowId, text: request.latestTranslation,
            footnote: serializeEditorFootnotesForLegacy(request.footnotes), imageCaption: request.imageCaption }],
        });
        checkSnapshot();
        request.qaHints = hints.get(context.rowId) ?? [];
      }
      const reply = await invoke("run_ai_review", { request });
      checkSnapshot();
      return { rows: [reply], promptText: reply.promptText };
    };
    const rows = [context.row];
    const result = isEditorAiReviewCommentMode(mode)
      ? await reviewPass(rows)
      : await runEditorAiReviewPasses({ rows, code: context.languageCode, mode }, reviewPass);
    if (!isCurrent()) return;
    const [payload] = result.rows;
    const suggestedText = String(payload?.suggestedText ?? "");
    const suggestedFootnotes = editorAiReviewFootnoteSuggestions(payload, mode);
    const mergedFootnotes = mergeEditorFootnoteCorrections(
      context.row?.footnotes?.[context.languageCode],
      suggestedFootnotes,
    );
    if (
      (suggestedText.trim() && !editorFootnoteMarkerSequencesEqual(context.text, suggestedText))
      || !mergedFootnotes.ok
    ) {
      state.editorChapter = applyEditorAiReviewFailed(state.editorChapter, reviewRequest, "The AI review changed footnote markers, so its suggestion was not applied.");
      render?.({ scope: "translate-sidebar" });
      return;
    }
    const suggestedFootnote = suggestedFootnotes.length > 0
      ? serializeEditorFootnotesForLegacy(mergedFootnotes.footnotes)
      : "";
    state.editorChapter = applyEditorAiReviewLoaded(state.editorChapter, {
      ...reviewRequest, suggestedText, suggestedFootnote, suggestedFootnotes,
      suggestedImageCaption: payload?.suggestedImageCaption,
      promptText: result.promptText,
      reviewed: payload?.reviewed,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (errorMeansMissingAiKey(message)) {
      showMissingKey();
      return;
    }

    if (!isCurrent()) return;

    state.editorChapter = applyEditorAiReviewFailed(state.editorChapter, reviewRequest, message);
  }

  render?.({ scope: "translate-sidebar" });
}

export async function applyEditorAiReview(render, operations = {}, part = null) {
  const {
    updateEditorRowFieldValue,
    persistEditorRowOnBlur,
  } = operations;
  if (
    typeof updateEditorRowFieldValue !== "function"
    || typeof persistEditorRowOnBlur !== "function"
  ) {
    return;
  }

  const context = activeEditorReviewContext();
  if (!context) {
    return;
  }

  const visibleAiReview = resolveVisibleEditorAiReview(
    state.editorChapter,
    context.rowId,
    context.languageCode,
    context.text,
    context.footnote,
    context.imageCaption,
  );
  if (!visibleAiReview.showSuggestion || visibleAiReview.status !== "ready") {
    return;
  }

  const { fields, error } = editorAiReviewFieldChanges(visibleAiReview, {
    text: context.text,
    footnotes: context.row.footnotes?.[context.languageCode],
    imageCaption: context.imageCaption,
  });
  if (error) {
    state.editorChapter = applyEditorAiReviewFailed(state.editorChapter, visibleAiReview, error);
    render?.({ scope: "translate-sidebar" });
    return;
  }

  const origin = state.editorChapter;
  const review = currentEditorAiReviewForSelection(origin, context.rowId, context.languageCode);
  const selection = part && resolveEditorAiReviewPart(review, part, context.rowId, fields);
  if (part && !selection) return;
  const changes = selection ? [{ ...selection.field, after: selection.value }] : fields;
  const remaining = selection && remainingEditorAiReviewResult(review, fields, selection);
  state.editorChapter = setEditorAiReview(state.editorChapter, { ...review, status: "applying", error: "" });
  render?.({ scope: "translate-sidebar" });

  // The final render below shows both the remaining diff and the pending save.
  // The queue retains this callback for later status, error and history updates.
  let queuing = true;
  const renderSave = selection ? (options) => {
    if (queuing && options?.scope === "translate-sidebar") return;
    return render?.(options);
  } : render;

  try {
    for (const { kind, marker, after } of changes) {
      if (kind === "field") updateEditorRowFieldValue(context.rowId, context.languageCode, after);
      else if (kind === "footnote") {
        updateEditorRowFieldValue(context.rowId, context.languageCode, after, kind, { marker });
      } else updateEditorRowFieldValue(context.rowId, context.languageCode, after, kind);
    }
    renderEditorRowScoped(render, context.rowId, "ai-review-applied");

    const queued = await persistEditorRowOnBlur(renderSave, context.rowId, {
      waitForDurable: false,
    });

    state.editorChapter = finishEditorAiReviewApply(
      state.editorChapter, origin, review, queued !== false, "",
      remaining && hasEditorAiReviewCorrections(remaining) ? remaining : null,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    state.editorChapter = finishEditorAiReviewApply(state.editorChapter, origin, review, false, message);
    showNoticeBadge(message || "The AI review suggestion could not be applied.", render);
  } finally {
    queuing = false;
  }

  if (state.editorChapter?.chapterId === context.chapterId) {
    render?.({ scope: "translate-sidebar" });
  }
}
