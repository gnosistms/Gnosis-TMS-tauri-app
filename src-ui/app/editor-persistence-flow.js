import {
  editorRowChangedLanguageCodes,
  resolveDirtyTrackedEditorRowIds,
  rowFieldStatesEqual,
  rowHasFieldChanges,
  rowHasPersistedChanges,
  rowTextContentEqual,
} from "./editor-row-persistence-model.js";
import {
  markEditorRowDirty,
  reconcileDirtyTrackedEditorRows,
} from "./editor-dirty-row-state.js";
import {
  EDITOR_ROW_FILTER_MODE_HAS_CONFLICT,
  normalizeEditorChapterFilterState,
} from "./editor-filters.js";
import { loadActiveEditorFieldHistory } from "./editor-history-flow.js";
import { historyLastUpdateLabel } from "./editor-history.js";
import { srtGroupingEnabled, srtGroupForRow } from "./editor-srt-grouping.js";
import {
  applyOptimisticEditorHistoryEntry,
  createOptimisticEditorHistoryEntryFromRow,
  removeOptimisticEditorHistoryEntry,
} from "./editor-history-state.js";
import {
  applyEditorRowConflictDetected,
  applyEditorRowConflictResolvedWithRemote,
  applyEditorRowFieldValue,
  applyEditorRowMarkerSaved,
  applyEditorRowMarkerSaveFailed,
  applyEditorRowMarkerSaving,
  applyEditorRowPersistFailed,
  applyEditorRowPersistRequested,
  applyEditorRowPersistReset,
  applyEditorRowPersistSucceeded,
  applyEditorRowMergedWithRemote,
  applyEditorRowTextStyleSaved,
  applyEditorRowTextStyleSaveFailed,
  applyEditorRowTextStyleSaving,
  applyEditorRowTextStyleStaleSaved,
} from "./editor-persistence-state.js";
import {
  applyEditorChapterRowsUnreviewed,
  applyEditorChapterRowsUnreviewing,
  cancelEditorUnreviewAllModalState,
  editorChapterReviewedRowIds,
  openEditorUnreviewAllModalState,
  restoreEditorChapterRowsUnreviewing,
} from "./editor-review-state.js";
import { findChapterContextById, selectedProjectsTeam } from "./project-context.js";
import {
  createEditorClearTranslationsModalState,
  createEditorFootnoteEditorState,
  createEditorImageCaptionEditorState,
  state,
} from "./state.js";
import { showNoticeBadge } from "./status-feedback.js";
import { EDITOR_ROW_TEXT_STYLE_HEADING1, normalizeEditorRowTextStyle } from "./editor-row-text-style.js";
import { requestEditorOperation, waitForEditorOperationQueueIdle } from "./editor-operation-queue.js";
import { mergeEditorRowVersions } from "./editor-row-merge.js";
import {
  buildEditorFieldSelector,
  cloneRowFields,
  cloneRowFootnotes,
  cloneRowImages,
  findEditorRowById,
  normalizeFieldState,
} from "./editor-utils.js";
import {
  buildEditorFootnoteInsertion,
  normalizeEditorRowFootnotesForSave,
  serializeEditorFootnotesForLegacy,
} from "./editor-footnotes.js";
import { smartenInlineMarkupQuotes } from "./editor-inline-markup/smart-quotes.js";
import { mapInlineMarkupVisiblePositionToRawInsertionOffset } from "./editor-inline-markup.js";
import { chapterHasSrtSourceFormat, cloneRowTimings, rowTimingsEqual } from "./editor-timing.js";
import {
  assertQueuedEditorRowsReady,
  invokeQueuedEditorWriteCommand,
} from "./editor-queued-write.js";
import {
  ensureEditorRowReadyForWrite,
  reloadEditorRowFromDisk,
} from "./editor-row-sync-flow.js";
import {
  assertCurrentEditorWritePermission,
  editorWriteLockIsActive,
  handleEditorPermissionDenied,
  invokeEditorWriteCommand,
} from "./editor-write-permission.js";
import {
  enqueueRepoWrite,
  projectRepoScope,
  publishRepoInvalidation,
} from "./repo-write-queue.js";
import { renderEditorRowScoped } from "./editor-row-scoped-render.js";
import {
  pendingSrtGroupEdits, validateSrtGroupEdits, setSrtGroupEditError, finishSrtGroupEdits, proposeSrtMarkerRepair,
} from "./editor-srt-group-edit-flow.js";

const pendingEditorDirtyRowScanFrameByRowId = new Map();
const pendingEditorRowCommitMetadataByRowId = new Map();
const PENDING_LOCAL_SAVE_STATUS_REFRESH_MS = 10_000;
let pendingEditorFootnoteOpenRequest = null;
let pendingEditorImageCaptionOpenRequest = null;
let pendingSrtGroupSave = null;

function activeHistoryIncludesAnyRow(rowIds) {
  const chapter = state.editorChapter;
  return rowIds.includes(chapter?.activeRowId)
    || (srtGroupingEnabled(chapter) && srtGroupForRow(chapter, chapter.activeRowId)
      .some((row) => rowIds.includes(row.rowId)));
}


function normalizePendingEditorCommitMetadata(commitMetadata) {
  if (!commitMetadata || typeof commitMetadata !== "object") {
    return null;
  }

  const operation =
    typeof commitMetadata.operation === "string" ? commitMetadata.operation.trim() : "";
  const aiModel =
    typeof commitMetadata.aiModel === "string" ? commitMetadata.aiModel.trim() : "";
  if (!operation && !aiModel) {
    return null;
  }

  return {
    operation,
    aiModel,
  };
}

function takePendingEditorCommitMetadata(rowId) {
  if (!rowId) {
    return null;
  }

  const commitMetadata = pendingEditorRowCommitMetadataByRowId.get(rowId) ?? null;
  pendingEditorRowCommitMetadataByRowId.delete(rowId);
  return commitMetadata;
}

function editorRowTextCoalesceKey(chapterId, rowId) {
  return `rowText:${chapterId}:${rowId}`;
}

function editorChapterInvalidationKey(repoScope, chapterId) {
  return `editorChapter:${repoScope}:${chapterId}`;
}

function activeEditorHistoryLanguageForRow(rowId) {
  if (
    state.editorChapter?.activeRowId === rowId
    && typeof state.editorChapter?.activeLanguageCode === "string"
    && state.editorChapter.activeLanguageCode.trim()
  ) {
    return state.editorChapter.activeLanguageCode;
  }

  return "";
}

function statusNoteForEditorMarker(kind, enabled) {
  if (kind === "reviewed") {
    return enabled ? "Marked reviewed" : "Marked unreviewed";
  }
  if (kind === "please-check") {
    return enabled ? 'Marked "Please check"' : 'Removed "Please check"';
  }
  return "Updated markers";
}

function statusNoteForPendingLocalSave(operation) {
  const operationId = typeof operation?.operationId === "string" ? operation.operationId : "";
  const status = typeof operation?.status === "string" && operation.status.trim()
    ? operation.status.trim()
    : "queued";
  return operationId
    ? `Local save ${operationId}: ${status}.`
    : `Local save: ${status}.`;
}

function applyOptimisticHistoryForRow(render, rowId, languageCode, operation, options = {}) {
  if (!rowId || !languageCode || !operation?.operationId || !state.editorChapter?.chapterId) {
    return;
  }

  const row = findEditorRowById(rowId, state.editorChapter);
  const entry = createOptimisticEditorHistoryEntryFromRow(row, languageCode, {
    operationId: operation.operationId,
    coalesceKey: operation.coalesceKey,
    operationType: options.operationType,
    statusNote: options.statusNote,
    aiModel: options.aiModel,
    message: options.message,
  });
  const previousChapter = state.editorChapter;
  state.editorChapter = applyOptimisticEditorHistoryEntry(
    state.editorChapter,
    rowId,
    languageCode,
    entry,
  );
  if (state.editorChapter !== previousChapter) {
    render?.({ scope: "translate-history" });
    schedulePendingLocalSaveStatusRefresh(render, operation.operationId);
  }
}

function schedulePendingLocalSaveStatusRefresh(render, operationId) {
  if (!operationId || typeof render !== "function") {
    return;
  }

  const setTimer =
    typeof window !== "undefined" && typeof window.setTimeout === "function"
      ? window.setTimeout.bind(window)
      : typeof globalThis.setTimeout === "function"
        ? globalThis.setTimeout.bind(globalThis)
        : null;
  if (!setTimer) {
    return;
  }

  setTimer(() => {
    const entries = Array.isArray(state.editorChapter?.history?.entries)
      ? state.editorChapter.history.entries
      : [];
    const stillPending = entries.some(
      (entry) => entry?.optimistic === true && entry.operationId === operationId,
    );
    if (stillPending) {
      render({ scope: "translate-history" });
    }
  }, PENDING_LOCAL_SAVE_STATUS_REFRESH_MS);
}

function updateOptimisticHistoryStatusForOperation(render, operation) {
  if (!operation?.operationId || !state.editorChapter?.chapterId) {
    return;
  }

  const history = state.editorChapter.history;
  const entries = Array.isArray(history?.entries) ? history.entries : [];
  let changed = false;
  const nextEntries = entries.map((entry) => {
    if (entry?.optimistic !== true || entry.operationId !== operation.operationId) {
      return entry;
    }
    const statusNote = statusNoteForPendingLocalSave(operation);
    if (entry.statusNote === statusNote) {
      return entry;
    }
    changed = true;
    return {
      ...entry,
      statusNote,
    };
  });

  if (!changed) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    history: {
      ...history,
      entries: nextEntries,
    },
  };
  render?.({ scope: "translate-history" });
}

function removeOptimisticHistoryForOperation(render, operation) {
  if (!operation?.operationId || !state.editorChapter?.chapterId) {
    return;
  }

  const previousChapter = state.editorChapter;
  state.editorChapter = removeOptimisticEditorHistoryEntry(
    state.editorChapter,
    operation.operationId,
  );
  if (state.editorChapter !== previousChapter) {
    render?.({ scope: "translate-history" });
  }
}

