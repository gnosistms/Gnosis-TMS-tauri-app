import test from "node:test";
import assert from "node:assert/strict";
import { installMockNavigator } from "../test/mock-navigator.mjs";

const localStorageState = new Map();
const invokeLog = [];
let invokeHandler = async () => null;

const fakeApp = {
  addEventListener() {},
  firstElementChild: null,
  innerHTML: "",
};

const fakeDocument = {
  activeElement: null,
  querySelector(selector) {
    return selector === "#app" ? fakeApp : null;
  },
  querySelectorAll() {
    return [];
  },
  addEventListener() {},
  body: {
    append() {},
    contains() {
      return false;
    },
  },
  documentElement: {
    classList: {
      remove() {},
      toggle() {},
    },
  },
  hidden: false,
};

const fakeLocalStorage = {
  getItem(key) {
    return localStorageState.has(key) ? localStorageState.get(key) : null;
  },
  setItem(key, value) {
    localStorageState.set(key, String(value));
  },
  removeItem(key) {
    localStorageState.delete(key);
  },
  clear() {
    localStorageState.clear();
  },
};

function deferred() {
  let resolve = null;
  let reject = null;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

globalThis.document = fakeDocument;
installMockNavigator({
  platform: "MacIntel",
  userAgentData: null,
});
globalThis.performance = {
  now() {
    return 0;
  },
};
globalThis.window = {
  __TAURI__: {
    core: {
      invoke(command, payload = {}) {
        invokeLog.push({ command, payload });
        return invokeHandler(command, payload);
      },
    },
    event: {
      listen: async () => () => {},
    },
    opener: {
      openUrl() {},
    },
  },
  localStorage: fakeLocalStorage,
  navigator: globalThis.navigator,
  setTimeout(callback) {
    callback();
    return 1;
  },
  clearTimeout() {},
  requestAnimationFrame(callback) {
    callback();
    return 1;
  },
  cancelAnimationFrame() {},
  open() {},
};

const {
  createEditorChapterState,
  createEditorCommentsState,
  resetSessionState,
  state,
} = await import("./state.js");
const {
  applyEditorSelectionsToProjectState,
  markEditorRowsPersisted,
  normalizeEditorRows,
  updateEditorChapterRow,
} = await import("./editor-state-flow.js");
const {
  confirmEditorClearTranslations,
  confirmEditorUnreviewAll,
  collapseEmptyEditorFootnote,
  flushDirtyEditorRows,
  persistEditorRowsBatch,
  resolveEditorRowConflict,
  toggleEditorRowFieldMarker,
  updateEditorRowTextStyle,
} = await import("./editor-persistence-flow.js");
const {
  restoreEditorFieldHistory,
} = await import("./editor-history-flow.js");
const { applyEditorRowFieldValue } = await import("./editor-persistence-state.js");
const { reconcileDirtyTrackedEditorRows } = await import("./editor-dirty-row-state.js");
const { handleEditorImageCaptionEnrichedEvent } = await import("./editor-image-flow.js");
const {
  replaceSelectedEditorRows,
} = await import("./editor-search-flow.js");
const {
  softDeleteEditorRow,
} = await import("./editor-row-structure-flow.js");
const {
  submitTargetLanguageManager,
} = await import("./editor-target-language-manager-flow.js");
const {
  enqueueRepoWrite,
  getRepoInvalidations,
  getRepoWriteQueueSnapshot,
  resetRepoWriteQueue,
  waitForRepoWriteQueueIdle,
} = await import("./repo-write-queue.js");
const {
  resetEditorOperationQueue,
} = await import("./editor-operation-queue.js");
const {
  assertQueuedEditorRowsReady,
  invokeQueuedEditorWriteCommand,
} = await import("./editor-queued-write.js");
const {
  assertEditorSessionWritePermission,
  invokeEditorWriteCommand,
} = await import("./editor-write-permission.js");
const { createTranslateActions } = await import("./actions/translate-actions.js");
const {
  deleteActiveEditorRowComment,
  saveActiveEditorRowComment,
} = await import("./editor-comments-flow.js");

function installEditorFixture() {
  resetSessionState();
  invokeLog.length = 0;
  state.selectedTeamId = "team-1";
  state.teams = [{
    id: "team-1",
    installationId: 7,
  }];
  state.projects = [{
    id: "project-1",
    name: "fixture-project",
    fullName: "org/fixture-project",
    defaultBranchName: "main",
    chapters: [{
      id: "chapter-1",
      name: "Chapter 1",
      languages: [{ code: "es", name: "Spanish" }],
    }],
  }];
  state.deletedProjects = [];
  state.screen = "translate";
  state.selectedProjectId = "project-1";
  state.selectedChapterId = "chapter-1";
  state.editorChapter = {
    ...createEditorChapterState(),
    status: "ready",
    projectId: "project-1",
    chapterId: "chapter-1",
    languages: [{ code: "es", name: "Spanish" }],
    rows: normalizeEditorRows([{
      rowId: "row-1",
      textStyle: "paragraph",
      fields: { es: "hola" },
      fieldStates: { es: { reviewed: false, pleaseCheck: false } },
    }]),
  };
}

test.afterEach(() => {
  invokeHandler = async () => null;
  invokeLog.length = 0;
  localStorageState.clear();
  resetEditorOperationQueue();
  resetRepoWriteQueue();
  resetSessionState();
});

test("deleted row writes preserve the lifecycle rejection and unrelated pending saves", async () => {
  installEditorFixture();
  const pending = state.editorChapter.rows[0];
  pending.saveStatus = "saving";
  const row = { rowId: "deleted-row", lifecycleState: "deleted" };
  state.editorChapter.rows.push(row);
  const expected = { reason: "softDeleted", message: "This item is deleted and read-only. Restore it before making changes." };
  const command = "update_gtms_editor_row_fields";
  const payload = { input: { rowId: row.rowId } };
  // A control from the previous render can still dispatch after the row is deleted.
  const target = { closest: () => ({ dataset: { rowId: row.rowId } }) };
  await createTranslateActions(() => {})("open-editor-footnote-entry", { target });
  assert.equal(state.editorChapter.writeLock.status, "idle");
  assert.throws(() => assertEditorSessionWritePermission({ rowId: row.rowId }), expected);
  await assert.rejects(invokeEditorWriteCommand(command, payload, { rowId: row.rowId }), expected);
  const project = state.projects[0];
  await assert.rejects(invokeQueuedEditorWriteCommand(command, payload, {
    team: state.teams[0], project, chapter: project.chapters[0], row,
  }), expected);
  assert.deepEqual(invokeLog, []);
  assert.equal(state.editorChapter.writeLock.status, "idle");
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");
});

test("only a native chapter-content access denial locks the session", async () => {
  installEditorFixture();
  const write = () => invokeEditorWriteCommand("update_gtms_editor_row_fields", { input: {} }, { rowId: "row-1" });
  for (const message of ["Permission denied opening a local file", "The repository is read-only"]) {
    invokeHandler = async () => { throw new Error(message); };
    await assert.rejects(write(), { message });
    assert.equal(state.editorChapter.writeLock.status, "idle");
  }
  invokeHandler = async () => { throw "Your account type cannot edit shared content."; };
  await assert.rejects(write(), { code: "EDITOR_PERMISSION_DENIED" });
  assert.equal(state.editorChapter.writeLock.status, "locked");
});

test("flushDirtyEditorRows blocks while a style save is in flight even without dirty row tracking", async () => {
  installEditorFixture();
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    textStyleSaveState: {
      status: "saving",
      error: "",
    },
  };

  const flushed = await flushDirtyEditorRows(() => {});

  assert.equal(flushed, false);
  assert.deepEqual(invokeLog, []);
});

test("flushDirtyEditorRows removes empty unreferenced footnotes from live state without persisting", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola" },
    persistedFields: { es: "hola" },
    footnotes: {
      es: [
        { marker: 1, text: "kept note" },
        { marker: 2, text: "" },
      ],
    },
    persistedFootnotes: {
      es: [{ marker: 1, text: "kept note" }],
    },
    saveStatus: "dirty",
  };
  const renderScopes = [];

  const flushed = await flushDirtyEditorRows(
    (request = {}) => {
      renderScopes.push(request.scope ?? "full");
    },
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { rowIds: ["row-1"] },
  );

  assert.equal(flushed, true);
  assert.deepEqual(state.editorChapter.rows[0].footnotes.es, [{ marker: 1, text: "kept note" }]);
  assert.deepEqual(invokeLog, []);
  // Row-scoped mutations render via row patching (scroll redesign P3).
  assert.ok(renderScopes.includes("translate-visible-rows"));
});

test("collapseEmptyEditorFootnote removes only the active empty unreferenced footnote", () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    footnoteEditor: {
      rowId: "row-1",
      languageCode: "es",
      marker: 1,
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola [2]" },
    persistedFields: { es: "hola [2]" },
    footnotes: {
      es: [
        { marker: 1, text: "" },
        { marker: 2, text: "kept note" },
      ],
    },
    persistedFootnotes: {
      es: [{ marker: 2, text: "kept note" }],
    },
    saveStatus: "dirty",
  };
  const renderScopes = [];

  collapseEmptyEditorFootnote((request = {}) => {
    renderScopes.push(request.scope ?? "full");
  }, "row-1", "es");

  assert.deepEqual(state.editorChapter.rows[0].footnotes.es, [{ marker: 2, text: "kept note" }]);
  assert.deepEqual(state.editorChapter.footnoteEditor, {
    rowId: null,
    languageCode: null,
    marker: null,
  });
  // Row-scoped mutations render via row patching (scroll redesign P3).
  assert.ok(renderScopes.includes("translate-visible-rows"));
});

