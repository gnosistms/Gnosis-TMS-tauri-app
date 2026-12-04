import {
  applyStoredSelectedTeamAiActionPreferences,
  ensureSharedAiActionConfigurationLoaded,
  openAiReviewMissingKeyModal,
  resolveAiReviewProviderAndModel,
} from "./ai-settings-flow.js";
import {
  EDITOR_ROW_FILTER_MODE_PLEASE_CHECK,
  normalizeEditorChapterFilterState,
} from "./editor-filters.js";
import {
  flushDirtyEditorRows,
  hasPendingEditorWrites,
} from "./editor-persistence-flow.js";
import {
  EDITOR_AI_REVIEW_MODE_CLARITY,
  EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS,
  buildEditorAiReviewBatchRequest,
  buildEditorAiReviewRequest,
  editorAiReviewContentFingerprint,
  editorAiReviewMeaningFingerprint,
  editorAiReviewTargetSections,
  isEditorAiReviewCommentMode,
  isEditorAiReviewMeaningMode,
  normalizeEditorAiReviewMode,
  readEditorReviewRowFieldText,
  selectedEditorReviewSourceLanguageCode,
  selectedEditorReviewTargetLanguageCode,
} from "./editor-ai-review-request.js";
import {
  AI_BATCH_CONCURRENCY,
  chunkTranslateAllWork,
  cuesAreAdjacent,
  estimateSourceTokens,
  mapWithConcurrency,
  subtitleCuePositions,
} from "./editor-ai-batch-request.js";
import { createAiBatchPool, runWithTransientAiRetry } from "./editor-ai-batch-pool.js";
import { loadAssistantTargetLanguageHistory } from "./editor-ai-assistant-flow.js";
import { loadEditorAiReviewQaHints } from "./editor-ai-qa.js";
import { loadActiveEditorRowComments } from "./editor-comments-flow.js";
import {
  cloneRowFields,
  cloneRowFieldStates,
  cloneRowFootnotes,
  editorFootnotesPlainText,
  findEditorRowById,
  normalizeFieldState,
} from "./editor-utils.js";
import {
  editorFootnoteMarkerSequencesEqual,
  mergeEditorFootnoteCorrections,
  normalizeEditorFootnotes,
} from "./editor-footnotes.js";
import { reconcileDirtyTrackedEditorRows } from "./editor-dirty-row-state.js";
import { findChapterContextById, selectedProjectsTeam } from "./project-context.js";
import { invoke } from "./runtime.js";
import { createEditorAiReviewAllModalState, state } from "./state.js";
import { showNoticeBadge } from "./status-feedback.js";
import { addTelemetryBreadcrumb, reportBackendNonfatalError } from "./telemetry.js";
import { ensureSelectedTeamAiProviderReady } from "./team-ai-flow.js";
import { loadActiveEditorFieldHistory } from "./editor-history-flow.js";
import { invokeEditorWriteCommand } from "./editor-write-permission.js";

let activeReviewAllRunId = 0;

function isRowInReviewScope(row, languageCode, includeReviewed) {
  return Boolean(row?.rowId)
    && row.lifecycleState !== "deleted"
    && (includeReviewed || row.fieldStates?.[languageCode]?.reviewed !== true);
}

function reviewableTranslationRows(
  chapterState,
  languageCode = selectedEditorReviewTargetLanguageCode(chapterState),
  reviewMode = "grammar",
  includeReviewed = true,
) {
  const code = String(languageCode ?? "").trim();
  if (!code || !Array.isArray(chapterState?.rows)) return [];
  const sourceCode = selectedEditorReviewSourceLanguageCode(chapterState);
  return chapterState.rows.filter((row) => {
    if (!isRowInReviewScope(row, code, includeReviewed)) return false;
    const { latestTranslation, footnotes, imageCaption } = editorAiReviewTargetSections(row, code, reviewMode, sourceCode);
    return latestTranslation.trim() || footnotes.some((note) => note.text.trim()) || imageCaption.trim();
  });
}

function rowHasCurrentClarityComment(row, languageCode) {
  const fingerprint = row?.aiClarityFingerprints?.[languageCode];
  return typeof fingerprint === "string"
    && fingerprint !== ""
    && fingerprint === editorAiReviewContentFingerprint(row, languageCode);
}

function buildEditorAiReviewAllWork(chapterState, reviewMode = "grammar", includeReviewed = false) {
  const languageCode = selectedEditorReviewTargetLanguageCode(chapterState);
  const mode = normalizeEditorAiReviewMode(reviewMode);
  const skipExistingClarityComments = !includeReviewed && mode === EDITOR_AI_REVIEW_MODE_CLARITY;
  return reviewableTranslationRows(chapterState, languageCode, mode, includeReviewed)
    .filter((row) => !skipExistingClarityComments || !rowHasCurrentClarityComment(row, languageCode))
    .map((row) => ({ rowId: row.rowId, languageCode }));
}

// Position of each live row in the chapter, so clarity batches only join rows
// that follow each other and read as one continuous text.
function chapterRowPositions(chapterState) {
  const positions = new Map();
  let position = 0;
  for (const row of Array.isArray(chapterState?.rows) ? chapterState.rows : []) {
    if (!row?.rowId || row.lifecycleState === "deleted") {
      continue;
    }
    positions.set(row.rowId, position);
    position += 1;
  }
  return positions;
}

