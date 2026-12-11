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
  editorReviewLanguageByCode,
  normalizeEditorAiReviewMode,
  readEditorReviewRowFieldText,
  readEditorReviewRowImageCaption,
  selectedEditorReviewSourceLanguageCode,
} from "./editor-ai-review-request.js";
import { loadAssistantTargetLanguageHistory } from "./editor-ai-assistant-flow.js";
import { loadEditorAiReviewQaHints } from "./editor-ai-qa.js";
import { loadEditorFluencyTone } from "./editor-fluency-tone.js";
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

function withSelectedInstallation(request = {}) {
  const installationId = selectedProjectsTeamInstallationId();
  return installationId === null ? request : { ...request, installationId };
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
    const qaHintsByRowId = mode === EDITOR_AI_REVIEW_MODE_FLUENCY
      ? new Map()
      : await loadEditorAiReviewQaHints({
        targetLanguageCode: context.languageCode,
        rows: [{
          rowId: context.rowId,
          text: context.text,
          footnote: context.footnote,
          imageCaption: context.imageCaption,
        }],
      });
    if (!isCurrent()) return;
    const payload = await invoke("run_ai_review", {
      request: withSelectedInstallation({
        ...buildEditorAiReviewRequest({
          chapterState: state.editorChapter,
          row: context.row,
          providerId,
          modelId,
          reviewMode: reviewRequest.reviewMode,
          fluencyTone,
          sourceLanguageCode: context.sourceLanguageCode,
          targetLanguageCode: context.languageCode,
          targetLanguageHistory,
          qaHints: qaHintsByRowId.get(context.rowId) ?? [],
        }),
      }),
    });

    if (!isCurrent()) return;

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
      promptText: payload?.promptText,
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

  try {
    for (const { kind, marker, after } of changes) {
      if (kind === "field") updateEditorRowFieldValue(context.rowId, context.languageCode, after);
      else if (kind === "footnote") {
        updateEditorRowFieldValue(context.rowId, context.languageCode, after, kind, { marker });
      } else updateEditorRowFieldValue(context.rowId, context.languageCode, after, kind);
    }
    renderEditorRowScoped(render, context.rowId, "ai-review-applied");

    const queued = await persistEditorRowOnBlur(render, context.rowId, {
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
  }

  if (state.editorChapter?.chapterId === context.chapterId) {
    render?.({ scope: "translate-sidebar" });
  }
}