function cloneQueueContextValue(value) {
  if (value == null) {
    return value;
  }
  return typeof structuredClone === "function"
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function serializeFootnoteMapForLegacy(footnotes) {
  return Object.fromEntries(
    Object.entries(footnotes && typeof footnotes === "object" ? footnotes : {}).map(([code, value]) => [
      code,
      serializeEditorFootnotesForLegacy(value),
    ]),
  );
}

function rebaseRowTextInputForRun(operationValue) {
  const input = cloneQueueContextValue(operationValue?.input ?? {});
  if (operationValue?.rebaseBaseOnRun !== true) {
    return input;
  }

  if (state.editorChapter?.chapterId !== operationValue.chapterId) {
    return input;
  }

  const currentRow = findEditorRowById(operationValue.rowId, state.editorChapter);
  if (!currentRow) {
    return input;
  }

  // A save queued behind History may include an optimistic restore in an
  // untouched language. Carry its settled text and notes together, without
  // overwriting an intentional edit (including a deletion) in this save.
  const persistedFields = cloneRowFields(currentRow.persistedFields ?? currentRow.baseFields);
  const persistedFootnotes = serializeFootnoteMapForLegacy(currentRow.persistedFootnotes ?? currentRow.baseFootnotes);
  const carryForward = (queued, persisted, code) => {
    if (Object.hasOwn(persisted, code)) queued[code] = persisted[code];
    else delete queued[code];
  };
  for (const code of new Set([...Object.keys(input.fields), ...Object.keys(input.footnotes)])) {
    if (input.fields[code] !== input.baseFields[code] || input.footnotes[code] !== input.baseFootnotes[code]) continue;
    if (input.fields[code] === persistedFields[code] && input.footnotes[code] === persistedFootnotes[code]) continue;
    if (input.fields[code] === currentRow.fields?.[code]
      && (input.footnotes[code] ?? "") === serializeEditorFootnotesForLegacy(currentRow.footnotes?.[code])) continue;
    carryForward(input.fields, persistedFields, code);
    carryForward(input.footnotes, persistedFootnotes, code);
  }
  input.baseFields = persistedFields;
  input.baseFootnotes = persistedFootnotes;
  // Captions can also arrive from a background import while a save waits.
  for (const [key, baseKey, persistedKey] of [
    ["imageCaptions", "baseImageCaptions", "persistedImageCaptions"],
    ["attributions", "baseAttributions", "persistedAttributions"],
  ]) {
    const persisted = cloneRowFields(currentRow[persistedKey] ?? currentRow[baseKey]);
    for (const code of new Set([...Object.keys(input[key]), ...Object.keys(persisted)])) {
      if (input[key][code] === input[baseKey][code] && input[key][code] !== currentRow[key]?.[code]) {
        carryForward(input[key], persisted, code);
      }
    }
    input[baseKey] = persisted;
  }
  input.baseTimings = cloneRowTimings(currentRow.persistedTimings ?? currentRow.baseTimings);
  return input;
}

function normalizeEditorRowForPersist(row, options = {}) {
  if (!row || typeof row !== "object") {
    return row;
  }

  const fields = cloneRowFields(row.fields);
  const footnotes = cloneRowFootnotes(row.footnotes);
  const imageCaptions = cloneRowFields(row.imageCaptions);
  let changed = false;
  const languageCodes = new Set([
    ...Object.keys(fields),
    ...Object.keys(footnotes),
    ...Object.keys(imageCaptions),
  ]);
  // Smart quotes are applied only to changed columns or the explicitly blurred
  // language. A save is per row but the edit is per column: rewriting siblings (the
  // source, a teammate's language, text imported with straight quotes) on
  // the way past made every "did the text change under me?" comparison in
  // the AI flows fail after any save of the same row.
  const changedLanguageCodes = editorRowChangedLanguageCodes(row);
  // Leaving a text editor is also an explicit request to normalize that
  // language, even when its imported/persisted wording was left unchanged.
  if (options.quoteLanguageCode) {
    changedLanguageCodes.add(options.quoteLanguageCode);
  }
  const smarten = (languageCode, text) =>
    changedLanguageCodes.has(languageCode)
      ? smartenInlineMarkupQuotes(text, { language: languageCode })
      : text;
  for (const languageCode of languageCodes) {
    const normalized = normalizeEditorRowFootnotesForSave(fields[languageCode] ?? "", footnotes[languageCode]);
    // Convert straight quotes to typographic quotes as the last text transform, so
    // footnote-marker handling above sees the user's literal text first. The same
    // transform runs on captions and footnote bodies — all three are inline-markup
    // prose the reader sees.
    const nextText = smarten(languageCode, normalized.text);
    if (nextText !== (fields[languageCode] ?? "")) {
      fields[languageCode] = nextText;
      changed = true;
    }
    const nextCaption = smarten(languageCode, imageCaptions[languageCode] ?? "");
    if (nextCaption !== (imageCaptions[languageCode] ?? "")) {
      imageCaptions[languageCode] = nextCaption;
      changed = true;
    }
    const smartenedFootnotes = normalized.footnotes.map((entry) => {
      const smartText = smarten(languageCode, entry.text ?? "");
      return smartText === entry.text ? entry : { ...entry, text: smartText };
    });
    if (!rowTextContentEqual(
      {},
      { [languageCode]: footnotes[languageCode] ?? [] },
      {},
      {},
      { [languageCode]: smartenedFootnotes },
      {},
    )) {
      footnotes[languageCode] = smartenedFootnotes;
      changed = true;
    }
  }

  return changed ? { ...row, fields, footnotes, imageCaptions } : row;
}

function lockConflictFilter() {
  if (!state.editorChapter?.chapterId) {
    return;
  }

  const currentFilters = normalizeEditorChapterFilterState(state.editorChapter.filters);
  if (currentFilters.rowFilterMode === EDITOR_ROW_FILTER_MODE_HAS_CONFLICT) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    filters: {
      ...currentFilters,
      rowFilterMode: EDITOR_ROW_FILTER_MODE_HAS_CONFLICT,
    },
  };
}

function cancelScheduledDirtyRowScan(rowId) {
  const pendingScan = pendingEditorDirtyRowScanFrameByRowId.get(rowId);
  if (!pendingScan) {
    return;
  }

  if (Number.isInteger(pendingScan.frameId) && pendingScan.frameId !== 0) {
    window.cancelAnimationFrame(pendingScan.frameId);
  }
  if (Number.isInteger(pendingScan.verifyFrameId) && pendingScan.verifyFrameId !== 0) {
    window.cancelAnimationFrame(pendingScan.verifyFrameId);
  }

  pendingEditorDirtyRowScanFrameByRowId.delete(rowId);
}

function updateUnreviewAllModalError(message = "", render) {
  if (!state.editorChapter?.chapterId || !state.editorChapter?.unreviewAllModal?.isOpen) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    unreviewAllModal: {
      ...state.editorChapter.unreviewAllModal,
      status: "idle",
      error: message,
    },
  };
  render?.();
}

function updateClearTranslationsModalError(message = "", render) {
  if (!state.editorChapter?.chapterId || !state.editorChapter?.clearTranslationsModal?.isOpen) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    clearTranslationsModal: {
      ...state.editorChapter.clearTranslationsModal,
      status: "idle",
      error: message,
    },
  };
  render?.();
}

function rowHasPendingCommentWrite(rowId, chapterState = state.editorChapter) {
  if (!rowId || !chapterState?.chapterId) {
    return false;
  }

  const comments = chapterState.comments;
  const commentsRowId = typeof comments?.rowId === "string" ? comments.rowId : "";
  return commentsRowId === rowId && (comments?.status === "saving" || comments?.status === "deleting");
}

function scopedEditorRows(chapterState = state.editorChapter, options = {}) {
  const rowIdFilter = Array.isArray(options?.rowIds)
    ? new Set(options.rowIds.filter(Boolean))
    : null;
  const excludeRowId = typeof options?.excludeRowId === "string" ? options.excludeRowId : "";

  return (Array.isArray(chapterState?.rows) ? chapterState.rows : []).filter((row) => {
    const rowId = row?.rowId;
    return Boolean(rowId) && rowId !== excludeRowId && (!rowIdFilter || rowIdFilter.has(rowId));
  });
}

function rowHasPendingDurableWrite(row, chapterState) {
  return (
    row?.saveStatus === "saving"
    || row?.markerSaveState?.status === "saving"
    || row?.textStyleSaveState?.status === "saving"
    || rowHasPersistedChanges(row)
    || rowHasPendingCommentWrite(row?.rowId, chapterState)
  );
}

export function hasPendingEditorWrites(chapterState = state.editorChapter, options = {}) {
  return pendingSrtGroupEdits(chapterState, options).length > 0 || scopedEditorRows(chapterState, options).some((row) =>
    rowHasPendingDurableWrite(row, chapterState),
  );
}

export function countPendingEditorWriteRows(chapterState = state.editorChapter) {
  return pendingSrtGroupEdits(chapterState).length + scopedEditorRows(chapterState).filter((row) =>
    rowHasPendingDurableWrite(row, chapterState),
  ).length;
}

function activeEditorRowFieldIsFocused() {
  if (typeof document === "undefined" || typeof HTMLTextAreaElement !== "function") {
    return false;
  }

  const activeElement = document.activeElement;
  return (
    activeElement instanceof HTMLTextAreaElement
    && activeElement.matches("[data-editor-row-field]")
  );
}

