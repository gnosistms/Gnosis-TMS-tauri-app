import {
  applyActiveEditorFieldHistoryLoaded,
  applyActiveEditorFieldHistoryLoadFailed,
  applyActiveEditorFieldHistoryLoading,
  applyEditorHistoryGroupExpandedToggle,
  applyEditorHistoryRestoreFailed,
  applyEditorHistoryRestoreRequested,
  applyEditorHistoryRestoreSucceeded,
  applyEditorReplaceUndoModalError,
  applyEditorReplaceUndoModalLoading,
  applyEditorRowHistoryRestored,
  buildEditorHistoryRequestKey,
  cancelEditorReplaceUndoModalState,
  currentActiveEditorHistoryEntryByCommitSha,
  currentEditorHistoryRequestMatches,
  historyEntryCanOpenReplaceUndo,
  openEditorReplaceUndoModalState,
  removeOptimisticEditorHistoryEntry,
  settleEditorRowHistoryRestore,
} from "./editor-history-state.js";
import { buildEditorReplaceUndoNotice, normalizeEditorReplaceUndoModalState } from "./editor-replace.js";
import { findChapterContextById, selectedProjectsTeam } from "./project-context.js";
import { invoke } from "./runtime.js";
import { state } from "./state.js";
import { showNoticeBadge } from "./status-feedback.js";
import {
  findEditorRowById,
  hasActiveEditorField,
  hasEditorLanguage,
  hasEditorRow,
} from "./editor-utils.js";
import { ensureEditorRowReadyForWrite } from "./editor-row-sync-flow.js";
import { renderEditorRowScoped } from "./editor-row-scoped-render.js";
import { requestEditorOperation } from "./editor-operation-queue.js";
import {
  assertQueuedEditorRowsReady,
  createQueuedEditorWritePermissionContext,
  editorChapterInvalidationKey,
  invokeQueuedEditorWriteCommand,
} from "./editor-queued-write.js";
import { projectRepoScope } from "./repo-write-queue.js";
import { srtGroupingEnabled, srtGroupForRow } from "./editor-srt-grouping.js";

const optimisticHistoryRestoreBaselines = new Map();
let historyRequestSequence = 0;

function historyMemberRowIds(chapter) {
  if (!srtGroupingEnabled(chapter)) return [chapter.activeRowId];
  const members = srtGroupForRow(chapter, chapter.activeRowId).map((row) => row.rowId);
  return members.length ? members : [chapter.activeRowId];
}

function sameHistoryMembers(left, right) {
  return left?.length === right.length && left.every((id, index) => id === right[index]);
}

function nextChapterBaseCommitSha(payload, chapterState = state.editorChapter) {
  return typeof payload?.chapterBaseCommitSha === "string" && payload.chapterBaseCommitSha.trim()
    ? payload.chapterBaseCommitSha.trim()
    : chapterState?.chapterBaseCommitSha ?? null;
}

function cloneHistoryRestoreRow(row) {
  if (!row) {
    return null;
  }

  return typeof structuredClone === "function"
    ? structuredClone(row)
    : JSON.parse(JSON.stringify(row));
}

function historyRestoreBaselineKey(value) {
  if (!value?.chapterId || !value?.rowId || !value?.languageCode) {
    return "";
  }

  return `${value.chapterId}:${value.rowId}:${value.languageCode}`;
}

function captureHistoryRestoreBaseline(value) {
  const key = historyRestoreBaselineKey(value);
  if (!key || optimisticHistoryRestoreBaselines.has(key)) {
    return;
  }

  const row = findEditorRowById(value.rowId, state.editorChapter);
  if (row) {
    optimisticHistoryRestoreBaselines.set(key, cloneHistoryRestoreRow(row));
  }
}

function consumeHistoryRestoreBaseline(value) {
  const key = historyRestoreBaselineKey(value);
  if (!key) {
    return null;
  }

  const baseline = optimisticHistoryRestoreBaselines.get(key) ?? null;
  optimisticHistoryRestoreBaselines.delete(key);
  return baseline;
}

