import { historyEntryCanUndoReplace, reconcileExpandedEditorHistoryGroupKeys } from "./editor-history.js";
import { cloneRowFootnotes, serializeEditorFootnotesForLegacy } from "./editor-footnotes.js";
import { rowHasFieldChanges, rowHasPersistedChanges } from "./editor-row-persistence-model.js";
import {
  cloneRowFields,
  cloneRowFieldStates,
  cloneRowImages,
  normalizeFieldState,
  normalizeEditorFieldImage,
} from "./editor-utils.js";
import { normalizeEditorRowTextStyle } from "./editor-row-text-style.js";
import {
  createEditorHistoryState,
  createEditorReplaceUndoModalState,
} from "./state.js";

export function cloneExpandedHistoryGroupKeys(expandedGroupKeys) {
  return expandedGroupKeys instanceof Set
    ? new Set(expandedGroupKeys)
    : new Set();
}

export function normalizeEditorHistoryState(history) {
  return {
    ...createEditorHistoryState(),
    ...(history && typeof history === "object" ? history : {}),
    rowId: typeof history?.rowId === "string" ? history.rowId : null,
    languageCode: typeof history?.languageCode === "string" ? history.languageCode : null,
    requestKey: typeof history?.requestKey === "string" ? history.requestKey : null,
    restoringCommitSha:
      typeof history?.restoringCommitSha === "string" ? history.restoringCommitSha : null,
    expandedGroupKeys: cloneExpandedHistoryGroupKeys(history?.expandedGroupKeys),
    entries: Array.isArray(history?.entries) ? history.entries : [],
  };
}

export function currentEditorHistoryForSelection(chapterState, rowId, languageCode) {
  const history = normalizeEditorHistoryState(chapterState?.history);
  if (history.rowId === rowId && history.languageCode === languageCode) {
    return history;
  }

  return createEditorHistoryState();
}

export function buildEditorHistoryRequestKey(chapterId, rowId, languageCode) {
  if (!chapterId || !rowId || !languageCode) {
    return null;
  }

  return `${chapterId}:${rowId}:${languageCode}`;
}

export function currentEditorHistoryRequestMatches(
  chapterState,
  chapterId,
  rowId,
  languageCode,
  requestKey,
) {
  return (
    chapterState?.chapterId === chapterId
    && chapterState.activeRowId === rowId
    && chapterState.activeLanguageCode === languageCode
    && chapterState.history?.requestKey === requestKey
  );
}

export function applyActiveEditorFieldHistoryLoading(chapterState) {
  if (!chapterState?.chapterId || !chapterState.activeRowId || !chapterState.activeLanguageCode) {
    return chapterState;
  }

  const history = currentEditorHistoryForSelection(
    chapterState,
    chapterState.activeRowId,
    chapterState.activeLanguageCode,
  );

  return {
    ...chapterState,
    history: {
      ...normalizeEditorHistoryState(history),
      status: "loading",
      error: "",
      rowId: chapterState.activeRowId,
      languageCode: chapterState.activeLanguageCode,
      requestKey: buildEditorHistoryRequestKey(
        chapterState.chapterId,
        chapterState.activeRowId,
        chapterState.activeLanguageCode,
      ),
      restoringCommitSha: null,
      expandedGroupKeys: cloneExpandedHistoryGroupKeys(history.expandedGroupKeys),
    },
  };
}

export function applyActiveEditorFieldHistoryLoaded(
  chapterState,
  rowId,
  languageCode,
  requestKey,
  entries,
) {
  if (!chapterState?.chapterId || !rowId || !languageCode) {
    return chapterState;
  }

  const previousHistory = normalizeEditorHistoryState(chapterState.history);
  const nextEntries = Array.isArray(entries) ? entries : [];
  const optimisticEntries = previousHistory.entries.filter((entry) => entry?.optimistic === true);
  const mergedEntries = [
    ...optimisticEntries,
    ...nextEntries.filter((entry) =>
      !optimisticEntries.some((optimisticEntry) => optimisticEntry.commitSha === entry?.commitSha),
    ),
  ];

  return {
    ...chapterState,
    history: {
      status: "ready",
      error: "",
      rowId,
      languageCode,
      requestKey,
      restoringCommitSha: null,
      expandedGroupKeys: reconcileExpandedEditorHistoryGroupKeys(
        previousHistory.entries,
        mergedEntries,
        previousHistory.expandedGroupKeys,
      ),
      entries: mergedEntries,
    },
  };
}