test("collapseEmptyEditorFootnote closes a referenced empty active footnote without deleting it", () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    footnoteEditor: {
      rowId: "row-1",
      languageCode: "es",
      marker: 2,
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola [2]" },
    persistedFields: { es: "hola [2]" },
    footnotes: {
      es: [{ marker: 2, text: "" }],
    },
    persistedFootnotes: {
      es: [{ marker: 2, text: "" }],
    },
    saveStatus: "idle",
  };

  collapseEmptyEditorFootnote(() => {}, "row-1", "es");

  assert.deepEqual(state.editorChapter.rows[0].footnotes.es, [{ marker: 2, text: "" }]);
  assert.deepEqual(state.editorChapter.footnoteEditor, {
    rowId: null,
    languageCode: null,
    marker: null,
  });
});

test("non-durable dirty row flush enqueues row text save without waiting for the repo lane", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola editada" },
    saveStatus: "dirty",
  };

  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "saved",
        row: {
          rowId: payload.input?.rowId,
          textStyle: "paragraph",
          fields: payload.input?.fields,
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-2",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const flushed = await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );

  assert.equal(flushed, true);
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");
  assert.deepEqual(invokeLog, []);

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["update_gtms_editor_row_fields"]);
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "hola editada");
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
});

test("a navigation flush waits for a running row save without submitting the draft twice", async () => {
  installEditorFixture();
  const operations = { updateEditorChapterRow, applyEditorSelectionsToProjectState };
  state.editorChapter.dirtyRowIds = new Set(["row-1"]);
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0], fields: { es: "hola editada" }, saveStatus: "dirty",
  };
  const started = deferred();
  const finish = deferred();
  invokeHandler = async (command, { input }) => {
    assert.equal(command, "update_gtms_editor_row_fields");
    started.resolve();
    await finish.promise;
    return { status: "saved", row: { rowId: input.rowId, fields: input.fields, textStyle: "paragraph",
      fieldStates: { es: { reviewed: false, pleaseCheck: false } } } };
  };
  await flushDirtyEditorRows(() => {}, operations, { waitForDurable: false });
  await started.promise;
  const leaving = flushDirtyEditorRows(() => {}, operations, { waitForDurable: true });
  await new Promise((resolve) => setImmediate(resolve));
  finish.resolve();
  assert.equal(await leaving, true);
  assert.equal(invokeLog.length, 1);
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "hola editada");
});

test("a queued text edit keeps a WordPress audio caption that arrives before the save runs", async () => {
  installEditorFixture();
  const url = "https://gnosisvn.org/wp-content/uploads/2021/10/fa_ra_on.mp3";
  const caption = "Thầy Samael phát âm thần chú PHA-RA-ÔN";
  const savedRow = {
    rowId: "row-1",
    fields: { vi: "Bài học" },
    images: { vi: { kind: "url", url } },
    imageCaptions: { vi: "" },
  };
  state.editorChapter.languages = [{ code: "vi", name: "Vietnamese" }];
  state.editorChapter.rows = normalizeEditorRows([savedRow]);
  updateEditorChapterRow("row-1", (row) => ({
    ...row,
    fields: { vi: "Bài học đã sửa" },
    saveStatus: "dirty",
  }));
  state.editorChapter.dirtyRowIds = new Set(["row-1"]);
  const scope = "7:project-1:fixture-project";
  const blocker = deferred();
  const pending = enqueueRepoWrite({ scope, kind: "testBlocker", run: () => blocker.promise });
  invokeHandler = async (command, { input }) => {
    assert.equal(command, "update_gtms_editor_row_fields");
    return { status: "saved", row: { ...savedRow, fields: input.fields, imageCaptions: input.imageCaptions } };
  };

  await flushDirtyEditorRows(
    () => {},
    { updateEditorChapterRow, applyEditorSelectionsToProjectState },
    { waitForDurable: false },
  );
  const enriched = handleEditorImageCaptionEnrichedEvent({
    chapterId: "chapter-1",
    rowId: "row-1",
    languageCode: "vi",
    imageUrl: url,
    baseCaption: "",
    row: { ...savedRow, imageCaptions: { vi: caption } },
  }, () => {});
  const rowDuringSave = state.editorChapter.rows[0];
  blocker.resolve();
  await pending;
  await waitForRepoWriteQueueIdle(scope);

  assert.equal(enriched, true);
  assert.equal(rowDuringSave.fields.vi, "Bài học đã sửa");
  assert.equal(rowDuringSave.imageCaptions.vi, caption);
  assert.equal(invokeLog[0].payload.input.imageCaptions.vi, caption);
  assert.equal(state.editorChapter.rows[0].persistedImageCaptions.vi, caption);
  assert.equal(state.editorChapter.rows[0].persistedFields.vi, "Bài học đã sửa");
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
});

test("queued repeated row saves rebase on the previous save instead of conflicting", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola uno" },
    saveStatus: "dirty",
  };

  const firstSave = deferred();
  const capturedInputs = [];
  let diskFields = { es: "hola" };
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      const input = structuredClone(payload.input);
      capturedInputs.push(input);
      if (capturedInputs.length === 1) {
        await firstSave.promise;
      }
      if (input.baseFields?.es !== diskFields.es) {
        return {
          status: "conflict",
          row: {
            rowId: input.rowId,
            textStyle: "paragraph",
            fields: diskFields,
            footnotes: {},
            imageCaptions: {},
            images: {},
            fieldStates: { es: { reviewed: false, pleaseCheck: false } },
          },
        };
      }
      diskFields = { ...input.fields };
      return {
        status: "saved",
        row: {
          rowId: input.rowId,
          textStyle: "paragraph",
          fields: input.fields,
          footnotes: {},
          imageCaptions: {},
          images: {},
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: `head-${capturedInputs.length + 1}`,
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");

  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola dos" },
    saveStatus: "dirty",
  };
  state.editorChapter.dirtyRowIds = new Set(["row-1"]);
  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );

  firstSave.resolve();
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(capturedInputs.length, 2);
  assert.equal(capturedInputs[0].baseFields.es, "hola");
  assert.equal(capturedInputs[1].baseFields.es, "hola uno");
  assert.equal(state.editorChapter.rows[0].fields.es, "hola dos");
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "hola dos");
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
  assert.equal(state.editorChapter.rows[0].freshness, "fresh");
});

test("queued repeated footnote saves preserve marker bases instead of conflicting", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola [2]" },
    persistedFields: { es: "hola [2]" },
    baseFields: { es: "hola [2]" },
    footnotes: { es: [{ marker: 2, text: "nota uno" }] },
    persistedFootnotes: { es: [{ marker: 2, text: "nota" }] },
    baseFootnotes: { es: [{ marker: 2, text: "nota" }] },
    saveStatus: "dirty",
  };

  const firstSave = deferred();
  const capturedInputs = [];
  let diskFootnotes = { es: "[2] nota" };
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      const input = structuredClone(payload.input);
      capturedInputs.push(input);
      if (capturedInputs.length === 1) {
        await firstSave.promise;
      }
      if (input.baseFootnotes?.es !== diskFootnotes.es) {
        return {
          status: "conflict",
          row: {
            rowId: input.rowId,
            textStyle: "paragraph",
            fields: input.fields,
            footnotes: diskFootnotes,
            imageCaptions: {},
            images: {},
            fieldStates: { es: { reviewed: false, pleaseCheck: false } },
          },
        };
      }
      diskFootnotes = { ...input.footnotes };
      return {
        status: "saved",
        row: {
          rowId: input.rowId,
          textStyle: "paragraph",
          fields: input.fields,
          footnotes: input.footnotes,
          imageCaptions: {},
          images: {},
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: `head-footnote-${capturedInputs.length + 1}`,
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );

  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    footnotes: { es: [{ marker: 2, text: "nota dos" }] },
    saveStatus: "dirty",
  };
  state.editorChapter.dirtyRowIds = new Set(["row-1"]);
  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );

  firstSave.resolve();
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(capturedInputs.length, 2);
  assert.equal(capturedInputs[0].baseFootnotes.es, "[2] nota");
  assert.equal(capturedInputs[0].footnotes.es, "[2] nota uno");
  assert.equal(capturedInputs[1].baseFootnotes.es, "[2] nota uno");
  assert.equal(capturedInputs[1].footnotes.es, "[2] nota dos");
  assert.deepEqual(state.editorChapter.rows[0].persistedFootnotes.es, [{ marker: 2, text: "nota dos" }]);
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
  assert.equal(state.editorChapter.rows[0].freshness, "fresh");
});

test("delete-all footnote save retries a mergeable stale-base conflict instead of showing a conflict", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola" },
    persistedFields: { es: "hola [1]" },
    baseFields: { es: "hola [1]" },
    footnotes: { es: [] },
    persistedFootnotes: { es: [{ marker: 1, text: "nota" }] },
    baseFootnotes: { es: [{ marker: 1, text: "nota" }] },
    saveStatus: "dirty",
  };

  const capturedInputs = [];
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      const input = structuredClone(payload.input);
      capturedInputs.push(input);
      if (capturedInputs.length === 1) {
        return {
          status: "conflict",
          row: {
            rowId: input.rowId,
            textStyle: "paragraph",
            fields: { es: "hola" },
            footnotes: { es: "nota" },
            imageCaptions: {},
            images: {},
            fieldStates: { es: { reviewed: false, pleaseCheck: false } },
          },
          baseFields: { es: "hola [1]" },
          baseFootnotes: { es: "nota" },
          baseImageCaptions: {},
          wordCounts: {},
          chapterBaseCommitSha: "head-delete-marker",
        };
      }
      return {
        status: "saved",
        row: {
          rowId: input.rowId,
          textStyle: "paragraph",
          fields: input.fields,
          footnotes: input.footnotes,
          imageCaptions: {},
          images: {},
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-delete-footnote",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(capturedInputs.length, 2);
  assert.equal(capturedInputs[0].fields.es, "hola");
  assert.equal(capturedInputs[0].footnotes.es, "");
  assert.equal(capturedInputs[1].baseFields.es, "hola");
  assert.equal(capturedInputs[1].baseFootnotes.es, "nota");
  assert.equal(capturedInputs[1].footnotes.es, "");
  assert.deepEqual(state.editorChapter.rows[0].fields, { es: "hola" });
  assert.deepEqual(state.editorChapter.rows[0].footnotes.es, []);
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
  assert.equal(state.editorChapter.rows[0].freshness, "fresh");
  assert.equal(state.editorChapter.rows[0].conflictState, null);
});