function applyOptimisticHistoryRestore(value, operations) {
  const {
    updateEditorChapterRow,
    reconcileDirtyTrackedEditorRows,
    applyEditorSelectionsToProjectState,
    render,
  } = operations;
  captureHistoryRestoreBaseline(value);
  if (!value?.restoreEntry || typeof updateEditorChapterRow !== "function") {
    return;
  }

  updateEditorChapterRow(value.rowId, (currentRow) => ({
    ...applyEditorRowHistoryRestored(currentRow, value.languageCode, value.restoreEntry),
    saveStatus: "saving",
    saveError: "",
  }));
  reconcileDirtyTrackedEditorRows?.([value.rowId]);
  applyEditorSelectionsToProjectState?.(state.editorChapter);
  render?.();
}

function rollbackOptimisticHistoryRestore(value, operations) {
  const {
    updateEditorChapterRow,
    reconcileDirtyTrackedEditorRows,
    applyEditorSelectionsToProjectState,
  } = operations;
  const baseline = consumeHistoryRestoreBaseline(value);
  if (!baseline || !value.restoreEntry || state.editorChapter?.chapterId !== value.chapterId) {
    return;
  }

  updateEditorChapterRow(value.rowId, (row) =>
    settleEditorRowHistoryRestore(row, value.languageCode, value.restoreEntry, baseline, null));
  reconcileDirtyTrackedEditorRows?.([value.rowId]);
  applyEditorSelectionsToProjectState?.(state.editorChapter);
}

