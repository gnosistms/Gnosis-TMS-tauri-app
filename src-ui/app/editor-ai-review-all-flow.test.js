import test from "node:test";
import assert from "node:assert/strict";

globalThis.document = {
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
};
// runtime.js binds window.__TAURI__.core.invoke once at import time, so the
// mock delegates to a swappable handler tests can replace per case.
let invokeHandler = async () => null;
globalThis.window = {
  __TAURI__: {
    core: {
      invoke: (...args) => invokeHandler(...args),
    },
    event: {
      listen: async () => () => {},
    },
  },
  setTimeout() {
    return 1;
  },
  clearTimeout() {},
};

const {
  confirmEditorAiReviewAll,
  continueEditorAiReviewAllPreflight,
  editorAiReviewAllTestApi,
  openEditorAiReviewAllModal,
  updateEditorAiReviewAllMode,
} = await import("./editor-ai-review-all-flow.js");
const {
  createEditorChapterState,
  resetSessionState,
  state,
} = await import("./state.js");

function row(rowId, fields, fieldStates = {}, lifecycleState = "active") {
  return {
    rowId,
    lifecycleState,
    fields,
    persistedFields: { ...fields },
    fieldStates,
    persistedFieldStates: { ...fieldStates },
  };
}

function chapter(overrides = {}) {
  return {
    ...createEditorChapterState(),
    chapterId: "chapter-1",
    selectedSourceLanguageCode: "es",
    selectedTargetLanguageCode: "vi",
    languages: [
      { code: "es", name: "Spanish", role: "source" },
      { code: "vi", name: "Vietnamese", role: "target" },
    ],
    rows: [
      row("row-1", { es: "Uno", vi: "Mot" }, { vi: { reviewed: false, pleaseCheck: false } }),
      row("row-2", { es: "Dos", vi: "Hai" }, { vi: { reviewed: true, pleaseCheck: false } }),
      row("row-3", { es: "Tres", vi: "" }, { vi: { reviewed: false, pleaseCheck: false } }),
      row("row-4", { es: "Cuatro", vi: "Bon" }, { vi: { reviewed: false, pleaseCheck: false } }, "deleted"),
      row("row-5", { es: "Cinco", vi: "Nam" }, { vi: { reviewed: false, pleaseCheck: true } }),
    ],
    ...overrides,
  };
}

test("AI Review All work skips reviewed, empty, and deleted translations", () => {
  const chapterState = chapter();

  assert.deepEqual(
    editorAiReviewAllTestApi.buildEditorAiReviewAllWork(chapterState),
    [
      { rowId: "row-1", languageCode: "vi" },
      { rowId: "row-5", languageCode: "vi" },
    ],
  );
  assert.deepEqual(
    editorAiReviewAllTestApi.buildEditorAiReviewAllWork(chapterState, "grammar", true),
    [
      { rowId: "row-1", languageCode: "vi" },
      { rowId: "row-2", languageCode: "vi" },
      { rowId: "row-5", languageCode: "vi" },
    ],
  );
  assert.deepEqual(
    editorAiReviewAllTestApi.buildEditorAiReviewAllCounts(chapterState),
    {
      languageCode: "vi",
      reviewedCount: 1,
      totalTranslationCount: 3,
      totalCount: 2,
    },
  );
});

test("AI Review All work includes footnote-only and caption-only rows", () => {
  const chapterState = chapter();
  chapterState.rows[2].footnotes = {
    vi: "Chu thich can review",
  };
  chapterState.rows.push({
    ...row("row-6", { es: "Seis", vi: "" }, { vi: { reviewed: false, pleaseCheck: false } }),
    imageCaptions: {
      vi: "Caption needs review",
    },
  });

  assert.deepEqual(
    editorAiReviewAllTestApi.buildEditorAiReviewAllWork(chapterState),
    [
      { rowId: "row-1", languageCode: "vi" },
      { rowId: "row-3", languageCode: "vi" },
      { rowId: "row-5", languageCode: "vi" },
      { rowId: "row-6", languageCode: "vi" },
    ],
  );
  assert.deepEqual(
    editorAiReviewAllTestApi.buildEditorAiReviewAllCounts(chapterState),
    {
      languageCode: "vi",
      reviewedCount: 1,
      totalTranslationCount: 5,
      totalCount: 4,
    },
  );
});


test("AI Review All does not create an empty footnote on rows without one", () => {
  const reviewedRow = row("row-1", { es: "Uno", vi: "Mot" }, { vi: { reviewed: false, pleaseCheck: false } });

  const result = editorAiReviewAllTestApi.applyReviewResultToRow(reviewedRow, "vi", {
    text: "Mot sua",
    footnote: "",
    imageCaption: "",
    reviewed: false,
    pleaseCheck: true,
  });

  assert.equal(result.footnotes.vi, undefined);
  assert.equal(result.persistedFootnotes.vi, undefined);
  assert.equal(result.fields.vi, "Mot sua");
});

test("AI Review All applies a non-empty footnote suggestion", () => {
  const reviewedRow = row("row-1", { es: "Uno", vi: "Mot" }, { vi: { reviewed: false, pleaseCheck: false } });

  const result = editorAiReviewAllTestApi.applyReviewResultToRow(reviewedRow, "vi", {
    text: "Mot sua",
    footnote: "Ghi chu",
    imageCaption: "",
    reviewed: false,
    pleaseCheck: true,
  });

  assert.deepEqual(result.footnotes.vi, [{ marker: 1, text: "Ghi chu" }]);
  assert.deepEqual(result.persistedFootnotes.vi, [{ marker: 1, text: "Ghi chu" }]);
});

