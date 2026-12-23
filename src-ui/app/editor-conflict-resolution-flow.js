import {
  EDITOR_ROW_FILTER_MODE_HAS_CONFLICT,
  EDITOR_ROW_FILTER_MODE_SHOW_ALL,
  normalizeEditorChapterFilterState,
} from "./editor-filters.js";
import {
  conflictedLanguageCodesForRow,
  editorChapterHasUnresolvedConflicts,
} from "./editor-conflicts.js";
import {
  applyEditorConflictResolutionSavedLocally,
  applyEditorRowConflictDetected,
} from "./editor-persistence-state.js";
import { findChapterContextById, selectedProjectsTeam } from "./project-context.js";
import {
  createEditorConflictResolutionModalState,
  state,
} from "./state.js";
import { showNoticeBadge } from "./status-feedback.js";
import { findEditorRowById } from "./editor-utils.js";
import {
  buildEditorConflictResolutionModalState,
  buildEditorConflictResolutionSaveState,
  buildEditorConflictResolutionVersionSelection,
  normalizeEditorConflictResolutionValue,
} from "./editor-conflict-resolution-model.js";
import { invokeEditorWriteCommand } from "./editor-write-permission.js";
import { chooseConflictPassage, conflictReviewPendingCount } from "./editor-conflict-review.js";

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

function resetConflictFilterIfClear() {
  if (!state.editorChapter?.chapterId || editorChapterHasUnresolvedConflicts(state.editorChapter)) {
    return;
  }

  const currentFilters = normalizeEditorChapterFilterState(state.editorChapter.filters);
  if (currentFilters.rowFilterMode === EDITOR_ROW_FILTER_MODE_SHOW_ALL) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    filters: {
      ...currentFilters,
      rowFilterMode: EDITOR_ROW_FILTER_MODE_SHOW_ALL,
    },
  };
}

function closeConflictResolutionModalState() {
  const modal = state.editorChapter?.conflictResolutionModal;
  const drafts = { ...state.editorChapter?.conflictResolutionDrafts };
  delete drafts[`${modal?.rowId}:${modal?.languageCode}`];
  state.editorChapter = {
    ...state.editorChapter,
    conflictResolutionDrafts: drafts,
    conflictResolutionModal: createEditorConflictResolutionModalState(),
  };
}

function nextChapterBaseCommitSha(payload, chapterState = state.editorChapter) {
  return typeof payload?.chapterBaseCommitSha === "string" && payload.chapterBaseCommitSha.trim()
    ? payload.chapterBaseCommitSha.trim()
    : chapterState?.chapterBaseCommitSha ?? null;
}

function activeEditorMutationInput(rowId) {
  const team = selectedProjectsTeam();
  const context = findChapterContextById(state.editorChapter?.chapterId);
  if (!rowId || !Number.isFinite(team?.installationId) || !context?.project?.name || !context?.chapter?.id) {
    return null;
  }

  return {
    installationId: team.installationId,
    projectId: context.project.id,
    repoName: context.project.name,
    chapterId: context.chapter.id,
    rowId,
  };
}

export function openEditorConflictResolutionModal(render, rowId, languageCode, operations = {}) {
  if (!rowId || !languageCode || !state.editorChapter?.chapterId) {
    return;
  }

  const row = findEditorRowById(rowId, state.editorChapter);
  const conflictLanguageCodes = conflictedLanguageCodesForRow(row, state.editorChapter.languages);
  if (!row?.conflictState?.remoteRow || !conflictLanguageCodes.has(languageCode)) {
    return;
  }

  const previous = state.editorChapter.conflictResolutionModal;
  if (previous?.status === "loading") return;
  const drafts = { ...state.editorChapter.conflictResolutionDrafts };
  if (previous?.isOpen) drafts[`${previous.rowId}:${previous.languageCode}`] = previous;
  const draft = drafts[`${rowId}:${languageCode}`];
  const fresh = buildEditorConflictResolutionModalState(row, languageCode);
  // Only restore a draft against exactly the same inputs. A new remote edit
  // requires a fresh comparison rather than silently reusing old decisions.
  const sameInputs = draft && draft.hasSharedBase === fresh.hasSharedBase
    && draft.remoteRevision === fresh.remoteRevision && draft.localRevision === fresh.localRevision
    && ["Text", "Footnote", "ImageCaption", "Attribution", "ImageUrl", "Timing", "TextStyle", "Lifecycle"]
    .every((suffix) => draft[`local${suffix}`] === fresh[`local${suffix}`]
      && draft[`remote${suffix}`] === fresh[`remote${suffix}`]
      && draft[`base${suffix}`] === fresh[`base${suffix}`]);
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: rowId,
    activeLanguageCode: languageCode,
    conflictResolutionDrafts: drafts,
    conflictResolutionModal: sameInputs ? draft : fresh,
  };
  render?.();
  if (typeof operations.loadActiveEditorFieldHistory === "function") {
    operations.loadActiveEditorFieldHistory(render);
  }
}

