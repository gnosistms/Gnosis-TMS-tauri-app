import {
  closeEditorImageInvalidFileModal as closeEditorImageInvalidFileModalFlow,
  cancelEditorImageDuplicateOverwrite as cancelEditorImageDuplicateOverwriteFlow,
  confirmEditorImageDuplicateOverwrite as confirmEditorImageDuplicateOverwriteFlow,
  copyEditorImageUrl as copyEditorImageUrlFlow,
  duplicateEditorLanguageImage as duplicateEditorLanguageImageFlow,
  closeEditorImagePreview as closeEditorImagePreviewFlow,
  collapseEmptyEditorImageEditor as collapseEmptyEditorImageEditorFlow,
  dismissActiveIdleEditorImageUpload as dismissActiveIdleEditorImageUploadFlow,
  handleDroppedEditorImageFile as handleDroppedEditorImageFileFlow,
  handleDroppedEditorImagePath as handleDroppedEditorImagePathFlow,
  openEditorImagePreview as openEditorImagePreviewFlow,
  openEditorImageUpload as openEditorImageUploadFlow,
  openEditorImageUploadPicker as openEditorImageUploadPickerFlow,
  openEditorImageUrl as openEditorImageUrlFlow,
  closeEditorImageUrl as closeEditorImageUrlFlow,
  persistEditorImageUrlOnBlur as persistEditorImageUrlOnBlurFlow,
  removeEditorLanguageImage as removeEditorLanguageImageFlow,
  submitEditorImageUrl as submitEditorImageUrlFlow,
  updateEditorImageUrlDraft as updateEditorImageUrlDraftFlow,
} from "./editor-image-flow.js";
import {
  cancelEditorConflictResolutionModal as cancelEditorConflictResolutionModalFlow,
  copyEditorConflictResolutionVersion as copyEditorConflictResolutionVersionFlow,
  openEditorConflictResolutionModal as openEditorConflictResolutionModalFlow,
  saveEditorConflictResolution as saveEditorConflictResolutionFlow,
  updateEditorConflictResolutionFinalFootnote as updateEditorConflictResolutionFinalFootnoteFlow,
  updateEditorConflictResolutionFinalImageCaption as updateEditorConflictResolutionFinalImageCaptionFlow,
  updateEditorConflictResolutionFinalAttribution as updateEditorConflictResolutionFinalAttributionFlow,
  updateEditorConflictResolutionFinalImageUrl as updateEditorConflictResolutionFinalImageUrlFlow,
  updateEditorConflictResolutionFinalText as updateEditorConflictResolutionFinalTextFlow,
} from "./editor-conflict-resolution-flow.js";
import {
  deleteActiveEditorRowComment as deleteActiveEditorRowCommentFlow,
  loadActiveEditorRowComments as loadActiveEditorRowCommentsFlow,
  openEditorRowComments as openEditorRowCommentsFlow,
  saveActiveEditorRowComment as saveActiveEditorRowCommentFlow,
  switchEditorSidebarTab as switchEditorSidebarTabFlow,
  updateEditorCommentDraft as updateEditorCommentDraftFlow,
} from "./editor-comments-flow.js";
import { normalizeEditorSidebarTab } from "./editor-comments.js";
import { beginSrtGroupEdit, updateSrtGroupDraft, rebaseSrtGroupEditsAfterResolution } from "./editor-srt-group-edit-flow.js";
import { SRT_PAUSE_THRESHOLDS_MS, srtGroupingEnabled, srtGroupForRow, srtDisplayRowId } from "./editor-srt-grouping.js";
import { applySrtGroupAction } from "./editor-srt-group-actions.js";
import { runSrtGroupAi, applySrtGroupReview } from "./editor-srt-group-ai-flow.js";
import { locateSrtGroupPosition } from "./editor-srt-group-text.js";
import { mapInlineMarkupVisiblePositionToRawInsertionOffset } from "./editor-inline-markup.js";
import { capitalizeMediaWord, editorFieldMedia, editorMediaThing } from "./editor-media-kind.js";
import {
  openTranslateChapter as openTranslateChapterFlow,
} from "./editor-chapter-load-flow.js";
import { reloadSelectedChapterEditorData } from "./editor-chapter-reload.js";
import {
  restoreMountedEditorGlossaryHighlightsFromCache as restoreMountedEditorGlossaryHighlightsFromCacheFlow,
  syncEditorGlossaryHighlightRowDom as syncEditorGlossaryHighlightRowDomFlow,
  syncVisibleEditorGlossaryHighlightRows as syncVisibleEditorGlossaryHighlightRowsFlow,
} from "./editor-glossary-flow.js";
import {
  applyEditorAiReview as applyEditorAiReviewFlow,
  runEditorAiReview as runEditorAiReviewFlow,
} from "./editor-ai-review-flow.js";
import { applyEditorAiReviewLoaded, currentEditorAiReviewForSelection } from "./editor-ai-review-state.js";
import { loadEditorFluencyTone } from "./editor-fluency-tone.js";
import { clearEditorFluencyAhead } from "./editor-fluency-ahead.js";
import { normalizeEditorRowAiReviewMode } from "./editor-ai-review-request.js";
import {
  cancelEditorAiReviewAllModal as cancelEditorAiReviewAllModalFlow,
  confirmEditorAiReviewAll as confirmEditorAiReviewAllFlow,
  continueEditorAiReviewAllPreflight as continueEditorAiReviewAllPreflightFlow,
  dismissEditorAiReviewAllFilterModal as dismissEditorAiReviewAllFilterModalFlow,
  openEditorAiReviewAllModal as openEditorAiReviewAllModalFlow,
  updateEditorAiReviewAllMode as updateEditorAiReviewAllModeFlow,
} from "./editor-ai-review-all-flow.js";
import {
  buildEditorAiTranslateContext,
  runEditorAiTranslate as runEditorAiTranslateFlow,
  runEditorAiTranslateForContext,
} from "./editor-ai-translate-flow.js";
import { clearEditorAiTranslateAction } from "./editor-ai-translate-state.js";
import {
  cancelEditorAiTranslateAllModal as cancelEditorAiTranslateAllModalFlow,
  confirmEditorAiTranslateAll as confirmEditorAiTranslateAllFlow,
  openEditorAiTranslateAllModal as openEditorAiTranslateAllModalFlow,
  updateEditorAiTranslateAllLanguageSelection as updateEditorAiTranslateAllLanguageSelectionFlow,
} from "./editor-ai-translate-all-flow.js";
import {
  cancelEditorDeriveGlossariesModal as cancelEditorDeriveGlossariesModalFlow,
  confirmEditorDeriveGlossaries as confirmEditorDeriveGlossariesFlow,
  openEditorDeriveGlossariesModal as openEditorDeriveGlossariesModalFlow,
} from "./editor-derive-glossaries-flow.js";
import { toggleEditorInlineStyle as toggleEditorInlineStyleFlow } from "./editor-inline-markup-flow.js";
import { insertEditorSeparator as insertEditorSeparatorFlow } from "./editor-separator-flow.js";
import {
  closeEditorInsertLinkModal as closeEditorInsertLinkModalFlow,
  openEditorInsertLink as openEditorInsertLinkFlow,
  submitEditorInsertLink as submitEditorInsertLinkFlow,
} from "./editor-link-flow.js";
export {
  updateEditorInsertLinkUrlDraft,
  validateEditorLinkUrl,
} from "./editor-link-flow.js";
import {
  applyEditorAssistantDraft as applyEditorAssistantDraftFlow,
  runEditorAiAssistant as runEditorAiAssistantFlow,
  scheduleAssistantTranscriptScrollToBottom,
  toggleEditorAssistantDraftDiff as toggleEditorAssistantDraftDiffFlow,
  updateEditorAssistantComposerDraft as updateEditorAssistantComposerDraftFlow,
} from "./editor-ai-assistant-flow.js";
import {
  applyProjectSearchToEditor as applyProjectSearchToEditorFlow,
  replaceSelectedEditorRows as replaceSelectedEditorRowsFlow,
  showEditorRowInContext as showEditorRowInContextFlow,
  selectAllEditorReplaceRows as selectAllEditorReplaceRowsFlow,
  toggleEditorReplaceEnabled as toggleEditorReplaceEnabledFlow,
  updateEditorRowFilterMode as updateEditorRowFilterModeFlow,
  toggleEditorReplaceRowSelected as toggleEditorReplaceRowSelectedFlow,
  toggleEditorSearchFilterCaseSensitive as toggleEditorSearchFilterCaseSensitiveFlow,
  updateEditorReplaceQuery as updateEditorReplaceQueryFlow,
  updateEditorSearchFilterQuery as updateEditorSearchFilterQueryFlow,
} from "./editor-search-flow.js";
import {
  persistEditorChapterSelections as persistEditorChapterSelectionsFlow,
  updateEditorSourceLanguage as updateEditorSourceLanguageFlow,
  updateEditorTargetLanguage as updateEditorTargetLanguageFlow,
} from "./editor-selection-flow.js";
import {
  collapseEmptyEditorFootnote as collapseEmptyEditorFootnoteFlow,
  collapseEditorImageCaption as collapseEditorImageCaptionFlow,
  cancelEditorClearTranslationsModal as cancelEditorClearTranslationsModalFlow,
  cancelEditorUnreviewAllModal as cancelEditorUnreviewAllModalFlow,
  confirmEditorClearTranslations as confirmEditorClearTranslationsFlow,
  confirmEditorUnreviewAll as confirmEditorUnreviewAllFlow,
  flushDirtyEditorRows as flushDirtyEditorRowsFlow,
  openEditorClearTranslationsModal as openEditorClearTranslationsModalFlow,
  openEditorFootnote as openEditorFootnoteFlow,
  openEditorFootnoteEntry as openEditorFootnoteEntryFlow,
  openEditorImageCaption as openEditorImageCaptionFlow,
  openEditorUnreviewAllModal as openEditorUnreviewAllModalFlow,
  persistEditorRowOnBlur as persistEditorRowOnBlurFlow,
  persistEditorRowsBatch as persistEditorRowsBatchFlow,
  reviewEditorClearTranslations as reviewEditorClearTranslationsFlow,
  resolveEditorMultipleH1Warning as resolveEditorMultipleH1WarningFlow,
  resolveEditorRowConflict as resolveEditorRowConflictFlow,
  scheduleDirtyEditorRowScan as scheduleDirtyEditorRowScanFlow,
  toggleEditorRowFieldMarker as toggleEditorRowFieldMarkerFlow,
  updateEditorClearTranslationsLanguageSelection as updateEditorClearTranslationsLanguageSelectionFlow,
  updateEditorRowFieldValueForContentKind as updateEditorRowFieldValueFlow,
  updateEditorRowTextStyle as updateEditorRowTextStyleFlow,
} from "./editor-persistence-flow.js";
import { applyEditorTimingFieldBlur as applyEditorTimingFieldBlurFlow } from "./editor-timing-flow.js";
import { reconcileDirtyTrackedEditorRows } from "./editor-dirty-row-state.js";
import {
  cancelEditorReplaceUndoModal as cancelEditorReplaceUndoModalFlow,
  confirmEditorReplaceUndo as confirmEditorReplaceUndoFlow,
  loadActiveEditorFieldHistory as loadActiveEditorFieldHistoryFlow,
  openEditorReplaceUndoModal as openEditorReplaceUndoModalFlow,
  restoreEditorFieldHistory as restoreEditorFieldHistoryFlow,
  toggleEditorHistoryGroupExpanded as toggleEditorHistoryGroupExpandedFlow,
} from "./editor-history-flow.js";
import {
  cancelEditorRowPermanentDeletionModal as cancelEditorRowPermanentDeletionModalFlow,
  cancelInsertEditorRowModal as cancelInsertEditorRowModalFlow,
  cancelMergeEditorRowModal as cancelMergeEditorRowModalFlow,
  confirmEditorRowPermanentDeletion as confirmEditorRowPermanentDeletionFlow,
  confirmInsertEditorRow as confirmInsertEditorRowFlow,
  confirmMergeEditorRows as confirmMergeEditorRowsFlow,
  openEditorRowPermanentDeletionModal as openEditorRowPermanentDeletionModalFlow,
  openInsertEditorRowModal as openInsertEditorRowModalFlow,
  openMergeEditorRowModal as openMergeEditorRowModalFlow,
  restoreEditorRow as restoreEditorRowFlow,
  softDeleteEditorRow as softDeleteEditorRowFlow,
  toggleDeletedEditorRowGroup as toggleDeletedEditorRowGroupFlow,
} from "./editor-row-structure-flow.js";
import {
  applyChapterMetadataToState,
  applyEditorSelectionsToProjectState,
  applyEditorUiState,
  markEditorRowsPersisted,
  normalizeEditorRows,
  resolveChapterSourceWordCount,
  updateEditorChapterRow,
} from "./editor-state-flow.js";
import { applyStructuralEditorChange } from "./editor-structural-change-flow.js";
import { syncEditorRowTextareaHeight } from "./autosize.js";
import {
  saveStoredEditorCollapsedLanguageCodes,
  saveStoredEditorFontSizePx,
} from "./editor-preferences.js";
import { ensureEditorRowReadyForActivation } from "./editor-row-sync-flow.js";
import {
  noteEditorBackgroundSyncScrollActivity as noteEditorBackgroundSyncScrollActivityFlow,
  syncEditorBackgroundNow as syncEditorBackgroundNowFlow,
  startEditorBackgroundSyncSession,
  syncAndStopEditorBackgroundSyncSession,
} from "./editor-background-sync.js";
import {
  EDITOR_MODE_TRANSLATE,
} from "./editor-preview.js";
import {
  closeEditorExportOptions as closeEditorExportOptionsFlow,
  openEditorExportOptions as openEditorExportOptionsFlow,
  selectEditorExportOption as selectEditorExportOptionFlow,
  submitEditorExport as submitEditorExportFlow,
  toggleEditorExportCategory as toggleEditorExportCategoryFlow,
} from "./editor-export-flow.js";
import {
  closeWordPressExportSuccessModal as closeWordPressExportSuccessModalFlow,
  connectWordPress as connectWordPressFlow,
  forgetWordPressSite as forgetWordPressSiteFlow,
  inspectWordPressSite as inspectWordPressSiteFlow,
  reconnectWordPress as reconnectWordPressFlow,
  saveSelfHostedWordPressSite as saveSelfHostedWordPressSiteFlow,
  searchWordPressPosts as searchWordPressPostsFlow,
  selectWordPressSite as selectWordPressSiteFlow,
  selectWordPressPost as selectWordPressPostFlow,
  setWordPressExportMode as setWordPressExportModeFlow,
  showAddWordPressSite as showAddWordPressSiteFlow,
  showWordPressSitePicker as showWordPressSitePickerFlow,
  cancelAddWordPressSite as cancelAddWordPressSiteFlow,
} from "./editor-export-wordpress-flow.js";
import {
  moveEditorPreviewSearch as moveEditorPreviewSearchFlow,
  refreshEditorPreviewAfterTargetLanguageChange,
  resetEditorPreviewModeScrollSnapshot,
  setEditorMode as setEditorModeFlow,
  jumpFromPreviewBlockToTranslateMode as jumpFromPreviewBlockToTranslateModeFlow,
  updateEditorPreviewLanguage as updateEditorPreviewLanguageFlow,
  updateEditorPreviewSearchQuery as updateEditorPreviewSearchQueryFlow,
} from "./editor-preview-flow.js";
import {
  hideNavigationLoadingModal,
  showNavigationLoadingModal,
} from "./navigation-loading.js";
import { showNoticeBadge } from "./status-feedback.js";
import { syncEditorVirtualizationRowLayout } from "./editor-virtualization.js";
import { renderEditorRowScoped } from "./editor-row-scoped-render.js";
import {
  coerceEditorFontSizePx,
  createEditorMainFieldEditorState,
  createEditorImageCaptionTranslationModalState,
  createEditorPendingSelectionState,
  createEditorPreviewSearchState,
  state,
} from "./state.js";
import {
  addTargetLanguageManagerLanguage as addTargetLanguageManagerLanguageFlow,
  captureTargetLanguageManagerPickerScrollTop as captureTargetLanguageManagerPickerScrollTopFlow,
  closeTargetLanguageManager as closeTargetLanguageManagerFlow,
  closeTargetLanguageManagerPicker as closeTargetLanguageManagerPickerFlow,
  MANAGE_CHAPTER_LANGUAGES_OPTION_VALUE,
  MANAGE_TARGET_LANGUAGES_OPTION_VALUE,
  moveTargetLanguageManagerLanguageToIndex as moveTargetLanguageManagerLanguageToIndexFlow,
  openTargetLanguageManager as openTargetLanguageManagerFlow,
  openTargetLanguageManagerPicker as openTargetLanguageManagerPickerFlow,
  removeTargetLanguageManagerLanguage as removeTargetLanguageManagerLanguageFlow,
  restoreTargetLanguageManagerPickerScrollTop as restoreTargetLanguageManagerPickerScrollTopFlow,
  selectTargetLanguageManagerPickerLanguage as selectTargetLanguageManagerPickerLanguageFlow,
  submitTargetLanguageManager as submitTargetLanguageManagerFlow,
} from "./editor-target-language-manager-flow.js";