test("AI Review All preserves HNHH multi-footnote and non-default marker identity", () => {
  const reviewedRow = {
    ...row(
      "row-1",
      { es: "Source", vi: "Hồn[1], Chiên Con[2], Đấng Đáng Kính[3]." },
      { vi: { reviewed: false, pleaseCheck: false } },
    ),
    footnotes: {
      vi: [
        { marker: 1, text: "Hồn" },
        { marker: 2, text: "Chiên Con" },
        { marker: 3, text: "Đấng Đáng Kính" },
      ],
    },
  };

  const safe = editorAiReviewAllTestApi.safeReviewSuggestionsForRow(reviewedRow, "vi", {
    suggestedText: "Hồn[1], Chiên Con[2], Đấng Đáng Kính Yêu[3].",
    suggestedFootnotes: [{ marker: 3, text: "Đấng Đáng Kính Yêu" }],
    reviewed: false,
  });
  assert.equal(safe.markerIntegrityRejected, false);
  assert.deepEqual(safe.suggestedFootnotes, [
    { marker: 3, text: "Đấng Đáng Kính Yêu" },
  ]);

  const persisted = editorAiReviewAllTestApi.applyReviewResultToRow(reviewedRow, "vi", {
    text: safe.suggestedText,
    footnote: "[1] Hồn\n\n[2] Chiên Con\n\n[3] Đấng Đáng Kính Yêu",
    reviewed: false,
    pleaseCheck: true,
  });
  assert.deepEqual(persisted.footnotes.vi, [
    { marker: 1, text: "Hồn" },
    { marker: 2, text: "Chiên Con" },
    { marker: 3, text: "Đấng Đáng Kính Yêu" },
  ]);

  const markerNineRow = {
    ...reviewedRow,
    fields: { es: "Source", vi: "Con Người[9]" },
    footnotes: { vi: [{ marker: 9, text: "Con Người" }] },
  };
  assert.equal(
    editorAiReviewAllTestApi.safeReviewSuggestionsForRow(markerNineRow, "vi", {
      suggestedFootnotes: [{ marker: 9, text: "Con Người corrected" }],
      reviewed: false,
    }).markerIntegrityRejected,
    false,
  );
});

test("AI Review All rejects missing, reordered, unknown, and duplicate markers", () => {
  const reviewedRow = {
    ...row(
      "row-1",
      { es: "Source", vi: "One[1] Two[2]" },
      { vi: { reviewed: false, pleaseCheck: false } },
    ),
    footnotes: {
      vi: [
        { marker: 1, text: "One" },
        { marker: 2, text: "Two" },
      ],
    },
  };
  const malformed = [
    { suggestedText: "One Two[2]" },
    { suggestedText: "Two[2] One[1]" },
    { suggestedFootnotes: [{ marker: 3, text: "Unknown" }] },
    { suggestedFootnotes: [{ marker: 1, text: "First" }, { marker: 1, text: "Again" }] },
  ];

  for (const payload of malformed) {
    const safe = editorAiReviewAllTestApi.safeReviewSuggestionsForRow(reviewedRow, "vi", {
      ...payload,
      reviewed: false,
    });
    assert.equal(safe.markerIntegrityRejected, true);
    assert.equal(safe.suggestedText, "");
    assert.deepEqual(safe.suggestedFootnotes, []);
    assert.equal(safe.reviewed, false);
    assert.equal(safe.pleaseCheck, true);
  }
});

test("AI Review All opens preflight and carries the selected row scope to configuration", () => {
  resetSessionState();
  state.editorChapter = chapter();

  openEditorAiReviewAllModal(() => {});

  assert.equal(state.editorChapter.aiReviewAllModal.isOpen, true);
  assert.equal(state.editorChapter.aiReviewAllModal.step, "preflight");
  assert.equal(state.editorChapter.aiReviewAllModal.languageCode, "vi");
  assert.equal(state.editorChapter.aiReviewAllModal.reviewedCount, 1);
  assert.equal(state.editorChapter.aiReviewAllModal.totalTranslationCount, 3);

  continueEditorAiReviewAllPreflight(() => {}, true);
  assert.equal(state.editorChapter.aiReviewAllModal.step, "configure");
  assert.equal(state.editorChapter.aiReviewAllModal.includeReviewed, true);
  assert.equal(state.editorChapter.aiReviewAllModal.totalCount, 3);

  openEditorAiReviewAllModal(() => {});
  continueEditorAiReviewAllPreflight(() => {}, false);
  assert.equal(state.editorChapter.aiReviewAllModal.step, "configure");
  assert.equal(state.editorChapter.aiReviewAllModal.includeReviewed, false);
  assert.equal(state.editorChapter.aiReviewAllModal.totalCount, 2);
});

test("AI Review All mode update is exclusive and normalizes unknown values", () => {
  resetSessionState();
  state.editorChapter = chapter({
    aiReviewAllModal: {
      ...createEditorChapterState().aiReviewAllModal,
      isOpen: true,
      step: "configure",
      reviewMode: "grammar",
    },
  });

  updateEditorAiReviewAllMode(() => {}, "meaning");
  assert.equal(state.editorChapter.aiReviewAllModal.reviewMode, "meaning");

  updateEditorAiReviewAllMode(() => {}, "anything");
  assert.equal(state.editorChapter.aiReviewAllModal.reviewMode, "grammar");
});

