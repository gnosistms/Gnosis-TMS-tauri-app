import test from "node:test";
import assert from "node:assert/strict";

import { buildEditorHistoryViewModel } from "./editor-history.js";
import {
  applyActiveEditorFieldHistoryLoaded,
  applyActiveEditorFieldHistoryLoadFailed,
  applyActiveEditorFieldHistoryLoading,
  applyEditorHistoryGroupExpandedToggle,
  applyOptimisticEditorHistoryEntry,
  applyEditorHistoryRestoreFailed,
  applyEditorHistoryRestoreRequested,
  applyEditorHistoryRestoreSucceeded,
  applyEditorReplaceUndoModalError,
  applyEditorReplaceUndoModalLoading,
  applyEditorRowHistoryRestored,
  buildEditorHistoryRequestKey,
  createOptimisticEditorHistoryEntryFromRow,
  cancelEditorReplaceUndoModalState,
  currentActiveEditorHistoryEntryByCommitSha,
  currentEditorHistoryRequestMatches,
  editorRowMatchesHistoryPayload,
  historyEntryCanOpenReplaceUndo,
  openEditorReplaceUndoModalState,
  removeOptimisticEditorHistoryEntry,
  settleEditorRowHistoryRestore,
} from "./editor-history-state.js";
import { normalizeEditorRow } from "./editor-state-flow.js";
import { createEditorChapterState, createEditorHistoryState } from "./state.js";

function historyEntry({
  commitSha,
  authorName = "gnosistms",
  operationType = "editor-update",
  plainText = "text",
  imageCaption = "",
  textStyle = "paragraph",
  reviewed = false,
  pleaseCheck = false,
} = {}) {
  return {
    commitSha,
    authorName,
    committedAt: "2026-04-09T00:00:00Z",
    message: "Update row",
    operationType,
    plainText,
    imageCaption,
    textStyle,
    reviewed,
    pleaseCheck,
  };
}

function chapter(overrides = {}) {
  return {
    ...createEditorChapterState(),
    chapterId: "chapter-1",
    activeRowId: "row-1",
    activeLanguageCode: "es",
    history: {
      ...createEditorHistoryState(),
      rowId: "row-1",
      languageCode: "es",
      entries: [],
      expandedGroupKeys: new Set(),
    },
    replaceUndoModal: {
      isOpen: false,
      status: "idle",
      error: "",
      commitSha: null,
    },
    ...overrides,
  };
}

function row(overrides = {}) {
  return {
    rowId: "row-1",
    textStyle: "paragraph",
    fields: { es: "nuevo" },
    footnotes: { es: "" },
    imageCaptions: { es: "" },
    images: {},
    persistedFields: { es: "viejo" },
    persistedFootnotes: { es: "" },
    persistedImageCaptions: { es: "" },
    fieldStates: { es: { reviewed: false, pleaseCheck: false } },
    persistedFieldStates: { es: { reviewed: false, pleaseCheck: false } },
    saveStatus: "dirty",
    saveError: "bad",
    ...overrides,
  };
}

test("buildEditorHistoryRequestKey returns a stable key only when all parts are present", () => {
  assert.equal(buildEditorHistoryRequestKey("chapter-1", "row-1", "es"), "chapter-1:row-1:es");
  assert.equal(buildEditorHistoryRequestKey("chapter-1", "", "es"), null);
});

test("applyActiveEditorFieldHistoryLoading scopes loading state to the active field", () => {
  const updatedChapter = applyActiveEditorFieldHistoryLoading(chapter({
    history: {
      ...createEditorHistoryState(),
      status: "ready",
      rowId: "row-1",
      languageCode: "es",
      requestKey: "old",
      expandedGroupKeys: new Set(["group-a"]),
      entries: [historyEntry({ commitSha: "c1" })],
    },
  }));

  assert.equal(updatedChapter.history.status, "loading");
  assert.equal(updatedChapter.history.requestKey, "chapter-1:row-1:es");
  assert.deepEqual([...updatedChapter.history.expandedGroupKeys], ["group-a"]);
});

test("applyActiveEditorFieldHistoryLoaded reconciles expanded unchanged-text groups across new entries", () => {
  const previousEntries = [
    historyEntry({ commitSha: "c2", plainText: "newer" }),
    historyEntry({ commitSha: "c1", authorName: "other-user", plainText: "baseline" }),
  ];
  const previousGroupKey = buildEditorHistoryViewModel(previousEntries, new Set()).groups[0].key;
  const updatedChapter = applyActiveEditorFieldHistoryLoaded(
    chapter({
      history: {
        ...createEditorHistoryState(),
        status: "loading",
        rowId: "row-1",
        languageCode: "es",
        requestKey: "chapter-1:row-1:es",
        entries: previousEntries,
        expandedGroupKeys: new Set([previousGroupKey]),
      },
    }),
    "row-1",
    "es",
    "chapter-1:row-1:es",
    [
      historyEntry({ commitSha: "c3", plainText: "newer", reviewed: true }),
      ...previousEntries,
    ],
  );

  const nextGroupKey = buildEditorHistoryViewModel(updatedChapter.history.entries, new Set()).groups[0].key;
  assert.equal(updatedChapter.history.status, "ready");
  assert.equal(updatedChapter.history.expandedGroupKeys.has(nextGroupKey), true);
});