export { MANAGE_CHAPTER_LANGUAGES_OPTION_VALUE, MANAGE_TARGET_LANGUAGES_OPTION_VALUE };
export { resolveChapterSourceWordCount };

function editorMainFieldMatches(rowId, languageCode, chapterState = state.editorChapter) {
  return (
    chapterState?.mainFieldEditor?.rowId === rowId
    && chapterState?.mainFieldEditor?.languageCode === languageCode
  );
}

function textareaOpensMainField(input) {
  return (
    input instanceof HTMLTextAreaElement
    && (input.dataset.contentKind ?? "") === ""
  );
}

function buildEditorPendingSelection(rowId, languageCode, offset) {
  return {
    rowId,
    languageCode,
    offset,
  };
}

export function openEditorReplaceUndoModal(commitSha) {
  openEditorReplaceUndoModalFlow(commitSha);
}

export function cancelEditorReplaceUndoModal() {
  cancelEditorReplaceUndoModalFlow();
}

export function syncEditorGlossaryHighlightRowDom(
  rowId,
  chapterState = state.editorChapter,
  root = document,
) {
  syncEditorGlossaryHighlightRowDomFlow(rowId, chapterState, root);
}

export function restoreMountedEditorGlossaryHighlightsFromCache(
  root = document,
  chapterState = state.editorChapter,
) {
  restoreMountedEditorGlossaryHighlightsFromCacheFlow(root, chapterState);
}