function buildEditorAiReviewAllCounts(chapterState, includeReviewed = false) {
  const languageCode = selectedEditorReviewTargetLanguageCode(chapterState);
  const translations = reviewableTranslationRows(chapterState, languageCode);
  const reviewedCount = translations.filter((row) => row.fieldStates?.[languageCode]?.reviewed === true).length;
  return {
    languageCode,
    reviewedCount,
    totalTranslationCount: translations.length,
    totalCount: includeReviewed ? translations.length : translations.length - reviewedCount,
  };
}

function buildLanguageProgress(languageCode, totalCount, completedCount = 0) {
  return {
    [languageCode]: {
      completedCount,
      totalCount,
    },
  };
}

function isAiReviewAllBusy(modal) {
  return modal?.status === "loading" || modal?.status === "preparing";
}

function isActiveAiReviewAllRun(runId, chapterId) {
  return (
    activeReviewAllRunId === runId
    && state.editorChapter?.chapterId === chapterId
    && state.editorChapter?.aiReviewAllModal?.step === "reviewing"
  );
}

function applyEditorAiReviewAllModal(updates) {
  if (!state.editorChapter?.chapterId) {
    return;
  }
  state.editorChapter = {
    ...state.editorChapter,
    aiReviewAllModal: {
      ...createEditorAiReviewAllModalState(),
      ...state.editorChapter.aiReviewAllModal,
      ...updates,
    },
  };
}

function chapterNeedsRefreshBeforeReview(chapterState = state.editorChapter) {
  if (chapterState?.deferredStructuralChanges === true) {
    return true;
  }
  return (Array.isArray(chapterState?.rows) ? chapterState.rows : []).some((row) =>
    row?.freshness === "stale"
    || row?.freshness === "staleDirty"
    || row?.freshness === "conflict"
    || row?.remotelyDeleted === true
  );
}

function applyReviewResultToRow(row, languageCode, payload, commentOnly = false) {
  const nextFieldState = normalizeFieldState({
    reviewed: payload?.reviewed,
    pleaseCheck: payload?.pleaseCheck,
  });
  const result = {
    ...row,
    fieldStates: {
      ...cloneRowFieldStates(row.fieldStates),
      [languageCode]: nextFieldState,
    },
    persistedFieldStates: {
      ...cloneRowFieldStates(row.persistedFieldStates),
      [languageCode]: nextFieldState,
    },
    ...(Number.isInteger(payload?.commentCount)
      ? {
        commentCount: payload.commentCount,
        commentsRevision: Number.isInteger(payload?.commentsRevision)
          ? payload.commentsRevision
          : row.commentsRevision,
        aiClarityFingerprints:
          payload?.aiClarityFingerprints && typeof payload.aiClarityFingerprints === "object"
            ? { ...payload.aiClarityFingerprints }
            : {},
      }
      : {}),
    lastUpdate: payload?.lastUpdate ?? row.lastUpdate ?? null,
  };
  if (commentOnly) {
    return result;
  }
  const fields = cloneRowFields(row.fields);
  fields[languageCode] = String(payload?.text ?? row.fields?.[languageCode] ?? "");
  const nextFootnote = String(payload?.footnote ?? editorFootnotesPlainText(row.footnotes?.[languageCode]) ?? "");
  const footnotes = cloneRowFootnotes(row.footnotes);
  if (
    Object.hasOwn(payload ?? {}, "footnote")
    && (nextFootnote.trim() || footnotes[languageCode] !== undefined)
  ) {
    footnotes[languageCode] = normalizeEditorFootnotes(nextFootnote);
  }
  const imageCaptions = cloneRowFields(row.imageCaptions);
  imageCaptions[languageCode] = String(payload?.imageCaption ?? row.imageCaptions?.[languageCode] ?? "");
  return {
    ...result,
    fields,
    footnotes,
    imageCaptions,
    persistedFields: cloneRowFields(fields),
    persistedFootnotes: cloneRowFootnotes(footnotes),
    persistedImageCaptions: cloneRowFields(imageCaptions),
    saveStatus: "idle",
    saveError: "",
    freshness: "fresh",
    markerSaveState: {
      status: "idle",
      languageCode: null,
      kind: null,
      error: "",
    },
  };
}

function safeReviewSuggestionsForRow(row, languageCode, reviewPayload) {
  const reviewed = reviewPayload?.reviewed === true;
  if (reviewed) {
    return {
      suggestedText: "",
      suggestedFootnotes: [],
      suggestedImageCaption: "",
      reviewed: true,
      pleaseCheck: false,
      markerIntegrityRejected: false,
    };
  }

  const suggestedText = String(reviewPayload?.suggestedText ?? "");
  const suggestedFootnotes = Array.isArray(reviewPayload?.suggestedFootnotes)
    ? reviewPayload.suggestedFootnotes
    : [];
  const currentText = readEditorReviewRowFieldText(row, languageCode);
  const merged = mergeEditorFootnoteCorrections(row?.footnotes?.[languageCode], suggestedFootnotes);
  const markerIntegrityRejected =
    (suggestedText.trim() && !editorFootnoteMarkerSequencesEqual(currentText, suggestedText))
    || !merged.ok;
  return {
    suggestedText: markerIntegrityRejected ? "" : suggestedText,
    suggestedFootnotes: markerIntegrityRejected ? [] : suggestedFootnotes,
    suggestedImageCaption: markerIntegrityRejected
      ? ""
      : String(reviewPayload?.suggestedImageCaption ?? ""),
    reviewed: false,
    pleaseCheck: true,
    markerIntegrityRejected,
  };
}