test("successful active row save clears optimistic history while committed history reloads", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    dirtyRowIds: new Set(["row-1"]),
    history: {
      ...state.editorChapter.history,
      status: "ready",
      rowId: "row-1",
      languageCode: "es",
      entries: [{
        commitSha: "commit-1",
        plainText: "hola",
        footnote: "",
        imageCaption: "",
        image: null,
        textStyle: "paragraph",
        reviewed: false,
        pleaseCheck: false,
      }],
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola optimista" },
    saveStatus: "dirty",
  };

  const historyReload = deferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "saved",
        row: {
          rowId: payload.input?.rowId,
          textStyle: "paragraph",
          fields: payload.input?.fields,
          footnotes: {},
          imageCaptions: {},
          images: {},
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-2",
      };
    }
    if (command === "load_gtms_editor_field_history") {
      return historyReload.promise;
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(state.editorChapter.history.status, "loading");
  assert.equal(state.editorChapter.history.entries.some((entry) => entry.optimistic === true), false);
  assert.equal(state.editorChapter.history.entries[0].commitSha, "commit-1");

  historyReload.resolve({
    entries: [{
      commitSha: "commit-2",
      plainText: "hola optimista",
      footnote: "",
      imageCaption: "",
      image: null,
      textStyle: "paragraph",
      reviewed: false,
      pleaseCheck: false,
    }],
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(state.editorChapter.history.entries[0].commitSha, "commit-2");
  assert.equal(state.editorChapter.history.entries[0].optimistic, undefined);
});

test("row save conflict clears active optimistic history", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    dirtyRowIds: new Set(["row-1"]),
    history: {
      ...state.editorChapter.history,
      status: "ready",
      rowId: "row-1",
      languageCode: "es",
      entries: [{
        commitSha: "commit-1",
        plainText: "hola",
        footnote: "",
        imageCaption: "",
        image: null,
        textStyle: "paragraph",
        reviewed: false,
        pleaseCheck: false,
      }],
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola conflictiva" },
    saveStatus: "dirty",
  };

  invokeHandler = async (command) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "conflict",
        row: {
          rowId: "row-1",
          textStyle: "paragraph",
          fields: { es: "remote" },
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(state.editorChapter.history.entries.some((entry) => entry.optimistic === true), false);
  assert.equal(state.editorChapter.history.entries[0].commitSha, "commit-1");
  assert.equal(state.editorChapter.rows[0].freshness, "conflict");
});

test("dirty row flush does not requeue a conflicted row save", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    dirtyRowIds: new Set(["row-1"]),
    history: {
      ...state.editorChapter.history,
      status: "ready",
      rowId: "row-1",
      languageCode: "es",
      entries: [{
        commitSha: "commit-1",
        plainText: "hola",
        footnote: "",
        imageCaption: "",
        image: null,
        textStyle: "paragraph",
        reviewed: false,
        pleaseCheck: false,
      }],
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola conflictiva" },
    saveStatus: "dirty",
  };

  let rowSaveInvocations = 0;
  invokeHandler = async (command) => {
    if (command === "update_gtms_editor_row_fields") {
      rowSaveInvocations += 1;
      return {
        status: "conflict",
        row: {
          rowId: "row-1",
          textStyle: "paragraph",
          fields: { es: "remote" },
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(state.editorChapter.rows[0].saveStatus, "conflict");
  assert.equal(rowSaveInvocations, 1);

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(rowSaveInvocations, 1);
  assert.equal(state.editorChapter.history.entries.some((entry) => entry.optimistic === true), false);
});

test("superseded row save conflict marks the row and skips queued successor invokes", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    dirtyRowIds: new Set(["row-1"]),
    history: {
      ...state.editorChapter.history,
      status: "ready",
      rowId: "row-1",
      languageCode: "es",
      entries: [{
        commitSha: "commit-1",
        plainText: "hola",
        footnote: "",
        imageCaption: "",
        image: null,
        textStyle: "paragraph",
        reviewed: false,
        pleaseCheck: false,
      }],
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "first local" },
    saveStatus: "dirty",
  };
  const firstSave = deferred();
  let rowSaveInvocations = 0;
  invokeHandler = async (command) => {
    if (command === "update_gtms_editor_row_fields") {
      rowSaveInvocations += 1;
      return firstSave.promise;
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );
  await Promise.resolve();
  assert.equal(rowSaveInvocations, 1);

  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "second local" },
    saveStatus: "dirty",
  };
  state.editorChapter.dirtyRowIds = new Set(["row-1"]);
  await flushDirtyEditorRows(
    () => {},
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
    { waitForDurable: false },
  );

  firstSave.resolve({
    status: "conflict",
    row: {
      rowId: "row-1",
      textStyle: "paragraph",
      fields: { es: "remote" },
      fieldStates: { es: { reviewed: false, pleaseCheck: false } },
    },
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(rowSaveInvocations, 1);
  assert.equal(state.editorChapter.rows[0].saveStatus, "conflict");
  assert.equal(state.editorChapter.rows[0].freshness, "conflict");
  assert.equal(state.editorChapter.history.entries.some((entry) => entry.optimistic === true), false);
});

test("toggleEditorRowFieldMarker stays clickable while the row style is saving", async () => {
  installEditorFixture();
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    textStyleSaveState: {
      status: "saving",
      error: "",
    },
  };
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_field_flag") {
      assert.equal(payload.input?.rowId, "row-1");
      return {
        reviewed: true,
        pleaseCheck: false,
        chapterBaseCommitSha: "head-2",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await toggleEditorRowFieldMarker(
    () => {},
    "row-1",
    "es",
    "reviewed",
    { updateEditorChapterRow },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["update_gtms_editor_row_field_flag"]);
  assert.equal(state.editorChapter.rows[0].fieldStates.es.reviewed, true);
});

test("toggleEditorRowFieldMarker flushes other dirty rows before saving the marker", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    dirtyRowIds: new Set(["row-1"]),
    rows: normalizeEditorRows([
      {
        rowId: "row-1",
        textStyle: "paragraph",
        fields: { es: "hola" },
        fieldStates: { es: { reviewed: false, pleaseCheck: false } },
      },
      {
        rowId: "row-2",
        textStyle: "paragraph",
        fields: { es: "adios" },
        fieldStates: { es: { reviewed: false, pleaseCheck: false } },
      },
    ]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola guardado" },
    saveStatus: "dirty",
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      assert.equal(payload.input?.rowId, "row-1");
      return {
        status: "saved",
        row: {
          rowId: "row-1",
          textStyle: "paragraph",
          fields: { es: "hola guardado" },
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-1",
      };
    }

    if (command === "update_gtms_editor_row_field_flag") {
      assert.equal(payload.input?.rowId, "row-2");
      return {
        reviewed: true,
        pleaseCheck: false,
        chapterBaseCommitSha: "head-2",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await toggleEditorRowFieldMarker(
    () => {},
    "row-2",
    "es",
    "reviewed",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState() {},
    },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), [
    "update_gtms_editor_row_fields",
    "load_gtms_editor_field_history",
    "update_gtms_editor_row_field_flag",
  ]);
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "hola guardado");
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
  assert.equal(state.editorChapter.rows[1].fieldStates.es.reviewed, true);
});

test("toggleEditorRowFieldMarker lets the latest repeated click win while save is pending", async () => {
  installEditorFixture();
  const firstMarkerSave = deferred();
  let markerCallCount = 0;

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_field_flag") {
      markerCallCount += 1;
      if (markerCallCount === 1) {
        assert.equal(payload.input?.enabled, true);
        return firstMarkerSave.promise;
      }
      assert.equal(payload.input?.enabled, false);
      return {
        reviewed: false,
        pleaseCheck: false,
        chapterBaseCommitSha: "head-3",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await toggleEditorRowFieldMarker(
    () => {},
    "row-1",
    "es",
    "please-check",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );
  assert.equal(state.editorChapter.rows[0].fieldStates.es.pleaseCheck, true);

  await toggleEditorRowFieldMarker(
    () => {},
    "row-1",
    "es",
    "please-check",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );
  assert.equal(state.editorChapter.rows[0].fieldStates.es.pleaseCheck, false);
  assert.equal(state.editorChapter.rows[0].markerSaveState.status, "saving");

  firstMarkerSave.resolve({
    reviewed: false,
    pleaseCheck: true,
    chapterBaseCommitSha: "head-2",
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(
    invokeLog
      .filter((entry) => entry.command === "update_gtms_editor_row_field_flag")
      .map((entry) => entry.payload.input?.enabled),
    [true, false],
  );
  assert.equal(state.editorChapter.rows[0].fieldStates.es.pleaseCheck, false);
  assert.equal(state.editorChapter.rows[0].persistedFieldStates.es.pleaseCheck, false);
  assert.equal(state.editorChapter.rows[0].markerSaveState.status, "idle");
});

test("queued marker write is cancelled before Tauri when preceding row save finds a conflict", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "local edit" },
    saveStatus: "dirty",
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      assert.equal(payload.input?.rowId, "row-1");
      return {
        status: "conflict",
        row: {
          rowId: "row-1",
          textStyle: "paragraph",
          fields: { es: "remote edit" },
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        baseFields: { es: "hola" },
        baseFootnotes: {},
        baseImageCaptions: {},
      };
    }
    if (command === "update_gtms_editor_row_field_flag") {
      throw new Error("marker write should not run after a row conflict");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await toggleEditorRowFieldMarker(
    () => {},
    "row-1",
    "es",
    "please-check",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["update_gtms_editor_row_fields"]);
  assert.equal(state.editorChapter.rows[0].freshness, "conflict");
  assert.equal(state.editorChapter.rows[0].fieldStates.es.pleaseCheck, false);
  assert.equal(state.editorChapter.rows[0].markerSaveState.status, "idle");
});

test("updateEditorRowTextStyle lets the latest repeated style change win while save is pending", async () => {
  installEditorFixture();
  const firstStyleSave = deferred();
  let styleCallCount = 0;

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_text_style") {
      styleCallCount += 1;
      if (styleCallCount === 1) {
        assert.equal(payload.input?.textStyle, "heading1");
        return firstStyleSave.promise;
      }
      assert.equal(payload.input?.textStyle, "quote");
      return {
        textStyle: "quote",
        chapterBaseCommitSha: "head-3",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await updateEditorRowTextStyle(
    () => {},
    "row-1",
    "heading1",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );
  assert.equal(state.editorChapter.rows[0].textStyle, "heading1");

  await updateEditorRowTextStyle(
    () => {},
    "row-1",
    "quote",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );
  assert.equal(state.editorChapter.rows[0].textStyle, "quote");
  assert.equal(state.editorChapter.rows[0].textStyleSaveState.status, "saving");

  firstStyleSave.resolve({
    textStyle: "heading1",
    chapterBaseCommitSha: "head-2",
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(
    invokeLog
      .filter((entry) => entry.command === "update_gtms_editor_row_text_style")
      .map((entry) => entry.payload.input?.textStyle),
    ["heading1", "quote"],
  );
  assert.equal(state.editorChapter.rows[0].textStyle, "quote");
  assert.equal(state.editorChapter.rows[0].textStyleSaveState.status, "idle");
});

test("updateEditorRowTextStyle rolls latest failures back to the last committed style", async () => {
  installEditorFixture();
  const firstStyleSave = deferred();
  let styleCallCount = 0;

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_text_style") {
      styleCallCount += 1;
      if (styleCallCount === 1) {
        assert.equal(payload.input?.textStyle, "heading1");
        return firstStyleSave.promise;
      }
      assert.equal(payload.input?.textStyle, "quote");
      throw new Error("style rejected");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await updateEditorRowTextStyle(
    () => {},
    "row-1",
    "heading1",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );
  await updateEditorRowTextStyle(
    () => {},
    "row-1",
    "quote",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );

  firstStyleSave.resolve({
    textStyle: "heading1",
    chapterBaseCommitSha: "head-2",
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(
    invokeLog
      .filter((entry) => entry.command === "update_gtms_editor_row_text_style")
      .map((entry) => entry.payload.input?.textStyle),
    ["heading1", "quote"],
  );
  assert.equal(state.editorChapter.rows[0].textStyle, "heading1");
  assert.equal(state.editorChapter.rows[0].persistedTextStyle, "heading1");
  assert.equal(state.editorChapter.rows[0].textStyleSaveState.status, "idle");
  assert.equal(state.editorChapter.rows[0].textStyleSaveState.error, "style rejected");
});

test("updateEditorRowTextStyle rerenders the active-row sidebar for live review diff updates", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    sidebarTab: "review",
  };
  const renderScopes = [];
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_text_style") {
      return {
        textStyle: payload.input?.textStyle,
        chapterBaseCommitSha: "head-2",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await updateEditorRowTextStyle(
    (request = {}) => {
      renderScopes.push(request.scope ?? "full");
    },
    "row-1",
    "heading1",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  // Row-scoped mutations render via row patching (scroll redesign P3).
  assert.ok(renderScopes.includes("translate-visible-rows"));
  assert.ok(renderScopes.includes("translate-sidebar"));
});

test("updateEditorRowTextStyle stays clickable while row text save is pending", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola editada" },
    saveStatus: "dirty",
  };

  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "saved",
        row: {
          rowId: payload.input?.rowId,
          textStyle: "paragraph",
          fields: payload.input?.fields,
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-2",
      };
    }
    if (command === "update_gtms_editor_row_text_style") {
      return {
        textStyle: payload.input?.textStyle,
        chapterBaseCommitSha: "head-3",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await updateEditorRowTextStyle(
    () => {},
    "row-1",
    "heading1",
    {
      updateEditorChapterRow,
      applyEditorSelectionsToProjectState,
    },
  );

  assert.equal(state.editorChapter.rows[0].textStyle, "heading1");
  assert.equal(state.editorChapter.rows[0].textStyleSaveState.status, "saving");
  assert.deepEqual(invokeLog, []);

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), [
    "update_gtms_editor_row_fields",
    "update_gtms_editor_row_text_style",
  ]);
  assert.equal(state.editorChapter.rows[0].textStyle, "heading1");
  assert.equal(state.editorChapter.rows[0].textStyleSaveState.status, "idle");
});

test("comment saves and deletes stay clickable while the row style is saving", async () => {
  installEditorFixture();
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    textStyleSaveState: {
      status: "saving",
      error: "",
    },
  };
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    comments: {
      ...createEditorCommentsState(),
      rowId: "row-1",
      status: "ready",
      draft: "Check this line.",
      entries: [{
        commentId: "comment-1",
        authorLogin: "fixture-user",
        authorName: "Fixture User",
        body: "Existing comment",
        createdAt: "2026-04-17T00:00:00Z",
      }],
    },
  };
  invokeHandler = async (command, payload = {}) => {
    if (command === "save_gtms_editor_row_comment") {
      assert.equal(payload.input?.rowId, "row-1");
      return {
        commentCount: 2,
        commentsRevision: 2,
        comments: [
          {
            commentId: "comment-2",
            authorLogin: "fixture-user",
            authorName: "Fixture User",
            body: payload.input?.body,
            createdAt: "2026-04-17T00:01:00Z",
          },
          {
            commentId: "comment-1",
            authorLogin: "fixture-user",
            authorName: "Fixture User",
            body: "Existing comment",
            createdAt: "2026-04-17T00:00:00Z",
          },
        ],
        chapterBaseCommitSha: "head-2",
      };
    }
    if (command === "delete_gtms_editor_row_comment") {
      assert.equal(payload.input?.commentId, "comment-1");
      return {
        commentCount: 1,
        commentsRevision: 3,
        comments: [{
          commentId: "comment-2",
          authorLogin: "fixture-user",
          authorName: "Fixture User",
          body: "Check this line.",
          createdAt: "2026-04-17T00:01:00Z",
        }],
        chapterBaseCommitSha: "head-3",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await saveActiveEditorRowComment(() => {});
  await deleteActiveEditorRowComment(() => {}, "comment-1");
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), [
    "save_gtms_editor_row_comment",
    "delete_gtms_editor_row_comment",
  ]);
  assert.equal(state.editorChapter.comments.status, "ready");
  assert.deepEqual(state.editorChapter.comments.entries.map((entry) => entry.commentId), ["comment-2"]);
});

test("replace selected queues behind active repo writes and captures the selected rows", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    filters: {
      searchQuery: "hola",
      caseSensitive: false,
      rowFilterMode: "show-all",
    },
    replace: {
      enabled: true,
      replaceQuery: "ciao",
      selectedRowIds: new Set(["row-1"]),
      status: "idle",
      error: "",
    },
    rows: normalizeEditorRows([
      {
        rowId: "row-1",
        textStyle: "paragraph",
        fields: { es: "hola uno" },
        footnotes: { es: [{ marker: 1, text: "nota hola" }] },
        fieldStates: { es: { reviewed: false, pleaseCheck: false } },
      },
      {
        rowId: "row-2",
        textStyle: "paragraph",
        fields: { es: "hola dos" },
        fieldStates: { es: { reviewed: false, pleaseCheck: false } },
      },
    ]),
  };

  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields_batch") {
      return {
        rowIds: payload.input?.rows?.map((row) => row.rowId) ?? [],
        wordCounts: {},
        chapterBaseCommitSha: "head-replace",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await replaceSelectedEditorRows(() => {}, {
    markEditorRowsPersisted,
    loadActiveEditorFieldHistory() {},
  });
  state.editorChapter = {
    ...state.editorChapter,
    replace: {
      ...state.editorChapter.replace,
      selectedRowIds: new Set(["row-2"]),
    },
  };

  assert.equal(state.editorChapter.replace.status, "saving");
  assert.deepEqual(invokeLog, []);

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["update_gtms_editor_row_fields_batch"]);
  assert.deepEqual(invokeLog[0].payload.input.rows.map((row) => row.rowId), ["row-1"]);
  assert.equal(invokeLog[0].payload.input.rows[0].footnotes.es, "nota ciao");
  assert.equal(state.editorChapter.rows[0].fields.es, "ciao uno");
  assert.deepEqual(state.editorChapter.rows[0].footnotes.es, [{ marker: 1, text: "nota ciao" }]);
  assert.equal(state.editorChapter.rows[1].fields.es, "hola dos");
  assert.equal(state.editorChapter.replace.status, "idle");
});

test("queued Replace keeps numbered notes in the pre-replacement snapshot and the result", async () => {
  installEditorFixture();
  const chapter = state.editorChapter;
  chapter.filters = { ...chapter.filters, searchQuery: "hola" };
  chapter.replace = { ...chapter.replace, enabled: true, replaceQuery: "ciao", selectedRowIds: new Set(["row-1"]) };
  const row = chapter.rows[0];
  row.footnotes = {
    es: [{ marker: 2, text: "nota hola" }, { marker: 7, text: "otra" }],
    vi: [{ marker: 1, text: "ghi chú" }],
  };
  row.saveStatus = "saving";
  const blocker = deferred();
  const save = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });
  await replaceSelectedEditorRows(() => {}, { markEditorRowsPersisted, loadActiveEditorFieldHistory() {} });
  // The preceding save finishes after Replace captured the edited notes.
  markEditorRowsPersisted([row]);
  blocker.resolve(null);
  await save;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  const batches = invokeLog.filter(({ command }) => command === "update_gtms_editor_row_fields_batch")
    .map(({ payload }) => payload.input);
  assert.deepEqual(batches.map((input) => input.operation), ["editor-replace-reset", "editor-replace"]);
  assert.deepEqual(batches[0].rows[0].footnotes, { es: "[2] nota hola\n\n[7] otra", vi: "ghi chú" });
  assert.deepEqual(batches[1].rows[0].footnotes, { es: "[2] nota ciao\n\n[7] otra", vi: "ghi chú" });
});

test("replace selected fails before Tauri when a selected row is edited while queued", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    filters: {
      searchQuery: "hola",
      caseSensitive: false,
      rowFilterMode: "show-all",
    },
    replace: {
      enabled: true,
      replaceQuery: "ciao",
      selectedRowIds: new Set(["row-1"]),
      status: "idle",
      error: "",
    },
    rows: normalizeEditorRows([{
      rowId: "row-1",
      textStyle: "paragraph",
      fields: { es: "hola uno" },
      fieldStates: { es: { reviewed: false, pleaseCheck: false } },
    }]),
  };

  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });
  invokeHandler = async (command) => {
    if (command === "update_gtms_editor_row_fields_batch") {
      throw new Error("replace batch should not run after a selected row changes");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await replaceSelectedEditorRows(() => {}, {
    markEditorRowsPersisted,
    loadActiveEditorFieldHistory() {},
  });
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola local edit" },
    saveStatus: "dirty",
  };

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog, []);
  assert.equal(state.editorChapter.rows[0].fields.es, "hola local edit");
  assert.equal(state.editorChapter.replace.status, "idle");
  assert.match(state.editorChapter.replace.error, /selected rows/);
});