export function syncVisibleEditorGlossaryHighlightRows(
  root = document,
  scrollContainer = root?.querySelector?.(".translate-main-scroll") ?? null,
  chapterState = state.editorChapter,
) {
  syncVisibleEditorGlossaryHighlightRowsFlow(root, scrollContainer, chapterState);
}

export function loadActiveEditorFieldHistory(render, options = {}) {
  loadActiveEditorFieldHistoryFlow(render, options);
}

export function loadActiveEditorRowComments(render) {
  if (srtGroupingEnabled(state.editorChapter)) state.editorChapter = {
    ...state.editorChapter, activeRowId: srtDisplayRowId(state.editorChapter, state.editorChapter.activeRowId),
  };
  loadActiveEditorRowCommentsFlow(render);
}

export function collapseEditorMainField(render, rowId, languageCode) {
  if (!rowId || !languageCode || !editorMainFieldMatches(rowId, languageCode)) {
    return;
  }

  const previousMembers = srtGroupForRow(state.editorChapter, rowId).map((row) => row.rowId).join(":");
  state.editorChapter = {
    ...state.editorChapter,
    mainFieldEditor: createEditorMainFieldEditorState(),
    pendingSelection: createEditorPendingSelectionState(),
  };

  const nextMembers = srtGroupForRow(state.editorChapter, rowId).map((row) => row.rowId).join(":");
  if (previousMembers !== nextMembers) render?.({ scope: "translate-body" });
  else renderEditorRowScoped(render, rowId, "main-field-collapse");
}

// Logical identity of the focused text control, stable across DOM remounts.
// Empty string when focus is not on a text-editing control (body, buttons).
function describeFocusedTextControl() {
  const activeElement = typeof document !== "undefined" ? document.activeElement : null;
  if (!(activeElement instanceof HTMLElement)) {
    return "";
  }

  const isTextControl =
    activeElement instanceof HTMLTextAreaElement
    || activeElement instanceof HTMLInputElement
    || activeElement.isContentEditable === true;
  if (!isTextControl) {
    return "";
  }

  const cluster = activeElement.closest("[data-editor-language-cluster]");
  if (cluster instanceof HTMLElement) {
    return `cluster:${cluster.dataset.rowId ?? ""}:${cluster.dataset.languageCode ?? ""}`;
  }

  return `control:${activeElement.getAttributeNames().filter((name) => name.startsWith("data-")).join(",")}`;
}

let editorFieldActivationSequence = 0;

export async function setActiveEditorField(render, rowId, languageCode, options = {}) {
  if (!rowId || !languageCode) {
    return;
  }

  const activationSequence = ++editorFieldActivationSequence;
  const focusBeforeActivation = describeFocusedTextControl();
  if (!(await ensureEditorRowReadyForActivation(render, rowId, options))) {
    return;
  }

  // Whitespace selections do not focus a text control. A newer activation
  // must supersede this one even when focus is unchanged or selection is a no-op.
  if (activationSequence !== editorFieldActivationSequence) {
    return;
  }

  // A slow activation must not write editor state after the user left the
  // translate screen mid-activation (e.g. the glossary term double-click jump
  // navigating away between the two clicks).
  if (state.screen !== "translate") {
    return;
  }

  // A slow row load must not resurrect editing controls after the user moved
  // on: if focus landed on a different text control while we waited (search
  // box, another row), this activation is superseded.
  const focusAfterActivation = describeFocusedTextControl();
  if (
    focusAfterActivation !== focusBeforeActivation
    && focusAfterActivation !== ""
    && focusAfterActivation !== `cluster:${rowId}:${languageCode}`
  ) {
    return;
  }

  const previousSidebarTab = state.editorChapter.sidebarTab;
  const nextSidebarTab = normalizeEditorSidebarTab(previousSidebarTab);
  const shouldOpenEditor = options.openEditor === true || textareaOpensMainField(options.input);
  if (shouldOpenEditor) beginSrtGroupEdit(rowId, languageCode);
  const pendingSelectionOffset =
    Number.isInteger(options.pendingSelectionOffset) && options.pendingSelectionOffset >= 0
      ? options.pendingSelectionOffset
      : null;
  const wasEditorOpen = editorMainFieldMatches(rowId, languageCode);
  const previousMainFieldRowId = state.editorChapter.mainFieldEditor?.rowId ?? null;
  const previousActiveRowId = state.editorChapter.activeRowId ?? null;
  const isSameSelection =
    state.editorChapter.activeRowId === rowId
    && state.editorChapter.activeLanguageCode === languageCode;
  const isSameEditorState = !shouldOpenEditor || editorMainFieldMatches(rowId, languageCode);
  if (
    isSameSelection
    && previousSidebarTab === nextSidebarTab
    && isSameEditorState
    && pendingSelectionOffset === null
  ) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: rowId,
    activeLanguageCode: languageCode,
    sidebarTab: nextSidebarTab,
    mainFieldEditor:
      shouldOpenEditor
        ? {
          rowId,
          languageCode,
        }
        : state.editorChapter.mainFieldEditor,
    pendingSelection:
      shouldOpenEditor && pendingSelectionOffset !== null
        ? buildEditorPendingSelection(rowId, languageCode, pendingSelectionOffset)
        : createEditorPendingSelectionState(),
  };
  const shouldRenderBody =
    shouldOpenEditor
    && (!wasEditorOpen || !isSameSelection || pendingSelectionOffset !== null);
  if (shouldRenderBody) {
    // Activation touches the newly active row plus the rows losing their
    // open-editor and active states; patching them avoids the body remount
    // that raced blur-saves and dropped clicks mid-activation.
    renderEditorRowScoped(
      render,
      [rowId, previousMainFieldRowId, previousActiveRowId],
      "main-field-activate",
    );
  }
  if (state.editorChapter.sidebarTab === "comments") {
    openEditorRowCommentsFlow(render, rowId, languageCode);
    return;
  }
  if (state.editorChapter.sidebarTab === "assistant") {
    if (previousSidebarTab === "comments" && !shouldRenderBody) {
      render?.({ scope: "translate-body" });
    }
    render?.({ scope: "translate-sidebar" });
    return;
  }

  if (previousSidebarTab === "comments" && !shouldRenderBody) {
    render?.({ scope: "translate-body" });
  }
  loadActiveEditorFieldHistoryFlow(render);
}