test("optimistic editor history prepends current row state for the active field", () => {
  const entry = createOptimisticEditorHistoryEntryFromRow(
    row({
      fields: { es: "texto nuevo" },
      footnotes: { es: "nota" },
      imageCaptions: { es: "imagen" },
      fieldStates: { es: { reviewed: true, pleaseCheck: true } },
      textStyle: "heading1",
    }),
    "es",
    {
      operationId: "op-1",
      coalesceKey: "rowText:chapter-1:row-1",
      operationType: "editor-update",
    },
  );
  const updatedChapter = applyOptimisticEditorHistoryEntry(
    chapter({
      history: {
        ...createEditorHistoryState(),
        status: "ready",
        rowId: "row-1",
        languageCode: "es",
        entries: [historyEntry({ commitSha: "c1", plainText: "viejo" })],
      },
    }),
    "row-1",
    "es",
    entry,
  );

  assert.equal(updatedChapter.history.entries[0].commitSha, "optimistic:op-1");
  assert.equal(updatedChapter.history.entries[0].plainText, "texto nuevo");
  assert.equal(updatedChapter.history.entries[0].footnote, "nota");
  assert.equal(updatedChapter.history.entries[0].imageCaption, "imagen");
  assert.equal(updatedChapter.history.entries[0].textStyle, "heading1");
  assert.equal(updatedChapter.history.entries[0].reviewed, true);
  assert.equal(updatedChapter.history.entries[0].pleaseCheck, true);
  assert.equal(updatedChapter.history.entries[0].authorName, "Pending local save");
  assert.equal(updatedChapter.history.entries[1].commitSha, "c1");
});

test("optimistic editor history serializes multi-footnote rows with marker labels", () => {
  const entry = createOptimisticEditorHistoryEntryFromRow(
    row({
      fields: { es: "texto nuevo" },
      footnotes: {
        es: [
          { marker: 1, text: "primera nota" },
          { marker: 2, text: "segunda nota" },
        ],
      },
    }),
    "es",
    {
      operationId: "op-1",
      coalesceKey: "rowText:chapter-1:row-1",
      operationType: "editor-update",
    },
  );

  assert.equal(entry.footnote, "[1] primera nota\n\n[2] segunda nota");
});

test("loaded committed history preserves active optimistic entries until the queued write finishes", () => {
  const optimisticEntry = createOptimisticEditorHistoryEntryFromRow(row({ fields: { es: "pending" } }), "es", {
    operationId: "op-1",
    coalesceKey: "rowText:chapter-1:row-1",
  });
  const updatedChapter = applyActiveEditorFieldHistoryLoaded(
    chapter({
      history: {
        ...createEditorHistoryState(),
        status: "loading",
        rowId: "row-1",
        languageCode: "es",
        requestKey: "chapter-1:row-1:es",
        entries: [optimisticEntry, historyEntry({ commitSha: "c1", plainText: "old" })],
      },
    }),
    "row-1",
    "es",
    "chapter-1:row-1:es",
    [historyEntry({ commitSha: "c2", plainText: "committed" })],
  );

  assert.equal(updatedChapter.history.entries[0].commitSha, "optimistic:op-1");
  assert.equal(updatedChapter.history.entries[1].commitSha, "c2");
});

test("removeOptimisticEditorHistoryEntry clears failed queued history entries", () => {
  const optimisticEntry = createOptimisticEditorHistoryEntryFromRow(row({ fields: { es: "pending" } }), "es", {
    operationId: "op-1",
    coalesceKey: "rowText:chapter-1:row-1",
  });
  const updatedChapter = removeOptimisticEditorHistoryEntry(
    chapter({
      history: {
        ...createEditorHistoryState(),
        rowId: "row-1",
        languageCode: "es",
        entries: [optimisticEntry, historyEntry({ commitSha: "c1", plainText: "old" })],
      },
    }),
    "op-1",
  );

  assert.deepEqual(updatedChapter.history.entries.map((entry) => entry.commitSha), ["c1"]);
});

test("applyActiveEditorFieldHistoryLoadFailed preserves expansion state and stores the error", () => {
  const updatedChapter = applyActiveEditorFieldHistoryLoadFailed(
    chapter({
      history: {
        ...createEditorHistoryState(),
        expandedGroupKeys: new Set(["group-a"]),
      },
    }),
    "row-1",
    "es",
    "chapter-1:row-1:es",
    "load failed",
  );

  assert.equal(updatedChapter.history.status, "error");
  assert.equal(updatedChapter.history.error, "load failed");
  assert.deepEqual([...updatedChapter.history.expandedGroupKeys], ["group-a"]);
});