function chapterNeedsRefreshBeforeMarkerBatchUpdate(chapterState = state.editorChapter) {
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

function formatUnreviewAllCount(count) {
  return count === 1 ? "1 row" : `${count} rows`;
}

function formatClearTranslationsCount(count) {
  return count === 1 ? "1 row" : `${count} rows`;
}

function nextChapterBaseCommitSha(payload, chapterState = state.editorChapter) {
  return typeof payload?.chapterBaseCommitSha === "string" && payload.chapterBaseCommitSha.trim()
    ? payload.chapterBaseCommitSha.trim()
    : chapterState?.chapterBaseCommitSha ?? null;
}

function editorChapterLanguageCodes(chapterState = state.editorChapter) {
  return (Array.isArray(chapterState?.languages) ? chapterState.languages : [])
    .map((language) => String(language?.code ?? "").trim())
    .filter(Boolean);
}

function normalizeClearTranslationsLanguageCodes(chapterState, languageCodes) {
  const validCodes = new Set(editorChapterLanguageCodes(chapterState));
  const selectedCodes = Array.isArray(languageCodes) ? languageCodes : [];
  const normalized = [];
  const seen = new Set();
  for (const rawCode of selectedCodes) {
    const code = String(rawCode ?? "").trim();
    if (!code || seen.has(code) || !validCodes.has(code)) {
      continue;
    }
    seen.add(code);
    normalized.push(code);
  }
  return normalized;
}

function clearTranslationsRowsForBatch(chapterState, languageCodes) {
  const selectedCodes = normalizeClearTranslationsLanguageCodes(chapterState, languageCodes);
  if (selectedCodes.length === 0) {
    return [];
  }

  return (Array.isArray(chapterState?.rows) ? chapterState.rows : []).flatMap((row) => {
    const rowId = String(row?.rowId ?? "").trim();
    if (!rowId || row?.lifecycleState === "deleted" || row?.remotelyDeleted === true) {
      return [];
    }

    const fields = {};
    const footnotes = {};
    const imageCaptions = {};
    const attributions = {};
    const removeImages = [];
    for (const languageCode of selectedCodes) {
      if (String(row?.fields?.[languageCode] ?? "") !== "") {
        fields[languageCode] = "";
      }
      if (serializeEditorFootnotesForLegacy(row?.footnotes?.[languageCode]) !== "") {
        footnotes[languageCode] = "";
      }
      if (String(row?.imageCaptions?.[languageCode] ?? "") !== "") {
        imageCaptions[languageCode] = "";
      }
      if (String(row?.attributions?.[languageCode] ?? "") !== "") {
        attributions[languageCode] = "";
      }
      if (row?.images?.[languageCode]) {
        removeImages.push(languageCode);
      }
    }

    return Object.keys(fields).length > 0
      || Object.keys(footnotes).length > 0
      || Object.keys(imageCaptions).length > 0
      || Object.keys(attributions).length > 0
      || removeImages.length > 0
      ? [{
        rowId,
        fields,
        footnotes,
        imageCaptions,
        ...(Object.keys(attributions).length ? { attributions } : {}),
        removeImages,
      }]
      : [];
  });
}

function applyEditorChapterRowsTranslationsCleared(chapterState, languageCodes, rowIds) {
  const selectedCodes = normalizeClearTranslationsLanguageCodes(chapterState, languageCodes);
  const changedRowIds = new Set(Array.isArray(rowIds) ? rowIds.filter(Boolean) : []);
  if (!chapterState?.chapterId || selectedCodes.length === 0 || changedRowIds.size === 0) {
    return chapterState;
  }

  return {
    ...chapterState,
    rows: (Array.isArray(chapterState.rows) ? chapterState.rows : []).map((row) => {
      if (!changedRowIds.has(row?.rowId)) {
        return row;
      }

      const fields = cloneRowFields(row.fields);
      const persistedFields = cloneRowFields(row.persistedFields);
      const baseFields = cloneRowFields(row.baseFields);
      const footnotes = cloneRowFootnotes(row.footnotes);
      const persistedFootnotes = cloneRowFootnotes(row.persistedFootnotes);
      const baseFootnotes = cloneRowFootnotes(row.baseFootnotes);
      const imageCaptions = cloneRowFields(row.imageCaptions);
      const attributions = cloneRowFields(row.attributions);
      const persistedImageCaptions = cloneRowFields(row.persistedImageCaptions);
      const persistedAttributions = cloneRowFields(row.persistedAttributions);
      const baseImageCaptions = cloneRowFields(row.baseImageCaptions);
      const baseAttributions = cloneRowFields(row.baseAttributions);
      const images = cloneRowImages(row.images);
      const persistedImages = cloneRowImages(row.persistedImages);
      const baseImages = cloneRowImages(row.baseImages);
      for (const languageCode of selectedCodes) {
        fields[languageCode] = "";
        persistedFields[languageCode] = "";
        baseFields[languageCode] = "";
        footnotes[languageCode] = [];
        persistedFootnotes[languageCode] = [];
        baseFootnotes[languageCode] = [];
        imageCaptions[languageCode] = "";
        attributions[languageCode] = "";
        persistedImageCaptions[languageCode] = "";
        persistedAttributions[languageCode] = "";
        baseImageCaptions[languageCode] = "";
        baseAttributions[languageCode] = "";
        delete images[languageCode];
        delete persistedImages[languageCode];
        delete baseImages[languageCode];
      }

      return {
        ...row,
        fields,
        persistedFields,
        baseFields,
        footnotes,
        persistedFootnotes,
        baseFootnotes,
        imageCaptions,
        attributions,
        persistedImageCaptions,
        persistedAttributions,
        baseImageCaptions,
        baseAttributions,
        images,
        persistedImages,
        baseImages,
        saveStatus: "idle",
        saveError: "",
        freshness: row.freshness === "conflict" ? "conflict" : "fresh",
        conflictState: row.freshness === "conflict" ? row.conflictState : null,
      };
    }),
  };
}

function focusedEditorRowId() {
  const activeElement = document.activeElement;
  return typeof HTMLTextAreaElement === "function"
    && activeElement instanceof HTMLTextAreaElement
    && activeElement.matches("[data-editor-row-field]")
    ? activeElement.dataset.rowId ?? ""
    : "";
}

export function scheduleDirtyEditorRowScan(render, rowId, operations = {}, options = {}) {
  if (!rowId || typeof window === "undefined") {
    return;
  }

  cancelScheduledDirtyRowScan(rowId);

  const pendingScan = {
    frameId: 0,
    verifyFrameId: 0,
  };
  pendingScan.frameId = window.requestAnimationFrame(() => {
    pendingScan.frameId = 0;
    pendingScan.verifyFrameId = window.requestAnimationFrame(() => {
      pendingEditorDirtyRowScanFrameByRowId.delete(rowId);
      if (focusedEditorRowId() === rowId) {
        return;
      }

      // Ignore a failed navigation write from this blur. A later Cmd/Ctrl+S
      // blurs the failed row itself and can retry.
      const row = findEditorRowById(rowId, state.editorChapter);
      if (row?.saveStatus === "error" && row !== options.rowAtBlur) return;
      // A cue's pending write does not include a separate sentence draft.
      if (row?.saveStatus === "saving" && !pendingSrtGroupEdits(state.editorChapter, { rowIds: [rowId] }).length) return;

      if (options.quoteLanguageCode) {
        void persistEditorRowOnBlur(render, rowId, operations, options);
      } else {
        void flushDirtyEditorRows(render, operations, { rowIds: [rowId] });
      }
    });
  });

  pendingEditorDirtyRowScanFrameByRowId.set(rowId, pendingScan);
}

export async function flushDirtyEditorRows(render, operations = {}, options = {}) {
  if (!state.editorChapter?.chapterId) {
    return true;
  }
  if (editorWriteLockIsActive(state.editorChapter)) {
    return pendingSrtGroupEdits(state.editorChapter, options).length === 0;
  }
  if (!(await persistSrtGroupDrafts(render, operations, options))) return false;
  const waitForDurable = options?.waitForDurable !== false;

  const candidateRowIds = resolveDirtyTrackedEditorRowIds(state.editorChapter?.dirtyRowIds, {
    rowIds: Array.isArray(options?.rowIds) ? options.rowIds : null,
    excludeRowId: typeof options?.excludeRowId === "string" ? options.excludeRowId : "",
  });
  if (candidateRowIds.length === 0) {
    return !hasPendingEditorWrites(state.editorChapter, options);
  }

  for (const rowId of candidateRowIds) {
    const row = findEditorRowById(rowId, state.editorChapter);
    if (!row) {
      reconcileDirtyTrackedEditorRows([rowId]);
      continue;
    }

    // Blur or an explicit save may have won the race with navigation.
    // A newer edit moves the row back to dirty, so it still queues normally.
    if (row.saveStatus === "saving") {
      if (waitForDurable) {
        const key = editorRowTextCoalesceKey(state.editorChapter.chapterId, rowId);
        await waitForEditorOperationQueueIdle((operation) => operation.coalesceKey === key);
      }
      continue;
    }

    if (!rowHasPersistedChanges(row)) {
      reconcileDirtyTrackedEditorRows([rowId]);
      continue;
    }

    if (!rowHasFieldChanges(row)) {
      continue;
    }

    if (row.saveStatus === "conflict" || row.freshness === "conflict") {
      continue;
    }

    const queued = await persistEditorRowOnBlur(render, rowId, operations, {
      waitForDurable,
    });
    if (queued === false) {
      return false;
    }
  }

  reconcileDirtyTrackedEditorRows(candidateRowIds);
  if (!waitForDurable) {
    return true;
  }
  return !hasPendingEditorWrites(state.editorChapter, options);
}

export function updateEditorRowFieldValueForContentKind(
  rowId,
  languageCode,
  nextValue,
  contentKind = "field",
  options = {},
  operations = {},
) {
  const { updateEditorChapterRow } = operations;
  if (!rowId || !languageCode || typeof updateEditorChapterRow !== "function") {
    return;
  }

  updateEditorChapterRow(
    rowId,
    (row) => applyEditorRowFieldValue(row, languageCode, nextValue, contentKind, options),
  );
  markEditorRowDirty(rowId);
}

export function openEditorFootnote(render, rowId, languageCode, options = {}) {
  if (!rowId || !languageCode || !state.editorChapter?.chapterId) {
    return;
  }

  const row = findEditorRowById(rowId, state.editorChapter);
  const currentText = typeof row?.fields?.[languageCode] === "string"
    ? row.fields[languageCode]
    : String(row?.fields?.[languageCode] ?? "");
  const requestedVisibleInsertIndex = Number.isInteger(options.visibleInsertIndex)
    ? options.visibleInsertIndex
    : null;
  const requestedInsertIndex = requestedVisibleInsertIndex === null
    ? Number.isInteger(options.insertIndex)
      ? Math.max(0, Math.min(currentText.length, options.insertIndex))
      : null
    : mapInlineMarkupVisiblePositionToRawInsertionOffset(
      currentText,
      requestedVisibleInsertIndex,
    );
  let insertIndex = requestedInsertIndex ?? currentText.length;
  let selectionEnd = Number.isInteger(options.selectionEnd) ? Math.max(insertIndex, Math.min(currentText.length, options.selectionEnd)) : insertIndex;

  if (requestedInsertIndex === null && typeof document !== "undefined") {
    const activeElement = document.activeElement;
    const mainFieldSelector = buildEditorFieldSelector(rowId, languageCode, "field");
    if (
      activeElement instanceof HTMLTextAreaElement
      && activeElement.matches(mainFieldSelector)
    ) {
      insertIndex = Number.isInteger(activeElement.selectionStart)
        ? activeElement.selectionStart
        : currentText.length;
      selectionEnd = Number.isInteger(activeElement.selectionEnd)
        ? activeElement.selectionEnd
        : insertIndex;
    }
  }

  const currentFootnotes = row?.footnotes?.[languageCode];
  const insertion = buildEditorFootnoteInsertion(
    `${currentText.slice(0, insertIndex)}${currentText.slice(selectionEnd)}`,
    currentFootnotes,
    insertIndex,
    options.footnoteText,
  );
  const { marker, text: nextText } = insertion;

  const { updateEditorChapterRow } = options;
  if (typeof updateEditorChapterRow === "function") {
    updateEditorChapterRow(rowId, (currentRow) => {
      const withMarker = applyEditorRowFieldValue(currentRow, languageCode, nextText, "field");
      const footnotes = cloneRowFootnotes(withMarker.footnotes);
      footnotes[languageCode] = insertion.footnotes;
      return {
        ...withMarker,
        footnotes,
      };
    });
    markEditorRowDirty(rowId);
  }

  pendingEditorFootnoteOpenRequest = {
    rowId,
    languageCode,
    marker,
  };

  state.editorChapter = {
    ...state.editorChapter,
    footnoteEditor: {
      rowId,
      languageCode,
      marker,
    },
  };
  renderEditorRowScoped(render, rowId, "footnote-open");

  if (typeof window !== "undefined") {
    window.requestAnimationFrame(() => {
      const input = document.querySelector(
        `${buildEditorFieldSelector(rowId, languageCode, "footnote")}[data-footnote-marker="${CSS.escape(String(marker))}"]`,
      );
      if (input instanceof HTMLTextAreaElement) {
        input.focus({ preventScroll: true });
      }
      if (
        pendingEditorFootnoteOpenRequest?.rowId === rowId
        && pendingEditorFootnoteOpenRequest?.languageCode === languageCode
        && pendingEditorFootnoteOpenRequest?.marker === marker
      ) {
        pendingEditorFootnoteOpenRequest = null;
      }
    });
  }
}

export function openEditorFootnoteEntry(render, rowId, languageCode, marker, options = {}) {
  const normalizedMarker = Number.parseInt(String(marker ?? ""), 10);
  if (!rowId || !languageCode || !Number.isInteger(normalizedMarker) || !state.editorChapter?.chapterId) {
    return;
  }

  pendingEditorFootnoteOpenRequest = {
    rowId,
    languageCode,
    marker: normalizedMarker,
  };

  state.editorChapter = {
    ...state.editorChapter,
    footnoteEditor: {
      rowId,
      languageCode,
      marker: normalizedMarker,
    },
  };
  renderEditorRowScoped(render, rowId, "footnote-entry-open");

  if (typeof window !== "undefined") {
    window.requestAnimationFrame(() => {
      const input = document.querySelector(
        `${buildEditorFieldSelector(rowId, languageCode, "footnote")}[data-footnote-marker="${CSS.escape(String(normalizedMarker))}"]`,
      );
      if (input instanceof HTMLTextAreaElement) {
        input.focus({ preventScroll: true });
        const caret = input.value.length;
        input.setSelectionRange(caret, caret);
      }
      if (
        pendingEditorFootnoteOpenRequest?.rowId === rowId
        && pendingEditorFootnoteOpenRequest?.languageCode === languageCode
        && pendingEditorFootnoteOpenRequest?.marker === normalizedMarker
      ) {
        pendingEditorFootnoteOpenRequest = null;
      }
    });
  }
}

export function openEditorImageCaption(render, rowId, languageCode, options = {}) {
  if (!rowId || !languageCode || !state.editorChapter?.chapterId) {
    return;
  }

  pendingEditorImageCaptionOpenRequest = {
    rowId,
    languageCode,
  };

  state.editorChapter = {
    ...state.editorChapter,
    imageCaptionEditor: {
      rowId,
      languageCode,
    },
  };
  renderEditorRowScoped(render, rowId, "image-caption-open");

  if (typeof window !== "undefined") {
    window.requestAnimationFrame(() => {
      const input = document.querySelector(buildEditorFieldSelector(rowId, languageCode, "image-caption"));
      if (input instanceof HTMLTextAreaElement) {
        input.focus({ preventScroll: true });
      }
      if (
        pendingEditorImageCaptionOpenRequest?.rowId === rowId
        && pendingEditorImageCaptionOpenRequest?.languageCode === languageCode
      ) {
        pendingEditorImageCaptionOpenRequest = null;
      }
    });
  }
}

export function collapseEmptyEditorFootnote(render, rowId, languageCode, options = {}) {
  if (!rowId || !languageCode || !state.editorChapter?.chapterId) {
    return;
  }

  const activeMarker = Number.parseInt(String(state.editorChapter.footnoteEditor?.marker ?? ""), 10);
  if (
    state.editorChapter.footnoteEditor?.rowId !== rowId
    || state.editorChapter.footnoteEditor?.languageCode !== languageCode
  ) {
    return;
  }
  if (
    pendingEditorFootnoteOpenRequest?.rowId === rowId
    && pendingEditorFootnoteOpenRequest?.languageCode === languageCode
    && (
      !Number.isInteger(activeMarker)
      || pendingEditorFootnoteOpenRequest?.marker === activeMarker
    )
  ) {
    return;
  }

  const row = findEditorRowById(rowId, state.editorChapter);
  const footnotes = cloneRowFootnotes(row?.footnotes);
  const normalizedRow = normalizeEditorRowForPersist(row);
  const currentEntries = footnotes[languageCode] ?? [];
  const activeEntry = Number.isInteger(activeMarker)
    ? currentEntries.find((entry) => entry.marker === activeMarker) ?? null
    : null;
  // A blurred footnote with text stays in the document but closes its editor so it
  // renders as static inline markup (live links). An empty footnote is collapsed:
  // its marker and entry are stripped via the normalized row.
  const shouldStripEmptyFootnotes =
    activeEntry
      ? activeEntry.text.trim().length === 0
      : !currentEntries.some((entry) => entry.text.trim());

  if (shouldStripEmptyFootnotes && normalizedRow !== row) {
    state.editorChapter = {
      ...state.editorChapter,
      rows: state.editorChapter.rows.map((currentRow) =>
        currentRow?.rowId === rowId ? normalizedRow : currentRow
      ),
    };
  }
  state.editorChapter = {
    ...state.editorChapter,
    footnoteEditor: createEditorFootnoteEditorState(),
  };
  renderEditorRowScoped(render, rowId, "footnote-collapse");
}

export function collapseEditorImageCaption(render, rowId, languageCode) {
  if (!rowId || !languageCode || !state.editorChapter?.chapterId) {
    return;
  }

  if (
    state.editorChapter.imageCaptionEditor?.rowId !== rowId
    || state.editorChapter.imageCaptionEditor?.languageCode !== languageCode
  ) {
    return;
  }

  if (
    pendingEditorImageCaptionOpenRequest?.rowId === rowId
    && pendingEditorImageCaptionOpenRequest?.languageCode === languageCode
  ) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    imageCaptionEditor: createEditorImageCaptionEditorState(),
  };
  renderEditorRowScoped(render, rowId, "image-caption-collapse");
}