function editorPersistenceOperations() {
  return {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
  };
}

function editorRowStructureOperations() {
  return {
    applyStructuralEditorChange,
    applyEditorSelectionsToProjectState,
    flushDirtyEditorRows: (render, options) =>
      flushDirtyEditorRows(render, editorPersistenceOperations(), options),
  };
}

function editorChapterLoadOperations() {
  return {
    applyEditorUiState,
    normalizeEditorRows,
    applyChapterMetadataToState,
    loadActiveEditorFieldHistory,
    flushDirtyEditorRows,
    persistEditorChapterSelections,
  };
}

export function scheduleDirtyEditorRowScan(render, rowId, options = {}) {
  scheduleDirtyEditorRowScanFlow(render, rowId, editorPersistenceOperations(), options);
}

export function noteEditorBackgroundSyncScrollActivity() {
  noteEditorBackgroundSyncScrollActivityFlow();
}

export async function flushDirtyEditorRows(render, options = {}) {
  return flushDirtyEditorRowsFlow(render, editorPersistenceOperations(), options);
}

export function toggleEditorHistoryGroupExpanded(groupKey) {
  toggleEditorHistoryGroupExpandedFlow(groupKey);
}

export function toggleEditorReviewSectionExpanded(sectionKey) {
  if (!sectionKey || !state.editorChapter?.chapterId) {
    return;
  }

  const reviewExpandedSectionKeys =
    state.editorChapter.reviewExpandedSectionKeys instanceof Set
      ? new Set(state.editorChapter.reviewExpandedSectionKeys)
      : new Set(["last-update", "ai-review"]);

  if (reviewExpandedSectionKeys.has(sectionKey)) {
    reviewExpandedSectionKeys.delete(sectionKey);
  } else {
    reviewExpandedSectionKeys.add(sectionKey);
  }

  state.editorChapter = {
    ...state.editorChapter,
    reviewExpandedSectionKeys,
  };
}

export async function runEditorAiReview(render, reviewMode) {
  const fluencyTone = loadEditorFluencyTone().id;
  if (await runSrtGroupAi(render, normalizeEditorRowAiReviewMode(reviewMode), null, {
    flushDirtyEditorRows, updateEditorRowFieldValue, fluencyTone,
  })) return;
  await runEditorAiReviewFlow(render, reviewMode, fluencyTone);
}

export function openEditorAiReviewAllModal(render) {
  openEditorAiReviewAllModalFlow(render);
}

export function cancelEditorAiReviewAllModal(render) {
  cancelEditorAiReviewAllModalFlow(render);
}

export function continueEditorAiReviewAllPreflight(render, includeReviewed) {
  continueEditorAiReviewAllPreflightFlow(render, includeReviewed);
}

export function updateEditorAiReviewAllMode(render, mode) {
  updateEditorAiReviewAllModeFlow(render, mode);
}

export function dismissEditorAiReviewAllFilterModal(render) {
  dismissEditorAiReviewAllFilterModalFlow(render);
}

export async function confirmEditorAiReviewAll(render) {
  await confirmEditorAiReviewAllFlow(render, editorPersistenceOperations());
}

export async function runEditorAiTranslate(render, actionId) {
  if (await runSrtGroupAi(render, "translate", actionId, { flushDirtyEditorRows, updateEditorRowFieldValue })) return;
  await runEditorAiTranslateFlow(render, actionId, {
    updateEditorRowFieldValue,
    persistEditorRowOnBlur,
    syncEditorGlossaryHighlightRowDom,
  });
}

export function openEditorAiTranslateAllModal(render) {
  openEditorAiTranslateAllModalFlow(render);
}

export function cancelEditorAiTranslateAllModal(render) {
  cancelEditorAiTranslateAllModalFlow(render);
}

export function updateEditorAiTranslateAllLanguageSelection(render, languageCode, selected) {
  updateEditorAiTranslateAllLanguageSelectionFlow(render, languageCode, selected);
}

export async function confirmEditorAiTranslateAll(render) {
  await confirmEditorAiTranslateAllFlow(render, {
    updateEditorRowFieldValue: updateEditorCanonicalRowFieldValue,
    persistEditorRowOnBlur,
    persistEditorRowsBatch,
    syncEditorGlossaryHighlightRowDom,
  });
}

export function openEditorClearTranslationsModal(render) {
  openEditorClearTranslationsModalFlow(render);
}

export function cancelEditorClearTranslationsModal(render) {
  cancelEditorClearTranslationsModalFlow(render);
}

export function updateEditorClearTranslationsLanguageSelection(render, languageCode, selected) {
  updateEditorClearTranslationsLanguageSelectionFlow(render, languageCode, selected);
}

export function reviewEditorClearTranslations(render) {
  reviewEditorClearTranslationsFlow(render);
}

export async function confirmEditorClearTranslations(render) {
  await confirmEditorClearTranslationsFlow(render, editorPersistenceOperations());
}

export function openEditorDeriveGlossariesModal(render) {
  openEditorDeriveGlossariesModalFlow(render);
}

export function cancelEditorDeriveGlossariesModal(render) {
  cancelEditorDeriveGlossariesModalFlow(render);
}

export async function confirmEditorDeriveGlossaries(render) {
  await confirmEditorDeriveGlossariesFlow(render, {
    updateEditorRowFieldValue: updateEditorCanonicalRowFieldValue,
    persistEditorRowOnBlur,
    persistEditorRowsBatch,
    syncEditorGlossaryHighlightRowDom,
  });
}

export async function runEditorAiAssistant(render) {
  await runEditorAiAssistantFlow(render);
}

export async function applyEditorAssistantDraft(render, itemId, part = null) {
  await applyEditorAssistantDraftFlow(render, itemId, {
    updateEditorRowFieldValue,
    persistEditorRowOnBlur,
    flushDirtyEditorRows,
  }, part);
}

export function toggleEditorAssistantDraftDiff(render, itemId) {
  toggleEditorAssistantDraftDiffFlow(render, itemId);
}

export async function applyEditorAiReview(render, part = null) {
  if (await applySrtGroupReview(render, { flushDirtyEditorRows, updateEditorRowFieldValue }, part)) return;
  await applyEditorAiReviewFlow(render, {
    updateEditorRowFieldValue,
    persistEditorRowOnBlur,
  }, part);
}