export function createOptimisticEditorHistoryEntryFromRow(row, languageCode, options = {}) {
  if (!row || !languageCode || !options?.operationId) {
    return null;
  }

  const fieldStates = cloneRowFieldStates(row.fieldStates);
  const fieldState = normalizeFieldState(fieldStates[languageCode]);

  return {
    commitSha: `optimistic:${options.operationId}`,
    optimistic: true,
    operationId: options.operationId,
    coalesceKey: typeof options.coalesceKey === "string" ? options.coalesceKey : "",
    authorName: "Pending local save",
    authorEmail: "",
    authorLogin: "",
    committedAt: options.committedAt ?? new Date().toISOString(),
    message: options.message ?? "Pending local save",
    operationType: typeof options.operationType === "string" ? options.operationType : "editor-update",
    statusNote: typeof options.statusNote === "string" ? options.statusNote : null,
    aiModel: typeof options.aiModel === "string" ? options.aiModel : null,
    plainText: String(row.fields?.[languageCode] ?? ""),
    // Match the persisted labeled serialization so this pending entry compares
    // and diffs cleanly against the committed entry that lands for this save.
    footnote: serializeEditorFootnotesForLegacy(row.footnotes?.[languageCode]),
    imageCaption: String(row.imageCaptions?.[languageCode] ?? ""),
    attribution: String(row.attributions?.[languageCode] ?? ""),
    image: normalizeEditorFieldImage(row.images?.[languageCode]),
    textStyle: normalizeEditorRowTextStyle(row.textStyle),
    reviewed: fieldState.reviewed,
    pleaseCheck: fieldState.pleaseCheck,
  };
}

function historySelectionMatches(chapterState, rowId, languageCode) {
  return (
    chapterState?.chapterId
    && chapterState.activeRowId === rowId
    && chapterState.activeLanguageCode === languageCode
  );
}

export function applyOptimisticEditorHistoryEntry(chapterState, rowId, languageCode, entry) {
  if (!historySelectionMatches(chapterState, rowId, languageCode) || !entry?.commitSha) {
    return chapterState;
  }

  const history = currentEditorHistoryForSelection(chapterState, rowId, languageCode);
  const nextEntries = history.entries.filter((candidate) => {
    if (candidate?.optimistic !== true) {
      return true;
    }
    if (entry.coalesceKey && candidate.coalesceKey === entry.coalesceKey) {
      return false;
    }
    return candidate.operationId !== entry.operationId;
  });

  return {
    ...chapterState,
    history: {
      ...normalizeEditorHistoryState(history),
      status: history.status === "idle" ? "ready" : history.status,
      error: "",
      rowId,
      languageCode,
      requestKey: buildEditorHistoryRequestKey(chapterState.chapterId, rowId, languageCode),
      entries: [entry, ...nextEntries],
    },
  };
}

export function removeOptimisticEditorHistoryEntry(chapterState, operationId) {
  if (!chapterState?.chapterId || !operationId) {
    return chapterState;
  }

  const history = normalizeEditorHistoryState(chapterState.history);
  const nextEntries = history.entries.filter((entry) => entry?.operationId !== operationId);
  if (nextEntries.length === history.entries.length) {
    return chapterState;
  }

  return {
    ...chapterState,
    history: {
      ...history,
      entries: nextEntries,
    },
  };
}

export function applyActiveEditorFieldHistoryLoadFailed(
  chapterState,
  rowId,
  languageCode,
  requestKey,
  message = "",
) {
  if (!chapterState?.chapterId || !rowId || !languageCode) {
    return chapterState;
  }

  return {
    ...chapterState,
    history: {
      ...normalizeEditorHistoryState(chapterState.history),
      status: "error",
      error: message,
      rowId,
      languageCode,
      requestKey,
      restoringCommitSha: null,
      expandedGroupKeys: cloneExpandedHistoryGroupKeys(chapterState.history?.expandedGroupKeys),
    },
  };
}

export function applyEditorHistoryGroupExpandedToggle(chapterState, groupKey) {
  if (!groupKey || !chapterState?.chapterId) {
    return chapterState;
  }

  const history = normalizeEditorHistoryState(chapterState.history);
  const expandedGroupKeys = cloneExpandedHistoryGroupKeys(history.expandedGroupKeys);
  if (expandedGroupKeys.has(groupKey)) {
    expandedGroupKeys.delete(groupKey);
  } else {
    expandedGroupKeys.add(groupKey);
  }

  return {
    ...chapterState,
    history: {
      ...history,
      expandedGroupKeys,
    },
  };
}

export function currentActiveEditorHistoryEntryByCommitSha(chapterState, commitSha) {
  if (!commitSha || !chapterState?.activeRowId || !chapterState?.activeLanguageCode) {
    return null;
  }

  const history = currentEditorHistoryForSelection(
    chapterState,
    chapterState.activeRowId,
    chapterState.activeLanguageCode,
  );
  return history.entries.find((entry) => entry?.commitSha === commitSha) ?? null;
}