export async function resolveEditorMultipleH1Warning(render, confirmed, operations) {
  const rowId = state.editorChapter?.pendingH1RowId;
  if (!rowId) return;

  state.editorChapter = { ...state.editorChapter, pendingH1RowId: null };
  render?.({ scope: "translate-multiple-h1-modal" });
  if (confirmed) {
    await updateEditorRowTextStyle(render, rowId, EDITOR_ROW_TEXT_STYLE_HEADING1, operations, {
      multipleH1Confirmed: true,
    });
  }
}

export async function updateEditorRowTextStyle(render, rowId, nextTextStyle, operations = {}, options = {}) {
  if (chapterHasSrtSourceFormat(state.editorChapter?.sourceFormats)) return;
  const { updateEditorChapterRow } = operations;
  if (!rowId || typeof updateEditorChapterRow !== "function") {
    return;
  }

  const editorChapter = state.editorChapter;
  if (!editorChapter?.chapterId) {
    return;
  }

  const normalizedTextStyle = normalizeEditorRowTextStyle(nextTextStyle);
  const row = await ensureEditorRowReadyForWrite(render, rowId);
  if (!row || state.editorChapter?.chapterId !== editorChapter.chapterId) {
    return;
  }

  const previousTextStyle = normalizeEditorRowTextStyle(row.textStyle);
  if (previousTextStyle === normalizedTextStyle) {
    return;
  }

  if (rowHasPendingCommentWrite(rowId, editorChapter)) {
    showNoticeBadge("Finish saving comments before updating the row style.", render);
    return;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return;
  }

  try {
    assertCurrentEditorWritePermission({ actionKind: "sharedWrite", rowId });
  } catch (error) {
    if (!handleEditorPermissionDenied(error, render)) {
      showNoticeBadge(error?.message ?? String(error), render);
    }
    return;
  }

  if (
    normalizedTextStyle === EDITOR_ROW_TEXT_STYLE_HEADING1
    && !options.multipleH1Confirmed
    && state.editorChapter.rows.some((other) =>
      other.rowId !== rowId
      && other.lifecycleState !== "deleted"
      && !other.remotelyDeleted
      && normalizeEditorRowTextStyle(other.textStyle) === EDITOR_ROW_TEXT_STYLE_HEADING1
    )
  ) {
    if (!state.editorChapter.pendingH1RowId) {
      state.editorChapter = { ...state.editorChapter, pendingH1RowId: rowId };
      render?.({ scope: "translate-multiple-h1-modal" });
    }
    return;
  }

  if (rowHasFieldChanges(row)) {
    const queued = await persistEditorRowOnBlur(render, rowId, operations, { waitForDurable: false });
    if (queued === false || state.editorChapter?.chapterId !== editorChapter.chapterId) {
      return;
    }
  }

  const operationValue = {
    input: {
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
      rowId,
      textStyle: normalizedTextStyle,
    },
    chapterId: editorChapter.chapterId,
    rowId,
    nextTextStyle: normalizedTextStyle,
    previousTextStyle,
    permissionContext: {
      team: cloneQueueContextValue(team),
      project: cloneQueueContextValue(context.project),
      chapter: cloneQueueContextValue(context.chapter),
      row: cloneQueueContextValue(row),
      actionKind: "sharedWrite",
    },
  };

  const renderStyleChange = (options = {}) => {
    // Leaving Quote changes the body itself. Refresh its textarea even when it
    // is focused, so the next keystroke cannot replace the appended attribution.
    const convertsAttribution = previousTextStyle === "quote" && normalizedTextStyle !== "quote";
    if (convertsAttribution || options.preserveActiveEditorUndo !== true || !activeEditorRowFieldIsFocused()) {
      renderEditorRowScoped(render, rowId, "text-style-change");
    }
    if (state.editorChapter?.activeRowId === rowId) {
      render?.({ scope: "translate-sidebar" });
    }
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    rowScope: `${repoScope}:${editorChapter.chapterId}:${rowId}`,
    coalesceKey: `textStyle:${editorChapter.chapterId}:${rowId}`,
    kind: "textStyle",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      rowId,
      textStyle: normalizedTextStyle,
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    applyOptimistic: (operation) => {
      if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
        return;
      }
      updateEditorChapterRow(
        rowId,
        (currentRow) => applyEditorRowTextStyleSaving(currentRow, normalizedTextStyle),
      );
      markEditorRowDirty(rowId);
      applyOptimisticHistoryForRow(
        render,
        rowId,
        activeEditorHistoryLanguageForRow(rowId),
        operation,
        {
          operationType: "text-style",
          message: "Update row style",
        },
      );
      renderStyleChange();
    },
    run: async (operation) => {
      const { chapterId, rowId, previousTextStyle, nextTextStyle } = operation.value;
      const currentRow = state.editorChapter?.chapterId === chapterId
        ? findEditorRowById(rowId, state.editorChapter)
        : null;
      const savedStyle = normalizeEditorRowTextStyle(currentRow?.persistedTextStyle ?? previousTextStyle);
      // Leaving Quote moves the attribution into the body, so this transition
      // requires a settled draft. Other style saves can preserve ongoing typing.
      assertQueuedEditorRowsReady({
        chapterId,
        rowIds: [rowId],
        forbidPendingText: savedStyle === "quote" && nextTextStyle !== "quote",
        message: "Refresh or resolve the row before updating its style.",
      });
      return invokeQueuedEditorWriteCommand(
        "update_gtms_editor_row_text_style",
        { input: operation.value.input },
        operation.value.permissionContext,
        render,
      );
    },
    onSuccess: (payload, operation) => {
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId !== value.chapterId) {
        return;
      }
      updateEditorChapterRow(
        value.rowId,
        (currentRow) => applyEditorRowTextStyleSaved(currentRow, payload),
      );
      state.editorChapter = {
        ...state.editorChapter,
        chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
        wordCounts: payload?.wordCounts ?? state.editorChapter.wordCounts,
      };
      reconcileDirtyTrackedEditorRows([value.rowId]);
      renderStyleChange({ preserveActiveEditorUndo: true });

      if (activeHistoryIncludesAnyRow([value.rowId])) {
        loadActiveEditorFieldHistory(render, {
          clearOptimisticOperationId: operation?.operationId,
        });
      }
    },
    onStaleSuccess: (payload, operation) => {
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId !== value.chapterId) {
        return;
      }
      updateEditorChapterRow(
        value.rowId,
        (currentRow) => applyEditorRowTextStyleStaleSaved(currentRow, payload),
      );
      state.editorChapter = {
        ...state.editorChapter,
        chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
        wordCounts: payload?.wordCounts ?? state.editorChapter.wordCounts,
      };
      reconcileDirtyTrackedEditorRows([value.rowId]);
      renderStyleChange({ preserveActiveEditorUndo: true });
    },
    onError: (error, operation) => {
      const message = error instanceof Error ? error.message : String(error);
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId === value.chapterId) {
        removeOptimisticHistoryForOperation(render, operation);
        updateEditorChapterRow(
          value.rowId,
          (currentRow) => applyEditorRowTextStyleSaveFailed(
            currentRow,
            null,
            message,
          ),
        );
        reconcileDirtyTrackedEditorRows([value.rowId]);
        renderStyleChange();
      }
      showNoticeBadge(message || "The row style could not be saved.", render);
    },
  });
  requested.promise.catch(() => {});
}

export async function toggleEditorRowFieldMarker(
  render,
  rowId,
  languageCode,
  kind,
  operations = {},
  options = {},
) {
  const { updateEditorChapterRow } = operations;
  if (
    !rowId
    || !languageCode
    || (kind !== "reviewed" && kind !== "please-check")
    || typeof updateEditorChapterRow !== "function"
  ) {
    return;
  }

  const editorChapter = state.editorChapter;
  if (!editorChapter?.chapterId) {
    return;
  }

  if (!(await flushDirtyEditorRows(render, operations, { excludeRowId: rowId, waitForDurable: false }))) {
    showNoticeBadge("Finish saving the current row before updating review markers.", render);
    return;
  }

  if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
    return;
  }

  const row = await ensureEditorRowReadyForWrite(render, rowId);
  if (!row) {
    return;
  }

  if (rowHasPendingCommentWrite(rowId, editorChapter)) {
    showNoticeBadge("Finish saving comments before updating review markers.", render);
    return;
  }

  const currentFieldState = normalizeFieldState(row.fieldStates?.[languageCode]);
  const nextEnabled = kind === "reviewed"
    ? !currentFieldState.reviewed
    : !currentFieldState.pleaseCheck;
  const nextFieldState = {
    ...currentFieldState,
    ...(kind === "reviewed"
      ? { reviewed: nextEnabled }
      : { pleaseCheck: nextEnabled }),
  };

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return;
  }

  try {
    assertCurrentEditorWritePermission({ actionKind: "sharedWrite", rowId });
  } catch (error) {
    if (!handleEditorPermissionDenied(error, render)) {
      showNoticeBadge(error?.message ?? String(error), render);
    }
    return;
  }

  const previousFieldState = currentFieldState;

  if (rowHasFieldChanges(row)) {
    const queued = await persistEditorRowOnBlur(render, rowId, operations, { waitForDurable: false });
    if (queued === false || state.editorChapter?.chapterId !== editorChapter.chapterId) {
      return;
    }
  }

  const operationValue = {
    input: {
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
      rowId,
      languageCode,
      flag: kind,
      enabled: nextEnabled,
    },
    chapterId: editorChapter.chapterId,
    rowId,
    languageCode,
    kind,
    nextFieldState,
    previousFieldState,
    permissionContext: {
      team: cloneQueueContextValue(team),
      project: cloneQueueContextValue(context.project),
      chapter: cloneQueueContextValue(context.chapter),
      row: cloneQueueContextValue(row),
      actionKind: "sharedWrite",
    },
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    rowScope: `${repoScope}:${editorChapter.chapterId}:${rowId}`,
    coalesceKey: `marker:${editorChapter.chapterId}:${rowId}:${languageCode}:${kind}`,
    kind: "marker",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      rowId,
      languageCode,
      markerKind: kind,
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    applyOptimistic: (operation, previousOperation) => {
      if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
        return;
      }
      markEditorRowDirty(rowId);
      updateEditorChapterRow(
        rowId,
        (currentRow) => applyEditorRowMarkerSaving(currentRow, languageCode, kind, nextFieldState),
      );
      applyOptimisticHistoryForRow(
        render,
        rowId,
        languageCode,
        operation,
        {
          operationType: "editor-marker",
          statusNote: statusNoteForEditorMarker(kind, nextEnabled),
          message: "Update review marker",
        },
      );
      if (previousOperation?.status === "queued") {
        reconcileDirtyTrackedEditorRows([rowId]);
      }
      renderEditorRowScoped(render, rowId, "marker-optimistic");
      render?.({ scope: "translate-sidebar" });
    },
    run: async (operation) => {
      assertQueuedEditorRowsReady({
        chapterId: operation.value.chapterId,
        rowIds: [operation.value.rowId],
        forbidPendingText: true,
        message: "Refresh or resolve the row before updating review markers.",
      });
      return invokeQueuedEditorWriteCommand(
        "update_gtms_editor_row_field_flag",
        { input: operation.value.input },
        operation.value.permissionContext,
        render,
      );
    },
    onSuccess: (payload, operation) => {
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId !== value.chapterId) {
        return;
      }
      updateEditorChapterRow(
        value.rowId,
        (currentRow) => applyEditorRowMarkerSaved(currentRow, value.languageCode, payload),
      );
      state.editorChapter = {
        ...state.editorChapter,
        chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
      };
      reconcileDirtyTrackedEditorRows([value.rowId]);
      renderEditorRowScoped(render, value.rowId, "marker-saved");

      if (
        activeHistoryIncludesAnyRow([value.rowId])
        && state.editorChapter.activeLanguageCode === value.languageCode
      ) {
        loadActiveEditorFieldHistory(render, {
          clearOptimisticOperationId: operation?.operationId,
          historyOnly: true,
        });
      }
    },
    onError: (error, operation) => {
      const message = error instanceof Error ? error.message : String(error);
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId === value.chapterId) {
        removeOptimisticHistoryForOperation(render, operation);
        updateEditorChapterRow(
          value.rowId,
          (currentRow) => applyEditorRowMarkerSaveFailed(
            currentRow,
            value.languageCode,
            value.previousFieldState,
            message,
          ),
        );
        reconcileDirtyTrackedEditorRows([value.rowId]);
        renderEditorRowScoped(render, value.rowId, "marker-save-failed");
        render?.({ scope: "translate-sidebar" });
      }
      showNoticeBadge(message || "The review marker could not be saved.", render);
    },
  });
  requested.promise.catch(() => {});
}