export function chooseEditorConflictPassage(render, id, choice) {
  const modal = state.editorChapter?.conflictResolutionModal;
  if (!modal?.isOpen || modal.status === "loading") return;
  state.editorChapter = { ...state.editorChapter, conflictResolutionModal: chooseConflictPassage(modal, id, choice) };
  render?.();
}

export function updateEditorConflictPassage(id, value) {
  const modal = state.editorChapter?.conflictResolutionModal;
  if (!modal?.isOpen || modal.status === "loading") return;
  state.editorChapter = { ...state.editorChapter, conflictResolutionModal: chooseConflictPassage(modal, id, "manual", value) };
}

export function toggleEditorConflictMarkup(render) {
  const modal = state.editorChapter?.conflictResolutionModal;
  if (!modal?.isOpen || modal.status === "loading") return;
  state.editorChapter = { ...state.editorChapter, conflictResolutionModal: { ...modal, showMarkup: !modal.showMarkup } };
  render?.();
}

export function editEditorConflictPassage(render, id) {
  const modal = state.editorChapter?.conflictResolutionModal;
  if (!modal?.isOpen || modal.status === "loading" || !modal.review?.some((p) => p.id === id)) return;
  const editingPassageId = modal.editingPassageId === id ? null : id;
  state.editorChapter = { ...state.editorChapter, conflictResolutionModal: { ...modal, editingPassageId } };
  render?.();
  if (editingPassageId && typeof document !== "undefined") {
    document.querySelector(`[data-editor-conflict-passage-input="${editingPassageId}"]`)?.focus({ preventScroll: true });
  }
}

export function cancelEditorConflictResolutionModal(render) {
  if (!state.editorChapter?.conflictResolutionModal?.isOpen) {
    return;
  }

  closeConflictResolutionModalState();
  render?.();
}

export function updateEditorConflictResolutionFinalText(nextValue) {
  updateEditorConflictResolutionModalValue("finalText", nextValue);
}

export function updateEditorConflictResolutionFinalFootnote(nextValue) {
  updateEditorConflictResolutionModalValue("finalFootnote", nextValue);
}

export function updateEditorConflictResolutionFinalImageCaption(nextValue) {
  updateEditorConflictResolutionModalValue("finalImageCaption", nextValue);
}

export function updateEditorConflictResolutionFinalAttribution(nextValue) {
  updateEditorConflictResolutionModalValue("finalAttribution", nextValue);
}

export function updateEditorConflictResolutionFinalImageUrl(nextValue) {
  updateEditorConflictResolutionModalValue("finalImageUrl", nextValue);
}

function updateEditorConflictResolutionModalValue(fieldName, nextValue) {
  if (!state.editorChapter?.conflictResolutionModal?.isOpen) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    conflictResolutionModal: {
      ...state.editorChapter.conflictResolutionModal,
      [fieldName]: normalizeEditorConflictResolutionValue(nextValue),
    },
  };
}

export function copyEditorConflictResolutionVersion(render, side) {
  const modal = state.editorChapter?.conflictResolutionModal;
  if (!modal?.isOpen || modal.status === "loading") {
    return;
  }

  const { finalText, finalFootnote, finalImageCaption, finalAttribution, finalImageUrl } =
    buildEditorConflictResolutionVersionSelection(modal, side);

  state.editorChapter = {
    ...state.editorChapter,
    conflictResolutionModal: {
      ...chooseConflictPassage(modal, "all", side),
      finalText,
      finalFootnote,
      finalImageCaption,
      finalAttribution,
      finalImageUrl,
    },
  };
  render?.();
}