test("restoring Vietnamese history preserves the Spanish footnote through a later edit and deletion", async () => {
  installEditorFixture();
  const sourceNote = "Nota de la edición";
  const restored = { commitSha: "earlier", plainText: "Bản dịch[2][7]", footnote: "[2] Ghi chú\n\n[7] Khác" };
  const chapter = state.editorChapter;
  chapter.languages.push({ code: "vi", name: "Vietnamese" });
  chapter.activeRowId = "row-1";
  chapter.activeLanguageCode = "vi";
  chapter.history = { ...chapter.history, rowId: "row-1", languageCode: "vi", entries: [restored] };
  chapter.rows = normalizeEditorRows([{
    rowId: "row-1", fields: { es: "Texto[1]", vi: "Nuevo" }, footnotes: { es: sourceNote, vi: "" },
  }]);
  const operations = { updateEditorChapterRow, applyEditorSelectionsToProjectState, reconcileDirtyTrackedEditorRows() {} };
  invokeHandler = async (command, { input }) => {
    if (command === "restore_gtms_editor_field_from_history") return restored;
    if (command === "load_gtms_editor_field_history") return { entries: [] };
    if (command === "update_gtms_editor_row_fields") {
      return { status: "saved", row: { rowId: input.rowId, fields: input.fields, footnotes: input.footnotes } };
    }
    throw new Error(`Unexpected command: ${command}`);
  };
  await restoreEditorFieldHistory(() => {}, restored.commitSha, operations);
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");
  const row = state.editorChapter.rows[0];
  assert.deepEqual(row.footnotes, {
    es: [{ marker: 1, text: sourceNote }],
    vi: [{ marker: 2, text: "Ghi chú" }, { marker: 7, text: "Khác" }],
  });
  assert.deepEqual(row.persistedFootnotes, row.footnotes);
  assert.notEqual(row.footnotes.vi[0], row.persistedFootnotes.vi[0]);

  const editAndSave = async (patch) => {
    updateEditorChapterRow("row-1", (current) => ({ ...current, ...patch, saveStatus: "dirty" }));
    state.editorChapter.dirtyRowIds = new Set(["row-1"]);
    await flushDirtyEditorRows(() => {}, operations);
  };
  await editAndSave({ fields: { ...row.fields, vi: "Đã sửa[2][7]" } });
  const edited = state.editorChapter.rows[0];
  await editAndSave({ fields: { ...edited.fields, es: "Texto" }, footnotes: { ...edited.footnotes, es: [] } });
  const saves = invokeLog.filter(({ command }) => command === "update_gtms_editor_row_fields");
  assert.deepEqual(saves.map(({ payload: { input } }) => [input.baseFootnotes.es, input.footnotes.es]),
    [[sourceNote, sourceNote], [sourceNote, ""]]);
  assert.equal(saves[1].payload.input.footnotes.vi, restored.footnote);
});