export function openEditorUnreviewAllModal(render) {
  const chapterState = state.editorChapter;
  const languageCode =
    typeof chapterState?.selectedTargetLanguageCode === "string"
      ? chapterState.selectedTargetLanguageCode.trim()
      : "";
  if (!chapterState?.chapterId || !languageCode) {
    return;
  }

  state.editorChapter = openEditorUnreviewAllModalState(chapterState, languageCode);
  render?.();
}

export function cancelEditorUnreviewAllModal(render) {
  if (!state.editorChapter?.chapterId) {
    return;
  }

  state.editorChapter = cancelEditorUnreviewAllModalState(state.editorChapter);
  render?.();
}

export function openEditorClearTranslationsModal(render) {
  if (!state.editorChapter?.chapterId) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    clearTranslationsModal: {
      ...createEditorClearTranslationsModalState(),
      isOpen: true,
    },
  };
  render?.();
}

export function cancelEditorClearTranslationsModal(render) {
  if (!state.editorChapter?.chapterId) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    clearTranslationsModal: createEditorClearTranslationsModalState(),
  };
  render?.();
}

export function updateEditorClearTranslationsLanguageSelection(render, languageCode, selected) {
  if (!state.editorChapter?.chapterId || !state.editorChapter?.clearTranslationsModal?.isOpen) {
    return;
  }

  const currentCodes = normalizeClearTranslationsLanguageCodes(
    state.editorChapter,
    state.editorChapter.clearTranslationsModal.selectedLanguageCodes,
  );
  const nextCodes = new Set(currentCodes);
  const code = String(languageCode ?? "").trim();
  if (selected) {
    nextCodes.add(code);
  } else {
    nextCodes.delete(code);
  }

  state.editorChapter = {
    ...state.editorChapter,
    clearTranslationsModal: {
      ...state.editorChapter.clearTranslationsModal,
      selectedLanguageCodes: normalizeClearTranslationsLanguageCodes(
        state.editorChapter,
        [...nextCodes],
      ),
      error: "",
    },
  };
  render?.();
}

export function reviewEditorClearTranslations(render) {
  if (!state.editorChapter?.chapterId || !state.editorChapter?.clearTranslationsModal?.isOpen) {
    return;
  }

  const selectedLanguageCodes = normalizeClearTranslationsLanguageCodes(
    state.editorChapter,
    state.editorChapter.clearTranslationsModal.selectedLanguageCodes,
  );
  if (selectedLanguageCodes.length === 0) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    clearTranslationsModal: {
      ...state.editorChapter.clearTranslationsModal,
      step: "confirm",
      selectedLanguageCodes,
      error: "",
    },
  };
  render?.();
}

export async function confirmEditorUnreviewAll(render, operations = {}) {
  const editorChapter = state.editorChapter;
  const modal = editorChapter?.unreviewAllModal;
  const languageCode =
    typeof modal?.languageCode === "string" ? modal.languageCode.trim() : "";
  if (!editorChapter?.chapterId || !modal?.isOpen || modal.status === "loading" || !languageCode) {
    return;
  }

  await flushDirtyEditorRows(render, operations, { waitForDurable: false });
  if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
    return;
  }

  if (chapterNeedsRefreshBeforeMarkerBatchUpdate(state.editorChapter)) {
    updateUnreviewAllModalError(
      "Refresh or resolve the file before marking every translation unreviewed.",
      render,
    );
    return;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return;
  }

  try {
    assertCurrentEditorWritePermission({ actionKind: "sharedWrite" });
  } catch (error) {
    if (!handleEditorPermissionDenied(error, render)) {
      updateUnreviewAllModalError(error?.message ?? String(error), render);
      showNoticeBadge(error?.message ?? String(error), render);
    }
    return;
  }

  // The modal closes and the markers clear right away; the commit waits its turn in
  // the repo write queue, which can mean waiting out a background GitHub sync.
  const optimisticRowIds = editorChapterReviewedRowIds(state.editorChapter, languageCode);
  const operationValue = {
    input: {
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
      languageCode,
    },
    chapterId: editorChapter.chapterId,
    languageCode,
    optimisticRowIds,
    permissionContext: {
      team: cloneQueueContextValue(team),
      project: cloneQueueContextValue(context.project),
      chapter: cloneQueueContextValue(context.chapter),
      actionKind: "sharedWrite",
    },
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    kind: "unreviewAll",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      languageCode,
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    applyOptimistic: () => {
      if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
        return;
      }
      state.editorChapter = applyEditorChapterRowsUnreviewing(
        state.editorChapter,
        languageCode,
        optimisticRowIds,
      );
      // Dirty rows also hold off the next background sync until the commit lands.
      for (const rowId of optimisticRowIds) {
        markEditorRowDirty(rowId);
      }
      render?.();
    },
    run: async (operation) => {
      assertQueuedEditorRowsReady({
        chapterId: operation.value.chapterId,
        includeAllRows: true,
        message: "Refresh or resolve the file before marking every translation unreviewed.",
      });
      return invokeQueuedEditorWriteCommand("clear_gtms_editor_reviewed_markers", {
        input: {
          ...operation.value.input,
        },
      }, operation.value.permissionContext, render);
    },
    onSuccess: (payload, operation) => {
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId !== value.chapterId) {
        return;
      }

      const changedRowIds = Array.isArray(payload?.rowIds) ? payload.rowIds.filter(Boolean) : [];
      const activeLanguageCode = state.editorChapter.activeLanguageCode;
      state.editorChapter = {
        ...applyEditorChapterRowsUnreviewed(state.editorChapter, value.languageCode),
        chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
      };
      reconcileDirtyTrackedEditorRows();
      render?.();

      if (
        activeHistoryIncludesAnyRow(changedRowIds)
        && activeLanguageCode === value.languageCode
      ) {
        loadActiveEditorFieldHistory(render);
      }

      showNoticeBadge(
        changedRowIds.length > 0
          ? `Marked ${formatUnreviewAllCount(changedRowIds.length)} unreviewed.`
          : "All translations are already unreviewed.",
        render,
      );
    },
    onError: (error, operation) => {
      const message = error instanceof Error ? error.message : String(error);
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId === value.chapterId) {
        state.editorChapter = restoreEditorChapterRowsUnreviewing(
          state.editorChapter,
          value.languageCode,
          value.optimisticRowIds,
        );
        reconcileDirtyTrackedEditorRows(value.optimisticRowIds);
        render?.();
      }
      showNoticeBadge(message || "The reviewed markers could not be cleared.", render);
    },
  });
  requested.promise.catch(() => {});
}

export async function confirmEditorClearTranslations(render, operations = {}) {
  const editorChapter = state.editorChapter;
  const modal = editorChapter?.clearTranslationsModal;
  const selectedLanguageCodes = normalizeClearTranslationsLanguageCodes(
    editorChapter,
    modal?.selectedLanguageCodes,
  );
  if (
    !editorChapter?.chapterId
    || !modal?.isOpen
    || modal.status === "loading"
    || modal.step !== "confirm"
    || selectedLanguageCodes.length === 0
  ) {
    return;
  }

  await flushDirtyEditorRows(render, operations, { waitForDurable: false });
  if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
    return;
  }

  if (chapterNeedsRefreshBeforeMarkerBatchUpdate(state.editorChapter)) {
    updateClearTranslationsModalError(
      "Refresh or resolve the file before clearing translations.",
      render,
    );
    return;
  }

  const rows = clearTranslationsRowsForBatch(state.editorChapter, selectedLanguageCodes);
  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return;
  }

  try {
    assertCurrentEditorWritePermission({ actionKind: "sharedWrite" });
  } catch (error) {
    if (!handleEditorPermissionDenied(error, render)) {
      updateClearTranslationsModalError(error?.message ?? String(error), render);
      showNoticeBadge(error?.message ?? String(error), render);
    }
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    clearTranslationsModal: {
      ...state.editorChapter.clearTranslationsModal,
      status: "loading",
      error: "",
      selectedLanguageCodes,
    },
  };
  render?.();

  if (rows.length === 0) {
    const payload = {
      rowIds: [],
      wordCounts: state.editorChapter?.wordCounts ?? {},
      chapterBaseCommitSha: state.editorChapter?.chapterBaseCommitSha ?? null,
    };
    state.editorChapter = {
      ...state.editorChapter,
      wordCounts:
        payload?.wordCounts && typeof payload.wordCounts === "object"
          ? payload.wordCounts
          : state.editorChapter.wordCounts,
      chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
      clearTranslationsModal: createEditorClearTranslationsModalState(),
    };
    render?.();
    showNoticeBadge("Selected translations are already empty.", render);
    return;
  }

  const operationValue = {
    input: {
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
      rows,
      commitMessage: `Clear ${selectedLanguageCodes.join(", ")} translations`,
      operation: "clear-translations",
    },
    chapterId: editorChapter.chapterId,
    selectedLanguageCodes,
    rows,
    permissionContext: {
      team: cloneQueueContextValue(team),
      project: cloneQueueContextValue(context.project),
      chapter: cloneQueueContextValue(context.chapter),
      actionKind: "sharedWrite",
    },
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    kind: "clearTranslations",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      rowIds: rows.map((row) => row.rowId).filter(Boolean),
      languageCodes: selectedLanguageCodes,
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    run: async (operation) => {
      assertQueuedEditorRowsReady({
        chapterId: operation.value.chapterId,
        includeAllRows: true,
        forbidPendingText: true,
        message: "Refresh or resolve the file before clearing translations.",
      });
      // An earlier queued deletion may have removed a captured target from the
      // active rows since the batch was prepared.
      assertQueuedEditorRowsReady({
        chapterId: operation.value.chapterId,
        rowIds: operation.value.rows.map((row) => row.rowId),
        message: "Refresh or resolve the file before clearing translations.",
      });
      return invokeQueuedEditorWriteCommand("update_gtms_editor_row_fields_batch", {
        input: {
          ...operation.value.input,
        },
      }, operation.value.permissionContext, render);
    },
    onSuccess: (payload, operation) => {
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId !== value.chapterId) {
        return;
      }

      const changedRowIds = Array.isArray(payload?.rowIds) ? payload.rowIds.filter(Boolean) : [];
      const activeLanguageCode = state.editorChapter.activeLanguageCode;
      state.editorChapter = {
        ...applyEditorChapterRowsTranslationsCleared(
          state.editorChapter,
          value.selectedLanguageCodes,
          changedRowIds,
        ),
        wordCounts:
          payload?.wordCounts && typeof payload.wordCounts === "object"
            ? payload.wordCounts
            : state.editorChapter.wordCounts,
        chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
        clearTranslationsModal: createEditorClearTranslationsModalState(),
      };
      reconcileDirtyTrackedEditorRows(changedRowIds);
      render?.();

      if (
        activeHistoryIncludesAnyRow(changedRowIds)
        && value.selectedLanguageCodes.includes(activeLanguageCode)
      ) {
        loadActiveEditorFieldHistory(render);
      }

      showNoticeBadge(
        changedRowIds.length > 0
          ? `Cleared translations in ${formatClearTranslationsCount(changedRowIds.length)}.`
          : "Selected translations are already empty.",
        render,
      );
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : String(error);
      updateClearTranslationsModalError(message, render);
      showNoticeBadge(message || "The translations could not be cleared.", render);
    },
  });
  requested.promise.catch(() => {});
}