test("AI Review All enters preparing review state before startup checks finish", async () => {
  resetSessionState();
  state.editorChapter = chapter({
    aiReviewAllModal: {
      ...createEditorChapterState().aiReviewAllModal,
      isOpen: true,
      step: "configure",
      reviewMode: "meaning",
    },
    rows: [
      { ...row("row-1", { es: "Uno", vi: "Mot" }, { vi: { reviewed: false, pleaseCheck: false } }), freshness: "stale" },
      row("row-2", { es: "Dos", vi: "Hai" }, { vi: { reviewed: false, pleaseCheck: false } }),
    ],
  });
  let renderCount = 0;

  const run = confirmEditorAiReviewAll(() => {
    renderCount += 1;
  });

  assert.equal(state.editorChapter.aiReviewAllModal.step, "reviewing");
  assert.equal(state.editorChapter.aiReviewAllModal.status, "preparing");
  assert.equal(state.editorChapter.aiReviewAllModal.reviewMode, "meaning");
  assert.equal(state.editorChapter.aiReviewAllModal.completedCount, 0);
  assert.equal(state.editorChapter.aiReviewAllModal.totalCount, 2);
  assert.deepEqual(state.editorChapter.aiReviewAllModal.languageProgress, {
    vi: { completedCount: 0, totalCount: 2 },
  });
  assert.equal(renderCount, 1);

  await run;

  assert.equal(state.editorChapter.aiReviewAllModal.step, "configure");
  assert.equal(state.editorChapter.aiReviewAllModal.status, "idle");
  assert.equal(state.editorChapter.aiReviewAllModal.error, "Refresh or resolve the file before running AI Review.");
});

function setupReviewRunProjectContext() {
  state.teams = [{ id: "team-1", installationId: 7, membershipRole: "owner" }];
  state.selectedTeamId = "team-1";
  state.projects = [{ id: "proj-1", name: "repo-1", chapters: [{ id: "chapter-1", title: "Chapter 1" }] }];
}

function reviewBatchChapter() {
  return chapter({
    rows: [
      row("row-a", { es: "Uno", vi: "Mot" }, { vi: { reviewed: false, pleaseCheck: false } }),
      row("row-b", { es: "Dos", vi: "Hai" }, { vi: { reviewed: false, pleaseCheck: false } }),
      row("row-c", { es: "Tres", vi: "Ba" }, { vi: { reviewed: false, pleaseCheck: false } }),
    ],
    aiReviewAllModal: {
      ...createEditorChapterState().aiReviewAllModal,
      isOpen: true,
      step: "configure",
      reviewMode: "grammar",
    },
  });
}

function reviewBatchOperations(overrides = {}) {
  return {
    updateEditorChapterRow: (rowId, updater) => {
      state.editorChapter = {
        ...state.editorChapter,
        rows: state.editorChapter.rows.map((candidate) =>
          candidate.rowId === rowId ? updater(candidate) : candidate),
      };
    },
    ensureAiReviewAllProviderReady: async () => ({ providerId: "openai", modelId: "gpt-5.5" }),
    ...overrides,
  };
}

test("AI Review All applies each batch response through one batched save, not per row", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  state.editorChapter = reviewBatchChapter();
  const invokedCommands = [];
  invokeHandler = async (command) => {
    invokedCommands.push(command);
    return null;
  };
  const applyBatchCalls = [];

  await confirmEditorAiReviewAll(() => {}, reviewBatchOperations({
    runAiReviewBatch: async (request) => ({
      rows: request.rows.map((requestRow) => ({
        rowId: requestRow.rowId,
        reviewed: requestRow.rowId === "row-b",
        suggestedText: requestRow.rowId === "row-b" ? "" : `fix:${requestRow.rowId}`,
      })),
    }),
    applyAiReviewResultsBatch: async (input) => {
      applyBatchCalls.push(input);
      return {
        languageCode: input.languageCode,
        rows: input.rows.map((inputRow) => ({
          rowId: inputRow.rowId,
          text: inputRow.reviewed
            ? state.editorChapter.rows.find((candidate) => candidate.rowId === inputRow.rowId).fields.vi
            : inputRow.suggestedText,
          footnote: "",
          imageCaption: "",
          reviewed: inputRow.reviewed,
          pleaseCheck: inputRow.pleaseCheck,
          lastUpdate: null,
        })),
        wordCounts: { vi: 42 },
        chapterBaseCommitSha: "abc1234",
      };
    },
  }));

  assert.equal(applyBatchCalls.length, 1);
  assert.equal(applyBatchCalls[0].installationId, 7);
  assert.equal(applyBatchCalls[0].projectId, "proj-1");
  assert.equal(applyBatchCalls[0].repoName, "repo-1");
  assert.equal(applyBatchCalls[0].chapterId, "chapter-1");
  assert.equal(applyBatchCalls[0].languageCode, "vi");
  assert.equal(applyBatchCalls[0].aiModel, "gpt-5.5");
  assert.deepEqual(applyBatchCalls[0].rows, [
    {
      rowId: "row-a",
      suggestedText: "fix:row-a",
      suggestedFootnotes: [],
      suggestedImageCaption: "",
      reviewed: false,
      pleaseCheck: true,
    },
    {
      rowId: "row-b",
      suggestedText: "",
      suggestedFootnotes: [],
      suggestedImageCaption: "",
      reviewed: true,
      pleaseCheck: false,
    },
    {
      rowId: "row-c",
      suggestedText: "fix:row-c",
      suggestedFootnotes: [],
      suggestedImageCaption: "",
      reviewed: false,
      pleaseCheck: true,
    },
  ]);
  assert.equal(invokedCommands.includes("apply_gtms_editor_ai_review_result"), false);

  const rowsById = new Map(state.editorChapter.rows.map((candidate) => [candidate.rowId, candidate]));
  assert.equal(rowsById.get("row-a").fields.vi, "fix:row-a");
  assert.deepEqual(rowsById.get("row-a").fieldStates.vi, { reviewed: false, pleaseCheck: true });
  assert.equal(rowsById.get("row-b").fields.vi, "Hai");
  assert.deepEqual(rowsById.get("row-b").fieldStates.vi, { reviewed: true, pleaseCheck: false });
  assert.equal(rowsById.get("row-c").fields.vi, "fix:row-c");
  assert.deepEqual(state.editorChapter.wordCounts, { vi: 42 });
  assert.equal(state.editorChapter.chapterBaseCommitSha, "abc1234");
  assert.equal(state.editorChapter.aiReviewAllModal.step, "filter-enabled");
});