export function toggleEditorAiReviewDiff(render) {
  const chapter = state.editorChapter;
  const rowId = chapter?.activeRowId;
  const languageCode = chapter?.activeLanguageCode;
  if (!rowId || !languageCode) return;

  const members = srtGroupingEnabled(chapter) ? srtGroupForRow(chapter, rowId) : [];
  const group = members.length > 1 ? {
    sourceCode: chapter.selectedSourceLanguageCode,
    memberRowIds: members.map((row) => row.rowId),
  } : null;
  const review = currentEditorAiReviewForSelection(chapter, group?.memberRowIds[0] ?? rowId, languageCode, group);
  if (review.status !== "ready") return;
  state.editorChapter = applyEditorAiReviewLoaded(chapter, { ...review, diffHidden: !review.diffHidden });
  render?.({ scope: "translate-sidebar" });
}

export function openEditorRowComments(render, rowId, languageCode) {
  rowId = srtDisplayRowId(state.editorChapter, rowId);
  openEditorRowCommentsFlow(render, rowId, languageCode);
}

export function openEditorConflictResolutionModal(render, rowId, languageCode) {
  openEditorConflictResolutionModalFlow(render, rowId, languageCode, {
    loadActiveEditorFieldHistory,
  });
}

export function cancelEditorConflictResolutionModal(render) {
  cancelEditorConflictResolutionModalFlow(render);
}

export function updateEditorConflictResolutionFinalText(nextValue) {
  updateEditorConflictResolutionFinalTextFlow(nextValue);
}

export function updateEditorConflictResolutionFinalFootnote(nextValue) {
  updateEditorConflictResolutionFinalFootnoteFlow(nextValue);
}

export function updateEditorConflictResolutionFinalAttribution(nextValue) {
  updateEditorConflictResolutionFinalAttributionFlow(nextValue);
}

export function updateEditorConflictResolutionFinalImageCaption(nextValue) {
  updateEditorConflictResolutionFinalImageCaptionFlow(nextValue);
}

export function updateEditorConflictResolutionFinalImageUrl(nextValue) {
  updateEditorConflictResolutionFinalImageUrlFlow(nextValue);
}

export async function copyEditorConflictResolutionVersion(render, side) {
  await copyEditorConflictResolutionVersionFlow(render, side);
}

export async function saveEditorConflictResolution(render) {
  const resolvingRowId = state.editorChapter?.conflictResolutionModal?.rowId;
  await saveEditorConflictResolutionFlow(render, {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
    reconcileDirtyTrackedEditorRows,
    loadActiveEditorFieldHistory,
    syncEditorBackgroundNow: syncEditorBackgroundNowFlow,
  });
  rebaseSrtGroupEditsAfterResolution(resolvingRowId);
}

export function switchEditorSidebarTab(render, tab) {
  if (tab === "comments" && srtGroupingEnabled(state.editorChapter)) state.editorChapter = {
    ...state.editorChapter, activeRowId: srtDisplayRowId(state.editorChapter, state.editorChapter.activeRowId),
  };
  switchEditorSidebarTabFlow(render, tab, {
    loadActiveEditorFieldHistory,
    scheduleAssistantTranscriptScrollToBottom,
  });
}

export function updateEditorCommentDraft(nextValue) {
  updateEditorCommentDraftFlow(nextValue);
}

export function updateEditorAssistantComposerDraft(nextValue) {
  updateEditorAssistantComposerDraftFlow(nextValue);
}

export async function saveActiveEditorRowComment(render) {
  await saveActiveEditorRowCommentFlow(render);
}

export async function deleteActiveEditorRowComment(render, commentId) {
  await deleteActiveEditorRowCommentFlow(render, commentId);
}

export async function persistEditorChapterSelections(render) {
  await persistEditorChapterSelectionsFlow(render, {
    applyChapterMetadataToState,
    applyEditorSelectionsToProjectState,
  });
}

export async function loadSelectedChapterEditorData(render, options = {}) {
  return reloadSelectedChapterEditorData(render, options);
}

export async function openTranslateChapter(render, chapterId) {
  resetEditorPreviewModeScrollSnapshot();
  state.editorChapter = {
    ...state.editorChapter,
    mode: EDITOR_MODE_TRANSLATE,
    previewSearch: createEditorPreviewSearchState(),
  };
  const navigationLoadingToken = showNavigationLoadingModal("Loading file...", "Opening the editor.");
  render();

  if (
    state.screen === "translate"
    && state.editorChapter?.chapterId
    && state.editorChapter.chapterId !== chapterId
  ) {
    let opened = false;
    try {
      clearEditorFluencyAhead();
      await syncAndStopEditorBackgroundSyncSession(render);
      opened = await openTranslateChapterFlow(render, chapterId, editorChapterLoadOperations());
      if (state.screen === "translate" && state.editorChapter?.chapterId === chapterId && state.editorChapter.status === "ready") {
        startEditorBackgroundSyncSession(render);
      }
    } finally {
      hideNavigationLoadingModal(navigationLoadingToken);
      render();
    }
    return opened === true;
  }

  let opened = false;
  try {
    opened = await openTranslateChapterFlow(render, chapterId, editorChapterLoadOperations());
    if (state.screen === "translate" && state.editorChapter?.chapterId === chapterId && state.editorChapter.status === "ready") {
      startEditorBackgroundSyncSession(render);
    }
  } finally {
    hideNavigationLoadingModal(navigationLoadingToken);
    render();
  }
  return opened === true;
}

export async function updateEditorSourceLanguage(render, nextCode) {
  if (srtGroupingEnabled(state.editorChapter) && !(await flushDirtyEditorRows(render))) return;
  if (srtGroupingEnabled(state.editorChapter)) state.editorChapter = {
    ...state.editorChapter, srtGroupEdits: {}, mainFieldEditor: createEditorMainFieldEditorState(),
  };
  updateEditorSourceLanguageFlow(render, nextCode, {
    applyChapterMetadataToState,
    applyEditorSelectionsToProjectState,
  });
}

export async function updateEditorTargetLanguage(render, nextCode) {
  if (srtGroupingEnabled(state.editorChapter) && !(await flushDirtyEditorRows(render))) return;
  updateEditorTargetLanguageFlow(render, nextCode, {
    applyChapterMetadataToState,
    applyEditorSelectionsToProjectState,
  });

  refreshEditorPreviewAfterTargetLanguageChange(render);
}

export function updateEditorPreviewLanguage(render, nextCode) {
  updateEditorPreviewLanguageFlow(render, nextCode);
}

export function updateEditorFontSize(nextValue) {
  const fontSizePx = coerceEditorFontSizePx(nextValue);
  state.editorChapter = {
    ...state.editorChapter,
    fontSizePx,
  };
  saveStoredEditorFontSizePx(fontSizePx);
}

export async function setEditorMode(render, nextMode) {
  if (srtGroupingEnabled(state.editorChapter) && !(await flushDirtyEditorRows(render))) return;
  setEditorModeFlow(render, nextMode);
}

export async function setEditorSrtView(render, mode) {
  if (!["standard", "group-fragments"].includes(mode) || mode === state.editorChapter?.srtViewMode) return;
  if (!(await flushDirtyEditorRows(render))) return;
  const activeRowId = mode === "group-fragments"
    ? srtDisplayRowId({ ...state.editorChapter, srtViewMode: mode }, state.editorChapter.activeRowId)
    : state.editorChapter.activeRowId;
  state.editorChapter = { ...state.editorChapter, srtViewMode: mode, srtGroupEdits: {},
    activeRowId, mainFieldEditor: createEditorMainFieldEditorState(),
    pendingSelection: createEditorPendingSelectionState() };
  render?.({ scope: "translate-body" });
  loadActiveEditorFieldHistoryFlow(render);
}