export async function saveEditorConflictResolution(render, operations = {}) {
  const modal = state.editorChapter?.conflictResolutionModal;
  if (!modal?.isOpen || modal.status === "loading") {
    return;
  }
  if (modal.review && conflictReviewPendingCount(modal) > 0) return;

  const rowId = modal.rowId ?? "";
  const languageCode = modal.languageCode ?? "";
  const input = activeEditorMutationInput(rowId);
  const row = findEditorRowById(rowId, state.editorChapter);
  const conflictLanguageCodes = conflictedLanguageCodesForRow(row, state.editorChapter.languages);
  if (!input || !row?.conflictState?.remoteRow || !conflictLanguageCodes.has(languageCode)) {
    return;
  }

  const {
    remoteFields,
    remoteFootnotes,
    remoteImageCaptions,
    remoteAttributions,
    nextLocalFields,
    nextLocalFootnotes,
    nextLocalImageCaptions,
    nextLocalAttributions,
    fieldsToPersist,
    footnotesToPersist,
    imageCaptionsToPersist,
    attributionsToPersist,
    imagesToPersist,
    baseImages,
    resolution,
    timingsToPersist,
    baseTimings,
  } = buildEditorConflictResolutionSaveState(row, languageCode, modal);

  state.editorChapter = {
    ...state.editorChapter,
    conflictResolutionModal: {
      ...modal,
      status: "loading",
      error: "",
    },
  };
  render?.();

  let payload = null;
  try {
    payload = await invokeEditorWriteCommand("update_gtms_editor_row_fields", {
      input: {
        ...input,
        resolution,
        timings: timingsToPersist,
        baseTimings,
        fields: fieldsToPersist,
        footnotes: footnotesToPersist,
        imageCaptions: imageCaptionsToPersist,
        attributions: attributionsToPersist,
        baseFields: remoteFields,
        baseFootnotes: remoteFootnotes,
        baseImageCaptions: remoteImageCaptions,
        baseAttributions: remoteAttributions,
        ...(imagesToPersist ? { images: imagesToPersist, baseImages } : {}),
      },
    }, { render, actionKind: "sharedWrite", rowId });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (state.editorChapter?.chapterId === input.chapterId) {
      state.editorChapter = {
        ...state.editorChapter,
        conflictResolutionModal: {
          ...state.editorChapter.conflictResolutionModal,
          status: "idle",
          error: message || "The conflict could not be saved.",
        },
      };
      render?.();
    }
    return;
  }

  if (state.editorChapter?.chapterId !== input.chapterId) return;
  if (payload?.status === "conflict") {
    const updatedRow =
      typeof operations.updateEditorChapterRow === "function"
        ? operations.updateEditorChapterRow(
          rowId,
          (currentRow) => applyEditorRowConflictDetected(currentRow, payload, {
            localFields: nextLocalFields,
            localFootnotes: nextLocalFootnotes,
            localImageCaptions: nextLocalImageCaptions,
            localAttributions: nextLocalAttributions,
          }),
        )
        : null;
    lockConflictFilter();
    state.editorChapter = {
      ...state.editorChapter,
      conflictResolutionModal: buildEditorConflictResolutionModalState(
        updatedRow ?? findEditorRowById(rowId, state.editorChapter),
        languageCode,
      ),
    };
    render?.();
    showNoticeBadge("Translation text changed on GitHub again. Review the latest version.", render, 2400);
    return;
  } else if (payload?.status === "deleted" || !payload?.row) {
    state.editorChapter = {
      ...state.editorChapter,
      conflictResolutionModal: {
        ...state.editorChapter.conflictResolutionModal,
        status: "idle",
        error: "This row was deleted on GitHub.",
      },
    };
    render?.();
    return;
  }

  operations.updateEditorChapterRow?.(rowId,
    (currentRow) => applyEditorConflictResolutionSavedLocally(currentRow, payload.row));
  state.editorChapter = {
    ...state.editorChapter,
    wordCounts:
      payload?.wordCounts && typeof payload.wordCounts === "object"
        ? payload.wordCounts
        : state.editorChapter.wordCounts,
    chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
  };
  if (typeof operations.applyEditorSelectionsToProjectState === "function") {
    operations.applyEditorSelectionsToProjectState(state.editorChapter);
  }
  if (typeof operations.reconcileDirtyTrackedEditorRows === "function") {
    operations.reconcileDirtyTrackedEditorRows([rowId]);
  }
  // The local commit and journal are authoritative even when offline.
  // Background sync handles subsequent remote edits through its normal reload.
  const pending = editorChapterHasUnresolvedConflicts(state.editorChapter);
  if (pending) lockConflictFilter();
  else resetConflictFilterIfClear();
  closeConflictResolutionModalState();
  render?.();
  if (state.editorChapter?.activeRowId === rowId) operations.loadActiveEditorFieldHistory?.(render);
  if (!pending) {
    await operations.syncEditorBackgroundNow?.(render, { skipDirtyFlush: true, afterLocalCommit: true });
  }
}