test("AI Review All rows missing from the batch response fall back to the single-row command", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  state.editorChapter = reviewBatchChapter();
  const singleApplyInputs = [];
  invokeHandler = async (command, args) => {
    if (command === "run_ai_review") {
      return { reviewed: false, suggestedText: "single:row-b" };
    }
    if (command === "apply_gtms_editor_ai_review_result") {
      singleApplyInputs.push(args.input);
      return {
        rowId: args.input.rowId,
        languageCode: args.input.languageCode,
        text: args.input.suggestedText,
        footnote: "",
        imageCaption: "",
        reviewed: args.input.reviewed,
        pleaseCheck: args.input.pleaseCheck,
        lastUpdate: null,
        chapterBaseCommitSha: "def5678",
      };
    }
    return null;
  };
  const applyBatchCalls = [];

  await confirmEditorAiReviewAll(() => {}, reviewBatchOperations({
    runAiReviewBatch: async (request) => ({
      rows: request.rows
        .filter((requestRow) => requestRow.rowId !== "row-b")
        .map((requestRow) => ({
          rowId: requestRow.rowId,
          reviewed: false,
          suggestedText: `fix:${requestRow.rowId}`,
        })),
    }),
    applyAiReviewResultsBatch: async (input) => {
      applyBatchCalls.push(input);
      return {
        languageCode: input.languageCode,
        rows: input.rows.map((inputRow) => ({
          rowId: inputRow.rowId,
          text: inputRow.suggestedText,
          footnote: "",
          imageCaption: "",
          reviewed: inputRow.reviewed,
          pleaseCheck: inputRow.pleaseCheck,
          lastUpdate: null,
        })),
        wordCounts: { vi: 40 },
        chapterBaseCommitSha: "abc1234",
      };
    },
  }));

  assert.equal(applyBatchCalls.length, 1);
  assert.deepEqual(
    applyBatchCalls[0].rows.map((inputRow) => inputRow.rowId),
    ["row-a", "row-c"],
  );
  assert.equal(singleApplyInputs.length, 1);
  assert.equal(singleApplyInputs[0].rowId, "row-b");
  assert.equal(singleApplyInputs[0].suggestedText, "single:row-b");
  assert.equal(singleApplyInputs[0].aiModel, "gpt-5.5");

  const rowsById = new Map(state.editorChapter.rows.map((candidate) => [candidate.rowId, candidate]));
  assert.equal(rowsById.get("row-a").fields.vi, "fix:row-a");
  assert.equal(rowsById.get("row-b").fields.vi, "single:row-b");
  assert.deepEqual(rowsById.get("row-b").fieldStates.vi, { reviewed: false, pleaseCheck: true });
  assert.equal(rowsById.get("row-c").fields.vi, "fix:row-c");
  assert.equal(state.editorChapter.aiReviewAllModal.step, "filter-enabled");
});

test("AI Review All ends in a visible stopped state when every provider call fails", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  state.editorChapter = reviewBatchChapter();
  // A non-transient error keeps the test off the real retry backoff delays;
  // the stopped-state surfacing is identical for any run-ending failure
  // (transient retry timing is covered in editor-ai-batch-pool.test.js).
  invokeHandler = async (command) => {
    if (command === "run_ai_review") {
      throw new Error("The OpenAI request was rejected.");
    }
    return null;
  };

  await confirmEditorAiReviewAll(() => {}, reviewBatchOperations({
    runAiReviewBatch: async () => {
      throw new Error("The OpenAI request was rejected.");
    },
    applyAiReviewResultsBatch: async () => {
      throw new Error("the batched apply must not run when no results arrived");
    },
  }));

  // The closing dialog carries the failure and the zero progress instead of
  // presenting the success copy.
  assert.equal(state.editorChapter.aiReviewAllModal.step, "filter-enabled");
  assert.match(state.editorChapter.aiReviewAllModal.error, /rejected/);
  assert.equal(state.editorChapter.aiReviewAllModal.completedCount, 0);
  assert.equal(state.editorChapter.aiReviewAllModal.totalCount, 3);
});