export async function persistEditorRowOnBlur(render, rowId, operations = {}, options = {}) {
  if (pendingSrtGroupEdits(state.editorChapter, { rowIds: [rowId] }).length) {
    return persistSrtGroupDrafts(render, operations, { ...options, rowIds: [rowId] });
  }
  return persistEditorRow(render, rowId, operations, options);
}

async function persistSrtGroupDrafts(render, operations, options = {}) {
  if (pendingSrtGroupSave) {
    if (!(await pendingSrtGroupSave)) return false;
  }
  const chapter = state.editorChapter;
  if (chapter?.srtMarkerModal) return false;
  // Do not repair a partially composed IME sequence.
  for (const edit of pendingSrtGroupEdits(chapter, options)) {
    if (edit.composing) return false;
    if (typeof document !== "undefined") {
      const input = document.querySelector(`[data-editor-row-field][data-row-id="${CSS.escape(edit.firstRowId)}"][data-language-code="${CSS.escape(edit.languageCode)}"]`);
      if (input?.dataset.editorComposing === "true") return false;
    }
  }
  const results = validateSrtGroupEdits(chapter, options);
  if (!results.length) return true;
  for (const result of results) {
    if (result.error || result.corrected) {
      proposeSrtMarkerRepair(result);
      render?.();
      return false;
    }
    if (result.edit.needsMarkerReview && !options.confirmSrtMarkerRepair) return false;
  }
  pendingSrtGroupSave = saveSrtGroupResults(render, operations, results);
  try { return await pendingSrtGroupSave; }
  finally { pendingSrtGroupSave = null; }
}

async function saveSrtGroupResults(render, operations, results) {
  // Let earlier cue saves finish before copying the sentence into the rows.
  // Otherwise a footnote save sees the new text as dirty and writes it again
  // outside the sentence batch.
  const chapter = state.editorChapter;
  const savingIds = results.flatMap(({ edit }) => edit.memberRowIds)
    .filter((id) => findEditorRowById(id, chapter)?.saveStatus === "saving");
  if (savingIds.length) {
    const keys = new Set(savingIds.map((id) => editorRowTextCoalesceKey(chapter.chapterId, id)));
    await waitForEditorOperationQueueIdle((operation) => keys.has(operation.coalesceKey));
    if (state.editorChapter?.chapterId !== chapter.chapterId
      || savingIds.some((id) => findEditorRowById(id, state.editorChapter)?.saveStatus === "error")) return false;
  }

  const items = [];
  for (const result of results) {
    for (const [index, rowId] of result.edit.memberRowIds.entries()) {
      const row = findEditorRowById(rowId, state.editorChapter);
      if (!row || row.lifecycleState === "deleted" || row.freshness === "conflict") {
        setSrtGroupEditError(result.edit.key, "A subtitle changed or has a conflict. Resolve it before saving this group.");
        return false;
      }
      if (row.fields?.[result.edit.languageCode] !== result.parts[index]) {
        operations.updateEditorChapterRow(rowId, (current) => applyEditorRowFieldValue(current, result.edit.languageCode, result.parts[index]));
        markEditorRowDirty(rowId);
      }
      items.push({ rowId, languageCode: result.edit.languageCode });
    }
  }
  return persistEditorRowsBatch(render, items, operations, {
    waitForDurable: true, srtGroupResults: results, commitMessage: "Edit subtitle sentence group",
  });
}

// Saves a group of programmatically edited rows (AI Translate All batch
// responses) as one queued operation and one git commit, instead of one commit
// per row. Only the given languages' text is sent per row. The batch input is
// rebuilt from current state at run time (parity with the per-row rebase), so
// a save that waited in the queue commits the text the user currently sees,
// and rows that entered a conflict state are left to conflict resolution.
export async function persistEditorRowsBatch(render, items, operations = {}, options = {}) {
  const {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
  } = operations;
  const editorChapter = state.editorChapter;
  const normalizedItems = (Array.isArray(items) ? items : []).filter(
    (item) => item?.rowId && item?.languageCode,
  );
  if (
    normalizedItems.length === 0
    || !editorChapter?.chapterId
    || typeof updateEditorChapterRow !== "function"
    || typeof applyEditorSelectionsToProjectState !== "function"
  ) {
    return false;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return false;
  }

  try {
    assertCurrentEditorWritePermission({ actionKind: "sharedWrite" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!handleEditorPermissionDenied(error, render)) {
      showNoticeBadge(message || "The rows could not be saved.", render);
    }
    return false;
  }

  const commitMetadata = normalizePendingEditorCommitMetadata(options?.commitMetadata);
  const operationValue = {
    chapterId: editorChapter.chapterId,
    items: normalizedItems.map((item) => ({
      rowId: item.rowId,
      languageCode: item.languageCode,
    })),
    commitMessage: typeof options?.commitMessage === "string" ? options.commitMessage.trim() : "",
    operation: commitMetadata?.operation ?? "",
    aiModel: commitMetadata?.aiModel ?? "",
    inputBase: {
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
    },
    permissionContext: {
      team: cloneQueueContextValue(team),
      project: cloneQueueContextValue(context.project),
      chapter: cloneQueueContextValue(context.chapter),
      actionKind: "sharedWrite",
    },
  };

  const collectRowsToSave = (value) => {
    const languageCodesByRowId = new Map();
    for (const item of value.items) {
      const languageCodes = languageCodesByRowId.get(item.rowId) ?? new Set();
      languageCodes.add(item.languageCode);
      languageCodesByRowId.set(item.rowId, languageCodes);
    }

    const rowsToSave = [];
    for (const [rowId, languageCodes] of languageCodesByRowId) {
      const row = findEditorRowById(rowId, state.editorChapter);
      if (!row || row.saveStatus === "conflict" || row.freshness === "conflict") {
        if (options.srtGroupResults) throw new Error("Resolve the subtitle conflict before saving the group.");
        continue;
      }
      // Base maps go only with what is saved: the backend three-way merges any
      // row that carries one, even an empty one.
      const input = { rowId, fields: {}, footnotes: {}, imageCaptions: {}, attributions: {} };
      if (options.srtGroupResults) input.baseFields = {};
      // The snapshot keeps state-format values (footnote entries are structured
      // in state but legacy-serialized on the wire) so the persisted-state
      // bookkeeping in onSuccess compares like with like.
      const snapshot = { fields: {}, footnotes: {}, imageCaptions: {}, attributions: {} };
      const legacyFootnotes = serializeFootnoteMapForLegacy(row.footnotes);
      for (const languageCode of languageCodes) {
        if (typeof row.fields?.[languageCode] === "string") {
          input.fields[languageCode] = row.fields[languageCode];
          snapshot.fields[languageCode] = row.fields[languageCode];
          if (options.srtGroupResults) {
            const session = options.srtGroupResults.find((result) => result.edit.languageCode === languageCode && result.edit.memberRowIds.includes(rowId))?.edit;
            input.baseFields[languageCode] = session?.baseFields?.[rowId] ?? row.baseFields?.[languageCode] ?? row.persistedFields?.[languageCode] ?? "";
          }
        }
        if (typeof legacyFootnotes?.[languageCode] === "string" && (!options.srtGroupResults
          || legacyFootnotes[languageCode] !== serializeFootnoteMapForLegacy(row.persistedFootnotes)?.[languageCode])) {
          input.footnotes[languageCode] = legacyFootnotes[languageCode];
          snapshot.footnotes[languageCode] = row.footnotes[languageCode];
          if (options.srtGroupResults) {
            input.baseFootnotes ??= {};
            input.baseFootnotes[languageCode] = serializeFootnoteMapForLegacy(row.baseFootnotes ?? row.persistedFootnotes)?.[languageCode] ?? "";
          }
        }
        if (typeof row.imageCaptions?.[languageCode] === "string" && (!options.srtGroupResults
          || row.imageCaptions[languageCode] !== row.persistedImageCaptions?.[languageCode])) {
          input.imageCaptions[languageCode] = row.imageCaptions[languageCode];
          snapshot.imageCaptions[languageCode] = row.imageCaptions[languageCode];
          if (options.srtGroupResults) {
            input.baseImageCaptions ??= {};
            input.baseImageCaptions[languageCode] = row.baseImageCaptions?.[languageCode] ?? row.persistedImageCaptions?.[languageCode] ?? "";
          }
        }
        if (typeof row.attributions?.[languageCode] === "string" && (!options.srtGroupResults
          || row.attributions[languageCode] !== row.persistedAttributions?.[languageCode])) {
          input.attributions[languageCode] = row.attributions[languageCode];
          snapshot.attributions[languageCode] = row.attributions[languageCode];
          input.baseAttributions ??= {};
          input.baseAttributions[languageCode] = row.baseAttributions?.[languageCode] ?? row.persistedAttributions?.[languageCode] ?? "";
        }
      }
      if (
        Object.keys(input.fields).length === 0
        && Object.keys(input.footnotes).length === 0
        && Object.keys(input.imageCaptions).length === 0
        && Object.keys(input.attributions).length === 0
      ) {
        continue;
      }
      rowsToSave.push({
        rowId,
        input,
        snapshot: {
          fields: cloneRowFields(snapshot.fields),
          footnotes: cloneRowFootnotes(snapshot.footnotes),
          imageCaptions: cloneRowFields(snapshot.imageCaptions),
          attributions: cloneRowFields(snapshot.attributions),
        },
      });
    }
    return rowsToSave;
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    kind: "rowTextBatch",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      rowIds: [...new Set(operationValue.items.map((item) => item.rowId))],
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    run: async (operation) => {
      const value = operation.value;
      const savedRows = collectRowsToSave(value);
      if (savedRows.length === 0) {
        return { payload: null, savedRows };
      }
      const payload = await invokeQueuedEditorWriteCommand("update_gtms_editor_row_fields_batch", {
        input: {
          ...value.inputBase,
          rows: savedRows.map((saved) => saved.input),
          commitMessage: value.commitMessage,
          operation: value.operation,
          aiModel: value.aiModel,
        },
      }, value.permissionContext, render);
      if (payload?.conflicts?.length) {
        for (const conflict of payload.conflicts) {
          updateEditorChapterRow(conflict.rowId, (row) => applyEditorRowConflictDetected(row, conflict, {
            localFields: row.fields, localFootnotes: row.footnotes, localImageCaptions: row.imageCaptions,
            localAttributions: row.attributions,
          }));
        }
        lockConflictFilter();
        render?.({ scope: "translate-body" });
        throw new Error("A subtitle changed elsewhere. Resolve the conflict before saving this group.");
      }
      return { payload, savedRows };
    },
    onSuccess: ({ payload, savedRows } = {}, operation) => {
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId !== value.chapterId || !Array.isArray(savedRows)) {
        return;
      }

      for (const saved of savedRows) {
        const authoritativeRow = payload?.rows?.find((row) => row.rowId === saved.rowId);
        const remoteFields = authoritativeRow?.fields;
        if (remoteFields) {
          for (const code of Object.keys(saved.snapshot.fields)) {
            const requestedText = saved.snapshot.fields[code];
            saved.snapshot.fields[code] = remoteFields[code] ?? "";
            updateEditorChapterRow(saved.rowId, (row) => row.fields?.[code] === requestedText
              ? { ...row, fields: { ...row.fields, [code]: saved.snapshot.fields[code] } } : row);
          }
          if (options.srtGroupResults) updateEditorChapterRow(saved.rowId, (row) => {
            const fields = { ...row.fields };
            const persistedFields = { ...row.persistedFields };
            const baseFields = { ...row.baseFields };
            const pendingCodes = new Set(pendingSrtGroupEdits(state.editorChapter, { rowIds: [saved.rowId] }).map((edit) => edit.languageCode));
            for (const [code, text] of Object.entries(remoteFields)) {
              if (code in saved.snapshot.fields || pendingCodes.has(code)
                || (row.fields?.[code] ?? "") !== (row.persistedFields?.[code] ?? "")) continue;
              fields[code] = text;
              persistedFields[code] = text;
              baseFields[code] = text;
            }
            return { ...row, fields, persistedFields, baseFields };
          });
        }
        if (options.srtGroupResults && authoritativeRow) {
          for (const code of Object.keys(saved.snapshot.footnotes)) {
            const requestedNote = saved.snapshot.footnotes[code];
            saved.snapshot.footnotes[code] = cloneRowFootnotes(authoritativeRow.footnotes)?.[code] ?? [];
            updateEditorChapterRow(saved.rowId, (row) => serializeFootnoteMapForLegacy({ [code]: row.footnotes?.[code] })[code]
              === serializeFootnoteMapForLegacy({ [code]: requestedNote })[code]
              ? { ...row, footnotes: { ...row.footnotes, [code]: saved.snapshot.footnotes[code] } } : row);
          }
          for (const code of Object.keys(saved.snapshot.imageCaptions)) {
            const requestedCaption = saved.snapshot.imageCaptions[code];
            saved.snapshot.imageCaptions[code] = authoritativeRow.imageCaptions?.[code] ?? "";
            updateEditorChapterRow(saved.rowId, (row) => row.imageCaptions?.[code] === requestedCaption
              ? { ...row, imageCaptions: { ...row.imageCaptions, [code]: saved.snapshot.imageCaptions[code] } } : row);
          }
        }
        updateEditorChapterRow(saved.rowId, (row) => {
          if (!row) {
            return row;
          }
          const nextRow = {
            ...row,
            persistedFields: { ...cloneRowFields(row.persistedFields), ...saved.snapshot.fields },
            ...(options.srtGroupResults ? { baseFields: { ...cloneRowFields(row.baseFields), ...saved.snapshot.fields } } : {}),
            ...(options.srtGroupResults ? { baseFootnotes: { ...cloneRowFootnotes(row.baseFootnotes), ...saved.snapshot.footnotes },
              baseImageCaptions: { ...cloneRowFields(row.baseImageCaptions), ...saved.snapshot.imageCaptions } } : {}),
            persistedFootnotes: {
              ...cloneRowFootnotes(row.persistedFootnotes),
              ...saved.snapshot.footnotes,
            },
            persistedImageCaptions: {
              ...cloneRowFields(row.persistedImageCaptions),
              ...saved.snapshot.imageCaptions,
            },
            baseAttributions: { ...cloneRowFields(row.baseAttributions), ...saved.snapshot.attributions },
            persistedAttributions: { ...cloneRowFields(row.persistedAttributions), ...saved.snapshot.attributions },
          };
          // A row edited again while the batch save was in flight keeps its
          // dirty status and re-persists through the normal per-row path.
          if (!rowHasPersistedChanges(nextRow) && nextRow.saveStatus !== "saving") {
            nextRow.saveStatus = "idle";
            nextRow.saveError = "";
          }
          return nextRow;
        });
      }

      state.editorChapter = {
        ...state.editorChapter,
        wordCounts:
          payload?.wordCounts && typeof payload.wordCounts === "object"
            ? payload.wordCounts
            : state.editorChapter.wordCounts,
        chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
      };
      const savedRowIds = savedRows.map((saved) => saved.rowId);
      reconcileDirtyTrackedEditorRows(savedRowIds);
      if (options.srtGroupResults) {
        finishSrtGroupEdits(value.chapterId, options.srtGroupResults);
        const focusedCardId = typeof document !== "undefined"
          ? document.activeElement?.closest?.("[data-editor-row-card]")?.dataset.rowId : null;
        const renderingIds = savedRowIds.filter((id) => !options.srtGroupResults.some((result) =>
          result.edit.firstRowId === focusedCardId && result.edit.memberRowIds.includes(id)));
        renderEditorRowScoped(render, renderingIds, "srt-group-saved");
      }
      applyEditorSelectionsToProjectState(state.editorChapter);
      render?.({ scope: "translate-sidebar" });
      if (activeHistoryIncludesAnyRow(savedRowIds)) {
        loadActiveEditorFieldHistory(render);
      }
    },
    onError: (error, operation) => {
      const value = operation?.value ?? operationValue;
      const message = error instanceof Error ? error.message : String(error);
      if (state.editorChapter?.chapterId === value.chapterId) {
        const rowIds = [...new Set(value.items.map((item) => item.rowId))];
        for (const rowId of rowIds) {
          updateEditorChapterRow(rowId, (currentRow) =>
            currentRow ? applyEditorRowPersistFailed(currentRow, message) : currentRow);
        }
        reconcileDirtyTrackedEditorRows(rowIds);
        render?.({ scope: "translate-sidebar" });
      }
      showNoticeBadge(message || "The translated rows could not be saved.", render);
    },
  });

  requested.promise.catch(() => {});
  if (options.waitForDurable) {
    try { await requested.promise; return true; } catch { return false; }
  }
  return true;
}