test("restore history coalesces queued repeated restores to the latest commit", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    history: {
      ...state.editorChapter.history,
      rowId: "row-1",
      languageCode: "es",
      entries: [
        {
          commitSha: "commit-2",
          plainText: "optimistic text from commit-2",
          footnote: "",
          imageCaption: "",
          image: null,
          textStyle: "paragraph",
          reviewed: false,
          pleaseCheck: false,
        },
        {
          commitSha: "commit-1",
          plainText: "optimistic text from commit-1",
          footnote: "",
          imageCaption: "",
          image: null,
          textStyle: "paragraph",
          reviewed: false,
          pleaseCheck: false,
        },
      ],
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fieldStates: { es: { reviewed: true, pleaseCheck: true } },
    persistedFieldStates: { es: { reviewed: true, pleaseCheck: true } },
  };

  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });
  invokeHandler = async (command, payload = {}) => {
    if (command === "restore_gtms_editor_field_from_history") {
      return {
        rowId: payload.input?.rowId,
        languageCode: payload.input?.languageCode,
        plainText: `text from ${payload.input?.commitSha}`,
        footnote: "",
        imageCaption: "",
        image: null,
        textStyle: "paragraph",
        reviewed: false,
        pleaseCheck: false,
        wordCounts: {},
        chapterBaseCommitSha: `head-${payload.input?.commitSha}`,
      };
    }
    if (command === "load_gtms_editor_field_history") {
      return { entries: [] };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await restoreEditorFieldHistory(() => {}, "commit-1", {
    updateEditorChapterRow,
    reconcileDirtyTrackedEditorRows() {},
    applyEditorSelectionsToProjectState,
  });
  assert.equal(state.editorChapter.rows[0].fields.es, "optimistic text from commit-1");
  assert.deepEqual(state.editorChapter.rows[0].fieldStates.es, { reviewed: true, pleaseCheck: true });
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");

  await restoreEditorFieldHistory(() => {}, "commit-2", {
    updateEditorChapterRow,
    reconcileDirtyTrackedEditorRows() {},
    applyEditorSelectionsToProjectState,
  });
  assert.equal(state.editorChapter.rows[0].fields.es, "optimistic text from commit-2");
  assert.deepEqual(state.editorChapter.rows[0].fieldStates.es, { reviewed: true, pleaseCheck: true });

  assert.equal(state.editorChapter.history.restoringCommitSha, "commit-2");
  assert.deepEqual(invokeLog, []);

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  const restoreCalls = invokeLog.filter((entry) => entry.command === "restore_gtms_editor_field_from_history");
  assert.equal(restoreCalls.length, 1);
  assert.equal(restoreCalls[0].payload.input.commitSha, "commit-2");
  assert.equal(state.editorChapter.rows[0].fields.es, "text from commit-2");
  assert.deepEqual(state.editorChapter.rows[0].fieldStates.es, { reviewed: true, pleaseCheck: true });
  assert.equal(state.editorChapter.history.restoringCommitSha, null);
});

test("restore history rolls back the optimistic row when the queued restore fails", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-1",
    activeLanguageCode: "es",
    history: {
      ...state.editorChapter.history,
      rowId: "row-1",
      languageCode: "es",
      entries: [{
        commitSha: "commit-1",
        plainText: "optimistic restore",
        footnote: "",
        imageCaption: "",
        image: null,
        textStyle: "paragraph",
        reviewed: false,
        pleaseCheck: false,
      }],
    },
  };

  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });
  invokeHandler = async (command) => {
    if (command === "restore_gtms_editor_field_from_history") {
      throw new Error("restore failed");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await restoreEditorFieldHistory(() => {}, "commit-1", {
    updateEditorChapterRow,
    reconcileDirtyTrackedEditorRows() {},
    applyEditorSelectionsToProjectState,
  });

  assert.equal(state.editorChapter.rows[0].fields.es, "optimistic restore");
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(state.editorChapter.rows[0].fields.es, "hola");
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
  assert.equal(state.editorChapter.history.restoringCommitSha, null);
});

async function restoreVietnameseWhileEditing({ editLanguage, fail = false, switchLanguage = false, queueSave = false }) {
  installEditorFixture();
  const entry = { commitSha: "prior", plainText: "Bản dịch[1]", footnote: "[1] Ghi chú" };
  const chapter = state.editorChapter;
  chapter.languages.push({ code: "vi", name: "Vietnamese" });
  chapter.activeRowId = "row-1";
  chapter.activeLanguageCode = "vi";
  chapter.rows = normalizeEditorRows([{
    rowId: "row-1", fields: { es: "Texto[1]", vi: "Bản dịch" }, footnotes: { es: "Guardada", vi: "" },
  }]);
  chapter.history = { ...chapter.history, rowId: "row-1", languageCode: "vi", entries: [entry] };
  const operations = { updateEditorChapterRow, applyEditorSelectionsToProjectState, reconcileDirtyTrackedEditorRows };
  invokeHandler = async (command, { input }) => {
    if (command === "load_gtms_editor_field_history") return { entries: [] };
    if (command === "update_gtms_editor_row_fields") {
      return { status: "saved", row: { rowId: input.rowId, fields: input.fields, footnotes: input.footnotes } };
    }
    assert.equal(command, "restore_gtms_editor_field_from_history");
    if (switchLanguage) state.editorChapter.activeLanguageCode = "es";
    if (editLanguage) {
      updateEditorChapterRow("row-1", (row) =>
        applyEditorRowFieldValue(row, editLanguage, "New draft", "footnote", { marker: 1 }));
      reconcileDirtyTrackedEditorRows(["row-1"]);
      if (queueSave) await flushDirtyEditorRows(() => {}, operations, { waitForDurable: false });
    }
    if (fail) throw new Error("restore failed");
    return { ...entry, chapterBaseCommitSha: "restored-head" };
  };
  await restoreEditorFieldHistory(() => {}, entry.commitSha, operations);
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");
  return state.editorChapter.rows[0];
}