test("AI Review All runs batches concurrently with capped AI calls and serialized applies", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  // 35 unreviewed rows chunk into batches of 15/15/5.
  const manyRows = Array.from({ length: 35 }, (_, index) => {
    const id = `row-${String(index + 1).padStart(2, "0")}`;
    return row(id, { es: `Src ${id}`, vi: `Cu ${id}` }, { vi: { reviewed: false, pleaseCheck: false } });
  });
  state.editorChapter = chapter({
    rows: manyRows,
    aiReviewAllModal: {
      ...createEditorChapterState().aiReviewAllModal,
      isOpen: true,
      step: "configure",
      reviewMode: "grammar",
    },
  });

  let aiCallsInFlight = 0;
  let maxAiCallsInFlight = 0;
  const enterAiCall = () => {
    aiCallsInFlight += 1;
    maxAiCallsInFlight = Math.max(maxAiCallsInFlight, aiCallsInFlight);
  };
  const exitAiCall = () => {
    aiCallsInFlight -= 1;
  };

  invokeHandler = async (command, args) => {
    if (command === "run_ai_review") {
      enterAiCall();
      exitAiCall();
      return { reviewed: false, suggestedText: `single:${args.request.rowId ?? "row-20"}` };
    }
    if (command === "apply_gtms_editor_ai_review_result") {
      return {
        rowId: args.input.rowId,
        languageCode: args.input.languageCode,
        text: args.input.suggestedText,
        footnote: "",
        imageCaption: "",
        reviewed: args.input.reviewed,
        pleaseCheck: args.input.pleaseCheck,
        lastUpdate: null,
        chapterBaseCommitSha: "def5678",
      };
    }
    return null;
  };

  const batchGates = [];
  const batchCalls = [];
  const applyCalls = [];
  let applying = 0;

  await confirmEditorAiReviewAll(() => {}, reviewBatchOperations({
    runAiReviewBatch: async (request) => {
      enterAiCall();
      batchCalls.push(request.rows.map((requestRow) => requestRow.rowId));
      const gate = {};
      gate.promise = new Promise((resolve) => {
        gate.resolve = resolve;
      });
      batchGates.push(gate);
      if (batchGates.length === 3) {
        // Resolve out of submission order (last batch first), deferred so
        // every mock has attached its await before any gate opens.
        setImmediate(() => {
          batchGates[2].resolve();
          batchGates[0].resolve();
          batchGates[1].resolve();
        });
      }
      await gate.promise;
      exitAiCall();
      return {
        rows: request.rows
          // row-20 is omitted from its batch response to force the
          // single-row fallback while other batches are in flight.
          .filter((requestRow) => requestRow.rowId !== "row-20")
          .map((requestRow) => ({
            rowId: requestRow.rowId,
            reviewed: false,
            suggestedText: `fix:${requestRow.rowId}`,
          })),
      };
    },
    applyAiReviewResultsBatch: async (input) => {
      applying += 1;
      assert.equal(applying, 1, "batched applies must never overlap");
      await new Promise((resolve) => setImmediate(resolve));
      applyCalls.push(input.rows.map((inputRow) => inputRow.rowId));
      applying -= 1;
      return {
        languageCode: input.languageCode,
        rows: input.rows.map((inputRow) => ({
          rowId: inputRow.rowId,
          text: inputRow.suggestedText,
          footnote: "",
          imageCaption: "",
          reviewed: inputRow.reviewed,
          pleaseCheck: inputRow.pleaseCheck,
          lastUpdate: null,
        })),
        wordCounts: { vi: 99 },
        chapterBaseCommitSha: "abc1234",
      };
    },
  }));

  assert.equal(batchCalls.length, 3);
  assert.equal(maxAiCallsInFlight, 3);
  // The last-submitted batch resolved first, so it applies first.
  assert.deepEqual(applyCalls[0], batchCalls[2].filter((rowId) => rowId !== "row-20"));
  assert.equal(applyCalls.length, 3);

  const rowsById = new Map(state.editorChapter.rows.map((candidate) => [candidate.rowId, candidate]));
  for (const currentRow of manyRows) {
    const expected = currentRow.rowId === "row-20" ? /^single:/ : new RegExp(`^fix:${currentRow.rowId}$`);
    assert.match(rowsById.get(currentRow.rowId).fields.vi, expected);
  }
  assert.equal(state.editorChapter.aiReviewAllModal.step, "filter-enabled");
});

const { editorAiReviewContentFingerprint } = await import("./editor-ai-review-request.js");
const { EDITOR_ROW_FILTER_MODE_PLEASE_CHECK } = await import("./editor-filters.js");

function clarityChapter(rows) {
  return chapter({
    rows,
    aiReviewAllModal: {
      ...createEditorChapterState().aiReviewAllModal,
      isOpen: true,
      step: "configure",
      reviewMode: "clarity",
    },
  });
}

function clarityRow(rowId, text, extra = {}) {
  return { ...row(rowId, { es: `Src ${rowId}`, vi: text }, { vi: { reviewed: false, pleaseCheck: false } }), ...extra };
}

function applyBatchPayload(input) {
  return {
    languageCode: input.languageCode,
    rows: input.rows.map((inputRow) => ({
      rowId: inputRow.rowId,
      text: state.editorChapter.rows.find((candidate) => candidate.rowId === inputRow.rowId).fields.vi,
      footnote: "",
      imageCaption: "",
      reviewed: inputRow.reviewed,
      pleaseCheck: inputRow.pleaseCheck,
      commentCount: 1,
      commentsRevision: 1,
      aiClarityFingerprints: { vi: inputRow.commentFingerprint },
      lastUpdate: null,
    })),
    wordCounts: { vi: 10 },
    chapterBaseCommitSha: "abc1234",
  };
}