export async function resolveEditorRowConflict(render, rowId, resolution, operations = {}) {
  const { updateEditorChapterRow } = operations;
  if (!rowId || typeof updateEditorChapterRow !== "function") {
    return;
  }

  const row = findEditorRowById(rowId, state.editorChapter);
  if (!row?.conflictState) {
    return;
  }

  if (resolution === "use-remote") {
    if (row.importedConflictKind) {
      const team = selectedProjectsTeam();
      const context = findChapterContextById(state.editorChapter?.chapterId);
      const repoScope = projectRepoScope({ team, project: context?.project ?? null });
      if (!Number.isFinite(team?.installationId) || !context?.project?.name || !context?.chapter?.id || !repoScope) return;
      try {
        await enqueueRepoWrite({
          scope: repoScope,
          kind: "editor:clearImportedConflict",
          operationType: "localMetadataWrite",
          priority: "blockingLocal",
          sourceScreen: "editor",
          metadata: {
            projectId: context.project.id,
            chapterId: context.chapter.id,
            rowId,
          },
          errorTarget: {
            repoScope,
            projectId: context.project.id,
            chapterId: context.chapter.id,
            rowId,
          },
          run: () => invokeEditorWriteCommand("clear_gtms_editor_imported_conflict", {
            input: {
              installationId: team.installationId,
              projectId: context.project.id,
              repoName: context.project.name,
              chapterId: context.chapter.id,
              localRevision: row.revisionToken ?? "",
              remoteRevision: row.conflictState.remoteRow?.revisionToken ?? "",
              rowId,
            },
          }, { render, actionKind: "sharedWrite", rowId }),
        });
        publishRepoInvalidation({
          keys: [editorChapterInvalidationKey(repoScope, context.chapter.id)],
          repoScope,
          sourceScreen: "editor",
          metadata: {
            projectId: context.project.id,
            chapterId: context.chapter.id,
            rowId,
            operation: "clearImportedConflict",
          },
        });
      } catch (error) {
        if (!handleEditorPermissionDenied(error, render)) {
          showNoticeBadge(error?.message ?? String(error), render);
        }
        return;
      }
    }
    updateEditorChapterRow(rowId, (currentRow) => applyEditorRowConflictResolvedWithRemote(currentRow));
    reconcileDirtyTrackedEditorRows([rowId]);
    render?.({ scope: "translate-body" });
    render?.({ scope: "translate-sidebar" });
    return;
  }

  if (resolution !== "keep-local") {
    return;
  }

  await persistEditorRow(render, rowId, operations, {
    baseFieldsOverride: row.conflictState?.remoteRow?.fields ?? null,
    baseFootnotesOverride: row.conflictState?.remoteRow?.footnotes ?? null,
    baseImageCaptionsOverride: row.conflictState?.remoteRow?.imageCaptions ?? null,
    baseAttributionsOverride: row.conflictState?.remoteRow?.attributions ?? null,
  });
}