test("a failed restore rolls back Vietnamese but keeps a newer Spanish note dirty", async () => {
  const row = await restoreVietnameseWhileEditing({ editLanguage: "es", fail: true, switchLanguage: true });
  assert.deepEqual(row.footnotes.es, [{ marker: 1, text: "New draft" }]);
  assert.deepEqual(row.persistedFootnotes.es, [{ marker: 1, text: "Guardada" }]);
  assert.equal(row.fields.vi, "Bản dịch");
  assert.deepEqual(row.footnotes.vi, []);
  assert.equal(row.baseFields.vi, "Bản dịch");
  assert.deepEqual(row.baseFootnotes.vi, []);
  assert.equal(row.saveStatus, "dirty");
  assert.ok(state.editorChapter.dirtyRowIds.has("row-1"));
});

test("a queued Spanish save never writes the rejected Vietnamese restore", async () => {
  const row = await restoreVietnameseWhileEditing({
    editLanguage: "es", fail: true, switchLanguage: true, queueSave: true,
  });
  const saves = invokeLog.filter(({ command }) => command === "update_gtms_editor_row_fields");
  assert.equal(saves[0].payload.input.fields.vi, "Bản dịch");
  assert.equal(saves[0].payload.input.footnotes.vi, "");
  assert.equal(saves[0].payload.input.footnotes.es, "New draft");
  assert.equal(saves.length, 1);
  assert.equal(row.saveStatus, "idle");
});

test("a successful restore keeps a newer note dirty and saves it against the restored version", async () => {
  const row = await restoreVietnameseWhileEditing({ editLanguage: "vi" });
  assert.deepEqual(row.footnotes.vi, [{ marker: 1, text: "New draft" }]);
  assert.deepEqual(row.persistedFootnotes.vi, [{ marker: 1, text: "Ghi chú" }]);
  assert.deepEqual(row.baseFootnotes.vi, row.persistedFootnotes.vi);
  assert.equal(row.baseFields.vi, "Bản dịch[1]");
  assert.equal(row.saveStatus, "dirty");
  assert.ok(state.editorChapter.dirtyRowIds.has("row-1"));

  await flushDirtyEditorRows(() => {}, {
    updateEditorChapterRow, applyEditorSelectionsToProjectState, reconcileDirtyTrackedEditorRows,
  });
  const saves = invokeLog.filter(({ command }) => command === "update_gtms_editor_row_fields");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].payload.input.baseFootnotes.vi, "Ghi chú");
  assert.equal(saves[0].payload.input.footnotes.vi, "New draft");
  assert.equal(state.editorChapter.dirtyRowIds.size, 0);
});

test("switching languages during a restore settles the original row without changing focus", async () => {
  const row = await restoreVietnameseWhileEditing({ switchLanguage: true });
  assert.equal(state.editorChapter.activeLanguageCode, "es");
  assert.equal(state.editorChapter.chapterBaseCommitSha, "restored-head");
  assert.equal(row.saveStatus, "idle");
  assert.equal(state.editorChapter.dirtyRowIds.size, 0);
});

test("a failed history restore keeps a newer note edit but rolls back its merge base", async () => {
  installEditorFixture();
  const chapter = state.editorChapter;
  chapter.activeRowId = "row-1";
  chapter.activeLanguageCode = "es";
  chapter.rows = normalizeEditorRows([{ rowId: "row-1", fields: { es: "Texto[1]" }, footnotes: { es: "Guardada" } }]);
  chapter.history = {
    ...chapter.history, rowId: "row-1", languageCode: "es",
    entries: [{ commitSha: "earlier", plainText: "Anterior[1]", footnote: "Anterior" }],
  };
  const draft = [{ marker: 1, text: "Nueva edición" }];
  invokeHandler = async (command) => {
    assert.equal(command, "restore_gtms_editor_field_from_history");
    updateEditorChapterRow("row-1", (row) => ({ ...row, footnotes: { es: draft } }));
    throw new Error("restore failed");
  };
  await restoreEditorFieldHistory(() => {}, "earlier", {
    updateEditorChapterRow, applyEditorSelectionsToProjectState, reconcileDirtyTrackedEditorRows() {},
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");
  const row = state.editorChapter.rows[0];
  assert.deepEqual(row.footnotes.es, draft);
  assert.equal(row.baseFields.es, "Texto[1]");
  assert.equal(row.persistedFields.es, "Texto[1]");
  assert.deepEqual(row.persistedFootnotes.es, [{ marker: 1, text: "Guardada" }]);
  assert.deepEqual(row.baseFootnotes.es, row.persistedFootnotes.es);
});

test("unreview all accepts a chapter containing a settled soft-deleted row", async () => {
  installEditorFixture();
  state.editorChapter.rows.push(...normalizeEditorRows([{
    rowId: "deleted-row",
    lifecycleState: "deleted",
    fields: { es: "deleted text" },
    fieldStates: { es: { reviewed: true, pleaseCheck: true } },
  }]));
  state.editorChapter.activeRowId = "deleted-row";
  state.editorChapter.selectedTargetLanguageCode = "es";
  const dispatch = createTranslateActions(() => {});
  await dispatch("open-editor-unreview-all");
  assert.equal(state.editorChapter.unreviewAllModal.isOpen, true);
  invokeHandler = async (command) => {
    assert.equal(command, "clear_gtms_editor_reviewed_markers");
    return { rowIds: ["row-1", "deleted-row"], chapterBaseCommitSha: "head-unreview" };
  };

  await dispatch("confirm-editor-unreview-all");
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["clear_gtms_editor_reviewed_markers"]);
  assert.equal(state.editorChapter.unreviewAllModal.isOpen, false);
  assert.equal(state.editorChapter.rows[1].lifecycleState, "deleted");
  assert.equal(state.editorChapter.rows[1].fields.es, "deleted text");
  assert.equal(state.editorChapter.rows[1].fieldStates.es.reviewed, false);
  assert.equal(state.editorChapter.rows[1].fieldStates.es.pleaseCheck, true);
});

test("queued writes still reject explicitly targeted deleted rows", () => {
  installEditorFixture();
  state.editorChapter.rows[0].lifecycleState = "deleted";

  assert.throws(() => assertQueuedEditorRowsReady({
    chapterId: "chapter-1",
    rowIds: ["row-1"],
  }), /Refresh or resolve/);
});

test("chapter-wide queued writes still reject unresolved state on active and deleted rows", () => {
  for (const lifecycleState of ["active", "deleted"]) {
    for (const unresolvedState of [
      { freshness: "stale" },
      { freshness: "staleDirty" },
      { freshness: "conflict" },
      { saveStatus: "conflict" },
      { remotelyDeleted: true },
    ]) {
      installEditorFixture();
      Object.assign(state.editorChapter.rows[0], { lifecycleState }, unresolvedState);
      assert.throws(() => assertQueuedEditorRowsReady({
        chapterId: "chapter-1",
        includeAllRows: true,
      }), /Refresh or resolve/);
    }
  }
});

test("unreview all queues behind dirty row text instead of blocking on the save", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
    unreviewAllModal: {
      ...state.editorChapter.unreviewAllModal,
      isOpen: true,
      languageCode: "es",
      status: "idle",
      error: "",
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola editada" },
    fieldStates: { es: { reviewed: true, pleaseCheck: true } },
    saveStatus: "dirty",
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "saved",
        row: {
          rowId: payload.input?.rowId,
          textStyle: "paragraph",
          fields: payload.input?.fields,
          fieldStates: { es: { reviewed: true, pleaseCheck: true } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-row",
      };
    }
    if (command === "clear_gtms_editor_reviewed_markers") {
      return {
        rowIds: ["row-1"],
        chapterBaseCommitSha: "head-unreview",
      };
    }
    if (command === "load_gtms_editor_field_history") {
      return { entries: [] };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await confirmEditorUnreviewAll(() => {}, {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), [
    "update_gtms_editor_row_fields",
    "clear_gtms_editor_reviewed_markers",
  ]);
  assert.equal(state.editorChapter.rows[0].fieldStates.es.reviewed, false);
  assert.equal(state.editorChapter.rows[0].fieldStates.es.pleaseCheck, true);
});

function installReviewedUnreviewAllFixture() {
  installEditorFixture();
  state.editorChapter.rows = normalizeEditorRows([{
    rowId: "row-1",
    textStyle: "paragraph",
    fields: { es: "hola" },
    fieldStates: { es: { reviewed: true, pleaseCheck: true } },
  }]);
  state.editorChapter.unreviewAllModal = {
    ...state.editorChapter.unreviewAllModal,
    isOpen: true,
    languageCode: "es",
  };
  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBackgroundSync",
    run: () => blocker.promise,
  });
  return { blocker, blockerPromise };
}