for (const reviewMode of ["grammar", "clarity", "meaning-comments", "meaning"]) {
  test(`Review all rows includes reviewed rows in the ${reviewMode} batch and fallback saves`, async () => {
    resetSessionState();
    setupReviewRunProjectContext();
    state.editorChapter = reviewBatchChapter();
    const [unreviewed, reviewedInBatch, reviewedInFallback] = state.editorChapter.rows;
    unreviewed.aiClarityFingerprints = { vi: editorAiReviewContentFingerprint(unreviewed, "vi") };
    for (const reviewed of [reviewedInBatch, reviewedInFallback]) {
      reviewed.fieldStates.vi = { reviewed: true, pleaseCheck: false };
      reviewed.persistedFieldStates.vi = { ...reviewed.fieldStates.vi };
    }

    const render = () => {};
    openEditorAiReviewAllModal(render);
    continueEditorAiReviewAllPreflight(render, true);
    updateEditorAiReviewAllMode(render, reviewMode);

    const finding = { reviewed: false, suggestedText: "Correction", comment: "Needs attention" };
    const batchRequests = [];
    const singleRequests = [];
    const saves = [];
    invokeHandler = async (command, args) => {
      if (command === "run_ai_review") {
        singleRequests.push(args.request);
        return finding;
      }
      if (command === "apply_gtms_editor_ai_review_result") {
        saves.push(args.input);
        return applyBatchPayload({ languageCode: args.input.languageCode, rows: [args.input] }).rows[0];
      }
      return null;
    };

    await confirmEditorAiReviewAll(render, reviewBatchOperations({
      runAiReviewBatch: async (request) => {
        batchRequests.push(request);
        return {
          rows: [
            { rowId: unreviewed.rowId, reviewed: true },
            { rowId: reviewedInBatch.rowId, ...finding },
          ],
        };
      },
      applyAiReviewResultsBatch: async (input) => {
        saves.push(...input.rows);
        return applyBatchPayload(input);
      },
    }));

    assert.equal(batchRequests.length, 1);
    assert.equal(batchRequests[0].reviewMode, reviewMode);
    assert.deepEqual(batchRequests[0].rows.map(({ rowId }) => rowId), ["row-a", "row-b", "row-c"]);
    assert.deepEqual(singleRequests.map(({ text }) => text), [reviewedInFallback.fields.vi]);
    assert.deepEqual(
      saves.filter(({ pleaseCheck }) => pleaseCheck).map(({ rowId, reviewed }) => [rowId, reviewed]),
      [["row-b", false], ["row-c", false]],
    );
    assert.equal(state.editorChapter.aiReviewAllModal.step, "filter-enabled");
    assert.equal(state.editorChapter.aiReviewAllModal.includeReviewed, true);
    assert.equal(state.editorChapter.aiReviewAllModal.completedCount, 3);
  });
}

test("AI Review All mode update accepts the clarity check", () => {
  resetSessionState();
  state.editorChapter = clarityChapter([]);
  updateEditorAiReviewAllMode(() => {}, "grammar");
  updateEditorAiReviewAllMode(() => {}, "clarity");
  assert.equal(state.editorChapter.aiReviewAllModal.reviewMode, "clarity");
});