export async function updateEditorSrtPauseSettings(render, changes) {
  if (!srtGroupingEnabled(state.editorChapter)) return;
  const chapterId = state.editorChapter.chapterId;
  if (changes.thresholdMs !== undefined && !SRT_PAUSE_THRESHOLDS_MS.includes(changes.thresholdMs)) return;
  if (!(await flushDirtyEditorRows(render))) {
    render?.({ scope: "translate-body" });
    return;
  }
  if (state.editorChapter.chapterId !== chapterId || !srtGroupingEnabled(state.editorChapter)) return;
  const srtPauseSplitEnabled = changes.enabled ?? (state.editorChapter.srtPauseSplitEnabled === true);
  const srtPauseThresholdMs = changes.thresholdMs ?? state.editorChapter.srtPauseThresholdMs ?? 500;
  const nextChapter = { ...state.editorChapter, srtPauseSplitEnabled, srtPauseThresholdMs, srtGroupEdits: {} };
  state.editorChapter = { ...nextChapter,
    activeRowId: srtDisplayRowId(nextChapter, nextChapter.activeRowId),
    mainFieldEditor: createEditorMainFieldEditorState(),
    pendingSelection: createEditorPendingSelectionState() };
  render?.({ scope: "translate-body" });
  loadActiveEditorFieldHistoryFlow(render);
}

export function jumpFromPreviewBlockToTranslateMode(render, previewBlock) {
  return jumpFromPreviewBlockToTranslateModeFlow(render, previewBlock);
}

export function updateEditorPreviewSearchQuery(render, nextValue) {
  updateEditorPreviewSearchQueryFlow(render, nextValue);
}

export function moveEditorPreviewSearch(render, direction = "next") {
  moveEditorPreviewSearchFlow(render, direction);
}

export function openEditorExportOptions(render) {
  openEditorExportOptionsFlow(render);
}

export function closeEditorExportOptions(render) {
  closeEditorExportOptionsFlow(render);
}

export function toggleEditorExportCategory(render, categoryId) {
  toggleEditorExportCategoryFlow(render, categoryId);
}

export function selectEditorExportOption(render, optionId) {
  selectEditorExportOptionFlow(render, optionId);
}

export async function submitEditorExport(render, options = {}) {
  await submitEditorExportFlow(render, {
    flushDirtyEditorRows,
    reloadChapter: reloadSelectedChapterEditorData,
  }, options);
}

export function closeWordPressExportSuccessModal(render) {
  closeWordPressExportSuccessModalFlow(render);
}

export async function connectWordPress(render) {
  await connectWordPressFlow(render);
}

export function showAddWordPressSite(render) { showAddWordPressSiteFlow(render); }
export function showWordPressSitePicker(render) { showWordPressSitePickerFlow(render); }
export function cancelAddWordPressSite(render) { cancelAddWordPressSiteFlow(render); }
export async function inspectWordPressSite(render) { await inspectWordPressSiteFlow(render); }
export async function saveSelfHostedWordPressSite(render) { await saveSelfHostedWordPressSiteFlow(render); }
export function reconnectWordPress(render) { reconnectWordPressFlow(render); }
export function selectWordPressSite(render, siteId) { selectWordPressSiteFlow(render, siteId); }
export async function forgetWordPressSite(render, siteId) { await forgetWordPressSiteFlow(render, siteId); }

export async function searchWordPressPosts(render) {
  await searchWordPressPostsFlow(render);
}

export function selectWordPressPost(render, postId) {
  selectWordPressPostFlow(render, postId);
}

export function setWordPressExportMode(render, mode) {
  setWordPressExportModeFlow(render, mode);
}

export async function restoreEditorFieldHistory(render, commitSha) {
  if (srtGroupingEnabled(state.editorChapter)) {
    if (!(await flushDirtyEditorRows(render))) return;
    state.editorChapter = { ...state.editorChapter, srtGroupEdits: {}, mainFieldEditor: createEditorMainFieldEditorState() };
  }
  await restoreEditorFieldHistoryFlow(render, commitSha, {
    updateEditorChapterRow,
    reconcileDirtyTrackedEditorRows,
    applyEditorSelectionsToProjectState,
  });
}

export async function confirmEditorReplaceUndo(render) {
  await confirmEditorReplaceUndoFlow(render, {
    markEditorRowsPersisted,
  });
}

export function openTargetLanguageManager(render = null) {
  return openTargetLanguageManagerFlow(render);
}

export function captureTargetLanguageManagerPickerScrollTop() {
  return captureTargetLanguageManagerPickerScrollTopFlow();
}

export function restoreTargetLanguageManagerPickerScrollTop(scrollTop) {
  restoreTargetLanguageManagerPickerScrollTopFlow(scrollTop);
}

export function closeTargetLanguageManager() {
  closeTargetLanguageManagerFlow();
}

export function openTargetLanguageManagerPicker() {
  openTargetLanguageManagerPickerFlow();
}

export function closeTargetLanguageManagerPicker() {
  closeTargetLanguageManagerPickerFlow();
}

export function selectTargetLanguageManagerPickerLanguage(languageCode) {
  selectTargetLanguageManagerPickerLanguageFlow(languageCode);
}

export function addTargetLanguageManagerLanguage() {
  addTargetLanguageManagerLanguageFlow();
}

export function removeTargetLanguageManagerLanguage(index) {
  removeTargetLanguageManagerLanguageFlow(index);
}

export function moveTargetLanguageManagerLanguageToIndex(fromIndex, toIndex) {
  moveTargetLanguageManagerLanguageToIndexFlow(fromIndex, toIndex);
}

export async function submitTargetLanguageManager(render) {
  await submitTargetLanguageManagerFlow(render, {
    applyChapterMetadataToState,
    flushDirtyEditorRows,
    reloadSelectedChapterEditorData,
  });
}

export function openInsertEditorRowModal(rowId) {
  openInsertEditorRowModalFlow(rowId);
}

export function cancelInsertEditorRowModal() {
  cancelInsertEditorRowModalFlow();
}

export function openMergeEditorRowModal(rowId) {
  if (srtGroupingEnabled(state.editorChapter)) return;
  openMergeEditorRowModalFlow(rowId);
}

export function cancelMergeEditorRowModal() {
  cancelMergeEditorRowModalFlow();
}

export async function confirmMergeEditorRows(render, direction) {
  if (srtGroupingEnabled(state.editorChapter)) return;
  await confirmMergeEditorRowsFlow(render, direction, editorRowStructureOperations());
}

export function openEditorRowPermanentDeletionModal(rowId) {
  openEditorRowPermanentDeletionModalFlow(rowId);
}

export function cancelEditorRowPermanentDeletionModal() {
  cancelEditorRowPermanentDeletionModalFlow();
}

export function toggleDeletedEditorRowGroup(render, groupId, anchorSnapshot = null) {
  toggleDeletedEditorRowGroupFlow(render, groupId, anchorSnapshot, editorRowStructureOperations());
}

export async function confirmInsertEditorRow(render, position) {
  if (srtGroupingEnabled(state.editorChapter) && position === "after") {
    const members = srtGroupForRow(state.editorChapter, state.editorChapter.insertRowModal?.rowId);
    if (members.length) state.editorChapter = { ...state.editorChapter,
      insertRowModal: { ...state.editorChapter.insertRowModal, rowId: members.at(-1).rowId } };
  }
  await confirmInsertEditorRowFlow(render, position, editorRowStructureOperations());
}

export async function softDeleteEditorRow(render, rowId, triggerAnchorSnapshot = null) {
  if (await applySrtGroupAction(render, rowId, "delete", {}, {
    ...editorPersistenceOperations(), flushDirtyEditorRows,
  })) return;
  await softDeleteEditorRowFlow(render, rowId, triggerAnchorSnapshot, editorRowStructureOperations());
}

export async function restoreEditorRow(render, rowId) {
  await restoreEditorRowFlow(render, rowId, editorRowStructureOperations());
}

export async function confirmEditorRowPermanentDeletion(render) {
  await confirmEditorRowPermanentDeletionFlow(render, editorRowStructureOperations());
}

export function openEditorUnreviewAllModal(render) {
  openEditorUnreviewAllModalFlow(render);
}

export function cancelEditorUnreviewAllModal(render) {
  cancelEditorUnreviewAllModalFlow(render);
}