function reviewCommentFor(reviewPayload) {
  return String(reviewPayload?.comment ?? "").trim();
}

function reviewCommentSuggestions(reviewPayload, commentFingerprint, meaningComments) {
  return {
    suggestedText: "",
    suggestedFootnotes: [],
    suggestedImageCaption: "",
    reviewed: false,
    pleaseCheck: true,
    markerIntegrityRejected: false,
    comment: reviewCommentFor(reviewPayload),
    commentFingerprint,
    ...(meaningComments ? { commentKind: "meaning" } : {}),
  };
}

// The closing dialog must reflect what actually happened: a run that ended
// on a provider failure previously showed the plain "AI Review is finished"
// copy with zero rows reviewed (field case 2026-07-25, OpenAI outage). The
// error and progress ride along so the renderer can show a stopped state.
function enablePleaseCheckFilterAndShowModal(error = "", progress = null, reviewMode = "grammar") {
  if (!state.editorChapter?.chapterId) {
    return;
  }
  const normalizedReviewMode = normalizeEditorAiReviewMode(reviewMode);
  const flaggedCount = progress?.flaggedCount ?? 0;
  // A comment review that flagged nothing has no rows to show.
  const enableFilter = Boolean(error)
    || !isEditorAiReviewCommentMode(normalizedReviewMode)
    || flaggedCount > 0;
  const filters = normalizeEditorChapterFilterState(state.editorChapter.filters);
  state.editorChapter = {
    ...state.editorChapter,
    filters: enableFilter
      ? {
        ...filters,
        rowFilterMode: EDITOR_ROW_FILTER_MODE_PLEASE_CHECK,
      }
      : filters,
    aiReviewAllModal: {
      ...createEditorAiReviewAllModalState(),
      isOpen: true,
      step: "filter-enabled",
      error,
      reviewMode: normalizedReviewMode,
      includeReviewed: progress?.includeReviewed === true,
      completedCount: progress?.completedCount ?? 0,
      totalCount: progress?.totalCount ?? 0,
      flaggedCount,
    },
  };
}

export function openEditorAiReviewAllModal(render) {
  if (!state.editorChapter?.chapterId) {
    return;
  }
  if (state.offline?.isEnabled === true) {
    showNoticeBadge("This operation is not supported in offline mode", render);
    return;
  }

  const counts = buildEditorAiReviewAllCounts(state.editorChapter);
  const step = counts.reviewedCount > 0 ? "preflight" : "configure";
  state.editorChapter = {
    ...state.editorChapter,
    aiReviewAllModal: {
      ...createEditorAiReviewAllModalState(),
      isOpen: true,
      step,
      languageCode: counts.languageCode,
      reviewedCount: counts.reviewedCount,
      totalTranslationCount: counts.totalTranslationCount,
      totalCount: counts.totalCount,
      languageProgress: buildLanguageProgress(counts.languageCode, counts.totalCount),
    },
  };
  render?.();
}

export function continueEditorAiReviewAllPreflight(render, includeReviewed = false) {
  const editorChapter = state.editorChapter;
  if (!editorChapter?.chapterId || editorChapter.aiReviewAllModal?.step !== "preflight") {
    return;
  }
  const counts = buildEditorAiReviewAllCounts(editorChapter, includeReviewed);
  applyEditorAiReviewAllModal({
    step: "configure",
    error: "",
    includeReviewed,
    ...counts,
    languageProgress: buildLanguageProgress(counts.languageCode, counts.totalCount),
  });
  render?.();
}

export function cancelEditorAiReviewAllModal(render) {
  if (!state.editorChapter?.chapterId) {
    return;
  }
  if (state.editorChapter.aiReviewAllModal?.step === "reviewing") {
    activeReviewAllRunId += 1;
  }
  state.editorChapter = {
    ...state.editorChapter,
    aiReviewAllModal: createEditorAiReviewAllModalState(),
  };
  render?.();
}

export function dismissEditorAiReviewAllFilterModal(render) {
  if (!state.editorChapter?.chapterId) {
    return;
  }
  state.editorChapter = {
    ...state.editorChapter,
    aiReviewAllModal: createEditorAiReviewAllModalState(),
  };
  render?.();
}

export function updateEditorAiReviewAllMode(render, mode) {
  if (!state.editorChapter?.chapterId || state.editorChapter.aiReviewAllModal?.step === "reviewing") {
    return;
  }
  applyEditorAiReviewAllModal({
    reviewMode: normalizeEditorAiReviewMode(mode),
    error: "",
  });
  render?.();
}

async function ensureAiReviewAllProviderReady(render) {
  const configRender = (options = null) => {
    if (options?.scope) {
      render?.(options);
    } else {
      render?.();
    }
  };
  const usedStoredTeamActionPreferences = applyStoredSelectedTeamAiActionPreferences(configRender);
  try {
    await ensureSharedAiActionConfigurationLoaded(configRender);
  } catch (error) {
    if (selectedProjectsTeam()?.canDelete !== true && !usedStoredTeamActionPreferences) {
      throw error;
    }
  }
  const { providerId, modelId } = resolveAiReviewProviderAndModel();
  if (!modelId) {
    throw new Error("Select a model for AI Review on the AI Settings page first.");
  }
  const ensureKeyResult = await ensureSelectedTeamAiProviderReady(configRender, providerId);
  if (!ensureKeyResult?.ok) {
    openAiReviewMissingKeyModal();
    throw new Error("The AI provider is not ready.");
  }
  return { providerId, modelId };
}