test("unreview all clears markers and closes the modal while a sync still holds the queue", async () => {
  const { blocker, blockerPromise } = installReviewedUnreviewAllFixture();
  invokeHandler = async (command) => {
    assert.equal(command, "clear_gtms_editor_reviewed_markers");
    return { rowIds: ["row-1"], chapterBaseCommitSha: "head-unreview" };
  };

  await confirmEditorUnreviewAll(() => {});

  assert.deepEqual(invokeLog, []);
  assert.equal(state.editorChapter.unreviewAllModal.isOpen, false);
  assert.deepEqual(state.editorChapter.rows[0].fieldStates.es, { reviewed: false, pleaseCheck: true });
  assert.deepEqual(state.editorChapter.rows[0].persistedFieldStates.es, { reviewed: true, pleaseCheck: true });
  assert.deepEqual([...state.editorChapter.dirtyRowIds], ["row-1"]);

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["clear_gtms_editor_reviewed_markers"]);
  assert.deepEqual(state.editorChapter.rows[0].fieldStates.es, { reviewed: false, pleaseCheck: true });
  assert.deepEqual(state.editorChapter.rows[0].persistedFieldStates.es, { reviewed: false, pleaseCheck: true });
  assert.deepEqual([...state.editorChapter.dirtyRowIds], []);
  assert.equal(state.editorChapter.chapterBaseCommitSha, "head-unreview");
});

test("unreview all puts the markers back when the queued commit fails", async () => {
  const { blocker, blockerPromise } = installReviewedUnreviewAllFixture();
  invokeHandler = async () => {
    throw new Error("clear failed");
  };

  await confirmEditorUnreviewAll(() => {});
  assert.equal(state.editorChapter.rows[0].fieldStates.es.reviewed, false);

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["clear_gtms_editor_reviewed_markers"]);
  assert.equal(state.editorChapter.unreviewAllModal.isOpen, false);
  assert.deepEqual(state.editorChapter.rows[0].fieldStates.es, { reviewed: true, pleaseCheck: true });
  assert.deepEqual([...state.editorChapter.dirtyRowIds], []);
});

test("clear translations stops when a captured row is deleted by an earlier queued operation", async () => {
  installEditorFixture();
  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });
  invokeHandler = async (command) => {
    if (command === "soft_delete_gtms_editor_row") {
      return { lifecycleState: "deleted", wordCounts: {}, chapterBaseCommitSha: "head-delete" };
    }
    if (command === "update_gtms_editor_row_fields_batch") {
      return { rowIds: ["row-1"], wordCounts: {}, chapterBaseCommitSha: "head-clear" };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await softDeleteEditorRow(() => {}, "row-1", null, {
    applyStructuralEditorChange(_render, applyChange) {
      applyChange();
    },
    applyEditorSelectionsToProjectState,
  });
  state.editorChapter.clearTranslationsModal = {
    ...state.editorChapter.clearTranslationsModal,
    isOpen: true,
    step: "confirm",
    selectedLanguageCodes: ["es"],
    status: "idle",
  };
  await confirmEditorClearTranslations(() => {});
  assert.deepEqual(invokeLog, []);

  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["soft_delete_gtms_editor_row"]);
  assert.equal(state.editorChapter.rows[0].lifecycleState, "deleted");
  assert.equal(state.editorChapter.rows[0].fields.es, "hola");
  assert.equal(state.editorChapter.clearTranslationsModal.isOpen, true);
  assert.match(state.editorChapter.clearTranslationsModal.error, /Refresh or resolve/);
});

test("clear translations accepts a chapter with an unrelated settled deleted row", async () => {
  installEditorFixture();
  state.editorChapter.rows.push(...normalizeEditorRows([{
    rowId: "deleted-row",
    lifecycleState: "deleted",
    fields: { es: "deleted text" },
  }]));
  state.editorChapter.clearTranslationsModal = {
    ...state.editorChapter.clearTranslationsModal,
    isOpen: true,
    step: "confirm",
    selectedLanguageCodes: ["es"],
    status: "idle",
  };
  invokeHandler = async (command, payload) => {
    assert.equal(command, "update_gtms_editor_row_fields_batch");
    assert.deepEqual(payload.input.rows.map((row) => row.rowId), ["row-1"]);
    return { rowIds: ["row-1"], wordCounts: {}, chapterBaseCommitSha: "head-clear" };
  };

  await confirmEditorClearTranslations(() => {});
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.equal(invokeLog.length, 1);
  assert.equal(state.editorChapter.rows[0].fields.es, "");
  assert.equal(state.editorChapter.rows[1].fields.es, "deleted text");
  assert.equal(state.editorChapter.rows[1].lifecycleState, "deleted");
  assert.equal(state.editorChapter.clearTranslationsModal.isOpen, false);
});

test("clear translations queues behind dirty row text instead of blocking on the save", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
    clearTranslationsModal: {
      ...state.editorChapter.clearTranslationsModal,
      isOpen: true,
      step: "confirm",
      selectedLanguageCodes: ["es"],
      status: "idle",
      error: "",
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola editada" },
    saveStatus: "dirty",
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "saved",
        row: {
          rowId: payload.input?.rowId,
          textStyle: "paragraph",
          fields: payload.input?.fields,
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-row",
      };
    }
    if (command === "update_gtms_editor_row_fields_batch") {
      return {
        rowIds: payload.input?.rows?.map((row) => row.rowId) ?? [],
        wordCounts: {},
        chapterBaseCommitSha: "head-clear",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await confirmEditorClearTranslations(() => {}, {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), [
    "update_gtms_editor_row_fields",
    "update_gtms_editor_row_fields_batch",
  ]);
  assert.equal(state.editorChapter.rows[0].fields.es, "");
  assert.equal(state.editorChapter.clearTranslationsModal.isOpen, false);
});

test("clear translations clears footnotes, image captions, and images for the selected language", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    rows: normalizeEditorRows([
      {
        rowId: "row-1",
        textStyle: "paragraph",
        fields: { es: "hola" },
        footnotes: { es: [{ marker: 1, text: "nota" }] },
        imageCaptions: { es: "una foto" },
        images: { es: { kind: "url", url: "https://example.com/foto.png" } },
        fieldStates: { es: { reviewed: false, pleaseCheck: false } },
      },
      {
        rowId: "row-2",
        textStyle: "paragraph",
        fields: { es: "" },
        footnotes: { es: [{ marker: 1, text: "nota sin texto" }] },
        fieldStates: { es: { reviewed: false, pleaseCheck: false } },
      },
      {
        rowId: "row-3",
        textStyle: "paragraph",
        fields: { es: "" },
        images: { es: { kind: "url", url: "https://example.com/solo.png" } },
        fieldStates: { es: { reviewed: false, pleaseCheck: false } },
      },
    ]),
    clearTranslationsModal: {
      ...state.editorChapter.clearTranslationsModal,
      isOpen: true,
      step: "confirm",
      selectedLanguageCodes: ["es"],
      status: "idle",
      error: "",
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields_batch") {
      return {
        rowIds: payload.input?.rows?.map((row) => row.rowId) ?? [],
        wordCounts: {},
        chapterBaseCommitSha: "head-clear",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await confirmEditorClearTranslations(() => {}, {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  const batchRows = invokeLog.find(
    (entry) => entry.command === "update_gtms_editor_row_fields_batch",
  )?.payload?.input?.rows;
  assert.deepEqual(batchRows, [
    {
      rowId: "row-1",
      fields: { es: "" },
      footnotes: { es: "" },
      imageCaptions: { es: "" },
      removeImages: ["es"],
    },
    {
      rowId: "row-2",
      fields: {},
      footnotes: { es: "" },
      imageCaptions: {},
      removeImages: [],
    },
    {
      rowId: "row-3",
      fields: {},
      footnotes: {},
      imageCaptions: {},
      removeImages: ["es"],
    },
  ]);
  assert.equal(state.editorChapter.rows[0].fields.es, "");
  assert.deepEqual(state.editorChapter.rows[0].footnotes.es, []);
  assert.equal(state.editorChapter.rows[0].imageCaptions.es, "");
  assert.equal(state.editorChapter.rows[0].images.es, undefined);
  assert.deepEqual(state.editorChapter.rows[1].footnotes.es, []);
  assert.equal(state.editorChapter.rows[2].images.es, undefined);
  assert.equal(state.editorChapter.rows[2].persistedImages.es, undefined);
  assert.equal(state.editorChapter.rows[2].baseImages.es, undefined);
  assert.equal(state.editorChapter.clearTranslationsModal.isOpen, false);
});

test("clear translations stops before batch write when queued row save finds a conflict", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
    clearTranslationsModal: {
      ...state.editorChapter.clearTranslationsModal,
      isOpen: true,
      step: "confirm",
      selectedLanguageCodes: ["es"],
      status: "idle",
      error: "",
    },
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "local edit" },
    saveStatus: "dirty",
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "conflict",
        row: {
          rowId: payload.input?.rowId,
          textStyle: "paragraph",
          fields: { es: "remote edit" },
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        baseFields: { es: "hola" },
        baseFootnotes: {},
        baseImageCaptions: {},
      };
    }
    if (command === "update_gtms_editor_row_fields_batch") {
      throw new Error("clear translations batch should not run after a row conflict");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await confirmEditorClearTranslations(() => {}, {
    updateEditorChapterRow,
    applyEditorSelectionsToProjectState,
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["update_gtms_editor_row_fields"]);
  assert.equal(state.editorChapter.rows[0].freshness, "conflict");
  assert.equal(state.editorChapter.clearTranslationsModal.isOpen, true);
  assert.match(state.editorChapter.clearTranslationsModal.error, /Refresh or resolve/);
});

test("use-remote imported conflict clear queues ahead of ordinary editor writes", async () => {
  installEditorFixture();
  const events = [];
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "local conflict text" },
    persistedFields: { es: "local conflict text" },
    conflictState: {
      baseFields: { es: "base text" },
      baseFootnotes: {},
      baseImageCaptions: {},
      remoteRow: {
        fields: { es: "remote text" },
        footnotes: {},
        imageCaptions: {},
      },
    },
    freshness: "conflict",
    saveStatus: "conflict",
    saveError: "Translation text changed on GitHub.",
    importedConflictKind: "text-conflict",
  };

  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: async () => {
      events.push("blocker:start");
      await blocker.promise;
      events.push("blocker:end");
    },
  });
  const queuedEditorWrite = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "editor:rowText",
    operationType: "localEditorWrite",
    run: async () => {
      events.push("queued-editor:start");
      events.push("queued-editor:end");
    },
  });

  invokeHandler = async (command, payload = {}) => {
    if (command === "clear_gtms_editor_imported_conflict") {
      events.push("clear-conflict");
      assert.equal(payload.input?.rowId, "row-1");
      return null;
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const resolutionPromise = resolveEditorRowConflict(
    () => {},
    "row-1",
    "use-remote",
    { updateEditorChapterRow },
  );

  await Promise.resolve();
  assert.deepEqual(invokeLog, []);
  assert.deepEqual(
    getRepoWriteQueueSnapshot("7:project-1:fixture-project")
      .scopes[0]
      .operations
      .filter((operation) => operation.status === "queued")
      .map((operation) => operation.kind),
    ["editor:clearImportedConflict", "editor:rowText"],
  );

  blocker.resolve(null);
  await Promise.all([blockerPromise, resolutionPromise, queuedEditorWrite]);
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(events, [
    "blocker:start",
    "blocker:end",
    "clear-conflict",
    "queued-editor:start",
    "queued-editor:end",
  ]);
  assert.equal(invokeLog[0].command, "clear_gtms_editor_imported_conflict");
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
  assert.equal(state.editorChapter.rows[0].conflictState, null);
  assert.equal(getRepoInvalidations().at(-1)?.metadata?.operation, "clearImportedConflict");
});