export async function confirmEditorUnreviewAll(render) {
  await confirmEditorUnreviewAllFlow(render, editorPersistenceOperations());
}

export function updateEditorRowFieldValue(rowId, languageCode, nextValue, contentKind = "field", options = {}) {
  if (contentKind === "field" && srtGroupingEnabled(state.editorChapter) && srtGroupForRow(state.editorChapter, rowId).length > 1
    && updateSrtGroupDraft(rowId, languageCode, nextValue)) return;
  updateEditorCanonicalRowFieldValue(rowId, languageCode, nextValue, contentKind, options);
}

function updateEditorCanonicalRowFieldValue(rowId, languageCode, nextValue, contentKind = "field", options = {}) {
  updateEditorRowFieldValueFlow(rowId, languageCode, nextValue, contentKind, options, {
    updateEditorChapterRow,
  });
}

export function toggleEditorInlineStyle(render, button) {
  toggleEditorInlineStyleFlow(render, button, {
    updateEditorRowFieldValueForContentKind: updateEditorRowFieldValue,
    syncEditorRowTextareaHeight,
    syncEditorVirtualizationRowLayout,
    syncEditorGlossaryHighlightRowDom,
  });
}

export function insertEditorSeparator(render, button) {
  insertEditorSeparatorFlow(render, button, {
    updateEditorRowFieldValueForContentKind: updateEditorRowFieldValue,
    syncEditorRowTextareaHeight,
    syncEditorVirtualizationRowLayout,
    syncEditorGlossaryHighlightRowDom,
  });
}

export function openEditorInsertLink(render, button) {
  const textarea = button?.closest?.("[data-editor-language-cluster]")?.querySelector("[data-editor-row-field]");
  const edit = textarea && state.editorChapter?.srtGroupEdits?.[`${textarea.dataset.rowId}:${textarea.dataset.languageCode}`];
  if (edit && edit.markers.some((marker) => textarea.value.slice(textarea.selectionStart, textarea.selectionEnd).includes(marker))) {
    showNoticeBadge("Select text within one subtitle fragment to insert a link.", render);
    return;
  }
  openEditorInsertLinkFlow(render, button);
}

export function closeEditorInsertLinkModal(render) {
  closeEditorInsertLinkModalFlow(render);
}

export function submitEditorInsertLink(render) {
  submitEditorInsertLinkFlow(render, {
    updateEditorRowFieldValueForContentKind: updateEditorRowFieldValue,
    syncEditorRowTextareaHeight,
    syncEditorVirtualizationRowLayout,
    syncEditorGlossaryHighlightRowDom,
  });
}

export async function openEditorFootnote(render, rowId, languageCode, options = {}) {
  const edit = beginSrtGroupEdit(rowId, languageCode);
  if (edit) {
    const input = typeof document !== "undefined" ? document.querySelector(`textarea[data-editor-row-field][data-row-id="${CSS.escape(rowId)}"][data-language-code="${CSS.escape(languageCode)}"]:not([data-content-kind])`) : null;
    const start = Number.isInteger(options.visibleInsertIndex)
      ? mapInlineMarkupVisiblePositionToRawInsertionOffset(edit.draft, options.visibleInsertIndex)
      : options.insertIndex ?? input?.selectionStart ?? edit.draft.length;
    const end = Number.isInteger(options.visibleInsertIndex) ? start : input?.selectionEnd ?? start;
    const from = locateSrtGroupPosition(edit.draft, edit.markers, start);
    const to = locateSrtGroupPosition(edit.draft, edit.markers, end);
    if (!from || !to || from.fragment !== to.fragment) {
      showNoticeBadge("Place the cursor within one subtitle fragment to add a footnote.", render);
      return;
    }
    if (!(await flushDirtyEditorRows(render))) return;
    rowId = edit.memberRowIds[from.fragment];
    options = { ...options, visibleInsertIndex: undefined, insertIndex: from.offset, selectionEnd: to.offset };
    state.editorChapter = { ...state.editorChapter, srtGroupEdits: {}, mainFieldEditor: createEditorMainFieldEditorState() };
  }
  openEditorFootnoteFlow(render, rowId, languageCode, {
    ...options,
    updateEditorChapterRow,
  });
}

export function openEditorFootnoteEntry(render, rowId, languageCode, marker) {
  openEditorFootnoteEntryFlow(render, rowId, languageCode, marker);
}

export function openEditorImageCaption(render, rowId, languageCode) {
  openEditorImageCaptionFlow(render, rowId, languageCode);
}

export function collapseEmptyEditorFootnote(render, rowId, languageCode, options = {}) {
  collapseEmptyEditorFootnoteFlow(render, rowId, languageCode, options);
}

export function collapseEditorImageCaption(render, rowId, languageCode) {
  collapseEditorImageCaptionFlow(render, rowId, languageCode);
}

export function openEditorImageUrl(render, rowId, languageCode) {
  openEditorImageUrlFlow(render, rowId, languageCode);
}

export function closeEditorImageUrl(render, rowId, languageCode) {
  closeEditorImageUrlFlow(render, rowId, languageCode);
}

export function updateEditorImageUrlDraft(nextValue) {
  updateEditorImageUrlDraftFlow(nextValue);
}

export async function persistEditorImageUrlOnBlur(render, rowId, languageCode) {
  await persistEditorImageUrlOnBlurFlow(render, rowId, languageCode, {
    updateEditorChapterRow,
    loadActiveEditorFieldHistory,
  });
}

export async function submitEditorImageUrl(render, rowId, languageCode) {
  await submitEditorImageUrlFlow(render, rowId, languageCode, {
    updateEditorChapterRow,
    loadActiveEditorFieldHistory,
  });
}

export function openEditorImageUpload(render, rowId, languageCode) {
  openEditorImageUploadFlow(render, rowId, languageCode);
}

export async function openEditorImageUploadPicker(render, rowId, languageCode) {
  await openEditorImageUploadPickerFlow(render, rowId, languageCode, {
    updateEditorChapterRow,
    loadActiveEditorFieldHistory,
  });
}

export async function handleDroppedEditorImageFile(render, rowId, languageCode, file) {
  await handleDroppedEditorImageFileFlow(render, rowId, languageCode, file, {
    updateEditorChapterRow,
    loadActiveEditorFieldHistory,
  });
}

export async function handleDroppedEditorImagePath(render, path) {
  await handleDroppedEditorImagePathFlow(render, path, {
    updateEditorChapterRow,
    loadActiveEditorFieldHistory,
  });
}

export function collapseEmptyEditorImageEditor(render, rowId, languageCode) {
  collapseEmptyEditorImageEditorFlow(render, rowId, languageCode);
}

export function dismissActiveIdleEditorImageUpload(render) {
  return dismissActiveIdleEditorImageUploadFlow(render);
}

export async function removeEditorLanguageImage(render, rowId, languageCode) {
  await removeEditorLanguageImageFlow(render, rowId, languageCode, {
    updateEditorChapterRow,
    loadActiveEditorFieldHistory,
  });
}

export async function duplicateEditorLanguageImage(
  render,
  rowId,
  sourceLanguageCode,
  destinationLanguageCode,
) {
  return duplicateEditorLanguageImageFlow(
    render,
    rowId,
    sourceLanguageCode,
    destinationLanguageCode,
    {
      updateEditorChapterRow,
      loadActiveEditorFieldHistory,
    },
  );
}