export async function confirmEditorAiReviewAll(render, operations = {}) {
  const editorChapter = state.editorChapter;
  if (!editorChapter?.chapterId || isAiReviewAllBusy(editorChapter.aiReviewAllModal)) {
    return;
  }
  if (state.offline?.isEnabled === true) {
    applyEditorAiReviewAllModal({ error: "AI actions are unavailable offline." });
    showNoticeBadge("This operation is not supported in offline mode", render);
    render?.();
    return;
  }

  const runId = activeReviewAllRunId + 1;
  activeReviewAllRunId = runId;
  const includeReviewed = editorChapter.aiReviewAllModal?.includeReviewed === true;
  const initialCounts = buildEditorAiReviewAllCounts(editorChapter, includeReviewed);
  const initialReviewMode = normalizeEditorAiReviewMode(editorChapter.aiReviewAllModal?.reviewMode);
  const initialWork = buildEditorAiReviewAllWork(editorChapter, initialReviewMode, includeReviewed);
  applyEditorAiReviewAllModal({
    isOpen: true,
    step: "reviewing",
    status: "preparing",
    error: "",
    reviewMode: initialReviewMode,
    languageCode: initialCounts.languageCode,
    reviewedCount: initialCounts.reviewedCount,
    totalTranslationCount: initialCounts.totalTranslationCount,
    completedCount: 0,
    totalCount: initialWork.length,
    languageProgress: buildLanguageProgress(initialCounts.languageCode, initialWork.length, 0),
  });
  render?.();

  await flushDirtyEditorRows(render, operations);
  if (!isActiveAiReviewAllRun(runId, editorChapter.chapterId)) {
    return;
  }
  if (hasPendingEditorWrites(state.editorChapter)) {
    applyEditorAiReviewAllModal({
      step: "configure",
      status: "idle",
      error: "Save all row text before running AI Review.",
    });
    render?.();
    return;
  }
  if (chapterNeedsRefreshBeforeReview(state.editorChapter)) {
    applyEditorAiReviewAllModal({
      step: "configure",
      status: "idle",
      error: "Refresh or resolve the file before running AI Review.",
    });
    render?.();
    return;
  }

  const counts = buildEditorAiReviewAllCounts(state.editorChapter, includeReviewed);
  const work = buildEditorAiReviewAllWork(state.editorChapter, initialReviewMode, includeReviewed);
  if (!counts.languageCode || work.length === 0) {
    const translations = includeReviewed ? "translations" : "unreviewed translations";
    applyEditorAiReviewAllModal({
      step: "configure",
      status: "idle",
      languageCode: counts.languageCode,
      reviewedCount: counts.reviewedCount,
      totalTranslationCount: counts.totalTranslationCount,
      totalCount: 0,
      languageProgress: buildLanguageProgress(counts.languageCode, 0),
      error: !includeReviewed && initialReviewMode === EDITOR_AI_REVIEW_MODE_CLARITY && counts.totalCount > 0
        ? "Every unreviewed translation was already checked, and none has changed since."
        : initialReviewMode === EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS && counts.totalCount > 0
          ? `No ${translations} have corresponding source text to compare.`
          : `There are no ${translations} to review.`,
    });
    render?.();
    return;
  }

  let providerId = "";
  let modelId = "";
  try {
    const ensureProviderReady =
      typeof operations.ensureAiReviewAllProviderReady === "function"
        ? operations.ensureAiReviewAllProviderReady
        : ensureAiReviewAllProviderReady;
    ({ providerId, modelId } = await ensureProviderReady(render));
  } catch (error) {
    if (!isActiveAiReviewAllRun(runId, editorChapter.chapterId)) {
      return;
    }
    applyEditorAiReviewAllModal({
      step: "configure",
      status: "idle",
      error: error instanceof Error ? error.message : String(error),
    });
    render?.();
    return;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  if (!isActiveAiReviewAllRun(runId, editorChapter.chapterId)) {
    return;
  }
  if (!Number.isFinite(team?.installationId) || !context?.project?.name) {
    applyEditorAiReviewAllModal({
      step: "configure",
      status: "idle",
      error: "Could not resolve the current project.",
    });
    render?.();
    return;
  }

  const reviewMode = normalizeEditorAiReviewMode(state.editorChapter.aiReviewAllModal?.reviewMode);
  const clarity = reviewMode === EDITOR_AI_REVIEW_MODE_CLARITY;
  const meaningComments = reviewMode === EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS;
  const commentOnly = isEditorAiReviewCommentMode(reviewMode);
  const meaning = isEditorAiReviewMeaningMode(reviewMode);
  const sourceLanguageCode = selectedEditorReviewSourceLanguageCode(state.editorChapter);
  const targetLanguageCode = counts.languageCode;
  const isInRunScope = (row) => isRowInReviewScope(row, targetLanguageCode, includeReviewed);
  const commentFingerprintForRow = (row) => meaningComments
    ? editorAiReviewMeaningFingerprint(row, sourceLanguageCode, targetLanguageCode)
    : editorAiReviewContentFingerprint(row, targetLanguageCode);
  let completedCount = 0;
  let flaggedCount = 0;
  let started = false;
  const runProgress = () => ({ completedCount, totalCount: work.length, flaggedCount, includeReviewed });
  applyEditorAiReviewAllModal({
    isOpen: true,
    step: "reviewing",
    status: "loading",
    error: "",
    reviewMode,
    languageCode: targetLanguageCode,
    reviewedCount: counts.reviewedCount,
    totalTranslationCount: counts.totalTranslationCount,
    completedCount,
    totalCount: work.length,
    languageProgress: buildLanguageProgress(targetLanguageCode, work.length, completedCount),
  });
  render?.();

  const isReviewActive = () => isActiveAiReviewAllRun(runId, editorChapter.chapterId);

  const targetSections = (row) => editorAiReviewTargetSections(row, targetLanguageCode, reviewMode, sourceLanguageCode);
  const loadHistoryForItem = async (item, latestTranslation) =>
    meaning && (!meaningComments || latestTranslation.trim())
      ? loadAssistantTargetLanguageHistory({
        chapterId: editorChapter.chapterId,
        rowId: item.rowId,
        targetLanguageCode,
        targetText: latestTranslation,
      })
      : [];

  // Count rows without findings in comment modes without writing to them.
  const countClearRows = (count) => {
    if (count <= 0) {
      return;
    }
    completedCount += count;
    applyEditorAiReviewAllModal({
      step: "reviewing",
      status: "loading",
      completedCount,
      totalCount: work.length,
      languageProgress: buildLanguageProgress(targetLanguageCode, work.length, completedCount),
    });
    render?.({ scope: "translate-ai-review-all-modal" });
  };

  // An AI Review comment added to the row open in the comments pane shows there
  // at once.
  const refreshCommentsPaneForRows = (rowIds) => {
    if (
      commentOnly
      && state.editorChapter.sidebarTab === "comments"
      && rowIds.includes(state.editorChapter.activeRowId)
    ) {
      loadActiveEditorRowComments(render);
    }
  };

  const suggestionsForRow = (row, reviewPayload) =>
    commentOnly
      ? reviewCommentSuggestions(
        reviewPayload,
        reviewPayload?.sentFingerprint ?? commentFingerprintForRow(row),
        meaningComments,
      )
      : safeReviewSuggestionsForRow(row, targetLanguageCode, reviewPayload);

  // Writes one review result while the row is still eligible.
  const applyReviewOutcome = async (item, reviewPayload) => {
    const currentRow = findEditorRowById(item.rowId, state.editorChapter);
    if (
      !isInRunScope(currentRow)
      || (meaningComments && commentFingerprintForRow(currentRow) !== reviewPayload.sentFingerprint)
    ) {
      return "skip";
    }
    if (commentOnly && !reviewCommentFor(reviewPayload)) {
      countClearRows(1);
      return "ok";
    }
    const { markerIntegrityRejected, ...writeFields } = suggestionsForRow(currentRow, reviewPayload);
    if (markerIntegrityRejected) {
      reportBackendNonfatalError({
        operation: "ai-review",
        reason: "footnote-marker-integrity",
      });
    }
    const savePayload = await invokeEditorWriteCommand("apply_gtms_editor_ai_review_result", {
      input: {
        installationId: team.installationId,
        projectId: context.project.id,
        repoName: context.project.name,
        chapterId: editorChapter.chapterId,
        rowId: item.rowId,
        languageCode: targetLanguageCode,
        ...writeFields,
        aiModel: modelId,
      },
    }, { render, actionKind: "sharedWrite", rowId: item.rowId });
    if (savePayload?.markerIntegrityRejected === true) {
      reportBackendNonfatalError({
        operation: "ai-review-write",
        reason: "footnote-marker-integrity",
      });
    }
    if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
      return "chapter-changed";
    }
    operations.updateEditorChapterRow?.(item.rowId, (currentRow) =>
      applyReviewResultToRow(currentRow, targetLanguageCode, savePayload, commentOnly),
    );
    state.editorChapter = {
      ...state.editorChapter,
      chapterBaseCommitSha:
        typeof savePayload?.chapterBaseCommitSha === "string" && savePayload.chapterBaseCommitSha.trim()
          ? savePayload.chapterBaseCommitSha.trim()
          : state.editorChapter.chapterBaseCommitSha,
    };
    reconcileDirtyTrackedEditorRows([item.rowId]);
    if (
      state.editorChapter.activeRowId === item.rowId
      && state.editorChapter.activeLanguageCode === targetLanguageCode
    ) {
      loadActiveEditorFieldHistory(render);
    }
    refreshCommentsPaneForRows([item.rowId]);

    completedCount += 1;
    if (commentOnly) {
      flaggedCount += 1;
    }
    applyEditorAiReviewAllModal({
      step: "reviewing",
      status: "loading",
      completedCount,
      totalCount: work.length,
      languageProgress: buildLanguageProgress(targetLanguageCode, work.length, completedCount),
    });
    render?.({ scope: "translate-visible-rows", rowIds: [item.rowId], reason: "ai-review-all" });
    render?.({ scope: "translate-ai-review-all-modal" });
    return "ok";
  };

  // Writes all valid results from one batch response through one Tauri command
  // and one git commit. One commit per row starves interactive saves in the
  // write path on long runs (same failure mode AI Translate All had before its
  // grouped save). Returns "chapter-changed" or "ok".
  const applyReviewOutcomesBatch = async (resultEntries) => {
    const entries = commentOnly
      ? resultEntries.filter(({ reviewPayload }) => reviewCommentFor(reviewPayload))
      : resultEntries;
    countClearRows(resultEntries.length - entries.length);
    if (entries.length === 0) {
      return "ok";
    }
    let markerIntegrityRejected = false;
    const rows = entries.map(({ item, reviewPayload }) => {
      const currentRow = findEditorRowById(item.rowId, state.editorChapter);
      const { markerIntegrityRejected: rejected, ...writeFields } = suggestionsForRow(currentRow, reviewPayload);
      markerIntegrityRejected ||= rejected;
      return { rowId: item.rowId, ...writeFields };
    });
    if (markerIntegrityRejected) {
      reportBackendNonfatalError({
        operation: "ai-review-batch",
        reason: "footnote-marker-integrity",
      });
    }
    const applyBatch =
      typeof operations.applyAiReviewResultsBatch === "function"
        ? operations.applyAiReviewResultsBatch
        : (input) =>
          invokeEditorWriteCommand("apply_gtms_editor_ai_review_results_batch", { input }, {
            render,
            actionKind: "sharedWrite",
          });
    const savePayload = await applyBatch({
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
      languageCode: targetLanguageCode,
      rows,
      aiModel: modelId,
    });
    if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
      return "chapter-changed";
    }
    const resultsByRowId = new Map(
      (Array.isArray(savePayload?.rows) ? savePayload.rows : []).map((row) => [row.rowId, row]),
    );
    if ([...resultsByRowId.values()].some((row) => row?.markerIntegrityRejected === true)) {
      reportBackendNonfatalError({
        operation: "ai-review-batch-write",
        reason: "footnote-marker-integrity",
      });
    }
    const appliedRowIds = [];
    for (const { item } of entries) {
      const rowPayload = resultsByRowId.get(item.rowId);
      if (!rowPayload) {
        continue;
      }
      operations.updateEditorChapterRow?.(item.rowId, (currentRow) =>
        applyReviewResultToRow(currentRow, targetLanguageCode, rowPayload, commentOnly),
      );
      appliedRowIds.push(item.rowId);
    }
    state.editorChapter = {
      ...state.editorChapter,
      wordCounts:
        savePayload?.wordCounts && typeof savePayload.wordCounts === "object"
          ? savePayload.wordCounts
          : state.editorChapter.wordCounts,
      chapterBaseCommitSha:
        typeof savePayload?.chapterBaseCommitSha === "string" && savePayload.chapterBaseCommitSha.trim()
          ? savePayload.chapterBaseCommitSha.trim()
          : state.editorChapter.chapterBaseCommitSha,
    };
    reconcileDirtyTrackedEditorRows(appliedRowIds);
    if (
      appliedRowIds.includes(state.editorChapter.activeRowId)
      && state.editorChapter.activeLanguageCode === targetLanguageCode
    ) {
      loadActiveEditorFieldHistory(render);
    }
    refreshCommentsPaneForRows(appliedRowIds);

    completedCount += appliedRowIds.length;
    if (commentOnly) {
      flaggedCount += appliedRowIds.length;
    }
    applyEditorAiReviewAllModal({
      step: "reviewing",
      status: "loading",
      completedCount,
      totalCount: work.length,
      languageProgress: buildLanguageProgress(targetLanguageCode, work.length, completedCount),
    });
    render?.({ scope: "translate-visible-rows", rowIds: appliedRowIds, reason: "ai-review-all" });
    render?.({ scope: "translate-ai-review-all-modal" });
    return "ok";
  };

  // Reviews one row through the single-row command path (fallback + length-1
  // batches). Returns "abort" | "chapter-changed" | "ok" | "skip".
  // preloadedHistory ({ targetText, history }) lets a batch fallback reuse the
  // history it already loaded instead of re-running the git-history invoke,
  // as long as the row text history was loaded for is still current.
  // The AI call holds a pool slot (sharing the run's in-flight cap with batch
  // requests) and the write goes through the apply lane, never both at once.
  const reviewSingleItem = async (item, preloadedHistory, tools) => {
    if (!isReviewActive()) {
      return "abort";
    }
    const row = findEditorRowById(item.rowId, state.editorChapter);
    const { latestTranslation, footnotes, imageCaption: latestImageCaption } = targetSections(row);
    const latestFootnote = editorFootnotesPlainText(footnotes);
    if (
      !isInRunScope(row)
      || (!latestTranslation.trim() && !latestFootnote.trim() && !latestImageCaption.trim())
    ) {
      return "skip";
    }

    started = true;
    const targetLanguageHistory =
      preloadedHistory && preloadedHistory.targetText === latestTranslation
        ? preloadedHistory.history
        : await loadHistoryForItem(item, latestTranslation);
    // QA-entry notes ask for corrections, which a clarity check never makes.
    const qaHintsByRowId = clarity ? new Map() : await loadEditorAiReviewQaHints({
      targetLanguageCode,
      rows: [{
        rowId: item.rowId,
        text: latestTranslation,
        footnote: latestFootnote,
        imageCaption: latestImageCaption,
      }],
    });
    if (!isReviewActive()) {
      return "abort";
    }
    const sentFingerprint = commentOnly ? commentFingerprintForRow(row) : "";
    const reviewPayload = await tools.withSlot(() => invoke("run_ai_review", {
      request: buildEditorAiReviewRequest({
        chapterState: state.editorChapter,
        row,
        providerId,
        modelId,
        reviewMode,
        sourceLanguageCode,
        targetLanguageCode,
        targetLanguageHistory,
        qaHints: qaHintsByRowId.get(item.rowId) ?? [],
        installationId: team.installationId,
      }),
    }));
    if (!isReviewActive()) {
      return "abort";
    }
    const outcomePayload = commentOnly
      ? { ...reviewPayload, sentFingerprint }
      : reviewPayload;
    return tools.inApplyLane(() => applyReviewOutcome(item, outcomePayload));
  };

  const reviewBatch = async (batch, tools) => {
    const liveItems = [];
    for (const item of batch.items) {
      const row = findEditorRowById(item.rowId, state.editorChapter);
      const { latestTranslation, footnotes, imageCaption: latestImageCaption } = targetSections(row);
      const latestFootnote = editorFootnotesPlainText(footnotes);
      if (
        !isInRunScope(row)
        || (!latestTranslation.trim() && !latestFootnote.trim() && !latestImageCaption.trim())
      ) {
        continue;
      }
      // Sent values are captured so results can be validated against what was
      // actually reviewed once the (long) batch call returns.
      liveItems.push({
        item, row, latestTranslation, latestFootnote, latestImageCaption,
        sentFingerprint: meaningComments ? commentFingerprintForRow(row) : "",
      });
    }
    if (liveItems.length === 0) {
      return "ok";
    }

    started = true;

    const targetLanguageHistoryByRowId = new Map();
    if (meaning) {
      // 2 (not 3) per batch: with AI_BATCH_CONCURRENCY batches in flight the
      // worst case is pool × this many concurrent local git-history
      // processes, which is the number to keep small (Windows process spawns
      // are the slow path).
      await mapWithConcurrency(liveItems, 2, async ({ item, latestTranslation }) => {
        const history = await loadHistoryForItem(item, latestTranslation);
        targetLanguageHistoryByRowId.set(item.rowId, history);
      });
      if (!isReviewActive()) {
        return "abort";
      }
    }

    const qaHintsByRowId = clarity ? new Map() : await loadEditorAiReviewQaHints({
      targetLanguageCode,
      rows: liveItems.map((entry) => ({
        rowId: entry.item.rowId,
        text: entry.latestTranslation,
        footnote: entry.latestFootnote,
        imageCaption: entry.latestImageCaption,
      })),
    });
    if (!isReviewActive()) {
      return "abort";
    }

    const request = buildEditorAiReviewBatchRequest({
      chapterState: state.editorChapter,
      rows: liveItems.map((entry) => entry.row),
      sourceLanguageCode,
      targetLanguageCode,
      providerId,
      modelId,
      reviewMode,
      targetLanguageHistoryByRowId,
      qaHintsByRowId,
      installationId: team.installationId,
    });

    const runBatch =
      typeof operations.runAiReviewBatch === "function"
        ? operations.runAiReviewBatch
        : (batchRequest) => invoke("run_ai_review_batch", { request: batchRequest });

    const preloadedHistoryForEntry = (entry) => {
      const history = targetLanguageHistoryByRowId.get(entry.item.rowId);
      return history === undefined
        ? null
        : { targetText: entry.latestTranslation, history };
    };

    let payload;
    try {
      payload = await runWithTransientAiRetry({
        withSlot: tools.withSlot,
        isRunActive: isReviewActive,
        call: () => {
          // Start log pairs with the success log below to make batch overlap
          // visible in the console: with the pool active, several "started"
          // lines should appear before the first "succeeded".
          console.info("[gtms ai-review] Batch review call started.", {
            rowCount: liveItems.length,
          });
          return runBatch(request);
        },
        onRetry: (attempt, error) => {
          console.warn("[gtms ai-review] Batch review call hit a transient provider error; retrying on the batch path.", {
            attempt,
            error: error instanceof Error ? error.message : String(error),
          });
        },
      });
    } catch (error) {
      console.warn("[gtms ai-review] Batch review call failed; reviewing these rows one at a time.", {
        rowCount: liveItems.length,
        error: error instanceof Error ? error.message : String(error),
      });
      // The invoke wrapper owns the terminal command failure. Successful fallback is
      // diagnostic context, not a separate product defect.
      addTelemetryBreadcrumb({ operation: "ai-review-batch", reason: "fallback-single-row" });
      if (!isReviewActive()) {
        return "abort";
      }
      for (const entry of liveItems) {
        const outcome = await reviewSingleItem(entry.item, preloadedHistoryForEntry(entry), tools);
        if (outcome === "abort" || outcome === "chapter-changed") {
          return outcome;
        }
      }
      return "ok";
    }
    if (!isReviewActive()) {
      return "abort";
    }

    const returnedById = new Map(
      (Array.isArray(payload?.rows) ? payload.rows : []).map((row) => [row.rowId, row]),
    );
    console.info("[gtms ai-review] Batch review call succeeded.", {
      requestedRowCount: liveItems.length,
      returnedRowCount: returnedById.size,
    });
    const missingRowIds = liveItems
      .filter((entry) => !returnedById.has(entry.item.rowId))
      .map((entry) => entry.item.rowId);
    if (missingRowIds.length > 0) {
      // The model failed to echo these rowIds back; they fall through to the
      // single-row path below. One aggregate report per batch, not per row.
      console.warn("[gtms ai-review] Batch response is missing rows; reviewing them individually.", {
        missingRowIds,
      });
      reportBackendNonfatalError({ operation: "ai-review-batch", reason: "missing-rows" });
    }
    // Partition and apply inside the lane so the row validation and the write
    // happen against the same state snapshot, with no other batch's apply
    // between them.
    const { batchOutcome, fallbackEntries } = await tools.inApplyLane(async () => {
      const batchApplyEntries = [];
      const laneFallbackEntries = [];
      for (const entry of liveItems) {
        const { item } = entry;
        // Re-validate against the CURRENT row: the batch call leaves a long
        // window in which the user or background sync may have changed this row.
        const currentRow = findEditorRowById(item.rowId, state.editorChapter);
        const { latestTranslation: currentTranslation, footnotes, imageCaption: currentImageCaption } = targetSections(currentRow);
        const currentFootnote = editorFootnotesPlainText(footnotes);
        if (
          !isInRunScope(currentRow)
          || (!currentTranslation.trim() && !currentFootnote.trim() && !currentImageCaption.trim())
        ) {
          continue;
        }
        const rowResult = returnedById.get(item.rowId);
        const textChangedMidFlight =
          currentTranslation !== entry.latestTranslation
          || currentFootnote !== entry.latestFootnote
          || currentImageCaption !== entry.latestImageCaption
          || (meaningComments && commentFingerprintForRow(currentRow) !== entry.sentFingerprint);
        // A changed row gets re-reviewed against its current text through the
        // single-row path instead of receiving a verdict for text it no longer has.
        if (rowResult && !textChangedMidFlight) {
          batchApplyEntries.push({ item, reviewPayload: rowResult });
        } else {
          laneFallbackEntries.push(entry);
        }
      }
      return {
        batchOutcome: await applyReviewOutcomesBatch(batchApplyEntries),
        fallbackEntries: laneFallbackEntries,
      };
    });
    if (batchOutcome !== "ok") {
      return batchOutcome;
    }
    for (const entry of fallbackEntries) {
      if (!isReviewActive()) {
        return "abort";
      }
      const outcome = await reviewSingleItem(entry.item, preloadedHistoryForEntry(entry), tools);
      if (outcome === "abort" || outcome === "chapter-changed") {
        return outcome;
      }
    }
    return "ok";
  };

  try {
    // Row lookup map: avoids an O(chapter rows) findEditorRowById scan per work
    // item during chunking.
    const rowsById = new Map(
      (Array.isArray(state.editorChapter?.rows) ? state.editorChapter.rows : [])
        .map((row) => [row.rowId, row]),
    );
    // Subtitle cues are reviewed in stretches of adjacent rows so the review
    // sees words Translate All moved between neighbouring cues. A clarity
    // check batches only adjacent rows of any chapter, so each batch reads as
    // continuous text with its true neighbours as context.
    const adjacentPositions = clarity
      ? chapterRowPositions(state.editorChapter)
      : subtitleCuePositions(state.editorChapter);
    const batches = chunkTranslateAllWork(work, {
      ...(adjacentPositions
        ? {
          continuesBatch: (previousItem, item) =>
            cuesAreAdjacent(adjacentPositions, previousItem.rowId, item.rowId),
        }
        : {}),
      sourceTokensForItem: (item) =>
        estimateSourceTokens(
          readEditorReviewRowFieldText(rowsById.get(item.rowId), targetLanguageCode),
        ),
    });
    // Up to AI_BATCH_CONCURRENCY batches run their AI calls concurrently; the
    // pool's apply lane keeps every write serialized (the review applies
    // invoke commands directly, with no write queue underneath).
    const concurrencyOverride = Number(operations.aiBatchConcurrency);
    const pool = createAiBatchPool({
      concurrency: Number.isFinite(concurrencyOverride) && concurrencyOverride > 0
        ? concurrencyOverride
        : AI_BATCH_CONCURRENCY,
      isRunActive: isReviewActive,
    });
    const outcome = await pool.run(batches, async (batch, tools) => {
      const result = batch.items.length === 1
        ? await reviewSingleItem(batch.items[0], null, tools)
        : await reviewBatch(batch, tools);
      // "skip" (row went stale before its AI call) continues the run; only
      // abort/chapter-changed/thrown errors may stop the pool.
      return result === "skip" ? "ok" : result;
    });
    if (outcome === "chapter-changed" || state.editorChapter?.chapterId !== editorChapter.chapterId) {
      return;
    }
    if (outcome === "abort") {
      if (started) {
        enablePleaseCheckFilterAndShowModal("", runProgress(), reviewMode);
        render?.();
      }
      return;
    }
  } catch (error) {
    if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (started) {
      enablePleaseCheckFilterAndShowModal(message, runProgress(), reviewMode);
      showNoticeBadge(message || "AI Review failed.", render);
      render?.();
      return;
    }
    applyEditorAiReviewAllModal({
      step: "configure",
      status: "idle",
      error: message,
    });
    render?.();
    return;
  }

  if (activeReviewAllRunId !== runId) {
    if (started) {
      enablePleaseCheckFilterAndShowModal("", runProgress(), reviewMode);
      render?.();
    }
    return;
  }
  enablePleaseCheckFilterAndShowModal("", runProgress(), reviewMode);
  render?.();
}

export const editorAiReviewAllTestApi = {
  applyReviewResultToRow,
  buildEditorAiReviewAllCounts,
  buildEditorAiReviewAllWork,
  getActiveReviewAllRunId: () => activeReviewAllRunId,
  resetActiveReviewAllRunId: () => {
    activeReviewAllRunId = 0;
  },
  reviewableTranslationRows,
  safeReviewSuggestionsForRow,
};