test("currentEditorHistoryRequestMatches checks chapter, selection, and request key together", () => {
  const chapterState = chapter({
    history: {
      ...createEditorHistoryState(),
      requestKey: "chapter-1:row-1:es",
    },
  });

  assert.equal(
    currentEditorHistoryRequestMatches(chapterState, "chapter-1", "row-1", "es", "chapter-1:row-1:es"),
    true,
  );
  assert.equal(
    currentEditorHistoryRequestMatches(chapterState, "chapter-1", "row-2", "es", "chapter-1:row-1:es"),
    false,
  );
});

test("applyEditorHistoryGroupExpandedToggle adds and removes expanded keys", () => {
  const expanded = applyEditorHistoryGroupExpandedToggle(chapter(), "group-a");
  const collapsed = applyEditorHistoryGroupExpandedToggle(expanded, "group-a");

  assert.equal(expanded.history.expandedGroupKeys.has("group-a"), true);
  assert.equal(collapsed.history.expandedGroupKeys.has("group-a"), false);
});

test("applyEditorHistoryRestoreRequested marks the active field as restoring", () => {
  const updatedChapter = applyEditorHistoryRestoreRequested(chapter(), "commit-1");

  assert.equal(updatedChapter.history.status, "restoring");
  assert.equal(updatedChapter.history.restoringCommitSha, "commit-1");
  assert.equal(updatedChapter.history.requestKey, "chapter-1:row-1:es");
});

test("applyEditorHistoryRestoreSucceeded clears the restoring state", () => {
  const updatedChapter = applyEditorHistoryRestoreSucceeded(chapter({
    history: {
      ...createEditorHistoryState(),
      status: "restoring",
      restoringCommitSha: "commit-1",
    },
  }));

  assert.equal(updatedChapter.history.status, "idle");
  assert.equal(updatedChapter.history.restoringCommitSha, null);
});

test("applyEditorHistoryRestoreFailed returns the history panel to ready state", () => {
  const updatedChapter = applyEditorHistoryRestoreFailed(chapter({
    history: {
      ...createEditorHistoryState(),
      status: "restoring",
      restoringCommitSha: "commit-1",
    },
  }));

  assert.equal(updatedChapter.history.status, "ready");
  assert.equal(updatedChapter.history.restoringCommitSha, null);
});

test("applyEditorRowHistoryRestored updates content while preserving current review flags", () => {
  const updatedRow = applyEditorRowHistoryRestored(row({
    fieldStates: { es: { reviewed: false, pleaseCheck: true } },
    persistedFieldStates: { es: { reviewed: false, pleaseCheck: true } },
    commentCount: 2,
    commentsRevision: 7,
  }), "es", {
    plainText: "restored text",
    imageCaption: "Restored caption",
    textStyle: "heading1",
    reviewed: true,
    pleaseCheck: false,
  });

  assert.equal(updatedRow.textStyle, "heading1");
  assert.equal(updatedRow.fields.es, "restored text");
  assert.equal(updatedRow.persistedFields.es, "restored text");
  assert.equal(updatedRow.imageCaptions.es, "Restored caption");
  assert.equal(updatedRow.persistedImageCaptions.es, "Restored caption");
  assert.deepEqual(updatedRow.fieldStates.es, { reviewed: false, pleaseCheck: true });
  assert.deepEqual(updatedRow.persistedFieldStates.es, { reviewed: false, pleaseCheck: true });
  assert.equal(updatedRow.commentCount, 2);
  assert.equal(updatedRow.commentsRevision, 7);
  assert.equal(updatedRow.saveStatus, "idle");
  assert.equal(updatedRow.saveError, "");
});

test("restored footnotes preserve separate drafts and match the original history format for rollback", () => {
  const draft = [{ marker: 3, text: "Borrador" }];
  const saved = [{ marker: 3, text: "Guardada" }];
  const original = row({
    footnotes: { es: draft, vi: [] },
    persistedFootnotes: { es: saved, vi: [] },
    baseFootnotes: { es: saved, vi: [] },
  });
  const payload = { plainText: "Texto[1]", footnote: "[1] Una nota" };
  const restored = applyEditorRowHistoryRestored(original, "vi", payload);
  assert.deepEqual(restored.footnotes.es, draft);
  assert.deepEqual(restored.persistedFootnotes.es, saved);
  assert.deepEqual(restored.baseFootnotes.es, saved);
  assert.deepEqual(restored.baseFootnotes.vi, [{ marker: 1, text: "Una nota" }]);
  assert.ok(editorRowMatchesHistoryPayload(restored, "vi", payload));
  restored.footnotes.vi[0].text = "Otra nota";
  assert.equal(restored.persistedFootnotes.vi[0].text, "Una nota");
  assert.equal(restored.baseFootnotes.vi[0].text, "Una nota");
  assert.equal(editorRowMatchesHistoryPayload(restored, "vi", payload), false);
});