function imageCaptionTranslationRequestId() {
  return typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `image-caption-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function translateDuplicatedEditorImageCaption(
  render,
  rowId,
  sourceLanguageCode,
  destinationLanguageCode,
) {
  const context = buildEditorAiTranslateContext(state.editorChapter, {
    rowId,
    sourceLanguageCode,
    targetLanguageCode: destinationLanguageCode,
  });
  if (!context?.sourceImageCaption?.trim()) {
    return { ok: false, skipped: true };
  }

  const requestId = imageCaptionTranslationRequestId();
  state.editorChapter = {
    ...state.editorChapter,
    imageCaptionTranslationModal: {
      ...createEditorImageCaptionTranslationModalState(),
      isOpen: true,
      requestId,
      rowId,
      sourceLanguageCode,
      destinationLanguageCode,
      mediaKind: editorFieldMedia(
        state.editorChapter?.rows?.find?.((row) => row?.rowId === rowId)?.images?.[sourceLanguageCode],
      ).kind,
      destinationLanguageName: context.targetLanguageLabel,
    },
  };
  render?.();

  const result = await runEditorAiTranslateForContext(
    render,
    "translate1",
    {
      ...context,
      captionOnly: true,
      sourceFootnote: "",
      targetFootnote: context.targetFootnote || "\u0000",
      targetImageCaption: "",
    },
    {
      updateEditorRowFieldValue,
      persistEditorRowOnBlur,
      syncEditorGlossaryHighlightRowDom,
    },
    {
      showNotice: false,
      suppressDerivedGlossaryRefresh: true,
    },
  );

  if (state.editorChapter?.imageCaptionTranslationModal?.requestId === requestId) {
    const thing = editorMediaThing({ kind: state.editorChapter.imageCaptionTranslationModal.mediaKind });
    state.editorChapter = {
      ...state.editorChapter,
      imageCaptionTranslationModal: createEditorImageCaptionTranslationModalState(),
    };
    render?.();
    if (result?.ok) {
      showNoticeBadge(`${capitalizeMediaWord(thing)} and caption duplicated to ${context.targetLanguageLabel}.`, render);
    }
  }
  return result;
}

async function duplicateEditorLanguageImageWithCaptionResult(render, result) {
  if (result?.status !== "completed" || result.withCaption !== true) {
    return result;
  }
  await translateDuplicatedEditorImageCaption(
    render,
    result.rowId,
    result.sourceLanguageCode,
    result.destinationLanguageCode,
  );
  return result;
}

export async function duplicateEditorLanguageImageWithCaption(
  render,
  rowId,
  sourceLanguageCode,
  destinationLanguageCode,
) {
  const result = await duplicateEditorLanguageImageFlow(
    render,
    rowId,
    sourceLanguageCode,
    destinationLanguageCode,
    {
      updateEditorChapterRow,
      loadActiveEditorFieldHistory,
    },
    { withCaption: true },
  );
  return duplicateEditorLanguageImageWithCaptionResult(render, result);
}

export async function confirmEditorImageDuplicateOverwrite(render) {
  const result = await confirmEditorImageDuplicateOverwriteFlow(render, {
    updateEditorChapterRow,
    loadActiveEditorFieldHistory,
  });
  return duplicateEditorLanguageImageWithCaptionResult(render, result);
}

export function cancelEditorImageDuplicateOverwrite(render) {
  cancelEditorImageDuplicateOverwriteFlow(render);
}

export function cancelEditorImageCaptionTranslation(render) {
  const modal = state.editorChapter?.imageCaptionTranslationModal;
  if (modal?.isOpen !== true) {
    return;
  }
  state.editorChapter = {
    ...clearEditorAiTranslateAction(state.editorChapter, "translate1"),
    imageCaptionTranslationModal: createEditorImageCaptionTranslationModalState(),
  };
  render?.();
  showNoticeBadge(
    `Caption translation canceled. The ${editorMediaThing({ kind: modal.mediaKind })} was duplicated.`,
    render,
  );
}

export async function copyEditorImageUrl(render, url) {
  await copyEditorImageUrlFlow(render, url);
}

export function openEditorImagePreview(render, rowId, languageCode) {
  openEditorImagePreviewFlow(render, rowId, languageCode);
}

export function closeEditorImagePreview(render) {
  closeEditorImagePreviewFlow(render);
}

export function closeEditorImageInvalidFileModal(render) {
  closeEditorImageInvalidFileModalFlow(render);
}

export async function updateEditorRowTextStyle(render, rowId, nextTextStyle) {
  if (await applySrtGroupAction(render, rowId, "text-style", { textStyle: nextTextStyle }, {
    ...editorPersistenceOperations(), flushDirtyEditorRows,
  })) return;
  await updateEditorRowTextStyleFlow(render, rowId, nextTextStyle, editorPersistenceOperations());
}

export async function resolveEditorMultipleH1Warning(render, confirmed) {
  await resolveEditorMultipleH1WarningFlow(render, confirmed, editorPersistenceOperations());
}

export function updateEditorSearchFilterQuery(render, nextValue) {
  updateEditorSearchFilterQueryFlow(render, nextValue);
}

export function applyProjectSearchToEditor(render, nextValue, options) {
  applyProjectSearchToEditorFlow(render, nextValue, options);
}

export function updateEditorRowFilterMode(render, nextValue) {
  updateEditorRowFilterModeFlow(render, nextValue);
}

export async function showEditorRowInContext(render, rowId) {
  await showEditorRowInContextFlow(render, rowId);
}

export function toggleEditorSearchFilterCaseSensitive(render, enabled) {
  toggleEditorSearchFilterCaseSensitiveFlow(render, enabled);
}

export function toggleEditorReplaceEnabled(render, enabled, anchorTarget = null) {
  toggleEditorReplaceEnabledFlow(render, enabled, anchorTarget);
}

export function updateEditorReplaceQuery(render, nextValue) {
  updateEditorReplaceQueryFlow(render, nextValue);
}

export function toggleEditorReplaceRowSelected(render, rowId, selected, anchorTarget = null) {
  toggleEditorReplaceRowSelectedFlow(render, rowId, selected, anchorTarget);
}

export function selectAllEditorReplaceRows(render) {
  selectAllEditorReplaceRowsFlow(render);
}

export async function replaceSelectedEditorRows(render) {
  if (srtGroupingEnabled(state.editorChapter) && !(await flushDirtyEditorRows(render))) return;
  await replaceSelectedEditorRowsFlow(render, {
    markEditorRowsPersisted,
    loadActiveEditorFieldHistory,
  });
}

export async function toggleEditorRowFieldMarker(render, rowId, languageCode, kind) {
  if (await applySrtGroupAction(render, rowId, kind, { languageCode }, {
    ...editorPersistenceOperations(), flushDirtyEditorRows,
  })) return;
  await toggleEditorRowFieldMarkerFlow(
    render,
    rowId,
    languageCode,
    kind,
    editorPersistenceOperations(),
  );
}

export function toggleEditorLanguageCollapsed(languageCode) {
  if (!languageCode) {
    return;
  }

  const collapsedLanguageCodes =
    state.editorChapter?.collapsedLanguageCodes instanceof Set
      ? new Set(state.editorChapter.collapsedLanguageCodes)
      : new Set();

  if (collapsedLanguageCodes.has(languageCode)) {
    collapsedLanguageCodes.delete(languageCode);
  } else {
    collapsedLanguageCodes.add(languageCode);
  }

  state.editorChapter = {
    ...state.editorChapter,
    collapsedLanguageCodes,
  };
  saveStoredEditorCollapsedLanguageCodes(state.editorChapter.chapterId, collapsedLanguageCodes);
}

export async function persistEditorRowOnBlur(render, rowId, options = {}) {
  return persistEditorRowOnBlurFlow(render, rowId, editorPersistenceOperations(), options);
}

export async function persistEditorRowsBatch(render, items, options = {}) {
  return persistEditorRowsBatchFlow(render, items, editorPersistenceOperations(), options);
}

export function applyEditorTimingFieldBlur(render, input) {
  applyEditorTimingFieldBlurFlow(render, input, {
    updateEditorChapterRow,
    persistEditorRowOnBlur,
  });
}

export async function resolveEditorRowConflict(render, rowId, resolution) {
  await resolveEditorRowConflictFlow(render, rowId, resolution, editorPersistenceOperations());
  rebaseSrtGroupEditsAfterResolution(rowId);
}