test("soft delete row queues while an existing row save is pending", async () => {
  installEditorFixture();
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    saveStatus: "saving",
  };
  const blocker = deferred();
  const blockerPromise = enqueueRepoWrite({
    scope: "7:project-1:fixture-project",
    kind: "testBlocker",
    run: () => blocker.promise,
  });
  invokeHandler = async (command, payload = {}) => {
    if (command === "soft_delete_gtms_editor_row") {
      assert.equal(payload.input?.rowId, "row-1");
      return {
        lifecycleState: "deleted",
        wordCounts: {},
        chapterBaseCommitSha: "head-delete",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await softDeleteEditorRow(() => {}, "row-1", null, {
    applyStructuralEditorChange(_render, applyChange) {
      applyChange();
    },
    applyEditorSelectionsToProjectState,
  });

  assert.deepEqual(invokeLog, []);
  blocker.resolve(null);
  await blockerPromise;
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), ["soft_delete_gtms_editor_row"]);
  assert.equal(state.editorChapter.rows[0].lifecycleState, "deleted");
});

test("target language manager queues after dirty row saves", async () => {
  installEditorFixture();
  state.auth = {
    ...state.auth,
    session: {
      sessionToken: "session-token",
    },
  };
  state.editorChapter = {
    ...state.editorChapter,
    dirtyRowIds: new Set(["row-1"]),
  };
  state.editorChapter.rows[0] = {
    ...state.editorChapter.rows[0],
    fields: { es: "hola editada" },
    saveStatus: "dirty",
  };
  state.targetLanguageManager = {
    isOpen: true,
    status: "idle",
    error: "",
    chapterId: "chapter-1",
    languages: [
      { code: "es", name: "Spanish" },
      { code: "fr", name: "French" },
    ],
    isPickerOpen: false,
    pickerSelectedLanguageCode: "",
    pickerScrollTop: 0,
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields") {
      return {
        status: "saved",
        row: {
          rowId: payload.input?.rowId,
          textStyle: "paragraph",
          fields: payload.input?.fields,
          fieldStates: { es: { reviewed: false, pleaseCheck: false } },
        },
        wordCounts: {},
        chapterBaseCommitSha: "head-row",
      };
    }
    if (command === "update_gtms_chapter_languages") {
      return {
        languages: payload.input?.languages ?? [],
        selectedSourceLanguageCode: "es",
        selectedTargetLanguageCode: "fr",
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await submitTargetLanguageManager(() => {}, {
    applyChapterMetadataToState() {},
    flushDirtyEditorRows: (render, options) => flushDirtyEditorRows(
      render,
      {
        updateEditorChapterRow,
        applyEditorSelectionsToProjectState,
      },
      options,
    ),
    reloadSelectedChapterEditorData() {},
  });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");

  assert.deepEqual(invokeLog.map((entry) => entry.command), [
    "update_gtms_editor_row_fields",
    "update_gtms_chapter_languages",
  ]);
  assert.deepEqual(invokeLog[1].payload.input.languages.map((language) => language.code), ["es", "fr"]);
  assert.equal(state.targetLanguageManager.isOpen, false);
});

test("a failed access check retains dirty row text and a later save persists it", async () => {
  installEditorFixture();
  state.auth.session = { login: "owner", sessionToken: "stale-token" };
  state.editorChapter.dirtyRowIds = new Set(["row-1"]);
  state.editorChapter.rows[0].fields.es = "latest translation";
  state.editorChapter.rows[0].saveStatus = "dirty";
  let available = false;
  let commits = 0;
  invokeHandler = async (command, payload) => {
    if (command !== "update_gtms_editor_row_fields") return null;
    if (!available) throw 'ACCESS_VERIFICATION_FAILED:{"category":"snapshot_storage"}';
    commits += 1;
    return {
      status: "saved", row: { rowId: "row-1", textStyle: "paragraph", fields: payload.input.fields },
      wordCounts: {}, chapterBaseCommitSha: "head-2",
    };
  };
  const operations = { updateEditorChapterRow, applyEditorSelectionsToProjectState };
  await flushDirtyEditorRows(() => {}, operations);
  assert.equal(state.editorChapter.rows[0].fields.es, "latest translation");
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "hola");
  assert.equal(state.editorChapter.rows[0].saveStatus, "error");
  assert.equal(commits, 0);
  available = true;
  await flushDirtyEditorRows(() => {}, operations);
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "latest translation");
  assert.equal(state.editorChapter.rows[0].saveStatus, "idle");
  assert.equal(commits, 1);
});

test("a style save recovers its expired native session before committing once", async () => {
  installEditorFixture();
  state.auth.session = { login: "owner", sessionToken: "stale-token" };
  let nativeToken = "stale-token";
  let commits = 0;
  invokeHandler = async (command, payload) => {
    if (command === "refresh_broker_auth_session") return { login: "owner", sessionToken: "fresh-token" };
    if (command === "save_broker_auth_session") { nativeToken = payload.session.sessionToken; return; }
    if (command !== "update_gtms_editor_row_text_style") return null;
    if (nativeToken === "stale-token") throw "AUTH_RETRY_SAFE:AUTH_REQUIRED:Expired";
    commits += 1;
    return { textStyle: payload.input.textStyle, chapterBaseCommitSha: "head-2" };
  };
  await updateEditorRowTextStyle(() => {}, "row-1", "heading1", { updateEditorChapterRow, applyEditorSelectionsToProjectState });
  await waitForRepoWriteQueueIdle("7:project-1:fixture-project");
  assert.equal(commits, 1);
  assert.equal(state.editorChapter.rows[0].textStyle, "heading1");
  assert.equal(state.editorChapter.rows[0].persistedTextStyle, "heading1");
  assert.equal(state.editorChapter.rows[0].textStyleSaveState.error, "");
});

test("a Translate All batch save sends only the translated language and no empty base maps", async () => {
  installEditorFixture();
  state.editorChapter = {
    ...state.editorChapter,
    languages: [{ code: "es", name: "Spanish" }, { code: "vi", name: "Vietnamese" }],
    rows: normalizeEditorRows([
      {
        rowId: "row-1",
        textStyle: "paragraph",
        fields: { es: "hola", vi: "" },
      },
      {
        rowId: "row-2",
        textStyle: "quote",
        fields: { es: "cita", vi: "" },
        attributions: { es: "Autor", vi: "Tác giả" },
      },
    ]),
  };
  updateEditorChapterRow("row-1", (row) => ({ ...row, fields: { ...row.fields, vi: "xin chào" } }));
  updateEditorChapterRow("row-2", (row) => ({ ...row, fields: { ...row.fields, vi: "trích dẫn" } }));
  invokeHandler = async (command, payload = {}) => {
    if (command === "update_gtms_editor_row_fields_batch") {
      return {
        rowIds: payload.input?.rows?.map((row) => row.rowId) ?? [],
        wordCounts: {},
        chapterBaseCommitSha: "head-ai",
        rows: [],
        conflicts: [],
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const saved = await persistEditorRowsBatch(
    () => {},
    [{ rowId: "row-1", languageCode: "vi" }, { rowId: "row-2", languageCode: "vi" }],
    { updateEditorChapterRow, applyEditorSelectionsToProjectState },
    { commitMessage: "AI translate 2 rows to Vietnamese", waitForDurable: true },
  );

  assert.equal(saved, true);
  assert.deepEqual(invokeLog.map((entry) => entry.command), ["update_gtms_editor_row_fields_batch"]);
  const [plainRow, quoteRow] = invokeLog[0].payload.input.rows;
  // The source is never sent, so the backend has nothing to clear it with.
  assert.deepEqual(plainRow.fields, { vi: "xin chào" });
  // An empty base map would push the row into the backend's three-way merge.
  assert.equal("baseAttributions" in plainRow, false);
  assert.equal("baseFields" in plainRow, false);
  // A saved attribution still carries its base for conflict detection.
  assert.deepEqual(quoteRow.fields, { vi: "trích dẫn" });
  assert.deepEqual(quoteRow.attributions, { vi: "Tác giả" });
  assert.deepEqual(quoteRow.baseAttributions, { vi: "Tác giả" });
  assert.equal(state.editorChapter.rows[0].fields.es, "hola");
  assert.equal(state.editorChapter.rows[0].persistedFields.vi, "xin chào");
});