test("AI Review All clarity check comments on unclear rows, leaves clear rows untouched, and skips unchanged flagged rows", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  const unchangedFlagged = clarityRow("row-d", "Bon");
  unchangedFlagged.aiClarityFingerprints = { vi: editorAiReviewContentFingerprint(unchangedFlagged, "vi") };
  state.editorChapter = clarityChapter([
    clarityRow("row-a", "Mot"),
    clarityRow("row-b", "Hai"),
    clarityRow("row-c", "Ba"),
    unchangedFlagged,
    // Flagged before, then edited: checked again.
    clarityRow("row-e", "Nam", { aiClarityFingerprints: { vi: "stale" } }),
  ]);
  const batchRequests = [];
  const applyBatchCalls = [];
  const singleRequests = [];
  const singleApplyInputs = [];
  invokeHandler = async (command, args) => {
    if (command === "run_ai_review") {
      singleRequests.push(args.request);
      return { suggestedText: "", reviewed: null, comment: "Câu này mơ hồ." };
    }
    if (command === "apply_gtms_editor_ai_review_result") {
      singleApplyInputs.push(args.input);
      return {
        rowId: args.input.rowId,
        languageCode: args.input.languageCode,
        text: "Nam",
        footnote: "",
        imageCaption: "",
        reviewed: args.input.reviewed,
        pleaseCheck: args.input.pleaseCheck,
        commentCount: 2,
        commentsRevision: 3,
        aiClarityFingerprints: { vi: args.input.commentFingerprint },
        lastUpdate: null,
        chapterBaseCommitSha: "def5678",
      };
    }
    return null;
  };

  await confirmEditorAiReviewAll(() => {}, reviewBatchOperations({
    runAiReviewBatch: async (request) => {
      batchRequests.push(request);
      return {
        rows: request.rows.map((requestRow) => ({
          rowId: requestRow.rowId,
          reviewed: false,
          suggestedText: "",
          comment: requestRow.rowId === "row-b" ? "  “Hai” không rõ nghĩa.  " : "",
        })),
      };
    },
    applyAiReviewResultsBatch: async (input) => {
      applyBatchCalls.push(input);
      return applyBatchPayload(input);
    },
  }));

  // row-d is skipped, and row-e is not adjacent to row-c, so it is checked on
  // its own rather than in a batch with a gap.
  assert.equal(batchRequests.length, 1);
  assert.deepEqual(batchRequests[0].rows.map((requestRow) => requestRow.rowId), ["row-a", "row-b", "row-c"]);
  assert.equal(batchRequests[0].reviewMode, "clarity");
  assert.deepEqual(batchRequests[0].rows.map((requestRow) => requestRow.sourceText), ["", "", ""]);
  assert.equal(batchRequests[0].contextAfter[0].targetText, "Bon");
  assert.equal(singleRequests.length, 1);
  assert.equal(singleRequests[0].rowId, "row-e");
  assert.equal(singleRequests[0].reviewMode, "clarity");
  assert.equal(singleRequests[0].sourceText, "");
  assert.deepEqual(singleRequests[0].rowWindow.map((entry) => entry.targetText), ["Mot", "Hai", "Ba", "Bon", "Nam"]);

  // Only the flagged row is written; the text is never changed.
  const rowB = state.editorChapter.rows.find((candidate) => candidate.rowId === "row-b");
  assert.equal(applyBatchCalls.length, 1);
  assert.deepEqual(applyBatchCalls[0].rows, [{
    rowId: "row-b",
    suggestedText: "",
    suggestedFootnotes: [],
    suggestedImageCaption: "",
    reviewed: false,
    pleaseCheck: true,
    comment: "“Hai” không rõ nghĩa.",
    commentFingerprint: editorAiReviewContentFingerprint(rowB, "vi"),
  }]);
  assert.equal(singleApplyInputs.length, 1);
  assert.equal(singleApplyInputs[0].rowId, "row-e");
  assert.equal(singleApplyInputs[0].suggestedText, "");
  assert.equal(singleApplyInputs[0].pleaseCheck, true);
  assert.equal(singleApplyInputs[0].reviewed, false);
  assert.equal(singleApplyInputs[0].comment, "Câu này mơ hồ.");

  const rowsById = new Map(state.editorChapter.rows.map((candidate) => [candidate.rowId, candidate]));
  assert.equal(rowsById.get("row-b").fields.vi, "Hai");
  assert.deepEqual(rowsById.get("row-b").fieldStates.vi, { reviewed: false, pleaseCheck: true });
  assert.equal(rowsById.get("row-b").commentCount, 1);
  assert.deepEqual(
    rowsById.get("row-b").aiClarityFingerprints,
    { vi: editorAiReviewContentFingerprint(rowB, "vi") },
  );
  assert.deepEqual(rowsById.get("row-a").fieldStates.vi, { reviewed: false, pleaseCheck: false });
  assert.equal(rowsById.get("row-e").commentsRevision, 3);

  const modal = state.editorChapter.aiReviewAllModal;
  assert.equal(modal.step, "filter-enabled");
  assert.equal(modal.reviewMode, "clarity");
  assert.equal(modal.completedCount, 4);
  assert.equal(modal.totalCount, 4);
  assert.equal(modal.flaggedCount, 2);
  assert.equal(state.editorChapter.filters.rowFilterMode, EDITOR_ROW_FILTER_MODE_PLEASE_CHECK);
});

test("AI Review All clarity check that flags nothing writes nothing and leaves the filter alone", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  state.editorChapter = clarityChapter([clarityRow("row-a", "Mot"), clarityRow("row-b", "Hai")]);
  const filterModeBefore = state.editorChapter.filters.rowFilterMode;
  invokeHandler = async () => null;

  await confirmEditorAiReviewAll(() => {}, reviewBatchOperations({
    runAiReviewBatch: async (request) => ({
      rows: request.rows.map((requestRow) => ({ rowId: requestRow.rowId, reviewed: false, comment: "" })),
    }),
    applyAiReviewResultsBatch: async () => {
      throw new Error("a clarity check must not write rows that read clearly");
    },
  }));

  const modal = state.editorChapter.aiReviewAllModal;
  assert.equal(modal.step, "filter-enabled");
  assert.equal(modal.flaggedCount, 0);
  assert.equal(modal.completedCount, 2);
  assert.equal(state.editorChapter.filters.rowFilterMode, filterModeBefore);
});

test("AI Review All clarity check explains when every unreviewed row was already checked", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  const flagged = clarityRow("row-a", "Mot");
  flagged.aiClarityFingerprints = { vi: editorAiReviewContentFingerprint(flagged, "vi") };
  state.editorChapter = clarityChapter([flagged]);

  await confirmEditorAiReviewAll(() => {}, reviewBatchOperations({
    runAiReviewBatch: async () => {
      throw new Error("no AI call expected");
    },
  }));

  assert.equal(state.editorChapter.aiReviewAllModal.step, "configure");
  assert.equal(
    state.editorChapter.aiReviewAllModal.error,
    "Every unreviewed translation was already checked, and none has changed since.",
  );
});

test("meaning comments skip an entirely translator-added row before provider setup", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  const extra = {
    ...row("extra", { es: "  ", vi: "Translator's paragraph." }),
    footnotes: { es: [{ marker: 1, text: "" }], vi: [{ marker: 1, text: "Translator's note." }] },
    imageCaptions: { vi: "Translator's caption." },
  };
  extra.persistedFootnotes = structuredClone(extra.footnotes);
  extra.persistedImageCaptions = { ...extra.imageCaptions };
  state.editorChapter = { ...reviewBatchChapter(), rows: [extra] };
  updateEditorAiReviewAllMode(() => {}, "meaning-comments");
  let providerChecks = 0;
  await confirmEditorAiReviewAll(() => {}, { ensureAiReviewAllProviderReady: () => { providerChecks++; } });
  assert.equal(providerChecks, 0);
  assert.equal(state.editorChapter.aiReviewAllModal.totalCount, 0);
  assert.match(state.editorChapter.aiReviewAllModal.error, /source text to compare/);
  assert.deepEqual(
    editorAiReviewAllTestApi.buildEditorAiReviewAllWork(state.editorChapter, "meaning-comments", true),
    [],
  );
  assert.equal(editorAiReviewAllTestApi.buildEditorAiReviewAllWork(state.editorChapter, "meaning").length, 1);
});