async function persistEditorRow(render, rowId, operations = {}, options = {}) {
  const {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
  } = operations;
  if (
    !rowId
    || !state.editorChapter?.chapterId
    || typeof updateEditorChapterRow !== "function"
    || typeof applyEditorSelectionsToProjectState !== "function"
  ) {
    return false;
  }

  const editorChapter = state.editorChapter;
  let row =
    options?.baseFieldsOverride || options?.baseFootnotesOverride || options?.baseImageCaptionsOverride
      ? findEditorRowById(rowId, state.editorChapter)
      : await ensureEditorRowReadyForWrite(render, rowId, {
        allowStaleDirty: true,
      });
  if (!row) {
    reconcileDirtyTrackedEditorRows([rowId]);
    return true;
  }

  const normalizedRow = normalizeEditorRowForPersist(row, options);
  if (normalizedRow !== row) {
    row = updateEditorChapterRow(rowId, () => normalizedRow) ?? normalizedRow;
    renderEditorRowScoped(render, rowId, "footnote-normalized");
  }

  if (!rowHasFieldChanges(row)) {
    pendingEditorRowCommitMetadataByRowId.delete(rowId);
    if (row.saveStatus !== "idle" || row.saveError) {
      updateEditorChapterRow(rowId, (currentRow) => applyEditorRowPersistReset(currentRow));
      render?.({ scope: "translate-sidebar" });
    }
    reconcileDirtyTrackedEditorRows([rowId]);
    return true;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return false;
  }

  try {
    assertCurrentEditorWritePermission({ actionKind: "sharedWrite", rowId });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (handleEditorPermissionDenied(error, render)) {
      return false;
    }
    updateEditorChapterRow(rowId, (currentRow) => applyEditorRowPersistFailed(currentRow, message));
    reconcileDirtyTrackedEditorRows([rowId]);
    render?.({ scope: "translate-sidebar" });
    showNoticeBadge(message || "The row could not be saved.", render);
    return false;
  }

  const commitMetadata =
    normalizePendingEditorCommitMetadata(options?.commitMetadata)
    ?? takePendingEditorCommitMetadata(rowId);
  const fieldsToPersist = cloneRowFields(row.fields);
  const footnotesToPersist = serializeFootnoteMapForLegacy(row.footnotes);
  const imageCaptionsToPersist = cloneRowFields(row.imageCaptions);
  const attributionsToPersist = cloneRowFields(row.attributions);
  const baseFields =
    options?.baseFieldsOverride && typeof options.baseFieldsOverride === "object"
      ? cloneRowFields(options.baseFieldsOverride)
      : cloneRowFields(row.baseFields);
  const baseFootnotes =
    options?.baseFootnotesOverride && typeof options.baseFootnotesOverride === "object"
      ? serializeFootnoteMapForLegacy(options.baseFootnotesOverride)
      : serializeFootnoteMapForLegacy(row.baseFootnotes);
  const baseImageCaptions =
    options?.baseImageCaptionsOverride && typeof options.baseImageCaptionsOverride === "object"
      ? cloneRowFields(options.baseImageCaptionsOverride)
      : cloneRowFields(row.baseImageCaptions);
  const baseAttributions =
    options?.baseAttributionsOverride && typeof options.baseAttributionsOverride === "object"
      ? cloneRowFields(options.baseAttributionsOverride)
      : cloneRowFields(row.baseAttributions);
  const timingsToPersist = cloneRowTimings(row.timings);
  const input = {
    installationId: team.installationId,
    projectId: context.project.id,
    repoName: context.project.name,
    chapterId: editorChapter.chapterId,
    rowId,
    fields: fieldsToPersist,
    footnotes: footnotesToPersist,
    imageCaptions: imageCaptionsToPersist,
    attributions: attributionsToPersist,
    timings: timingsToPersist,
    baseFields,
    baseFootnotes,
    baseImageCaptions,
    baseAttributions,
    baseTimings: cloneRowTimings(row.baseTimings),
    ...(commitMetadata?.operation ? { operation: commitMetadata.operation } : {}),
    ...(commitMetadata?.aiModel ? { aiModel: commitMetadata.aiModel } : {}),
  };
  const rebaseBaseOnRun = !(
    options?.baseFieldsOverride
    || options?.baseFootnotesOverride
    || options?.baseImageCaptionsOverride
    || options?.baseAttributionsOverride
  );
  const operationValue = {
    input,
    chapterId: editorChapter.chapterId,
    rowId,
    fields: fieldsToPersist,
    footnotes: footnotesToPersist,
    imageCaptions: imageCaptionsToPersist,
    attributions: attributionsToPersist,
    timings: timingsToPersist,
    images: cloneQueueContextValue(row.images ?? {}),
    permissionContext: {
      team: cloneQueueContextValue(team),
      project: cloneQueueContextValue(context.project),
      chapter: cloneQueueContextValue(context.chapter),
      row: cloneQueueContextValue(row),
      actionKind: "sharedWrite",
    },
    rebaseBaseOnRun,
  };

  // Compare subsequent edits with the values actually sent after rebasing.
  let submittedInput = input;
  const applyRowTextSavePayload = (payload, operation, optionsForResult = {}) => {
    const value = operation?.value ?? operationValue;
    if (state.editorChapter?.chapterId !== value.chapterId) {
      return;
    }

    if (payload?.status === "skipped-conflict") {
      removeOptimisticHistoryForOperation(render, operation);
      render?.({ scope: "translate-sidebar" });
      return;
    }

    if (payload?.status === "conflict") {
      if (optionsForResult.isStale) {
        removeOptimisticHistoryForOperation(render, operation);
        const currentRowForStaleConflict = findEditorRowById(value.rowId, state.editorChapter);
        if (
          currentRowForStaleConflict
          && currentRowForStaleConflict.saveStatus !== "conflict"
          && currentRowForStaleConflict.freshness !== "conflict"
        ) {
          updateEditorChapterRow(
            value.rowId,
            (candidateRow) => applyEditorRowConflictDetected(candidateRow, payload, {
              localFields: candidateRow?.fields ?? value.fields,
              localFootnotes: candidateRow?.footnotes ?? value.footnotes,
              localImageCaptions: candidateRow?.imageCaptions ?? value.imageCaptions,
              localAttributions: candidateRow?.attributions ?? value.attributions,
            }),
          );
          lockConflictFilter();
          render?.();
        }
        return;
      }

      const currentRowForMerge = findEditorRowById(value.rowId, state.editorChapter);
      const mergeResult = mergeEditorRowVersions({
        baseFields: payload?.baseFields ?? value.input?.baseFields ?? {},
        baseFootnotes: payload?.baseFootnotes ?? value.input?.baseFootnotes ?? {},
        baseImageCaptions: payload?.baseImageCaptions ?? value.input?.baseImageCaptions ?? {},
        baseAttributions: payload?.baseAttributions ?? value.input?.baseAttributions ?? {},
        baseImages: currentRowForMerge?.persistedImages ?? currentRowForMerge?.baseImages ?? {},
        baseFieldStates: currentRowForMerge?.persistedFieldStates ?? {},
        baseTimings: value.input?.baseTimings ?? currentRowForMerge?.persistedTimings,
        localTimings: currentRowForMerge?.timings ?? value.timings,
        baseTextStyle: currentRowForMerge?.persistedTextStyle,
        localTextStyle: currentRowForMerge?.textStyle,
        localFields: currentRowForMerge?.fields ?? value.fields,
        localFootnotes: currentRowForMerge?.footnotes ?? value.footnotes,
        localImageCaptions: currentRowForMerge?.imageCaptions ?? value.imageCaptions,
        localAttributions: currentRowForMerge?.attributions ?? value.attributions,
        localImages: currentRowForMerge?.images ?? value.images ?? {},
        localFieldStates: currentRowForMerge?.fieldStates ?? {},
        remoteRow: payload?.row,
      });
      if (mergeResult.status === "merged") {
        const updatedRow = updateEditorChapterRow(
          value.rowId,
          (candidateRow) => applyEditorRowMergedWithRemote(candidateRow, payload?.row, mergeResult),
        );
        state.editorChapter = {
          ...state.editorChapter,
          wordCounts:
            payload?.wordCounts && typeof payload.wordCounts === "object"
              ? payload.wordCounts
              : state.editorChapter.wordCounts,
          chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
        };
        reconcileDirtyTrackedEditorRows([value.rowId]);
        applyEditorSelectionsToProjectState(state.editorChapter);
        renderEditorRowScoped(render, value.rowId, "row-text-merged");
        render?.({ scope: "translate-sidebar" });
        removeOptimisticHistoryForOperation(render, operation);
        const mergedCurrentRow = findEditorRowById(value.rowId, state.editorChapter) ?? updatedRow;
        if (rowHasFieldChanges(mergedCurrentRow) && focusedEditorRowId() !== value.rowId) {
          void persistEditorRow(render, value.rowId, operations, { waitForDurable: false });
        }
        return;
      }

      removeOptimisticHistoryForOperation(render, operation);
      const currentRow = findEditorRowById(value.rowId, state.editorChapter);
      updateEditorChapterRow(
        value.rowId,
        (currentRow) => applyEditorRowConflictDetected(currentRow, payload, {
          localFields: currentRow?.fields ?? value.fields,
          localFootnotes: currentRow?.footnotes ?? value.footnotes,
          localImageCaptions: currentRow?.imageCaptions ?? value.imageCaptions,
          localAttributions: currentRow?.attributions ?? value.attributions,
        }),
      );
      lockConflictFilter();
      render?.();
      showNoticeBadge("Translation text changed on disk. Choose which version to keep.", render, 2400);
      return;
    }

    if (payload?.status === "deleted") {
      removeOptimisticHistoryForOperation(render, operation);
      void reloadEditorRowFromDisk(render, value.rowId, { suppressNotice: false }).then(() => {
        reconcileDirtyTrackedEditorRows([value.rowId]);
      });
      return;
    }

    const previousRow = findEditorRowById(value.rowId, state.editorChapter);
    const updatedRow = updateEditorChapterRow(
      value.rowId,
      (currentRow) => applyEditorRowPersistSucceeded(currentRow, payload?.row, {
        fields: submittedInput.fields,
        footnotes: submittedInput.footnotes,
        imageCaptions: submittedInput.imageCaptions,
        attributions: submittedInput.attributions,
        images: value.images,
        timings: value.timings,
      }),
    );

    state.editorChapter = {
      ...state.editorChapter,
      wordCounts:
        payload?.wordCounts && typeof payload.wordCounts === "object"
          ? payload.wordCounts
          : state.editorChapter.wordCounts,
      chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
    };
    reconcileDirtyTrackedEditorRows([value.rowId]);
    applyEditorSelectionsToProjectState(state.editorChapter);
    // Only text and attachment changes should refresh sidebar suggestions.
    const historyOnly = previousRow && updatedRow
      && previousRow.textStyle === updatedRow.textStyle
      && previousRow.lifecycleState === updatedRow.lifecycleState
      && rowTextContentEqual(
        previousRow.fields, previousRow.footnotes, previousRow.imageCaptions,
        updatedRow.fields, updatedRow.footnotes, updatedRow.imageCaptions,
        previousRow.images, updatedRow.images, previousRow.attributions, updatedRow.attributions,
      );
    // Overlapping cards survive window shifts. Patch merged content and
    // visible metadata now, independently of the history refresh below.
    const rowChanged = !historyOnly
      || !rowFieldStatesEqual(previousRow.fieldStates, updatedRow.fieldStates)
      || !rowTimingsEqual(previousRow.timings, updatedRow.timings);
    const lastUpdateLabel = (row) => row?.lastUpdate ? historyLastUpdateLabel(row.lastUpdate) : "";
    if (updatedRow && (rowChanged || lastUpdateLabel(previousRow) !== lastUpdateLabel(updatedRow))) {
      renderEditorRowScoped(render, value.rowId, "row-text-saved", { affectsFilterMembership: rowChanged });
    }
    if (!optionsForResult.isStale && activeHistoryIncludesAnyRow([value.rowId])) {
      loadActiveEditorFieldHistory(render, {
        clearOptimisticOperationId: operation?.operationId,
        historyOnly,
      });
    } else {
      removeOptimisticHistoryForOperation(render, operation);
      if (!historyOnly) render?.({ scope: "translate-sidebar" });
    }

    if (!optionsForResult.isStale && updatedRow?.saveStatus === "dirty" && focusedEditorRowId() !== value.rowId) {
      void persistEditorRow(render, value.rowId, operations, { waitForDurable: false });
    }
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    rowScope: `${repoScope}:${editorChapter.chapterId}:${rowId}`,
    coalesceKey: editorRowTextCoalesceKey(editorChapter.chapterId, rowId),
    kind: "rowText",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      rowId,
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    applyOptimistic: (operation) => {
      if (state.editorChapter?.chapterId !== editorChapter.chapterId) {
        return;
      }
      updateEditorChapterRow(rowId, (currentRow) => applyEditorRowPersistRequested(currentRow));
      applyOptimisticHistoryForRow(
        render,
        rowId,
        activeEditorHistoryLanguageForRow(rowId),
        operation,
        {
          operationType: commitMetadata?.operation || "editor-update",
          aiModel: commitMetadata?.aiModel || null,
          message: "Update row text",
          statusNote: statusNoteForPendingLocalSave(operation),
        },
      );
      render?.({ scope: "translate-sidebar", defer: true });
    },
    run: async (operation) => {
      const currentRow = findEditorRowById(operation.value?.rowId, state.editorChapter);
      if (currentRow?.saveStatus === "conflict" || currentRow?.freshness === "conflict") {
        return {
          status: "skipped-conflict",
          row: currentRow,
        };
      }
      submittedInput = rebaseRowTextInputForRun(operation.value);
      return invokeQueuedEditorWriteCommand(
        "update_gtms_editor_row_fields",
        { input: submittedInput },
        operation.value.permissionContext,
        render,
      );
    },
    onSuccess: (payload, operation) => applyRowTextSavePayload(payload, operation),
    onStaleSuccess: (payload, operation) => applyRowTextSavePayload(payload, operation, { isStale: true }),
    onError: (error, operation) => {
      const message = error instanceof Error ? error.message : String(error);
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId === value.chapterId) {
        removeOptimisticHistoryForOperation(render, operation);
        updateEditorChapterRow(value.rowId, (currentRow) => applyEditorRowPersistFailed(currentRow, message));
        reconcileDirtyTrackedEditorRows([value.rowId]);
        render?.({ scope: "translate-sidebar" });
      }
      showNoticeBadge(message || "The row could not be saved.", render);
    },
    onStatusChange: (operation) => updateOptimisticHistoryStatusForOperation(render, operation),
  });

  requested.promise.catch(() => {});
  if (options?.waitForDurable === false) {
    return true;
  }

  try {
    await requested.promise;
  } catch {}
  return true;
}

export const editorPersistenceTestApi = {
  normalizeEditorRowForPersist,
};