export function openEditorReplaceUndoModalState(chapterState, commitSha) {
  if (!chapterState?.chapterId || !commitSha) {
    return chapterState;
  }

  return {
    ...chapterState,
    replaceUndoModal: {
      ...createEditorReplaceUndoModalState(),
      isOpen: true,
      status: "idle",
      error: "",
      commitSha,
    },
  };
}

export function cancelEditorReplaceUndoModalState(chapterState) {
  if (!chapterState?.chapterId) {
    return chapterState;
  }

  return {
    ...chapterState,
    replaceUndoModal: createEditorReplaceUndoModalState(),
  };
}

export function applyEditorReplaceUndoModalLoading(chapterState) {
  if (!chapterState?.chapterId) {
    return chapterState;
  }

  return {
    ...chapterState,
    replaceUndoModal: {
      ...chapterState.replaceUndoModal,
      status: "loading",
      error: "",
    },
  };
}

export function applyEditorReplaceUndoModalError(chapterState, message = "") {
  if (!chapterState?.chapterId) {
    return chapterState;
  }

  return {
    ...chapterState,
    replaceUndoModal: {
      ...createEditorReplaceUndoModalState(),
      ...(chapterState.replaceUndoModal && typeof chapterState.replaceUndoModal === "object"
        ? chapterState.replaceUndoModal
        : {}),
      status: "idle",
      error: message,
    },
  };
}

export function applyEditorHistoryRestoreRequested(chapterState, commitSha) {
  if (!chapterState?.chapterId || !chapterState.activeRowId || !chapterState.activeLanguageCode) {
    return chapterState;
  }

  return {
    ...chapterState,
    history: {
      ...currentEditorHistoryForSelection(
        chapterState,
        chapterState.activeRowId,
        chapterState.activeLanguageCode,
      ),
      status: "restoring",
      error: "",
      rowId: chapterState.activeRowId,
      languageCode: chapterState.activeLanguageCode,
      requestKey: buildEditorHistoryRequestKey(
        chapterState.chapterId,
        chapterState.activeRowId,
        chapterState.activeLanguageCode,
      ),
      restoringCommitSha: commitSha,
    },
  };
}

export function applyEditorHistoryRestoreSucceeded(chapterState) {
  if (!chapterState?.chapterId) {
    return chapterState;
  }

  return {
    ...chapterState,
    history: {
      ...normalizeEditorHistoryState(chapterState.history),
      status: "idle",
      error: "",
      restoringCommitSha: null,
    },
  };
}

export function applyEditorHistoryRestoreFailed(chapterState) {
  if (!chapterState?.chapterId) {
    return chapterState;
  }

  return {
    ...chapterState,
    history: {
      ...normalizeEditorHistoryState(chapterState.history),
      status: "ready",
      error: "",
      restoringCommitSha: null,
    },
  };
}

export function applyEditorRowHistoryRestored(row, languageCode, payload) {
  if (!row || !languageCode) {
    return row;
  }

  const nextTextStyle =
    typeof payload?.textStyle === "string" && payload.textStyle.trim()
      ? payload.textStyle
      : row.textStyle;
  if (row.textStyle === "quote" && nextTextStyle !== "quote") {
    const fields = cloneRowFields(payload?.fields ?? row.fields);
    const attributions = cloneRowFields(payload?.attributions ?? row.attributions);
    if (!payload?.fields) {
      for (const [code, text] of Object.entries(attributions)) {
        if (text) fields[code] = fields[code] ? `${fields[code].trimEnd()}\n\n${text}` : text;
        attributions[code] = "";
      }
    }
    row = { ...row, fields, attributions, baseFields: cloneRowFields(fields), persistedFields: cloneRowFields(fields),
      baseAttributions: cloneRowFields(attributions), persistedAttributions: cloneRowFields(attributions) };
  }

  // Each snapshot needs its own copy. History carries labeled note text,
  // while the editor and background merges use marker/text entries.
  const restoreText = (values, text) => ({ ...cloneRowFields(values), [languageCode]: text ?? "" });
  const restoreNotes = (notes) => cloneRowFootnotes({ ...notes, [languageCode]: payload?.footnote ?? "" });
  const restoreImages = (images) => cloneRowImages({ ...images, [languageCode]: payload?.image });

  return {
    ...row,
    textStyle: nextTextStyle,
    persistedTextStyle: nextTextStyle,
    fields: restoreText(row.fields, payload?.plainText),
    footnotes: restoreNotes(row.footnotes),
    imageCaptions: restoreText(row.imageCaptions, payload?.imageCaption),
    attributions: restoreText(row.attributions, payload?.attribution),
    images: restoreImages(row.images),
    baseFields: restoreText(row.baseFields ?? row.persistedFields, payload?.plainText),
    baseFootnotes: restoreNotes(row.baseFootnotes ?? row.persistedFootnotes),
    baseImageCaptions: restoreText(row.baseImageCaptions ?? row.persistedImageCaptions, payload?.imageCaption),
    baseAttributions: restoreText(row.baseAttributions ?? row.persistedAttributions, payload?.attribution),
    baseImages: restoreImages(row.baseImages ?? row.persistedImages),
    persistedFields: restoreText(row.persistedFields, payload?.plainText),
    persistedFootnotes: restoreNotes(row.persistedFootnotes),
    persistedImageCaptions: restoreText(row.persistedImageCaptions, payload?.imageCaption),
    persistedAttributions: restoreText(row.persistedAttributions, payload?.attribution),
    persistedImages: restoreImages(row.persistedImages),
    saveStatus: "idle",
    saveError: "",
  };
}