test("AI Review All saves meaning comments without edits and rechecks a batch row whose source changed", async () => {
  resetSessionState();
  editorAiReviewAllTestApi.resetActiveReviewAllRunId();
  setupReviewRunProjectContext();
  const mistranslated = {
    ...row("row-a", { es: "No partirán.", vi: "Họ sẽ đi." }),
    footnotes: { vi: [{ marker: 3, text: "Ghi chú." }] },
    persistedFootnotes: { vi: [{ marker: 3, text: "Ghi chú." }] },
    imageCaptions: { vi: "Chú thích." },
    persistedImageCaptions: { vi: "Chú thích." },
    aiClarityFingerprints: { vi: "earlier-clarity-comment" },
  };
  const edited = row("row-b", { es: "Es opcional.", vi: "Bắt buộc." });
  const clear = row("row-c", { es: "Bien.", vi: "Tốt." });
  state.editorChapter = { ...reviewBatchChapter(), rows: [mistranslated, edited, clear] };
  updateEditorAiReviewAllMode(() => {}, "meaning-comments");

  const comment = "1. «Họ sẽ đi» đảo ngược ý phủ định. Đề xuất «Họ sẽ không đi».";
  const fallbackComment = "1. «Bắt buộc» sai nghĩa. Đề xuất «Được phép».";
  const saved = [];
  const requests = [];
  const historyRows = [];
  invokeHandler = async (command, args) => {
    if (command === "load_gtms_editor_field_history") {
      historyRows.push(args.input.rowId);
      return { entries: [] };
    }
    if (command === "run_ai_review") {
      requests.push(args.request);
      return { comment: fallbackComment, suggestedText: "Do not apply" };
    }
    if (command === "apply_gtms_editor_ai_review_result") {
      saved.push(args.input);
      return { ...args.input, commentCount: 1, commentsRevision: 1 };
    }
    return null;
  };

  const operations = reviewBatchOperations({
    runAiReviewBatch: async (request) => {
      requests.push(request);
      operations.updateEditorChapterRow("row-b", (current) => ({
        ...current,
        fields: { ...current.fields, es: "Está permitido." },
      }));
      return {
        rows: [
          { rowId: "row-a", comment, suggestedText: "Do not apply" },
          { rowId: "row-b", comment: "Comment based on the old source" },
          { rowId: "row-c", comment: "", reviewed: true },
        ],
      };
    },
    applyAiReviewResultsBatch: async (input) => {
      saved.push(...input.rows);
      return {
        ...applyBatchPayload(input),
        rows: input.rows.map((entry) => ({
          ...entry,
          text: "Do not apply",
          footnote: "",
          imageCaption: "",
          commentCount: 2,
          commentsRevision: 2,
          aiClarityFingerprints: mistranslated.aiClarityFingerprints,
        })),
      };
    },
  });
  await confirmEditorAiReviewAll(() => {}, operations);

  assert.deepEqual(requests.map((request) => request.reviewMode), ["meaning-comments", "meaning-comments"]);
  assert.deepEqual(requests[0].rows.map((entry) => entry.sourceText), ["No partirán.", "Es opcional.", "Bien."]);
  assert.deepEqual(requests[0].rows[0].footnotes, []);
  assert.equal(requests[0].rows[0].imageCaption, "");
  assert.equal(requests[1].sourceText, "Está permitido.");
  assert.deepEqual(historyRows.sort(), ["row-a", "row-b", "row-c"]);
  assert.deepEqual(saved.map((entry) => [entry.rowId, entry.comment]), [
    ["row-a", comment],
    ["row-b", fallbackComment],
  ]);
  for (const entry of saved) {
    assert.equal(entry.commentKind, "meaning");
    assert.ok(entry.commentFingerprint);
    assert.equal(entry.suggestedText, "");
    assert.deepEqual(entry.suggestedFootnotes, []);
    assert.equal(entry.suggestedImageCaption, "");
    assert.equal(entry.reviewed, false);
    assert.equal(entry.pleaseCheck, true);
  }
  const [flagged, rechecked, untouched] = state.editorChapter.rows;
  assert.deepEqual(flagged.fields, mistranslated.fields);
  assert.deepEqual(flagged.footnotes, mistranslated.footnotes);
  assert.deepEqual(flagged.imageCaptions, mistranslated.imageCaptions);
  assert.deepEqual(flagged.aiClarityFingerprints, mistranslated.aiClarityFingerprints);
  assert.deepEqual(flagged.fieldStates.vi, { reviewed: false, pleaseCheck: true });
  assert.equal(flagged.commentCount, 2);
  assert.equal(rechecked.fields.vi, edited.fields.vi);
  assert.equal(untouched, clear);
  assert.equal(state.editorChapter.aiReviewAllModal.completedCount, 3);
  assert.equal(state.editorChapter.aiReviewAllModal.flaggedCount, 2);
  assert.equal(state.editorChapter.filters.rowFilterMode, EDITOR_ROW_FILTER_MODE_PLEASE_CHECK);
});