test("deleting a note during restore keeps its marker deleted even when the response arrives after a sync", () => {
  const baseline = normalizeEditorRow({ rowId: "row-1", fields: { es: "Texto" }, footnotes: { es: "" } });
  const entry = { plainText: "Texto[1]", footnote: "[1] Una nota" };
  const preview = applyEditorRowHistoryRestored(baseline, "es", entry);
  const draft = { ...preview, fields: { es: "Texto" }, footnotes: { es: [] }, freshness: "staleDirty" };
  const result = settleEditorRowHistoryRestore(draft, "es", entry, baseline, entry);
  assert.equal(result.fields.es, "Texto");
  assert.deepEqual(result.footnotes.es, []);
  assert.equal(result.baseFields.es, "Texto[1]");
  assert.deepEqual(result.baseFootnotes.es, [{ marker: 1, text: "Una nota" }]);
  assert.equal(result.saveStatus, "dirty");
  assert.equal(result.freshness, "staleDirty");
});

test("rollback of a quote conversion restores the attribution and preserves a sibling note draft", () => {
  const baseline = normalizeEditorRow({
    rowId: "row-1", textStyle: "quote",
    fields: { es: "Texto[1]", vi: "Bản dịch" }, footnotes: { es: "Guardada", vi: "" },
    attributions: { es: "Autor", vi: "Tác giả" },
  });
  const entry = { plainText: "Bản dịch[1]", footnote: "Nota", textStyle: "paragraph" };
  const preview = applyEditorRowHistoryRestored(baseline, "vi", entry);
  assert.equal(preview.fields.es, "Texto[1]\n\nAutor");
  const draft = { ...preview, footnotes: { ...preview.footnotes, es: [{ marker: 1, text: "Editada" }] } };
  const result = settleEditorRowHistoryRestore(draft, "vi", entry, baseline, null);
  assert.equal(result.textStyle, "quote");
  assert.deepEqual(result.fields, baseline.fields);
  assert.deepEqual(result.attributions, baseline.attributions);
  assert.deepEqual(result.baseFields, baseline.fields);
  assert.deepEqual(result.footnotes.es, draft.footnotes.es);
  assert.deepEqual(result.persistedFootnotes, baseline.footnotes);
  assert.equal(result.saveStatus, "dirty");
});

test("editorRowMatchesHistoryPayload compares restored content without requiring historical review flags", () => {
  assert.equal(editorRowMatchesHistoryPayload(row({
    fields: { es: "restored text" },
    persistedFields: { es: "restored text" },
    fieldStates: { es: { reviewed: true, pleaseCheck: true } },
  }), "es", {
    plainText: "restored text",
    footnote: "",
    imageCaption: "",
    image: null,
    textStyle: "paragraph",
    reviewed: false,
    pleaseCheck: false,
  }), true);
});

test("replace undo modal helpers open, load, fail, and cancel without losing the commit sha", () => {
  const opened = openEditorReplaceUndoModalState(chapter(), "commit-1");
  const loading = applyEditorReplaceUndoModalLoading(opened);
  const failed = applyEditorReplaceUndoModalError(loading, "bad");
  const canceled = cancelEditorReplaceUndoModalState(failed);

  assert.equal(opened.replaceUndoModal.isOpen, true);
  assert.equal(loading.replaceUndoModal.status, "loading");
  assert.equal(failed.replaceUndoModal.status, "idle");
  assert.equal(failed.replaceUndoModal.error, "bad");
  assert.equal(failed.replaceUndoModal.commitSha, "commit-1");
  assert.equal(canceled.replaceUndoModal.isOpen, false);
  assert.equal(canceled.replaceUndoModal.commitSha, null);
});

test("historyEntryCanOpenReplaceUndo only allows editor-replace entries in the active selection", () => {
  const chapterState = chapter({
    history: {
      ...createEditorHistoryState(),
      rowId: "row-1",
      languageCode: "es",
      entries: [
        historyEntry({ commitSha: "replace-1", operationType: "editor-replace" }),
        historyEntry({ commitSha: "update-1", operationType: "editor-update" }),
      ],
    },
  });

  assert.equal(historyEntryCanOpenReplaceUndo(chapterState, "replace-1"), true);
  assert.equal(historyEntryCanOpenReplaceUndo(chapterState, "update-1"), false);
  assert.equal(currentActiveEditorHistoryEntryByCommitSha(chapterState, "replace-1")?.commitSha, "replace-1");
});