async function fetchEditorFieldHistory(render, requestKey, options = {}) {
  const editorChapter = state.editorChapter;
  if (!editorChapter?.chapterId || !editorChapter.activeRowId || !editorChapter.activeLanguageCode) {
    return;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  if (!Number.isFinite(team?.installationId) || !context?.project?.name) {
    return;
  }

  const rowId = editorChapter.activeRowId;
  const languageCode = editorChapter.activeLanguageCode;
  const memberRowIds = historyMemberRowIds(editorChapter);
  const requestStillCurrent = () => currentEditorHistoryRequestMatches(
    state.editorChapter, editorChapter.chapterId, rowId, languageCode, requestKey,
  ) && srtGroupingEnabled(state.editorChapter) === srtGroupingEnabled(editorChapter)
    && sameHistoryMembers(historyMemberRowIds(state.editorChapter), memberRowIds);

  try {
    // Each field history is owned by the Rust command. Bound parallel git reads
    // for long groups, while allowing selection changes during the load.
    const load = (memberId) => invoke("load_gtms_editor_field_history", { input: {
      installationId: team.installationId, projectId: context.project.id,
      repoName: context.project.name, chapterId: editorChapter.chapterId,
      rowId: memberId, languageCode,
    } });
    const results = [];
    if (memberRowIds.length === 1) {
      results.push({ status: "fulfilled", value: await load(rowId) });
    } else for (let offset = 0; offset < memberRowIds.length; offset += 4) {
      if (!requestStillCurrent()) return;
      results.push(...await Promise.allSettled(memberRowIds.slice(offset, offset + 4).map(load)));
    }
    if (!requestStillCurrent()) return;
    const activeResult = results[memberRowIds.indexOf(rowId)];
    if (activeResult.status === "rejected") throw activeResult.reason;
    const payload = activeResult.value;

    state.editorChapter = applyActiveEditorFieldHistoryLoaded(
      state.editorChapter,
      rowId,
      languageCode,
      requestKey,
      payload?.entries,
    );
    if (memberRowIds.length > 1) {
      const failure = results.find((result) => result.status === "rejected");
      const group = { memberRowIds, languageCode,
        status: failure ? "error" : "ready",
        error: failure ? String(failure.reason?.message ?? failure.reason) : "",
        entriesByRowId: Object.fromEntries(results.map((result, index) => [memberRowIds[index],
          result.status === "fulfilled" ? result.value?.entries ?? [] : undefined])),
      };
      state.editorChapter = { ...state.editorChapter, history: { ...state.editorChapter.history, group } };
    }
    if (options?.clearOptimisticOperationId) {
      state.editorChapter = removeOptimisticEditorHistoryEntry(
        state.editorChapter,
        options.clearOptimisticOperationId,
      );
    }
    render?.({ scope: "translate-history" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!requestStillCurrent()) return;

    state.editorChapter = applyActiveEditorFieldHistoryLoadFailed(
      state.editorChapter,
      rowId,
      languageCode,
      requestKey,
      message,
    );
    if (memberRowIds.length > 1) state.editorChapter = { ...state.editorChapter,
      history: { ...state.editorChapter.history, group: {
        ...state.editorChapter.history.group, status: "error", error: message,
      } },
    };
    render?.({ scope: "translate-history" });
  }
}

export function loadActiveEditorFieldHistory(render, options = {}) {
  const editorChapter = state.editorChapter;
  if (!editorChapter?.chapterId || !hasActiveEditorField(editorChapter)) {
    return;
  }

  const requestKey = `${buildEditorHistoryRequestKey(
    editorChapter.chapterId, editorChapter.activeRowId, editorChapter.activeLanguageCode,
  )}:${++historyRequestSequence}`;
  const memberRowIds = historyMemberRowIds(editorChapter);
  const previousGroup = editorChapter.history?.group;
  const retainGroup = previousGroup?.languageCode === editorChapter.activeLanguageCode
    && sameHistoryMembers(previousGroup.memberRowIds, memberRowIds);
  const next = applyActiveEditorFieldHistoryLoading(editorChapter);
  state.editorChapter = { ...next, history: { ...next.history, requestKey,
    group: memberRowIds.length > 1 ? { memberRowIds, languageCode: editorChapter.activeLanguageCode,
      status: "loading", error: "", entriesByRowId: retainGroup ? previousGroup.entriesByRowId : {} } : null,
  } };
  if (options?.clearOptimisticOperationId) {
    state.editorChapter = removeOptimisticEditorHistoryEntry(
      state.editorChapter,
      options.clearOptimisticOperationId,
    );
  }
  // Selection changes need the whole sidebar. A save of the displayed
  // translation only changes its history unless the server merged new text.
  render?.({ scope: options.historyOnly ? "translate-history" : "translate-sidebar" });
  void fetchEditorFieldHistory(render, requestKey, options);
}

export function toggleEditorHistoryGroupExpanded(groupKey) {
  if (!groupKey || !state.editorChapter?.chapterId) {
    return;
  }

  state.editorChapter = applyEditorHistoryGroupExpandedToggle(state.editorChapter, groupKey);
}

export function openEditorReplaceUndoModal(commitSha) {
  if (!state.editorChapter?.chapterId || !historyEntryCanOpenReplaceUndo(state.editorChapter, commitSha)) {
    return;
  }

  state.editorChapter = openEditorReplaceUndoModalState(state.editorChapter, commitSha);
}

export function cancelEditorReplaceUndoModal() {
  if (!state.editorChapter?.chapterId) {
    return;
  }

  state.editorChapter = cancelEditorReplaceUndoModalState(state.editorChapter);
}

export async function restoreEditorFieldHistory(render, commitSha, operations = {}) {
  const {
    updateEditorChapterRow,
    reconcileDirtyTrackedEditorRows,
    applyEditorSelectionsToProjectState,
  } = operations;
  if (
    typeof updateEditorChapterRow !== "function"
    || typeof reconcileDirtyTrackedEditorRows !== "function"
    || typeof applyEditorSelectionsToProjectState !== "function"
  ) {
    return;
  }

  const editorChapter = state.editorChapter;
  if (!commitSha || !editorChapter?.chapterId || !hasActiveEditorField(editorChapter)) {
    return;
  }

  const row = await ensureEditorRowReadyForWrite(render, editorChapter.activeRowId);
  if (state.editorChapter?.chapterId !== editorChapter.chapterId
    || state.editorChapter.activeRowId !== editorChapter.activeRowId
    || state.editorChapter.activeLanguageCode !== editorChapter.activeLanguageCode) return;
  if (!row || (row.saveStatus !== "idle" && row.saveStatus !== "saving")) {
    showNoticeBadge("Save the current row before restoring history.", render);
    return;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return;
  }

  state.editorChapter = applyEditorHistoryRestoreRequested(state.editorChapter, commitSha);
  render?.();

  const operationValue = {
    input: {
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
      rowId: editorChapter.activeRowId,
      languageCode: editorChapter.activeLanguageCode,
      commitSha,
    },
    chapterId: editorChapter.chapterId,
    rowId: editorChapter.activeRowId,
    languageCode: editorChapter.activeLanguageCode,
    commitSha,
    restoreEntry: currentActiveEditorHistoryEntryByCommitSha(editorChapter, commitSha),
    permissionContext: createQueuedEditorWritePermissionContext({
      team,
      project: context.project,
      chapter: context.chapter,
      row,
      actionKind: "sharedWrite",
    }),
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    rowScope: `${repoScope}:${editorChapter.chapterId}:${editorChapter.activeRowId}`,
    coalesceKey: `restoreHistory:${editorChapter.chapterId}:${editorChapter.activeRowId}:${editorChapter.activeLanguageCode}`,
    kind: "restoreHistory",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      rowId: editorChapter.activeRowId,
      languageCode: editorChapter.activeLanguageCode,
      commitSha,
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    applyOptimistic: (operation) => {
      applyOptimisticHistoryRestore(operation.value, {
        updateEditorChapterRow,
        reconcileDirtyTrackedEditorRows,
        applyEditorSelectionsToProjectState,
        render,
      });
    },
    run: async (operation) => {
      assertQueuedEditorRowsReady({
        chapterId: operation.value.chapterId,
        rowIds: [operation.value.rowId],
        forbidPendingText: true,
        message: "Save, refresh, or resolve the row before restoring history.",
      });
      return invokeQueuedEditorWriteCommand("restore_gtms_editor_field_from_history", {
        input: {
          ...operation.value.input,
        },
      }, operation.value.permissionContext, render);
    },
    onSuccess: (payload, operation) => {
      const value = operation?.value ?? operationValue;
      const baseline = consumeHistoryRestoreBaseline(value);
      if (!baseline || state.editorChapter?.chapterId !== value.chapterId) return;

      updateEditorChapterRow(value.rowId, (row) =>
        settleEditorRowHistoryRestore(row, value.languageCode, value.restoreEntry, baseline, payload));
      state.editorChapter = {
        ...state.editorChapter,
        wordCounts:
          payload?.wordCounts && typeof payload.wordCounts === "object"
            ? payload.wordCounts
            : state.editorChapter.wordCounts,
        chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
      };
      const stillSelected = state.editorChapter.activeRowId === value.rowId
        && state.editorChapter.activeLanguageCode === value.languageCode;
      if (stillSelected) {
        state.editorChapter = applyEditorHistoryRestoreSucceeded(state.editorChapter);
      }
      reconcileDirtyTrackedEditorRows([value.rowId]);
      applyEditorSelectionsToProjectState(state.editorChapter);
      if (stillSelected) {
        render?.();
        loadActiveEditorFieldHistory(render);
      } else {
        renderEditorRowScoped(render, value.rowId, "history-restored");
      }
    },
    onError: (error, operation) => {
      const value = operation?.value ?? operationValue;
      const message = error instanceof Error ? error.message : String(error);
      rollbackOptimisticHistoryRestore(value, {
        updateEditorChapterRow,
        reconcileDirtyTrackedEditorRows,
        applyEditorSelectionsToProjectState,
      });
      if (
        state.editorChapter?.chapterId === value.chapterId
        && state.editorChapter.activeRowId === value.rowId
        && state.editorChapter.activeLanguageCode === value.languageCode
        && state.editorChapter.history?.restoringCommitSha === value.commitSha
      ) {
        state.editorChapter = applyEditorHistoryRestoreFailed(state.editorChapter);
        render?.();
      } else if (state.editorChapter?.chapterId === value.chapterId) {
        renderEditorRowScoped(render, value.rowId, "history-rollback");
      }
      showNoticeBadge(message || "The selected history entry could not be restored.", render);
    },
  });
  requested.promise.catch(() => {});
}

export async function confirmEditorReplaceUndo(render, operations = {}) {
  const { markEditorRowsPersisted } = operations;
  if (typeof markEditorRowsPersisted !== "function") {
    return;
  }

  const editorChapter = state.editorChapter;
  const modal = normalizeEditorReplaceUndoModalState(editorChapter?.replaceUndoModal);
  if (!editorChapter?.chapterId || !modal.isOpen || !modal.commitSha || modal.status === "loading") {
    return;
  }

  if (!historyEntryCanOpenReplaceUndo(editorChapter, modal.commitSha)) {
    state.editorChapter = applyEditorReplaceUndoModalError(
      editorChapter,
      "The selected batch replace history entry is no longer available.",
    );
    render?.();
    return;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContextById(editorChapter.chapterId);
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!Number.isFinite(team?.installationId) || !context?.project?.name || !repoScope) {
    return;
  }

  state.editorChapter = applyEditorReplaceUndoModalLoading(editorChapter);
  render?.();

  const operationValue = {
    input: {
      installationId: team.installationId,
      projectId: context.project.id,
      repoName: context.project.name,
      chapterId: editorChapter.chapterId,
      commitSha: modal.commitSha,
    },
    chapterId: editorChapter.chapterId,
    commitSha: modal.commitSha,
    permissionContext: createQueuedEditorWritePermissionContext({
      team,
      project: context.project,
      chapter: context.chapter,
      actionKind: "sharedWrite",
    }),
  };

  const requested = requestEditorOperation({
    repoScope,
    chapterScope: `${repoScope}:${editorChapter.chapterId}`,
    kind: "replaceUndo",
    value: operationValue,
    metadata: {
      projectId: context.project.id,
      chapterId: editorChapter.chapterId,
      commitSha: modal.commitSha,
    },
    invalidationKeys: [editorChapterInvalidationKey(repoScope, editorChapter.chapterId)],
  }, {
    run: async (operation) => {
      assertQueuedEditorRowsReady({
        chapterId: operation.value.chapterId,
        includeAllRows: true,
        forbidPendingText: true,
        message: "Save, refresh, or resolve this file before undoing batch replace.",
      });
      if (
        state.editorChapter?.chapterId === operation.value.chapterId
        && !historyEntryCanOpenReplaceUndo(state.editorChapter, operation.value.commitSha)
      ) {
        throw new Error("The selected batch replace history entry is no longer available.");
      }
      return invokeQueuedEditorWriteCommand("reverse_gtms_editor_batch_replace_commit", {
        input: {
          ...operation.value.input,
        },
      }, operation.value.permissionContext, render);
    },
    onSuccess: (payload, operation) => {
      const value = operation?.value ?? operationValue;
      if (state.editorChapter?.chapterId === value.chapterId) {
        const updatedRows = Array.isArray(payload?.updatedRows) ? payload.updatedRows : [];
        const skippedRowCount = Array.isArray(payload?.skippedRowIds) ? payload.skippedRowIds.length : 0;
        if (updatedRows.length > 0) {
          markEditorRowsPersisted(
            updatedRows,
            payload?.wordCounts,
            nextChapterBaseCommitSha(payload, state.editorChapter),
          );
        } else {
          state.editorChapter = {
            ...state.editorChapter,
            chapterBaseCommitSha: nextChapterBaseCommitSha(payload, state.editorChapter),
          };
        }
        state.editorChapter = cancelEditorReplaceUndoModalState(state.editorChapter);
        render?.();
        if (updatedRows.some((row) => row?.rowId === state.editorChapter.activeRowId)) {
          loadActiveEditorFieldHistory(render);
        }
        showNoticeBadge(buildEditorReplaceUndoNotice(updatedRows.length, skippedRowCount), render);
      }
    },
    onError: (error, operation) => {
      const value = operation?.value ?? operationValue;
      const message = error instanceof Error ? error.message : String(error);
      if (state.editorChapter?.chapterId === value.chapterId) {
        state.editorChapter = applyEditorReplaceUndoModalError(state.editorChapter, message);
        render?.();
      }
    },
  });
  requested.promise.catch(() => {});
}