// A restore owns one language. Its result can arrive after a new edit or a
// change of selection, so never replace the whole row with an old snapshot.
export function settleEditorRowHistoryRestore(row, languageCode, entry, baseline, payload) {
  const saved = payload ? applyEditorRowHistoryRestored(baseline, languageCode, payload) : baseline;
  // If the entry was absent from the sidebar, no preview was applied.
  const preview = entry ?? {
    plainText: baseline.fields[languageCode],
    footnote: baseline.footnotes[languageCode],
    imageCaption: baseline.imageCaptions[languageCode],
    attribution: baseline.attributions[languageCode],
    image: baseline.images[languageCode],
    textStyle: baseline.textStyle,
  };
  const next = { ...row };
  const copyColumn = (key, code) => {
    next[key] = { ...next[key] };
    if (Object.hasOwn(saved[key] ?? {}, code)) {
      next[key][code] = saved[key][code];
    } else {
      delete next[key][code];
    }
  };

  // Keep the draft's text and markers together. The next save must compare
  // them against the actual result, even when that result is a rollback.
  if (editorRowMatchesHistoryPayload(row, languageCode, preview)) {
    for (const key of ["fields", "footnotes", "imageCaptions", "attributions", "images"]) {
      copyColumn(key, languageCode);
    }
  }
  for (const key of [
    "baseFields", "baseFootnotes", "baseImageCaptions", "baseAttributions", "baseImages",
    "persistedFields", "persistedFootnotes", "persistedImageCaptions", "persistedAttributions", "persistedImages",
  ]) {
    copyColumn(key, languageCode);
  }
  const previewStyle = preview.textStyle || baseline.textStyle;
  if (row.textStyle === previewStyle) next.textStyle = saved.textStyle;
  next.persistedTextStyle = saved.persistedTextStyle;

  // Leaving quote style folds each language's attribution into its text.
  if (baseline.textStyle === "quote" && (previewStyle !== "quote" || saved.textStyle !== "quote")) {
    for (const code of Object.keys(baseline.fields)) {
      if (code === languageCode) continue;
      if (row.fields[code] === row.persistedFields[code] && row.attributions[code] === row.persistedAttributions[code]) {
        copyColumn("fields", code);
        copyColumn("attributions", code);
      }
      for (const key of ["baseFields", "persistedFields", "baseAttributions", "persistedAttributions"]) {
        copyColumn(key, code);
      }
    }
  }

  if (row.freshness === "conflict" || row.saveStatus === "conflict") return next;
  next.saveStatus = rowHasFieldChanges(next) ? "dirty" : "idle";
  next.saveError = "";
  const stale = row.freshness === "stale" || row.freshness === "staleDirty";
  next.freshness = rowHasPersistedChanges(next)
    ? (stale ? "staleDirty" : "dirty")
    : (stale ? "stale" : "fresh");
  return next;
}

function historyImageKey(image) {
  return JSON.stringify(normalizeEditorFieldImage(image) ?? null);
}

export function editorRowMatchesHistoryPayload(row, languageCode, payload) {
  if (!row || !languageCode) {
    return false;
  }

  const expectedTextStyle =
    typeof payload?.textStyle === "string" && payload.textStyle.trim()
      ? payload.textStyle
      : row.textStyle;

  return (
    String(row.fields?.[languageCode] ?? "") === String(payload?.plainText ?? "")
    && serializeEditorFootnotesForLegacy(row.footnotes?.[languageCode]) === serializeEditorFootnotesForLegacy(payload?.footnote)
    && String(row.imageCaptions?.[languageCode] ?? "") === String(payload?.imageCaption ?? "")
    && String(row.attributions?.[languageCode] ?? "") === String(payload?.attribution ?? "")
    && historyImageKey(row.images?.[languageCode]) === historyImageKey(payload?.image)
    && String(row.textStyle ?? "") === String(expectedTextStyle ?? "")
  );
}

export function historyEntryCanOpenReplaceUndo(chapterState, commitSha) {
  return historyEntryCanUndoReplace(currentActiveEditorHistoryEntryByCommitSha(chapterState, commitSha));
}
