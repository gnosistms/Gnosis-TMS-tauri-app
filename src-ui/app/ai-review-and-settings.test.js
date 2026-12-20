import test from "node:test";
import assert from "node:assert/strict";
import { installMockNavigator } from "../test/mock-navigator.mjs";

const cloneValue = (value) => {
  if (value === undefined) {
    return undefined;
  }

  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value));
};

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

function createSpy() {
  const calls = [];
  const fn = (...args) => {
    calls.push(args);
  };
  fn.calls = calls;
  return fn;
}

const localStorageState = new Map();
const invokeLog = [];
let invokeHandler = async () => null;

const fakeApp = {
  addEventListener() {},
  firstElementChild: null,
  innerHTML: "",
};

const fakeDocument = {
  querySelector(selector) {
    return selector === "#app" ? fakeApp : null;
  },
  querySelectorAll() {
    return [];
  },
  body: {
    append() {},
  },
  documentElement: {
    classList: {
      remove() {},
      toggle() {},
    },
  },
  addEventListener() {},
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

globalThis.document = fakeDocument;
globalThis.performance = {
  now() {
    return 0;
  },
};
globalThis.window = {
  __TAURI__: {
    core: {
      invoke(command, payload = {}) {
        invokeLog.push({
          command,
          payload: cloneValue(payload),
        });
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
  navigator: {
    platform: "MacIntel",
    userAgentData: null,
  },
  setInterval() {
    return 1;
  },
  clearInterval() {},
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
  addEventListener() {},
  removeEventListener() {},
  open() {},
};
installMockNavigator(globalThis.window.navigator);

const {
  createEditorChapterState,
  resetSessionState,
  state,
} = await import("./state.js");
const { queryClient } = await import("./query-client.js");
const { normalizeEditorRows, applyEditorUiState } = await import("./editor-state-flow.js");
const {
  applyEditorAiReview,
  runEditorAiReview,
} = await import("./editor-ai-review-flow.js");
const {
  runEditorAiReview: runEditorAiReviewFacade,
} = await import("./translate-flow.js");
const {
  buildEditorAiTranslateContext,
  runEditorAiTranslate,
  runEditorAiTranslateForContext,
} = await import("./editor-ai-translate-flow.js");
const {
  authorLoginFromAssistantHistoryEntry,
  applyEditorAssistantDraft,
  buildEditorAssistantAlternateLanguageTexts,
  buildEditorAssistantTargetLanguageHistory,
  classifyEditorAssistantTargetHistoryEntry,
  runEditorAiAssistant,
} = await import("./editor-ai-assistant-flow.js");
const {
  applyStoredSelectedTeamAiActionPreferences,
  aiActionControlsAreBusy,
  dismissAiSettingsAboutModal,
  ensureSharedAiActionConfigurationLoaded,
  getAiActionControlsBusyMessage,
  loadAiSettingsPage,
  explainAiModelProbeError,
  loadAiProviderSecret,
  refreshAiSavedProviders,
  saveAiProviderSecret,
  removeAiProviderSecret,
  selectAiProvider,
  updateAiSettingsAboutModalDontShowAgain,
  updateAiActionModel,
  updateAiActionProvider,
  updateAiProviderSecretDraft,
} = await import("./ai-settings-flow.js");
const {
  loadStoredTeamAiActionPreferences,
  loadStoredAiActionPreferences,
  saveStoredAiActionPreferences,
} = await import("./ai-action-preferences.js");
const {
  clearActiveStorageLogin,
  setActiveStorageLogin,
} = await import("./team-storage.js");
const {
  createTeamAiSharedState,
  ensureSelectedTeamAiProviderReady,
  loadSelectedTeamAiState,
  persistSelectedTeamAiActionPreferences,
  reconcileSelectedTeamAiAfterMetadataSync,
  refreshSelectedTeamAiProviderAfterAuthenticationError,
  saveSelectedTeamAiProviderSecret,
} = await import("./team-ai-flow.js");
const { saveStoredTeamAiSnapshot } = await import("./team-ai-storage.js");
const { invoke } = await import("./runtime.js");
const {
  loadSelectedChapterEditorData: loadSelectedChapterEditorDataFlow,
} = await import("./editor-chapter-load-flow.js");
const { reloadSelectedChapterEditorData } = await import("./editor-chapter-reload.js");
const { selectedEditorPreviewLanguageCode } = await import("./editor-preview.js");
const { EDITOR_ROW_FILTER_MODE_HAS_CONFLICT } = await import("./editor-filters.js");
const {
  decryptTeamAiWrappedKey,
  encryptTeamAiPlaintext,
  generateTeamAiMemberKeypair,
} = await import("./team-ai-crypto.js");
const {
  clearStoredAiSettingsAboutDismissed,
  loadStoredAiSettingsAboutDismissed,
} = await import("./ai-settings-preferences.js");
const { pickPreferredAiModelId } = await import("./ai-action-config.js");
const { getNoticeBadgeText } = await import("./status-feedback.js");
const {
  buildEditorDerivedGlossaryModel,
  buildEditorGlossaryModel,
} = await import("./editor-glossary-highlighting.js");
const {
  ensureBatchDerivedGlossaries,
} = await import("./editor-derived-glossary-batch-flow.js");
const {
  buildEditorGlossaryRevisionKey,
} = await import("./editor-derived-glossary-state.js");
const { loadEditorFluencyTone, saveEditorFluencyTone } = await import("./editor-fluency-tone.js");
const { normalizeEditorAiReviewMode } = await import("./editor-ai-review-request.js");
const { currentEditorAiReviewForSelection, editorAiReviewStorageKey, setEditorAiReview, resolveVisibleEditorAiReview } = await import("./editor-ai-review-state.js");
const { resolveVisibleEditorAiTranslateAction } = await import("./editor-ai-translate-state.js");

function rowOneReview(chapter = state.editorChapter) {
  return currentEditorAiReviewForSelection(chapter, "row-1", "vi");
}

function installTranslateFixture(options = {}) {
  const languages = Array.isArray(options.languages) && options.languages.length > 0
    ? options.languages
    : [
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ];
  const selectedSourceLanguageCode = options.selectedSourceLanguageCode ?? "es";
  const selectedTargetLanguageCode = options.selectedTargetLanguageCode ?? "vi";
  const activeLanguageCode = options.activeLanguageCode ?? selectedTargetLanguageCode;
  const fields = {
    es: "Hola",
    vi: "Texto original",
    ...(options.fields && typeof options.fields === "object" ? options.fields : {}),
  };
  const footnotes = {
    es: "",
    vi: "",
    ...(options.footnotes && typeof options.footnotes === "object" ? options.footnotes : {}),
  };
  const imageCaptions = {
    es: "",
    vi: "",
    ...(options.imageCaptions && typeof options.imageCaptions === "object" ? options.imageCaptions : {}),
  };
  resetSessionState();
  state.screen = "translate";
  state.selectedChapterId = "chapter-1";
  state.editorChapter = {
    ...createEditorChapterState(),
    status: "ready",
    chapterId: "chapter-1",
    languages,
    selectedSourceLanguageCode,
    selectedTargetLanguageCode,
    activeRowId: "row-1",
    activeLanguageCode,
    rows: normalizeEditorRows([{
      rowId: "row-1",
      fields,
      footnotes,
      imageCaptions,
      fieldStates: {},
    }]),
  };
}

function expectedAiTranslateContextPayload(options = {}) {
  const sourceLanguageCode = options.sourceLanguageCode ?? "es";
  const targetLanguageCode = options.targetLanguageCode ?? "vi";
  const sourceText = options.sourceText ?? "Hola";
  const targetText = options.targetText ?? "Texto original";
  return {
    sourceLanguageCode,
    targetLanguageCode,
    rowWindow: [{
      rowId: options.rowId ?? "row-1",
      sourceText,
      targetText,
    }],
    alternateLanguageTexts: options.alternateLanguageTexts ?? [],
  };
}

function latestAssistantDraft(rowId = "row-1", targetLanguageCode = "vi", sourceLanguageCode = "es") {
  const thread = state.editorChapter?.assistant?.threadsByKey?.[`${rowId}::${sourceLanguageCode}::${targetLanguageCode}`];
  return thread?.items
    ?.filter((item) => item?.type === "draft-translation")
    ?.at(-1) ?? null;
}

function latestAssistantError(rowId = "row-1", targetLanguageCode = "vi", sourceLanguageCode = "es") {
  const thread = state.editorChapter?.assistant?.threadsByKey?.[`${rowId}::${sourceLanguageCode}::${targetLanguageCode}`];
  return thread?.items
    ?.filter((item) => item?.type === "assistant-error")
    ?.at(-1) ?? null;
}

function createTeamRecord(options = {}) {
  return {
    id: options.teamId ?? "team-1",
    name: options.teamName ?? "Team One",
    githubOrg: options.githubOrg ?? "team-one",
    installationId: options.installationId ?? 42,
    canDelete: options.canDelete === true,
    canManageProjects: true,
    ...(options.membershipRole ? { membershipRole: options.membershipRole } : {}),
    accountType: "Organization",
  };
}

function installSelectedTeam(options = {}) {
  const login = options.login ?? "tester";
  state.selectedTeamId = options.teamId ?? "team-1";
  state.teams = [createTeamRecord(options)];
  state.auth = {
    ...state.auth,
    session: {
      sessionToken: options.sessionToken ?? "broker-session",
      login,
      name: null,
      avatarUrl: null,
    },
  };
  setActiveStorageLogin(login);
}

function createTeamAiSettings(providerId = "openai", modelId = "gpt-5.4-mini") {
  return {
    schemaVersion: 1,
    updatedAt: "2026-04-16T12:00:00.000Z",
    updatedBy: "owner",
    actionPreferences: {
      detailedConfiguration: false,
      unified: { providerId, modelId },
      actions: {},
    },
  };
}

function createTeamAiSecrets(providerId = "openai", keyVersion = 5) {
  return {
    schemaVersion: 1,
    updatedAt: "2026-04-16T12:00:00.000Z",
    updatedBy: "owner",
    providers: {
      openai: null,
      gemini: null,
      claude: null,
      deepseek: null,
      [providerId]: {
        configured: true,
        keyVersion,
        algorithm: "rsa-oaep-sha256-v1",
      },
    },
  };
}

function installReadyTeamAiState(options = {}) {
  state.aiSettings = {
    ...state.aiSettings,
    teamShared: {
      ...createTeamAiSharedState(),
      teamId: options.teamId ?? "team-1",
      status: "ready",
      isOwner: options.isOwner === true,
      settings: options.settings ?? createTeamAiSettings(),
      secrets: options.secrets ?? createTeamAiSecrets(),
      lastInspectedTeamMetadataHeadOid: options.headOid ?? null,
    },
  };
}

test.afterEach(() => {
  queryClient.clear();
  invokeHandler = async () => null;
  invokeLog.length = 0;
  localStorageState.clear();
  clearActiveStorageLogin();
  clearStoredAiSettingsAboutDismissed();
  resetSessionState();
});

async function installFluencyFixture(handler, rowCount = 2) {
  const { applyEditorRegressionFixture } = await import("./editor-regression-fixture.js");
  applyEditorRegressionFixture(state, {
    rowCount, chapterStatus: "ready",
    fieldsByRowId: {
      "fixture-row-0001": { vi: "First" }, "fixture-row-0002": { vi: "Second" },
      "fixture-row-0003": { vi: "Third" }, "fixture-row-0004": { vi: "Fourth" },
    },
  });
  state.editorChapter.aiReviewStorageKey = null;
  saveEditorFluencyTone("direct");
  const calls = [];
  invokeHandler = async (command, { request }) => {
    if (command === "load_ai_provider_secret") return "test-key";
    if (command !== "run_ai_review") return null;
    calls.push(request);
    return handler?.(request, calls.length) ?? { reviewed: true };
  };
  return calls;
}

// The model mock resolves immediately. Let the scheduled lookahead run too.
async function reviewFixtureRow(index, mode = "fluency") {
  state.editorChapter.activeRowId = state.editorChapter.rows[index].rowId;
  await runEditorAiReview(() => {}, mode);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function holdNextProviderCheck() {
  const started = createDeferred();
  const key = createDeferred();
  const original = invokeHandler;
  invokeHandler = (command, payload) => {
    if (command !== "load_ai_provider_secret") return original(command, payload);
    invokeHandler = original;
    started.resolve();
    return key.promise;
  };
  return { started: started.promise, release: () => key.resolve("test-key") };
}

for (const [field, change] of [
  ["source", (row) => { row.fields.es = "Nuevo"; }],
  ["translation", (row) => { row.fields.vi = "Changed"; }],
  ["footnote", (row) => { row.footnotes.vi = "[1] Changed"; }],
  ["caption", (row) => { row.imageCaptions.vi = "Changed"; }],
  ["tone", () => saveEditorFluencyTone("formal")],
  ["glossary", () => {
    state.editorChapter.glossary.matcherModel = buildEditorGlossaryModel({
      sourceLanguage: { code: "es" }, targetLanguage: { code: "vi" }, terms: [],
    });
  }],
]) {
  test(`Fluency discards a prepared result after a change to the ${field}`, async () => {
    const calls = await installFluencyFixture();
    await reviewFixtureRow(0);
    assert.deepEqual(calls.map((request) => request.latestTranslation), ["First", "Second"]);
    change(state.editorChapter.rows[1]);
    await reviewFixtureRow(1);
    assert.equal(calls.length, 3);
    assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").status, "ready");
  });
}

test("Fluency background failures stay hidden and a click retries normally", async () => {
  const calls = await installFluencyFixture((request, call) => {
    if (call === 2) throw new Error("Review service unavailable");
  });
  await reviewFixtureRow(0);
  assert.equal(calls.length, 2);
  assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").status, "idle");
  assert.equal(state.aiReviewMissingKeyModal.isOpen, false);
  await reviewFixtureRow(1);
  assert.equal(calls.length, 3);
  assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").status, "ready");
});

for (const failedPass of [1, 4]) {
  test(`Fluency reports a failure on pass ${failedPass} after a click without restarting the review`, async () => {
    const pending = createDeferred();
    const message = failedPass === 1 ? "429 Too many requests" : "Invalid provider response";
    let passes = 0;
    await installFluencyFixture(({ latestTranslation }) => {
      if (latestTranslation === "First") return { reviewed: true };
      passes++;
      if (passes === failedPass) return pending.promise;
      return { suggestedText: latestTranslation + "!" };
    });
    await reviewFixtureRow(0);
    const click = reviewFixtureRow(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    pending.reject(new Error(message));
    await click;

    const review = currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi");
    assert.equal(passes, failedPass);
    assert.equal(review.status, "error");
    assert.equal(review.error, message);
    assert.equal(state.editorChapter.rows[1].fields.vi, "Second");
    await reviewFixtureRow(1);
    assert.equal(passes, failedPass + 4);
    assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").status, "ready");
  });
}

test("A Fluency failure during the clicked row's provider check is reported once", async () => {
  const pending = createDeferred();
  const calls = await installFluencyFixture((request, call) => call === 2 ? pending.promise : { reviewed: true });
  await reviewFixtureRow(0);
  const check = holdNextProviderCheck();
  const click = reviewFixtureRow(1);
  await check.started;
  pending.reject(new Error("Review service unavailable"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  check.release();
  await click;
  assert.equal(calls.length, 2);
  assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").error, "Review service unavailable");
});

for (const fails of [false, true]) {
  test(`A later click cannot discard a reserved Fluency ${fails ? "error" : "result"} during provider checks`, async () => {
    const pending = createDeferred();
    const calls = await installFluencyFixture((request, call) => call === 2 ? pending.promise : { reviewed: true }, 3);
    await reviewFixtureRow(0);
    const check = holdNextProviderCheck();
    const click = reviewFixtureRow(1);
    await check.started;
    if (fails) {
      pending.reject(new Error("429 Too many requests"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await reviewFixtureRow(2, "grammar");
    if (!fails) pending.resolve({ reviewed: true });
    check.release();
    await click;
    const review = currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi");
    assert.deepEqual(calls.map(({ latestTranslation }) => latestTranslation), ["First", "Second", "Third"]);
    assert.equal(review.status, fails ? "error" : "ready");
    if (fails) assert.equal(review.error, "429 Too many requests");
  });
}

test("Skipping a prepared row stops further passes before the new provider check completes", async () => {
  const pending = createDeferred();
  const calls = await installFluencyFixture((request, call) => call === 2 ? pending.promise : { reviewed: true }, 3);
  await reviewFixtureRow(0);
  const check = holdNextProviderCheck();
  const click = reviewFixtureRow(2);
  await check.started;
  pending.resolve({ suggestedText: "Unused correction" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  check.release();
  await click;
  assert.deepEqual(calls.map(({ latestTranslation }) => latestTranslation), ["First", "Second", "Third"]);
});

test("Skipping a grouped sentence stops its background passes before the new save finishes", async () => {
  const { runSrtGroupAi } = await import("./editor-srt-group-ai-flow.js");
  const { applyEditorRegressionFixture } = await import("./editor-regression-fixture.js");
  const fieldsByRowId = {};
  for (let i = 1; i <= 6; i++) {
    fieldsByRowId[`fixture-row-000${i}`] = { es: i % 2 ? "fragment" : "sentence.", vi: `cue ${i}` };
  }
  applyEditorRegressionFixture(state, { srt: true, rowCount: 6, fieldsByRowId, chapterStatus: "ready" });
  state.editorChapter.srtViewMode = "group-fragments";
  saveEditorFluencyTone("direct");
  const pending = createDeferred();
  const save = createDeferred();
  const calls = [];
  invokeHandler = async (command, { request }) => {
    if (command === "load_ai_provider_secret") return "test-key";
    if (command !== "run_ai_review_batch") return null;
    calls.push(request.rows[0].rowId);
    const second = calls.length === 2;
    if (second) await pending.promise;
    return { rows: request.rows.map(({ rowId }) => ({
      rowId, suggestedText: second ? "Unused revision" : "", reviewed: !second,
    })) };
  };
  const review = (index, flushDirtyEditorRows) => {
    state.editorChapter.activeRowId = state.editorChapter.rows[index].rowId;
    return runSrtGroupAi(() => {}, "fluency", null, { flushDirtyEditorRows, fluencyTone: "direct" });
  };
  await review(0, async () => true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const click = review(4, () => save.promise);
  pending.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  save.resolve(true);
  await click;
  assert.deepEqual(calls, ["fixture-row-0001", "fixture-row-0003", "fixture-row-0005"]);
});

test("A skipped row cannot hold up a click or start another background pass", async () => {
  const pending = createDeferred();
  const calls = await installFluencyFixture(({ latestTranslation }) => {
    if (latestTranslation === "Second") return pending.promise;
  }, 4);
  await reviewFixtureRow(0);
  await reviewFixtureRow(2);
  assert.deepEqual(calls.map((request) => request.latestTranslation), ["First", "Second", "Third"]);
  pending.resolve({ suggestedText: "Stale suggestion" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls.map((request) => request.latestTranslation), ["First", "Second", "Third", "Fourth"]);
});

for (const [label, mode] of [["Grammar", "grammar"], ["Full review", "meaning"]]) {
  test(`${label} on the current row preserves the completed Fluency suggestion for the next row`, async () => {
    const calls = await installFluencyFixture(({ latestTranslation }) =>
      latestTranslation === "Second" ? { suggestedText: "Revised second" } : { reviewed: true });
    await reviewFixtureRow(0);
    await reviewFixtureRow(0, mode);
    assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").status, "idle");
    await reviewFixtureRow(1);
    assert.deepEqual(calls.map(({ reviewMode, latestTranslation }) => [reviewMode, latestTranslation]),
      [["fluency", "First"], ["fluency", "Second"], ["fluency", "Revised second"], [mode, "First"]]);
    assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").suggestedText, "Revised second");
  });

  test(`${label} on the current row lets the next Fluency check finish its passes`, async () => {
    const background = createDeferred();
    const calls = await installFluencyFixture(({ latestTranslation }) => {
      if (latestTranslation === "Second") return background.promise;
    });
    await reviewFixtureRow(0);
    await reviewFixtureRow(0, mode);
    background.resolve({ suggestedText: "Revised second" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls.map(({ latestTranslation }) => latestTranslation), ["First", "Second", "First", "Revised second"]);
    await reviewFixtureRow(1);
    assert.equal(calls.length, 4);
    assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").suggestedText, "Revised second");
  });

  test(`${label} after skipping the prepared row stops unclaimed Fluency passes`, async () => {
    const background = createDeferred();
    const foreground = createDeferred();
    const started = createDeferred();
    const calls = await installFluencyFixture(({ latestTranslation, reviewMode }) => {
      if (latestTranslation === "Second") return background.promise;
      if (reviewMode === mode) {
        started.resolve();
        return foreground.promise;
      }
    }, 3);
    await reviewFixtureRow(0);
    const click = reviewFixtureRow(2, mode);
    await started.promise;
    background.resolve({ suggestedText: "Unused revision" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    foreground.resolve({ reviewed: true });
    await click;

    assert.deepEqual(calls.map(({ reviewMode, latestTranslation }) => [reviewMode, latestTranslation]),
      [["fluency", "First"], ["fluency", "Second"], [mode, "Third"]]);
    assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").status, "idle");
    assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0003", "vi").status, "ready");
  });
}

test("A review immediately after Fluency on the same row does not cancel scheduled preparation", async () => {
  const calls = await installFluencyFixture();
  await runEditorAiReview(() => {}, "fluency");
  await reviewFixtureRow(0, "grammar");
  assert.deepEqual(calls.map(({ reviewMode, latestTranslation }) => [reviewMode, latestTranslation]),
    [["fluency", "First"], ["grammar", "First"], ["fluency", "Second"]]);
  await reviewFixtureRow(1);
  assert.equal(calls.length, 3);
});

test("Focusing and editing the current source leaves the next Fluency check running", async () => {
  const pending = createDeferred();
  const calls = await installFluencyFixture((request, call) => call === 2 ? pending.promise : { reviewed: true });
  await reviewFixtureRow(0);
  state.editorChapter.activeLanguageCode = "es";
  state.editorChapter.rows[0].fields.es = "Edited source";
  pending.resolve({ suggestedText: "Revised second" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls.map(({ latestTranslation }) => latestTranslation), ["First", "Second", "Revised second"]);
  state.editorChapter.activeLanguageCode = "vi";
  await reviewFixtureRow(1);
  assert.equal(calls.length, 3);
  assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").suggestedText, "Revised second");
});

test("Changing the prepared row during another review stops stale Fluency passes", async () => {
  const pending = createDeferred();
  const calls = await installFluencyFixture((request, call) => call === 2 ? pending.promise : { reviewed: true });
  await reviewFixtureRow(0);
  await reviewFixtureRow(0, "grammar");
  state.editorChapter.rows[1].fields.vi = "Changed second";
  pending.resolve({ suggestedText: "Stale suggestion" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await reviewFixtureRow(1);
  assert.deepEqual(calls.map(({ latestTranslation }) => latestTranslation), ["First", "Second", "First", "Changed second"]);
  assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").suggestedText, "");
});

test("A mode switch preserves a Fluency review already taken over by a click", async () => {
  const pending = createDeferred();
  const calls = await installFluencyFixture(({ latestTranslation }) => {
    if (latestTranslation === "Second") return pending.promise;
  }, 3);
  await reviewFixtureRow(0);
  const click = reviewFixtureRow(1);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await reviewFixtureRow(2, "grammar");
  pending.resolve({ suggestedText: "Revised second" });
  await click;
  assert.deepEqual(calls.map((request) => request.latestTranslation), ["First", "Second", "Third", "Revised second"]);
  assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "fixture-row-0002", "vi").suggestedText, "Revised second");
});

test("Rechecking the same row leaves the next prepared result available once", async () => {
  const calls = await installFluencyFixture();
  await reviewFixtureRow(0);
  await reviewFixtureRow(0);
  await reviewFixtureRow(1);
  assert.deepEqual(calls.map((request) => request.latestTranslation), ["First", "Second", "First"]);
  await reviewFixtureRow(1);
  assert.deepEqual(calls.map((request) => request.latestTranslation), ["First", "Second", "First", "Second"]);
});

test("Fluency stops at a blank row and never chains into later rows", async () => {
  const calls = await installFluencyFixture(undefined, 3);
  state.editorChapter.rows[1].fields.vi = " ";
  await reviewFixtureRow(0);
  assert.deepEqual(calls.map((request) => request.latestTranslation), ["First"]);
});

test("Leaving the chapter while Fluency runs prevents further background calls", async () => {
  const pending = createDeferred();
  const calls = await installFluencyFixture(({ latestTranslation }) => {
    if (latestTranslation === "Second") return pending.promise;
  });
  await reviewFixtureRow(0);
  state.screen = "projects";
  state.editorChapter = createEditorChapterState();
  pending.resolve({ suggestedText: "No longer relevant" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls.map((request) => request.latestTranslation), ["First", "Second"]);
  assert.deepEqual(state.editorChapter.aiReviews, {});
});

test("Grammar and Full review never prepare another row", async () => {
  const calls = await installFluencyFixture();
  await reviewFixtureRow(0, "grammar");
  await reviewFixtureRow(0, "meaning");
  assert.deepEqual(calls.map((request) => request.reviewMode), ["grammar", "meaning"]);
});

test("runEditorAiReview opens the missing-key modal when no saved key exists", async () => {
  installTranslateFixture();
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReview(() => {});

  assert.equal(state.aiReviewMissingKeyModal.isOpen, true);
  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    ["load_ai_provider_secret"],
  );
});

test("runEditorAiReview uses the configured provider and model", async () => {
  installTranslateFixture();
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      unified: {
        providerId: "openai",
        modelId: "gpt-5.4-mini",
      },
      actions: {
        ...state.aiSettings.actionConfig.actions,
        review: {
          providerId: "gemini",
          modelId: "gemini-2.0-flash",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.providerId, "gemini");
      return "gm-key";
    }
    if (command === "run_ai_review") {
      if (payload.request.latestTranslation === "Texto revisado") {
        assert.equal(payload.request.text, "Texto revisado");
        return { reviewed: true, suggestedText: "" };
      }
      assert.deepEqual(payload, {
        request: {
          providerId: "gemini",
          modelId: "gemini-2.0-flash",
          reviewMode: "grammar",
          text: "Texto original",
          latestTranslation: "Texto original",
          footnotes: [],
          imageCaption: "",
          sourceText: "Hola",
          sourceFootnotes: [],
          sourceImageCaption: "",
          sourceLanguageCode: "es",
          targetLanguageCode: "vi",
          sourceLanguage: "Spanish",
          targetLanguage: "Vietnamese",
          languageCode: "vi",
          glossaryHints: [],
          qaHints: [],
          alternateLanguageTexts: [],
          rowWindow: [],
          targetLanguageHistory: [],
        },
      });
      return {
        suggestedText: "Texto revisado",
        promptText: "Review prompt for Texto original",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReview(() => {});

  assert.equal(rowOneReview().status, "ready");
  assert.equal(rowOneReview().suggestedText, "Texto revisado");
  assert.equal(rowOneReview().promptText, "Review prompt for Texto original");
});

test("runEditorAiReview keeps provider errors visible on rows with marked footnotes", async () => {
  installTranslateFixture({
    footnotes: { vi: "[9] Note" },
    imageCaptions: { vi: "Caption" },
  });
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "provider-key";
    }
    if (command === "run_ai_review") {
      throw new Error("The AI review changed footnote markers.");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReview(() => {});

  assert.equal(rowOneReview().status, "error");
  assert.equal(rowOneReview().sourceFootnote, "[9] Note");
  assert.equal(rowOneReview().sourceImageCaption, "Caption");
  const visible = resolveVisibleEditorAiReview(
    state.editorChapter,
    "row-1",
    "vi",
    "Texto original",
    "[9] Note",
    "Caption",
  );
  assert.equal(visible.isStale, false);
  assert.match(visible.error, /changed footnote markers/i);
});

test("runEditorAiReview matches the default QA list and sends advisory QA hints", async () => {
  installTranslateFixture({
    footnotes: { vi: "Footnote 123" },
    imageCaptions: { vi: "Caption text" },
  });
  installSelectedTeam({ canDelete: true });
  state.qaLists = [{
    id: "qa-vi",
    qaListId: "qa-vi",
    title: "Vietnamese QA",
    language: { code: "vi", name: "Vietnamese" },
    lifecycleState: "active",
    repoName: "qa-vi-repo",
    terms: [],
  }];

  const matches = [];
  const reviews = [];
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings" || command === "load_team_ai_secrets_metadata") {
      return null;
    }
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "match_gtms_qa_list_terms") {
      matches.push(payload.input);
      if (payload.input.rows[0].footnote !== "Footnote 123") return { rows: [{ rowId: "row-1", hints: [] }] };
      return {
        rows: [{
          rowId: "row-1",
          hints: [{
            term: "\\d+",
            notes: "Spell out numbers.",
            isCaseSensitive: false,
            isRegularExpression: true,
            matches: [{ section: "footnote", text: "123" }],
          }],
        }],
      };
    }
    if (command === "run_ai_review") {
      reviews.push(payload.request);
      if (payload.request.qaHints.length) {
        return { reviewed: false, suggestedFootnotes: [{ marker: 1, text: "Footnote one hundred twenty-three" }] };
      }
      return { suggestedText: "", reviewed: true };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReview(() => {}, "grammar");

  assert.equal(matches.length, 2);
  assert.equal(reviews.length, 2);
  const [matchedInput] = matches;
  const [reviewRequest] = reviews;
  assert.equal(matches[1].rows[0].footnote, "Footnote one hundred twenty-three");
  assert.deepEqual(reviews[1].qaHints, []);
  assert.deepEqual(rowOneReview().suggestedFootnotes, [{ marker: 1, text: "Footnote one hundred twenty-three" }]);
  assert.equal(matchedInput.qaListId, "qa-vi");
  assert.equal(matchedInput.rows[0].text, "Texto original");
  assert.equal(matchedInput.rows[0].footnote, "Footnote 123");
  assert.equal(matchedInput.rows[0].imageCaption, "Caption text");
  assert.equal(reviewRequest.qaHints[0].term, "\\d+");
  assert.equal(reviewRequest.qaHints[0].matches[0].text, "123");
});

test("runEditorAiReview uses the base language QA list for a duplicate target column", async () => {
  installTranslateFixture({
    languages: [
      { code: "es", name: "Spanish" },
      { code: "vi-x-2", baseCode: "vi", name: "Vietnamese 2" },
    ],
    selectedTargetLanguageCode: "vi-x-2",
    activeLanguageCode: "vi-x-2",
    fields: { "vi-x-2": "Ban dich" },
  });
  installSelectedTeam({ canDelete: true });
  state.qaLists = [{
    id: "qa-vi",
    qaListId: "qa-vi",
    title: "Vietnamese QA",
    language: { code: "vi", name: "Vietnamese" },
    lifecycleState: "active",
    repoName: "qa-vi-repo",
    terms: [],
  }];

  let matchedInput = null;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings" || command === "load_team_ai_secrets_metadata") {
      return null;
    }
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "match_gtms_qa_list_terms") {
      matchedInput = payload.input;
      return { rows: [{ rowId: "row-1", hints: [] }] };
    }
    if (command === "run_ai_review") {
      return { suggestedText: "", reviewed: true };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReview(() => {}, "grammar");

  assert.equal(matchedInput.languageCode, "vi");
  assert.equal(matchedInput.rows[0].text, "Ban dich");
});

test("runEditorAiReview translation mode uses the same review request shape as Review All", async () => {
  installTranslateFixture({
    fields: {
      es: "La gnostica habla.",
      vi: "Ban dich hien tai",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["gnostica"],
      targetTerms: ["hoc tro gnosis"],
      notesToTranslators: "Use the spiritual meaning.",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
  };

  let reviewPayload = null;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_review") {
      reviewPayload = payload;
      return {
        suggestedText: "",
        reviewed: true,
        promptText: "translation review prompt",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReview(() => {}, "meaning");

  assert.equal(reviewPayload.request.providerId, "openai");
  assert.equal(reviewPayload.request.modelId, "gpt-6-astra");
  assert.equal(reviewPayload.request.reviewMode, "meaning");
  assert.equal(reviewPayload.request.text, "Ban dich hien tai");
  assert.equal(reviewPayload.request.latestTranslation, "Ban dich hien tai");
  assert.equal(reviewPayload.request.sourceText, "La gnostica habla.");
  assert.equal(reviewPayload.request.sourceLanguageCode, "es");
  assert.equal(reviewPayload.request.targetLanguageCode, "vi");
  assert.equal(reviewPayload.request.sourceLanguage, "Spanish");
  assert.equal(reviewPayload.request.targetLanguage, "Vietnamese");
  assert.equal(reviewPayload.request.languageCode, "vi");
  assert.equal(reviewPayload.request.glossaryHints.length, 1);
  assert.equal(reviewPayload.request.glossaryHints[0].sourceTerm, "gnostica");
  assert.deepEqual(reviewPayload.request.rowWindow, [{
    rowId: "row-1",
    sourceText: "La gnostica habla.",
    targetText: "Ban dich hien tai",
  }]);
  assert.deepEqual(reviewPayload.request.targetLanguageHistory, [{
    revisionNumber: 1,
    sourceType: "unknown",
    sourceLabel: "current_editor_text",
    authorType: "unknown",
    authorName: "",
    authorLogin: "",
    authorEmail: "",
    operationType: "",
    aiModel: "",
    committedAt: "",
    text: "Ban dich hien tai",
  }]);
  assert.equal(rowOneReview().status, "ready");
  assert.equal(rowOneReview().reviewMode, "meaning");
  assert.equal(rowOneReview().reviewed, true);
  assert.equal(rowOneReview().promptText, "translation review prompt");
});

test("translate-flow AI review facade preserves the selected review mode", async () => {
  installTranslateFixture({
    fields: {
      es: "Texto fuente",
      vi: "Ban dich hien tai",
    },
  });

  let reviewPayload = null;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_review") {
      reviewPayload = payload;
      return {
        suggestedText: "",
        reviewed: true,
        promptText: "translation review prompt",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReviewFacade(() => {}, "meaning");

  assert.equal(reviewPayload.request.reviewMode, "meaning");
  assert.equal(rowOneReview().reviewMode, "meaning");
});

test("normalizeEditorAiReviewMode accepts trimmed full-review mode values", () => {
  assert.equal(normalizeEditorAiReviewMode("meaning"), "meaning");
  assert.equal(normalizeEditorAiReviewMode(" meaning "), "meaning");
  assert.equal(normalizeEditorAiReviewMode("grammar"), "grammar");
  assert.equal(normalizeEditorAiReviewMode(""), "grammar");
});

test("runEditorAiReview enters loading state before provider readiness resolves", async () => {
  installTranslateFixture();

  const render = createSpy();
  const providerReady = createDeferred();
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return providerReady.promise;
    }
    if (command === "run_ai_review") {
      return {
        suggestedText: "Texto revisado",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const reviewPromise = runEditorAiReview(render);

  assert.equal(rowOneReview().status, "loading");
  assert.equal(render.calls.length > 0, true);

  providerReady.resolve("oa-key");
  await reviewPromise;

  assert.equal(rowOneReview().status, "ready");
  assert.equal(rowOneReview().suggestedText, "Texto revisado");
});

test("runEditorAiReview completes when the user selects a different row before the response returns", async () => {
  installTranslateFixture();
  state.editorChapter = {
    ...state.editorChapter,
    rows: normalizeEditorRows([
      {
        rowId: "row-1",
        fields: {
          es: "Hola",
          vi: "Texto original",
        },
        fieldStates: {},
      },
      {
        rowId: "row-2",
        fields: {
          es: "Adios",
          vi: "Otro texto",
        },
        fieldStates: {},
      },
    ]),
  };

  const reviewResponse = createDeferred();
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_review") {
      return reviewResponse.promise;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const reviewPromise = runEditorAiReview(() => {});

  assert.equal(rowOneReview().status, "loading");
  assert.equal(rowOneReview().rowId, "row-1");

  state.editorChapter = {
    ...state.editorChapter,
    activeRowId: "row-2",
    activeLanguageCode: "vi",
  };
  reviewResponse.resolve({
    suggestedText: "Texto revisado",
  });
  await reviewPromise;

  assert.equal(state.editorChapter.activeRowId, "row-2");
  assert.equal(rowOneReview().status, "ready");
  assert.equal(rowOneReview().rowId, "row-1");
  assert.equal(rowOneReview().suggestedText, "Texto revisado");

  const visibleForOtherRow = resolveVisibleEditorAiReview(
    state.editorChapter,
    "row-2",
    "vi",
    "Otro texto",
  );
  assert.equal(visibleForOtherRow.status, "idle");

  const visibleForReviewedRow = resolveVisibleEditorAiReview(
    state.editorChapter,
    "row-1",
    "vi",
    "Texto original",
  );
  assert.equal(visibleForReviewedRow.status, "ready");
  assert.equal(visibleForReviewedRow.showSuggestion, true);
});

test("runEditorAiTranslate uses the configured translate action and creates an assistant draft", async () => {
  installTranslateFixture();
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      unified: {
        providerId: "gemini",
        modelId: "gemini-2.0-flash",
      },
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  let persistCount = 0;
  let persistedCommitMetadata = null;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.providerId, "openai");
      return "oa-key";
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload, {
        request: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
          text: "Hola",
          ...expectedAiTranslateContextPayload(),
          sourceLanguage: "Spanish",
          targetLanguage: "Vietnamese",
        },
      });
      return {
        translatedText: "Xin chao",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      persistCount += 1;
      persistedCommitMetadata = arguments[2]?.commitMetadata ?? null;
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(persistCount, 0);
  assert.equal(persistedCommitMetadata, null);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Texto original");
  assert.notEqual(state.editorChapter.rows[0].persistedFields.vi, "Xin chao");
  const draft = latestAssistantDraft();
  assert.equal(draft?.draftTranslationText, "Xin chao");
  assert.equal(draft?.sourceLanguageCode, "es");
  assert.equal(draft?.targetLanguageCode, "vi");
  assert.equal(state.editorChapter.aiTranslate.translate1.status, "idle");
});

test("runEditorAiTranslate auto-applies without waiting for durable row persistence", async () => {
  installTranslateFixture({
    fields: {
      vi: "",
    },
  });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  let persistOptions = null;
  const durableWrite = createDeferred();
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_translation") {
      return {
        translatedText: "Xin chao",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const renderCalls = [];
  const glossarySyncCalls = [];
  const render = (request) => {
    renderCalls.push({
      request,
      status: state.editorChapter?.aiTranslate?.translate1?.status,
      targetText: state.editorChapter?.rows[0]?.fields?.vi,
    });
  };
  await runEditorAiTranslate(render, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    persistEditorRowOnBlur(_render, rowId, options = {}) {
      persistOptions = options;
      if (options.waitForDurable === false) {
        const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
        row.saveStatus = "saving";
        return true;
      }
      return durableWrite.promise;
    },
    syncEditorGlossaryHighlightRowDom(rowId) {
      glossarySyncCalls.push({
        rowId,
        status: state.editorChapter?.aiTranslate?.translate1?.status,
        targetText: state.editorChapter?.rows[0]?.fields?.vi,
      });
    },
  });

  assert.equal(persistOptions?.waitForDurable, false);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Xin chao");
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");
  assert.equal(state.editorChapter.aiTranslate.translate1.status, "idle");
  assert.equal(latestAssistantDraft()?.draftTranslationText, undefined);
  assert.ok(
    renderCalls.some(
      ({ request, status, targetText }) =>
        request?.scope === "translate-visible-rows" &&
        status === "idle" &&
        targetText === "Xin chao",
    ),
  );
  assert.deepEqual(glossarySyncCalls, [{
    rowId: "row-1",
    status: "idle",
    targetText: "Xin chao",
  }]);
});

test("runEditorAiTranslate enters loading state before provider readiness resolves", async () => {
  installTranslateFixture();
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  const render = createSpy();
  const providerReady = createDeferred();
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return providerReady.promise;
    }
    if (command === "run_ai_translation") {
      return {
        translatedText: "Xin chao",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const translationPromise = runEditorAiTranslate(render, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(state.editorChapter.aiTranslate.translate1.status, "loading");
  assert.equal(render.calls.length > 0, true);

  providerReady.resolve("oa-key");
  await translationPromise;

  assert.equal(state.editorChapter.aiTranslate.translate1.status, "idle");
  assert.notEqual(state.editorChapter.rows[0].persistedFields.vi, "Xin chao");
  assert.equal(latestAssistantDraft()?.draftTranslationText, "Xin chao");
});

test("runEditorAiTranslate keeps first-run team AI setup renders scoped to the editor panes", async () => {
  installTranslateFixture();
  installSelectedTeam({ canDelete: false });
  state.aiSettings = {
    ...state.aiSettings,
    teamShared: createTeamAiSharedState(),
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };

  const render = createSpy();
  const providerCacheReady = createDeferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "openai",
            modelId: "gpt-5.4-mini",
          },
          actions: {},
        },
      };
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 5,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 42);
      return null;
    }
    if (command === "load_team_ai_provider_cache") {
      return providerCacheReady.promise;
    }
    if (command === "run_ai_translation") {
      return {
        translatedText: "Xin chao",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const translationPromise = runEditorAiTranslate(render, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  const startupRenderCalls = render.calls.slice();
  assert.equal(state.editorChapter.aiTranslate.translate1.status, "loading");
  assert.equal(startupRenderCalls.length > 0, true);
  assert.equal(
    startupRenderCalls.every(([options]) =>
      options
      && (options.scope === "translate-sidebar" || options.scope === "translate-visible-rows")
    ),
    true,
  );

  providerCacheReady.resolve({
    apiKey: "sk-shared-openai",
    keyVersion: 5,
  });
  await translationPromise;
});

test("runEditorAiTranslate uses the active alternate language as the translation target", async () => {
  installTranslateFixture({
    languages: [
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
      { code: "fr", name: "French" },
    ],
    activeLanguageCode: "fr",
    fields: {
      fr: "Texte original",
    },
  });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  let persistCount = 0;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.providerId, "openai");
      return "oa-key";
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload, {
        request: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
          text: "Hola",
          ...expectedAiTranslateContextPayload({
            targetLanguageCode: "fr",
            targetText: "Texte original",
            alternateLanguageTexts: [{
              languageCode: "vi",
              languageLabel: "Vietnamese",
              text: "Texto original",
            }],
          }),
          sourceLanguage: "Spanish",
          targetLanguage: "French",
        },
      });
      return {
        translatedText: "Bonjour",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      persistCount += 1;
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(persistCount, 0);
  assert.equal(state.editorChapter.rows[0].fields.fr, "Texte original");
  assert.notEqual(state.editorChapter.rows[0].persistedFields.fr, "Bonjour");
  assert.equal(latestAssistantDraft("row-1", "fr")?.draftTranslationText, "Bonjour");
  assert.equal(state.editorChapter.rows[0].fields.vi, "Texto original");
  assert.equal(state.editorChapter.aiTranslate.translate1.status, "idle");
});

test("runEditorAiTranslate sends glossary hints for matched source-language terms", async () => {
  installTranslateFixture({
    fields: {
      es: "La gnostica habla.",
      vi: "",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["gnostica", "gnostico"],
      targetTerms: ["hoc tro gnosis", "cua gnosis"],
      notesToTranslators: "Lien quan den Gnosis",
      footnote: "Chu thich bo sung",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.providerId, "openai");
      return "oa-key";
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload, {
        request: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
          text: "La gnostica habla.",
          ...expectedAiTranslateContextPayload({
            sourceText: "La gnostica habla.",
            targetText: "",
          }),
          sourceLanguage: "Spanish",
          targetLanguage: "Vietnamese",
          glossaryHints: [{
            sourceTerm: "gnostica",
            targetVariants: [{ text: "hoc tro gnosis" }, { text: "cua gnosis" }],
            globalNotes: ["Lien quan den Gnosis"],
            notes: ["Lien quan den Gnosis"],
            footnotes: ["Chu thich bo sung"],
          }],
        },
      });
      return {
        translatedText: "Ban dich",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(state.editorChapter.rows[0].fields.vi, "Ban dich");
  assert.equal(latestAssistantDraft(), null);
});

test("runEditorAiTranslate loads a not-yet-ready chapter glossary before translating", async () => {
  installTranslateFixture({
    fields: {
      es: "La gnostica habla.",
      vi: "",
    },
  });
  installSelectedTeam({ canDelete: true, login: "tester" });
  state.projects = [{
    id: "project-1",
    name: "repo-one",
    chapters: [{
      id: "chapter-1",
      linkedGlossary: { glossaryId: "glossary-1", repoName: "glossary-1" },
    }],
  }];
  state.editorChapter = {
    ...state.editorChapter,
    glossary: {
      status: "loading",
      error: "",
      glossaryId: "glossary-1",
      repoName: "glossary-1",
      title: "",
      sourceLanguage: null,
      targetLanguage: null,
      terms: [],
      matcherModel: null,
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "load_gtms_glossary_editor_data") {
      assert.equal(payload.input.glossaryId, "glossary-1");
      assert.equal(payload.input.repoName, "glossary-1");
      return {
        glossaryId: "glossary-1",
        title: "Glossary",
        sourceLanguage: { code: "es", name: "Spanish" },
        targetLanguage: { code: "vi", name: "Vietnamese" },
        terms: [{
          termId: "t1",
          sourceTerms: ["gnostica", "gnostico"],
          targetTerms: ["hoc tro gnosis", "cua gnosis"],
          notesToTranslators: "Lien quan den Gnosis",
          footnote: "Chu thich bo sung",
        }],
      };
    }
    if (command === "run_ai_translation") {
      return {
        translatedText: "Ban dich",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(
    invokeLog.some((entry) => entry.command === "load_gtms_glossary_editor_data"),
    true,
    "expected AI Translate to load the not-yet-ready chapter glossary before translating",
  );
  const sentRequest = invokeLog.find((entry) => entry.command === "run_ai_translation")?.payload?.request;
  assert.deepEqual(sentRequest?.glossaryHints, [{
    sourceTerm: "gnostica",
    targetVariants: [{ text: "hoc tro gnosis" }, { text: "cua gnosis" }],
    globalNotes: ["Lien quan den Gnosis"],
    notes: ["Lien quan den Gnosis"],
    footnotes: ["Chu thich bo sung"],
  }]);
  assert.equal(state.editorChapter.glossary.status, "ready");
  assert.equal(state.editorChapter.rows[0].fields.vi, "Ban dich");
});

// Shared setup for the pivot-refresh translate tests: chapter source en,
// linked es -> vi glossary (so es is a "pivot" language), a seeded ready
// en -> vi derived entry pivoting through the OLD Spanish text, and the es
// field cleared so an en -> es translate restores it. Returns the operations
// object plus the call-recording arrays.
async function installPivotRefreshTranslateFixture() {
  installTranslateFixture({
    languages: [
      { code: "en", name: "English" },
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ],
    selectedSourceLanguageCode: "en",
    selectedTargetLanguageCode: "es",
    activeLanguageCode: "es",
    fields: {
      en: "Hello",
      es: "Hola vieja",
      vi: "Xin chao",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: { code: "es", name: "Spanish" },
    targetLanguage: { code: "vi", name: "Vietnamese" },
    terms: [{
      termId: "t1",
      sourceTerms: ["hola"],
      targetTerms: ["xin chao"],
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = { ...state.editorChapter, glossary };

  await ensureBatchDerivedGlossaries({
    chapterState: state.editorChapter,
    items: [{ rowId: "row-1", sourceLanguageCode: "en", targetLanguageCode: "vi" }],
    providerId: "openai",
    modelId: "test-model",
    operations: {
      prepareEditorAiTranslatedGlossaryBatch: async (request) => ({
        glossarySourceText: request.glossarySourceText,
        entries: [{ sourceTerm: "Hello", glossarySourceTerm: "hola", targetVariants: ["xin chao"] }],
      }),
    },
  });
  assert.equal(state.editorChapter.derivedGlossariesByRowId["row-1"].status, "ready");
  assert.equal(state.editorChapter.derivedGlossariesByRowId["row-1"].glossarySourceText, "Hola vieja");

  state.editorChapter.rows[0].fields.es = "";
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: { providerId: "openai", modelId: "gpt-5.4-mini" },
      },
    },
  };

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_translation") {
      return { translatedText: "Hola nueva" };
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const refreshPrepareCalls = [];
  const glossarySyncCalls = [];
  const operations = {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
    syncEditorGlossaryHighlightRowDom(rowId) {
      glossarySyncCalls.push(rowId);
    },
    prepareEditorAiTranslatedGlossaryBatch: async (request) => {
      refreshPrepareCalls.push(request);
      return {
        glossarySourceText: request.glossarySourceText,
        entries: [{ sourceTerm: "Hello", glossarySourceTerm: "hola", targetVariants: ["xin chao"] }],
      };
    },
  };
  return { operations, refreshPrepareCalls, glossarySyncCalls };
}

test("runEditorAiTranslate refreshes a stale derived glossary when it restores the glossary's own source-language field", async () => {
  const { operations, refreshPrepareCalls, glossarySyncCalls } =
    await installPivotRefreshTranslateFixture();

  await runEditorAiTranslate(() => {}, "translate1", operations);

  assert.equal(state.editorChapter.rows[0].fields.es, "Hola nueva");
  // The stale en -> vi entry (built from "Hola vieja") was refreshed against
  // the NEW Spanish text, not left stale and not silently dropped.
  assert.equal(refreshPrepareCalls.length, 1);
  assert.equal(refreshPrepareCalls[0].glossarySourceText, "Hola nueva");
  assert.equal(state.editorChapter.derivedGlossariesByRowId["row-1"].status, "ready");
  assert.equal(state.editorChapter.derivedGlossariesByRowId["row-1"].glossarySourceText, "Hola nueva");
  assert.ok(glossarySyncCalls.includes("row-1"));
});

test("runEditorAiTranslateForContext honors suppressDerivedGlossaryRefresh for batch callers", async () => {
  const { operations, refreshPrepareCalls } = await installPivotRefreshTranslateFixture();

  const context = buildEditorAiTranslateContext(state.editorChapter);
  const result = await runEditorAiTranslateForContext(() => {}, "translate1", context, operations, {
    applyMode: "draft",
    autoApplyDraft: true,
    showNotice: false,
    suppressDerivedGlossaryRefresh: true,
  });

  assert.equal(result.ok, true);
  assert.equal(state.editorChapter.rows[0].fields.es, "Hola nueva");
  // The per-row refresh is deferred to the caller (Translate All aggregates
  // it into one run-level call) — no derivation AI call from this path.
  assert.equal(refreshPrepareCalls.length, 0);
});

test("runEditorAiTranslate keeps translated footnotes separate and auto-applies them", async () => {
  installTranslateFixture({
    fields: {
      es: "Hola",
      vi: "",
    },
    footnotes: {
      es: "Nota fuente",
      vi: "",
    },
  });

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_translation") {
      assert.equal(payload.request.text, "Hola");
      assert.equal(payload.request.sourceFootnote, "Nota fuente");
      assert.equal(payload.request.sourceImageCaption, undefined);
      return {
        translatedText: "Xin chao",
        translatedFootnote: "Chu thich dich",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue, contentKind = "field") {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      if (contentKind === "footnote") {
        row.footnotes[languageCode] = nextValue;
      } else if (contentKind === "image-caption") {
        row.imageCaptions[languageCode] = nextValue;
      } else {
        row.fields[languageCode] = nextValue;
      }
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.persistedFootnotes = { ...row.footnotes };
      row.persistedImageCaptions = { ...row.imageCaptions };
      row.saveStatus = "idle";
    },
  });

  assert.equal(state.editorChapter.rows[0].fields.vi, "Xin chao");
  assert.equal(state.editorChapter.rows[0].footnotes.vi, "Chu thich dich");
  assert.equal(latestAssistantDraft(), null);
});

test("runEditorAiTranslate prepares derived glossary hints when the glossary source language differs", async () => {
  installTranslateFixture({
    languages: [
      { code: "en", name: "English" },
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ],
    selectedSourceLanguageCode: "en",
    activeLanguageCode: "vi",
    fields: {
      en: "The inner chamber glows.",
      es: "La camara interior brilla.",
      vi: "",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["camara interior"],
      targetTerms: ["buong noi tam"],
      notesToTranslators: "Dung thuat ngu cua glossary",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "prepare_editor_ai_translated_glossary") {
      assert.deepEqual(payload, {
        request: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
          translationSourceText: "The inner chamber glows.",
          translationSourceLanguage: "English",
          glossarySourceLanguage: "Spanish",
          targetLanguage: "Vietnamese",
          glossarySourceText: "La camara interior brilla.",
          glossaryTerms: [{
            glossarySourceTerms: ["camara interior"],
            targetVariants: [{ text: "buong noi tam" }],
            globalNotes: ["Dung thuat ngu cua glossary"],
            notes: ["Dung thuat ngu cua glossary"],
            footnotes: [],
          }],
        },
      });
      return {
        glossarySourceText: "La camara interior brilla.",
        entries: [{
          sourceTerm: "inner chamber",
          glossarySourceTerm: "camara interior",
          targetVariants: [{ text: "buong noi tam" }],
          globalNotes: ["Dung thuat ngu cua glossary"],
          notes: ["Dung thuat ngu cua glossary"],
          footnotes: [],
        }],
      };
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload, {
        request: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
          text: "The inner chamber glows.",
          ...expectedAiTranslateContextPayload({
            sourceLanguageCode: "en",
            sourceText: "The inner chamber glows.",
            targetText: "",
            alternateLanguageTexts: [{
              languageCode: "es",
              languageLabel: "Spanish",
              text: "La camara interior brilla.",
            }],
          }),
          sourceLanguage: "English",
          targetLanguage: "Vietnamese",
          glossaryHints: [{
            sourceTerm: "inner chamber",
            targetVariants: [{ text: "buong noi tam" }],
            globalNotes: ["Dung thuat ngu cua glossary"],
            notes: ["Dung thuat ngu cua glossary"],
          }],
        },
      });
      return {
        translatedText: "Buong noi tam sang len.",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    [
      "load_ai_provider_secret",
      "prepare_editor_ai_translated_glossary",
      "run_ai_translation",
    ],
  );
  assert.equal(state.editorChapter.rows[0].fields.vi, "Buong noi tam sang len.");
  assert.equal(latestAssistantDraft("row-1", "vi", "en"), null);
  assert.equal(
    state.editorChapter.rows[0].fields.es,
    "La camara interior brilla.",
  );
  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.status,
    "ready",
  );
  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.glossarySourceTextOrigin,
    "row",
  );
});

test("runEditorAiTranslate regenerates derived glossary hints without saving pivot text for drafts", async () => {
  installTranslateFixture({
    languages: [
      { code: "en", name: "English" },
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ],
    selectedSourceLanguageCode: "en",
    activeLanguageCode: "vi",
    fields: {
      en: "The inner chamber now glows brightly.",
      es: "La camara interior brilla.",
      vi: "",
    },
  });
  state.editorChapter.rows[0].persistedFields.en = "The inner chamber glows.";
  state.editorChapter.rows[0].persistedFields.es = "La camara interior brilla.";

  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["camara interior"],
      targetTerms: ["buong noi tam"],
      notesToTranslators: "Dung thuat ngu cua glossary",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "prepare_editor_ai_translated_glossary") {
      assert.equal(payload.request.glossarySourceText, "");
      return {
        glossarySourceText: "La camara interior ahora brilla mas.",
        entries: [{
          sourceTerm: "inner chamber now",
          glossarySourceTerm: "camara interior",
          targetVariants: [{ text: "buong noi tam" }],
          notes: ["Dung thuat ngu cua glossary"],
        }],
      };
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload.request.glossaryHints, [{
        sourceTerm: "inner chamber now",
        targetVariants: [{ text: "buong noi tam" }],
        globalNotes: ["Dung thuat ngu cua glossary"],
        notes: ["Dung thuat ngu cua glossary"],
      }]);
      return {
        translatedText: "Buong noi tam nay sang ro hon.",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.glossarySourceTextOrigin,
    "generated",
  );
  assert.equal(
    state.editorChapter.rows[0].fields.es,
    "La camara interior brilla.",
  );
});

test("runEditorAiTranslateForContext does not overwrite a non-empty glossary-source field in apply mode", async () => {
  installTranslateFixture({
    languages: [
      { code: "en", name: "English" },
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ],
    selectedSourceLanguageCode: "en",
    activeLanguageCode: "vi",
    fields: {
      en: "The inner chamber now glows brightly.",
      es: "La camara interior brilla.",
      vi: "",
    },
  });
  state.editorChapter.rows[0].persistedFields.en = "The inner chamber glows.";
  state.editorChapter.rows[0].persistedFields.es = "La camara interior brilla.";

  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["camara interior"],
      targetTerms: ["buong noi tam"],
      notesToTranslators: "Dung thuat ngu cua glossary",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  let persistCount = 0;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "prepare_editor_ai_translated_glossary") {
      assert.equal(payload.request.glossarySourceText, "");
      return {
        glossarySourceText: "La camara interior ahora brilla mas.",
        entries: [{
          sourceTerm: "inner chamber now",
          glossarySourceTerm: "camara interior",
          targetVariants: [{ text: "buong noi tam" }],
          notes: ["Dung thuat ngu cua glossary"],
        }],
      };
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload.request.glossaryHints, [{
        sourceTerm: "inner chamber now",
        targetVariants: [{ text: "buong noi tam" }],
        globalNotes: ["Dung thuat ngu cua glossary"],
        notes: ["Dung thuat ngu cua glossary"],
      }]);
      return {
        translatedText: "Buong noi tam nay sang ro hon.",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslateForContext(
    () => {},
    "translate1",
    buildEditorAiTranslateContext(),
    {
      updateEditorRowFieldValue(rowId, languageCode, nextValue) {
        const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
        row.fields[languageCode] = nextValue;
        row.saveStatus = "dirty";
      },
      async persistEditorRowOnBlur(_render, rowId) {
        persistCount += 1;
        const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
        row.persistedFields = { ...row.fields };
        row.saveStatus = "idle";
      },
    },
  );

  assert.equal(persistCount, 1);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Buong noi tam nay sang ro hon.");
  assert.equal(state.editorChapter.rows[0].persistedFields.vi, "Buong noi tam nay sang ro hon.");
  assert.equal(state.editorChapter.rows[0].fields.es, "La camara interior brilla.");
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "La camara interior brilla.");
  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.glossarySourceTextOrigin,
    "generated",
  );
});

test("runEditorAiTranslate writes an empty glossary-source field before creating draft translations", async () => {
  installTranslateFixture({
    languages: [
      { code: "en", name: "English" },
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ],
    selectedSourceLanguageCode: "en",
    activeLanguageCode: "vi",
    fields: {
      en: "The inner chamber glows.",
      es: "",
      vi: "",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["camara interior"],
      targetTerms: ["buong noi tam"],
      notesToTranslators: "Dung thuat ngu cua glossary",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  let prepareCount = 0;
  let translateCount = 0;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "prepare_editor_ai_translated_glossary") {
      prepareCount += 1;
      assert.equal(payload.request.glossarySourceText, "");
      return {
        glossarySourceText: "La camara interior brilla.",
        entries: [{
          sourceTerm: "inner chamber",
          glossarySourceTerm: "camara interior",
          targetVariants: [{ text: "buong noi tam" }],
          notes: ["Dung thuat ngu cua glossary"],
        }],
      };
    }
    if (command === "run_ai_translation") {
      translateCount += 1;
      assert.deepEqual(payload.request.glossaryHints, [{
        sourceTerm: "inner chamber",
        targetVariants: [{ text: "buong noi tam" }],
        globalNotes: ["Dung thuat ngu cua glossary"],
        notes: ["Dung thuat ngu cua glossary"],
      }]);
      return {
        translatedText: `Ban dich ${translateCount}`,
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const operations = {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  };

  await runEditorAiTranslate(() => {}, "translate1", operations);
  await runEditorAiTranslate(() => {}, "translate1", operations);

  assert.equal(prepareCount, 1);
  assert.equal(translateCount, 2);
  assert.equal(latestAssistantDraft("row-1", "vi", "en")?.draftTranslationText, "Ban dich 2");
  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.glossarySourceTextOrigin,
    "row",
  );
  assert.equal(
    state.editorChapter.rows[0].fields.es,
    "La camara interior brilla.",
  );
  assert.equal(
    state.editorChapter.rows[0].persistedFields.es,
    "La camara interior brilla.",
  );
  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    [
      "load_ai_provider_secret",
      "prepare_editor_ai_translated_glossary",
      "run_ai_translation",
      "load_ai_provider_secret",
      "run_ai_translation",
    ],
  );
});

test("runEditorAiTranslate preserves a ready derived glossary cache when final translation fails", async () => {
  installTranslateFixture({
    languages: [
      { code: "en", name: "English" },
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ],
    selectedSourceLanguageCode: "en",
    activeLanguageCode: "vi",
    fields: {
      en: "The inner chamber glows.",
      es: "",
      vi: "",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["camara interior"],
      targetTerms: ["buong noi tam"],
      notesToTranslators: "Dung thuat ngu cua glossary",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
    derivedGlossariesByRowId: {
      "row-1": {
        status: "ready",
        error: "",
        requestKey: "cached-req-1",
        translationSourceLanguageCode: "en",
        glossarySourceLanguageCode: "es",
        targetLanguageCode: "vi",
        translationSourceText: "The inner chamber glows.",
        glossarySourceText: "La camara interior brilla.",
        glossarySourceTextOrigin: "generated",
        glossaryRevisionKey: buildEditorGlossaryRevisionKey(glossary),
        entries: [{
          sourceTerm: "inner chamber",
          glossarySourceTerm: "camara interior",
          targetVariants: [{ text: "buong noi tam" }],
          notes: ["Dung thuat ngu cua glossary"],
        }],
        matcherModel: buildEditorDerivedGlossaryModel({
          sourceLanguage: {
            code: "en",
            name: "English",
          },
          targetLanguage: {
            code: "vi",
            name: "Vietnamese",
          },
          glossaryId: "glossary-1",
          repoName: "glossary-1",
          title: "Glossary",
          entries: [{
            sourceTerm: "inner chamber",
            glossarySourceTerm: "camara interior",
            targetVariants: [{ text: "buong noi tam" }],
            notes: ["Dung thuat ngu cua glossary"],
          }],
        }),
      },
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload.request.glossaryHints, [{
        sourceTerm: "inner chamber",
        targetVariants: [{ text: "buong noi tam" }],
        globalNotes: ["Dung thuat ngu cua glossary"],
        notes: ["Dung thuat ngu cua glossary"],
      }]);
      throw new Error("Provider timeout");
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue() {},
    async persistEditorRowOnBlur() {},
  });

  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    ["load_ai_provider_secret", "run_ai_translation"],
  );
  assert.equal(state.editorChapter.aiTranslate.translate1.status, "error");
  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.status,
    "ready",
  );
  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.entries?.[0]?.sourceTerm,
    "inner chamber",
  );
});

test("runEditorAiTranslate saves prepared glossary-source text when draft translation fails", async () => {
  installTranslateFixture({
    languages: [
      { code: "en", name: "English" },
      { code: "es", name: "Spanish" },
      { code: "vi", name: "Vietnamese" },
    ],
    selectedSourceLanguageCode: "en",
    activeLanguageCode: "vi",
    fields: {
      en: "The inner chamber glows.",
      es: "",
      vi: "",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: {
      code: "es",
      name: "Spanish",
    },
    targetLanguage: {
      code: "vi",
      name: "Vietnamese",
    },
    terms: [{
      termId: "t1",
      sourceTerms: ["camara interior"],
      targetTerms: ["buong noi tam"],
      notesToTranslators: "Dung thuat ngu cua glossary",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  let persistCount = 0;
  let persistedCommitMetadata = null;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "prepare_editor_ai_translated_glossary") {
      return {
        glossarySourceText: "La camara interior brilla.",
        entries: [{
          sourceTerm: "inner chamber",
          glossarySourceTerm: "camara interior",
          targetVariants: [{ text: "buong noi tam" }],
          notes: ["Dung thuat ngu cua glossary"],
        }],
      };
    }
    if (command === "run_ai_translation") {
      throw new Error("Provider timeout");
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId, options = {}) {
      persistCount += 1;
      persistedCommitMetadata = options?.commitMetadata ?? null;
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    [
      "load_ai_provider_secret",
      "prepare_editor_ai_translated_glossary",
      "run_ai_translation",
    ],
  );
  assert.equal(state.editorChapter.aiTranslate.translate1.status, "error");
  assert.equal(persistCount, 1);
  assert.deepEqual(persistedCommitMetadata, {
    operation: "ai-translation",
    aiModel: "gpt-5.4-mini",
  });
  assert.equal(state.editorChapter.rows[0].fields.es, "La camara interior brilla.");
  assert.equal(state.editorChapter.rows[0].persistedFields.es, "La camara interior brilla.");
  assert.equal(
    state.editorChapter.derivedGlossariesByRowId["row-1"]?.glossarySourceTextOrigin,
    "row",
  );
});

test("runEditorAiTranslate opens the missing-key modal for the translate action provider", async () => {
  installTranslateFixture();
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate2: {
          providerId: "deepseek",
          modelId: "deepseek-chat",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.providerId, "deepseek");
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate2", {
    updateEditorRowFieldValue() {},
    async persistEditorRowOnBlur() {},
  });

  assert.equal(state.aiReviewMissingKeyModal.isOpen, true);
  assert.equal(state.aiReviewMissingKeyModal.providerId, "deepseek");
});

test("runEditorAiTranslate issues and caches a shared team key before translating", async () => {
  installTranslateFixture();
  installSelectedTeam({ canDelete: false });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };
  installReadyTeamAiState({ secrets: createTeamAiSecrets("openai", 7) });

  const memberKeypair = await generateTeamAiMemberKeypair();
  const issuedWrappedKey = await encryptTeamAiPlaintext("sk-shared-issued", memberKeypair.publicKeyPem);
  let persistCount = 0;

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 42);
      return null;
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 7,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_team_ai_provider_cache") {
      return {
        apiKey: null,
        keyVersion: null,
      };
    }
    if (command === "load_team_ai_member_keypair") {
      return memberKeypair;
    }
    if (command === "issue_team_ai_provider_secret") {
      assert.equal(payload.providerId, "openai");
      assert.equal(payload.installationId, 42);
      assert.equal(payload.orgLogin, "team-one");
      return {
        providerId: "openai",
        keyVersion: 7,
        wrappedKey: issuedWrappedKey,
      };
    }
    if (command === "save_team_ai_provider_cache") {
      assert.deepEqual(payload, {
        installationId: 42,
        providerId: "openai",
        apiKey: "sk-shared-issued",
        keyVersion: 7,
      });
      return null;
    }
    if (command === "run_ai_translation") {
      assert.deepEqual(payload, {
        request: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
          text: "Hola",
          ...expectedAiTranslateContextPayload(),
          sourceLanguage: "Spanish",
          targetLanguage: "Vietnamese",
          installationId: 42,
        },
      });
      return {
        translatedText: "Xin chao tu team",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      persistCount += 1;
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(persistCount, 0);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Texto original");
  assert.equal(latestAssistantDraft()?.draftTranslationText, "Xin chao tu team");
  assert.equal(state.aiReviewMissingKeyModal.isOpen, false);
});

test("runEditorAiTranslate tells members to contact the owner when no shared team key exists", async () => {
  localStorageState.clear();
  installTranslateFixture();
  installSelectedTeam({
    canDelete: false,
    teamName: "Shared Team",
    installationId: 4152,
    login: "member-missing",
  });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        translate2: {
          providerId: "deepseek",
          modelId: "deepseek-chat",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 4152);
      return null;
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: "owner",
        providers: {
          openai: null,
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate2", {
    updateEditorRowFieldValue() {},
    async persistEditorRowOnBlur() {},
  });

  assert.equal(state.aiReviewMissingKeyModal.isOpen, true);
  assert.equal(state.aiReviewMissingKeyModal.providerId, "deepseek");
  assert.equal(state.aiReviewMissingKeyModal.reason, "member_missing");
  assert.equal(state.aiReviewMissingKeyModal.teamName, "Shared Team");
});

test("assistant target history classifies import, AI, current user, and other user revisions", () => {
  assert.equal(
    authorLoginFromAssistantHistoryEntry({
      authorEmail: "12345+octocat@users.noreply.github.com",
    }),
    "octocat",
  );

  assert.deepEqual(
    classifyEditorAssistantTargetHistoryEntry({
      operationType: "import",
      authorName: "tester",
    }, "tester"),
    {
      sourceType: "file_import",
      sourceLabel: "file_import",
      authorType: "current_user",
    },
  );
  assert.deepEqual(
    classifyEditorAssistantTargetHistoryEntry({
      operationType: "ai-translation",
      aiModel: "gpt-5.4",
      authorName: "tester",
    }, "tester"),
    {
      sourceType: "ai_model",
      sourceLabel: "GPT 5.4",
      authorType: "current_user",
    },
  );
  assert.deepEqual(
    classifyEditorAssistantTargetHistoryEntry({
      operationType: "editor-update",
      authorEmail: "tester@users.noreply.github.com",
    }, "tester"),
    {
      sourceType: "current_user",
      sourceLabel: "current_user",
      authorType: "current_user",
    },
  );
  assert.deepEqual(
    classifyEditorAssistantTargetHistoryEntry({
      operationType: "editor-update",
      authorName: "another-editor",
    }, "tester"),
    {
      sourceType: "other_user",
      sourceLabel: "other_user",
      authorType: "other_user",
    },
  );
});

test("assistant target history is oldest-first and collapses an unsaved current user draft into the current-user run", () => {
  const history = buildEditorAssistantTargetLanguageHistory(
    [
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "Human committed draft",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "ai-translation",
        aiModel: "gpt-5.4",
        plainText: "AI draft",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "import",
        plainText: "Imported draft",
      },
    ],
    { targetText: "Unsaved visible draft" },
    "tester",
  );

  assert.deepEqual(
    history.map((entry) => [entry.revisionNumber, entry.sourceType, entry.sourceLabel, entry.text]),
    [
      [1, "file_import", "file_import", "Imported draft"],
      [2, "ai_model", "GPT 5.4", "AI draft"],
      [3, "current_user", "current_user", "Unsaved visible draft"],
    ],
  );
  assert.equal(history[2].operationType, "working-draft");
});

test("assistant target history collapses contiguous provenance runs to the last edit", () => {
  const history = buildEditorAssistantTargetLanguageHistory(
    [
      {
        authorName: "bob",
        authorEmail: "bob@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "Bob edit",
      },
      {
        authorName: "alice",
        authorEmail: "alice@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "Alice second",
      },
      {
        authorName: "alice",
        authorEmail: "alice@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "Alice first",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "User second after AI",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "User first after AI",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "ai-review",
        aiModel: "gpt-5.4",
        plainText: "AI second",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "ai-translation",
        aiModel: "gpt-5.4",
        plainText: "AI first",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "User second before AI",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "editor-update",
        plainText: "User first before AI",
      },
      {
        authorName: "tester",
        authorEmail: "tester@users.noreply.github.com",
        operationType: "import",
        plainText: "Imported draft",
      },
    ],
    { targetText: "Bob edit" },
    "tester",
  );

  assert.deepEqual(
    history.map((entry) => [
      entry.revisionNumber,
      entry.sourceType,
      entry.sourceLabel,
      entry.authorLogin,
      entry.operationType,
      entry.text,
    ]),
    [
      [1, "file_import", "file_import", "tester", "import", "Imported draft"],
      [2, "current_user", "current_user", "tester", "editor-update", "User second before AI"],
      [3, "ai_model", "GPT 5.4", "tester", "ai-review", "AI second"],
      [4, "current_user", "current_user", "tester", "editor-update", "User second after AI"],
      [5, "other_user", "other_user", "alice", "editor-update", "Alice second"],
      [6, "other_user", "other_user", "bob", "editor-update", "Bob edit"],
    ],
  );
});

test("assistant alternate language collection uses unique duplicate column codes", () => {
  const languages = [
    { code: "es", name: "Spanish", baseCode: "es" },
    { code: "zh-Hans", name: "Chinese 1", baseCode: "zh-Hans" },
    { code: "zh-Hans-x-2", name: "Chinese 2", baseCode: "zh-Hans" },
    { code: "zh-Hans-x-3", name: "Chinese 3", baseCode: "zh-Hans" },
  ];
  const row = {
    fields: {
      es: "Fuente actual",
      "zh-Hans": "Chinese first column",
      "zh-Hans-x-2": "Chinese second column",
      "zh-Hans-x-3": "",
    },
  };

  assert.deepEqual(
    buildEditorAssistantAlternateLanguageTexts(row, languages, "es", "zh-Hans"),
    [{
      languageCode: "zh-Hans-x-2",
      languageLabel: "Chinese 2",
      text: "Chinese second column",
    }],
  );
  assert.deepEqual(
    buildEditorAssistantAlternateLanguageTexts(row, languages, "es", "zh-Hans-x-2"),
    [{
      languageCode: "zh-Hans",
      languageLabel: "Chinese 1",
      text: "Chinese first column",
    }],
  );
});

test("runEditorAiAssistant renders a draft when a chat response includes draft translation text", async () => {
  installTranslateFixture({
    fields: {
      es: "Su mision es entregar metodos practicos.",
      vi: "Nhiem vu cua no la trao phuong phap thuc hanh.",
    },
    footnotes: {
      es: "Nota fuente",
    },
    imageCaptions: {
      es: "Caption source",
    },
  });
  state.editorChapter = {
    ...state.editorChapter,
    assistant: {
      ...state.editorChapter.assistant,
      composerDraft: "Please make the translation smoother.",
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        discuss: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.providerId, "openai");
      return "oa-key";
    }
    if (command === "run_ai_assistant_turn") {
      assert.equal(payload.request.kind, "chat");
      assert.equal(payload.request.userMessage, "Please make the translation smoother.");
      assert.equal(payload.request.row.sourceFootnote, "Nota fuente");
      assert.equal(payload.request.row.sourceImageCaption, "Caption source");
      return {
        assistantText: "A smoother version:\n\nMot ban dich muot ma hon.",
        draftTranslationText: "Mot ban dich muot ma hon.",
        promptText: "prompt text",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiAssistant(() => {});

  const draft = latestAssistantDraft();
  assert.equal(draft?.text, "A smoother version:");
  assert.equal(draft?.draftTranslationText, "Mot ban dich muot ma hon.");
  assert.equal(state.editorChapter.rows[0].fields.vi, "Nhiem vu cua no la trao phuong phap thuc hanh.");
});

test("Assistant reviews current target body, numbered footnotes, and caption after edits and clearing", async () => {
  installTranslateFixture({
    fields: { es: "Source body", vi: "Target body[2][7]" },
    footnotes: {
      es: "Source-only note",
      vi: [{ marker: 2, text: "First target note" }, { marker: 7, text: "Second target note" }],
    },
    imageCaptions: { es: "Source caption", vi: "Target caption" },
  });
  const requests = [];
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") return "mock-key";
    if (command === "run_ai_assistant_turn") {
      requests.push(cloneValue(payload.request));
      return { assistantText: "Review complete.", draftTranslationText: null };
    }
    return null;
  };
  const review = async () => {
    state.editorChapter.assistant.composerDraft = "Check spelling and grammar.";
    await runEditorAiAssistant(() => {});
  };
  await review();
  assert.equal(requests[0].row.targetText, "Target body[2][7]");
  assert.deepEqual(requests[0].row.targetFootnotes, [
    { marker: 2, text: "First target note" },
    { marker: 7, text: "Second target note" },
  ]);
  assert.equal(requests[0].row.targetImageCaption, "Target caption");

  const row = state.editorChapter.rows[0];
  row.footnotes.vi = [{ marker: 7, text: "Unsaved revised note" }];
  row.imageCaptions.vi = "Unsaved revised caption";
  await review();
  assert.deepEqual(requests[1].row.targetFootnotes, [{ marker: 7, text: "Unsaved revised note" }]);
  assert.equal(requests[1].row.targetImageCaption, "Unsaved revised caption");
  assert.equal(requests[1].row.targetText, "Target body[2][7]");

  state.editorChapter.rows[0].footnotes.vi = [];
  state.editorChapter.rows[0].imageCaptions.vi = "";
  await review();
  assert.deepEqual(requests[2].row.targetFootnotes, []);
  assert.equal(requests[2].row.targetImageCaption, "");
  assert.equal(state.editorChapter.rows[0].fields.vi, "Target body[2][7]");
});

test("applyEditorAssistantDraft does not wait for durable row persistence", async () => {
  installTranslateFixture();
  state.editorChapter = {
    ...state.editorChapter,
    assistant: {
      ...state.editorChapter.assistant,
      threadsByKey: {
        "row-1::es::vi": {
          rowId: "row-1",
          sourceLanguageCode: "es",
          targetLanguageCode: "vi",
          items: [{
            id: "draft-1",
            type: "draft-translation",
            createdAt: "2026-05-28T12:00:00.000Z",
            text: "A cleaner draft.",
            summary: "Draft translation",
            draftTranslationText: "Xin chao moi",
            details: {
              modelId: "gpt-5.4-mini",
            },
          }],
        },
      },
    },
  };

  let persistOptions = null;
  const durableWrite = createDeferred();
  await applyEditorAssistantDraft(() => {}, "draft-1", {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    persistEditorRowOnBlur(_render, rowId, options = {}) {
      persistOptions = options;
      if (options.waitForDurable === false) {
        const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
        row.saveStatus = "saving";
        return true;
      }
      return durableWrite.promise;
    },
  });

  const thread = state.editorChapter.assistant.threadsByKey["row-1::es::vi"];
  assert.equal(persistOptions?.waitForDurable, false);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Xin chao moi");
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");
  assert.equal(thread.items.find((item) => item.id === "draft-1")?.applyStatus, "applied");
  assert.equal(thread.items.at(-1)?.type, "apply-result");
});

test("clicking an outdated Assistant diff preserves a newer edit to the same field", async () => {
  installTranslateFixture({ fields: { es: "Hola", vi: "A newer edit" } });
  const threadKey = "row-1::es::vi";
  state.editorChapter.assistant.threadsByKey[threadKey] = {
    rowId: "row-1", sourceLanguageCode: "es", targetLanguageCode: "vi",
    items: [{ id: "draft-1", type: "draft-translation", draftTranslationText: "Suggested text", applyStatus: "idle" }],
  };
  const updates = [];
  await applyEditorAssistantDraft(() => {}, "draft-1", {
    updateEditorRowFieldValue: (...args) => updates.push(args),
    persistEditorRowOnBlur: (...args) => updates.push(args),
  }, { threadKey, rowId: "row-1", kind: "field", marker: null, before: "Original text", after: "Suggested text", index: 0 });
  assert.deepEqual(updates, []);
  assert.equal(state.editorChapter.rows[0].fields.vi, "A newer edit");
  assert.equal(latestAssistantDraft().applyStatus, "idle");
});

test("Assistant Apply rejects a draft for a removed footnote before editing the row", async () => {
  installTranslateFixture({
    fields: { es: "Source body", vi: "Target body[2]" },
    footnotes: { vi: [{ marker: 2, text: "Current footnote" }] },
  });
  state.editorChapter.assistant.threadsByKey["row-1::es::vi"] = {
    rowId: "row-1",
    sourceLanguageCode: "es",
    targetLanguageCode: "vi",
    items: [{
      id: "draft-1",
      type: "draft-translation",
      draftTranslationText: "Revised body[2]",
      draftTranslationFootnotes: [{ marker: 7, text: "Draft of the removed footnote" }],
    }],
  };
  const updates = [];
  await applyEditorAssistantDraft(() => {}, "draft-1", {
    updateEditorRowFieldValue: (...args) => updates.push(args),
    persistEditorRowOnBlur: (...args) => updates.push(args),
  });
  const draft = latestAssistantDraft();
  assert.deepEqual(updates, []);
  assert.equal(draft?.applyStatus, "error");
  assert.match(draft?.applyError, /footnote markers must match the current row/);
});

test("runEditorAiAssistant sends loaded target-language history with the assistant request", async () => {
  installTranslateFixture({
    fields: {
      es: "Su mision es entregar metodos practicos.",
      vi: "Human committed draft",
    },
  });
  installSelectedTeam({ canDelete: true, login: "tester" });
  state.projects = [{
    id: "project-1",
    name: "repo-one",
    chapters: [{ id: "chapter-1" }],
  }];
  state.editorChapter = {
    ...state.editorChapter,
    assistant: {
      ...state.editorChapter.assistant,
      composerDraft: "Explain this translation choice.",
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        discuss: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: null,
        providers: {
          openai: null,
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_gtms_editor_field_history") {
      assert.equal(payload.input.installationId, 42);
      assert.equal(payload.input.projectId, "project-1");
      assert.equal(payload.input.repoName, "repo-one");
      assert.equal(payload.input.rowId, "row-1");
      assert.equal(payload.input.languageCode, "vi");
      return {
        entries: [
          {
            authorName: "tester",
            authorEmail: "tester@users.noreply.github.com",
            operationType: "editor-update",
            plainText: "Human committed draft",
          },
          {
            authorName: "tester",
            authorEmail: "tester@users.noreply.github.com",
            operationType: "ai-translation",
            aiModel: "gpt-5.4",
            plainText: "AI draft",
          },
          {
            authorName: "tester",
            authorEmail: "tester@users.noreply.github.com",
            operationType: "import",
            plainText: "Imported draft",
          },
        ],
      };
    }
    if (command === "run_ai_assistant_turn") {
      assert.deepEqual(
        payload.request.row.targetLanguageHistory.map((entry) => [
          entry.sourceType,
          entry.sourceLabel,
          entry.authorType,
          entry.text,
        ]),
        [
          ["file_import", "file_import", "current_user", "Imported draft"],
          ["ai_model", "GPT 5.4", "current_user", "AI draft"],
          ["current_user", "current_user", "current_user", "Human committed draft"],
        ],
      );
      return {
        assistantText: "The human edit changes the tone.",
        draftTranslationText: null,
        promptText: "prompt text",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiAssistant(() => {});

  assert.equal(
    state.editorChapter.assistant.threadsByKey["row-1::es::vi"].items.at(-1)?.text,
    "The human edit changes the tone.",
  );
});

function discussActionConfig() {
  return {
    detailedConfiguration: true,
    actions: {
      ...state.aiSettings.actionConfig.actions,
      discuss: {
        providerId: "openai",
        modelId: "gpt-5.4-mini",
      },
    },
  };
}

test("runEditorAiAssistant sends glossary hints for matched source-language terms", async () => {
  installTranslateFixture({
    fields: {
      es: "La gnostica habla.",
      vi: "",
    },
  });
  const glossary = {
    status: "ready",
    error: "",
    glossaryId: "glossary-1",
    repoName: "glossary-1",
    title: "Glossary",
    sourceLanguage: { code: "es", name: "Spanish" },
    targetLanguage: { code: "vi", name: "Vietnamese" },
    terms: [{
      termId: "t1",
      sourceTerms: ["gnostica", "gnostico"],
      targetTerms: ["hoc tro gnosis", "cua gnosis"],
      notesToTranslators: "Lien quan den Gnosis",
      footnote: "Chu thich bo sung",
    }],
    matcherModel: null,
  };
  glossary.matcherModel = buildEditorGlossaryModel(glossary);
  state.editorChapter = {
    ...state.editorChapter,
    glossary,
    assistant: {
      ...state.editorChapter.assistant,
      composerDraft: "What glossary entry applies here?",
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: discussActionConfig(),
  };

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_assistant_turn") {
      return {
        assistantText: "Use hoc tro gnosis here.",
        draftTranslationText: null,
        promptText: "prompt text",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiAssistant(() => {});

  const sentRequest = invokeLog.find((entry) => entry.command === "run_ai_assistant_turn")?.payload?.request;
  assert.deepEqual(sentRequest?.glossaryHints, [{
    sourceTerm: "gnostica",
    targetVariants: [{ text: "hoc tro gnosis" }, { text: "cua gnosis" }],
    globalNotes: ["Lien quan den Gnosis"],
    notes: ["Lien quan den Gnosis"],
    footnotes: ["Chu thich bo sung"],
  }]);
});

test("runEditorAiAssistant loads a not-yet-ready chapter glossary before answering", async () => {
  installTranslateFixture({
    fields: {
      es: "La gnostica habla.",
      vi: "",
    },
  });
  installSelectedTeam({ canDelete: true, login: "tester" });
  state.projects = [{
    id: "project-1",
    name: "repo-one",
    chapters: [{
      id: "chapter-1",
      linkedGlossary: { glossaryId: "glossary-1", repoName: "glossary-1" },
    }],
  }];
  state.editorChapter = {
    ...state.editorChapter,
    glossary: {
      status: "loading",
      error: "",
      glossaryId: "glossary-1",
      repoName: "glossary-1",
      title: "",
      sourceLanguage: null,
      targetLanguage: null,
      terms: [],
      matcherModel: null,
    },
    assistant: {
      ...state.editorChapter.assistant,
      composerDraft: "What glossary entry applies here?",
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: discussActionConfig(),
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: null,
        providers: {
          openai: null,
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_gtms_glossary_editor_data") {
      assert.equal(payload.input.glossaryId, "glossary-1");
      assert.equal(payload.input.repoName, "glossary-1");
      return {
        glossaryId: "glossary-1",
        title: "Glossary",
        sourceLanguage: { code: "es", name: "Spanish" },
        targetLanguage: { code: "vi", name: "Vietnamese" },
        terms: [{
          termId: "t1",
          sourceTerms: ["gnostica", "gnostico"],
          targetTerms: ["hoc tro gnosis", "cua gnosis"],
          notesToTranslators: "Lien quan den Gnosis",
          footnote: "Chu thich bo sung",
        }],
      };
    }
    if (command === "run_ai_assistant_turn") {
      return {
        assistantText: "Use hoc tro gnosis here.",
        draftTranslationText: null,
        promptText: "prompt text",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiAssistant(() => {});

  assert.equal(
    invokeLog.some((entry) => entry.command === "load_gtms_glossary_editor_data"),
    true,
    "expected the assistant to load the not-yet-ready chapter glossary before answering",
  );
  const sentRequest = invokeLog.find((entry) => entry.command === "run_ai_assistant_turn")?.payload?.request;
  assert.deepEqual(sentRequest?.glossaryHints, [{
    sourceTerm: "gnostica",
    targetVariants: [{ text: "hoc tro gnosis" }, { text: "cua gnosis" }],
    globalNotes: ["Lien quan den Gnosis"],
    notes: ["Lien quan den Gnosis"],
    footnotes: ["Chu thich bo sung"],
  }]);
  assert.equal(state.editorChapter.glossary.status, "ready");
});

test("runEditorAiAssistant retries a glossary that previously failed to load", async () => {
  installTranslateFixture({
    fields: {
      es: "La gnostica habla.",
      vi: "",
    },
  });
  installSelectedTeam({ canDelete: true, login: "tester" });
  state.projects = [{
    id: "project-1",
    name: "repo-one",
    chapters: [{
      id: "chapter-1",
      linkedGlossary: { glossaryId: "glossary-1", repoName: "glossary-1" },
    }],
  }];
  state.editorChapter = {
    ...state.editorChapter,
    glossary: {
      status: "error",
      error: "The glossary could not be loaded.",
      glossaryId: "glossary-1",
      repoName: "glossary-1",
      title: "",
      sourceLanguage: null,
      targetLanguage: null,
      terms: [],
      matcherModel: null,
    },
    assistant: {
      ...state.editorChapter.assistant,
      composerDraft: "What glossary entry applies here?",
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: discussActionConfig(),
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: null,
        providers: {
          openai: null,
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_gtms_glossary_editor_data") {
      assert.equal(payload.input.glossaryId, "glossary-1");
      assert.equal(payload.input.repoName, "glossary-1");
      return {
        glossaryId: "glossary-1",
        title: "Glossary",
        sourceLanguage: { code: "es", name: "Spanish" },
        targetLanguage: { code: "vi", name: "Vietnamese" },
        terms: [{
          termId: "t1",
          sourceTerms: ["gnostica", "gnostico"],
          targetTerms: ["hoc tro gnosis", "cua gnosis"],
          notesToTranslators: "Lien quan den Gnosis",
          footnote: "Chu thich bo sung",
        }],
      };
    }
    if (command === "run_ai_assistant_turn") {
      return {
        assistantText: "Use hoc tro gnosis here.",
        draftTranslationText: null,
        promptText: "prompt text",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiAssistant(() => {});

  assert.equal(
    invokeLog.some((entry) => entry.command === "load_gtms_glossary_editor_data"),
    true,
    "expected the assistant to retry a glossary that previously failed to load",
  );
  const sentRequest = invokeLog.find((entry) => entry.command === "run_ai_assistant_turn")?.payload?.request;
  assert.deepEqual(sentRequest?.glossaryHints, [{
    sourceTerm: "gnostica",
    targetVariants: [{ text: "hoc tro gnosis" }, { text: "cua gnosis" }],
    globalNotes: ["Lien quan den Gnosis"],
    notes: ["Lien quan den Gnosis"],
    footnotes: ["Chu thich bo sung"],
  }]);
  assert.equal(state.editorChapter.glossary.status, "ready");
});

test("runEditorAiAssistant shows direct OpenAI billing guidance when credits are exhausted", async () => {
  installTranslateFixture();
  state.editorChapter = {
    ...state.editorChapter,
    assistant: {
      ...state.editorChapter.assistant,
      composerDraft: "Please explain this translation.",
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        discuss: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_assistant_turn") {
      throw new Error(
        "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
      );
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiAssistant(() => {});

  assert.equal(
    latestAssistantError()?.text,
    "Your OpenAI account has run out of credits. Add credits at https://platform.openai.com/settings/organization/billing/ and try again.",
  );
});

test("runEditorAiAssistant records malformed response details in the chat history", async () => {
  installTranslateFixture({
    fields: {
      es: "Su mision es entregar metodos practicos.",
      vi: "Nhiem vu cua no la trao phuong phap thuc hanh.",
    },
  });
  state.editorChapter = {
    ...state.editorChapter,
    assistant: {
      ...state.editorChapter.assistant,
      composerDraft: "Do another translation.",
    },
  };
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      detailedConfiguration: true,
      actions: {
        ...state.aiSettings.actionConfig.actions,
        discuss: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
      },
    },
  };

  const rawModelResponse = "Here is a closer translation: Ban dich moi.";
  const promptText = "assistant prompt text";
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "oa-key";
    }
    if (command === "run_ai_assistant_turn") {
      throw new Error(`AI_ASSISTANT_MALFORMED_RESPONSE_JSON:${JSON.stringify({
        message: "The AI assistant returned a malformed response.",
        rawResponse: rawModelResponse,
        promptText,
      })}`);
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiAssistant(() => {});

  const errorItem = latestAssistantError();
  assert.equal(errorItem?.text, "The AI assistant returned a malformed response.");
  assert.equal(errorItem?.promptText, promptText);
  assert.equal(errorItem?.details.rawModelResponse, rawModelResponse);
  assert.equal(state.editorChapter.assistant.error, "");
});

test("applyEditorAiReview updates the editor row and clears the suggestion after save", async () => {
  installTranslateFixture();
  state.editorChapter = {
    ...state.editorChapter,
    ...setEditorAiReview({}, {
      status: "ready",
      error: "",
      rowId: "row-1",
      languageCode: "vi",
      requestKey: "req-1",
      sourceText: "Texto original",
      suggestedText: "Texto revisado",
    }),
  };

  let persistCount = 0;

  await applyEditorAiReview(() => {}, {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      persistCount += 1;
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFields = { ...row.fields };
      row.saveStatus = "idle";
    },
  });

  assert.equal(persistCount, 1);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Texto revisado");
  assert.equal(state.editorChapter.rows[0].persistedFields.vi, "Texto revisado");
  assert.equal(rowOneReview().status, "idle");
  assert.equal(
    invokeLog.some((entry) => entry.command === "run_ai_review"),
    false,
  );
});

test("completed reviews survive reopening their file, a failed rerun, and edits to unrelated fields", async () => {
  installTranslateFixture({ footnotes: { vi: "Original note" } });
  installSelectedTeam({ canDelete: true });
  const initialChapter = state.editorChapter;
  const openFile = (chapterId) => {
    state.editorChapter = {
      ...initialChapter, chapterId, projectId: "project-1", aiReviews: {},
      aiReviewStorageKey: editorAiReviewStorageKey(state.teams[0], "project-1", chapterId),
    };
  };
  openFile("chapter-1");
  let failReview = false;
  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") return "mock-key";
    if (command === "run_ai_review") {
      if (failReview) throw new Error("Review unavailable");
      return { suggestedText: "Texto original", suggestedFootnotes: [{ marker: 1, text: "Corrected note" }] };
    }
    return null;
  };
  await runEditorAiReview(() => {}, "meaning");
  openFile("other-file");
  assert.equal(rowOneReview().status, "idle");
  openFile("chapter-1");
  assert.equal(rowOneReview().reviewMode, "meaning");
  assert.equal(currentEditorAiReviewForSelection(state.editorChapter, "row-1", "es").status, "idle");

  state.editorChapter.rows[0].fields.vi = "Manual body edit";
  failReview = true;
  await runEditorAiReview(() => {}, "grammar");
  assert.equal(rowOneReview().status, "ready");
  assert.equal(rowOneReview().error, "Review unavailable");
  const updates = [];
  await applyEditorAiReview(() => {}, {
    updateEditorRowFieldValue: (...args) => updates.push(args),
    persistEditorRowOnBlur: async () => true,
  });
  assert.deepEqual(updates, [["row-1", "vi", "Corrected note", "footnote", { marker: 1 }]]);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Manual body edit");
  openFile("chapter-1");
  assert.equal(rowOneReview().status, "idle");
});

test("applyEditorAiReview does not wait for durable row persistence", async () => {
  installTranslateFixture();
  state.editorChapter = {
    ...state.editorChapter,
    ...setEditorAiReview({}, {
      status: "ready",
      error: "",
      rowId: "row-1",
      languageCode: "vi",
      requestKey: "req-1",
      sourceText: "Texto original",
      suggestedText: "Texto revisado",
    }),
  };

  const durableWrite = createDeferred();
  let persistOptions = null;

  await applyEditorAiReview(() => {}, {
    updateEditorRowFieldValue(rowId, languageCode, nextValue) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.fields[languageCode] = nextValue;
      row.saveStatus = "dirty";
    },
    persistEditorRowOnBlur(_render, rowId, options = {}) {
      persistOptions = options;
      if (options.waitForDurable === false) {
        const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
        row.saveStatus = "saving";
        return true;
      }
      return durableWrite.promise;
    },
  });

  assert.equal(persistOptions?.waitForDurable, false);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Texto revisado");
  assert.equal(state.editorChapter.rows[0].saveStatus, "saving");
  assert.equal(rowOneReview().status, "idle");
});

test("a partial review apply keeps the remaining diff and uses the normal save renderer", async () => {
  const before = "Take the red book and the small bag.";
  const after = "Take the blue book and the big bag.";
  installTranslateFixture({ fields: { vi: before } });
  const review = {
    status: "ready", rowId: "row-1", languageCode: "vi", requestKey: "req-1",
    sourceText: before, suggestedText: after,
  };
  state.editorChapter = setEditorAiReview(state.editorChapter, review);
  const renders = [];
  const render = ({ scope }) => renders.push([scope, rowOneReview().status]);
  await applyEditorAiReview(render, {
    updateEditorRowFieldValue(_rowId, languageCode, value) {
      state.editorChapter.rows[0].fields[languageCode] = value;
    },
    async persistEditorRowOnBlur(callback) {
      assert.equal(callback, render);
      callback({ scope: "translate-sidebar" });
      return true;
    },
  }, { ...review, kind: "field", marker: null, before, after, index: 1 });

  assert.equal(state.editorChapter.rows[0].fields.vi, "Take the blue book and the small bag.");
  assert.equal(rowOneReview().suggestedText, after);
  assert.deepEqual(renders, [
    ["translate-sidebar", "applying"],
    ["translate-visible-rows", "applying"],
    ["translate-sidebar", "applying"],
    ["translate-sidebar", "ready"],
  ]);
});

test("applyEditorAiReview applies footnote and image caption suggestions separately", async () => {
  installTranslateFixture({
    footnotes: {
      vi: "Chu thich cu",
    },
    imageCaptions: {
      vi: "Chu thich anh cu",
    },
  });
  state.editorChapter = {
    ...state.editorChapter,
    ...setEditorAiReview({}, {
      status: "ready",
      error: "",
      rowId: "row-1",
      languageCode: "vi",
      requestKey: "req-1",
      sourceText: "Texto original",
      sourceFootnote: "Chu thich cu",
      sourceImageCaption: "Chu thich anh cu",
      suggestedText: "",
      suggestedFootnote: "Chu thich moi",
      suggestedFootnotes: [{ marker: 1, text: "Chu thich moi" }],
      suggestedImageCaption: "Chu thich anh moi",
    }),
  };

  const updates = [];
  await applyEditorAiReview(() => {}, {
    updateEditorRowFieldValue(rowId, languageCode, nextValue, contentKind = "field") {
      updates.push([rowId, languageCode, nextValue, contentKind]);
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      if (contentKind === "footnote") {
        row.footnotes[languageCode] = nextValue;
      } else if (contentKind === "image-caption") {
        row.imageCaptions[languageCode] = nextValue;
      } else {
        row.fields[languageCode] = nextValue;
      }
      row.saveStatus = "dirty";
    },
    async persistEditorRowOnBlur(_render, rowId) {
      const row = state.editorChapter.rows.find((entry) => entry.rowId === rowId);
      row.persistedFootnotes = { ...row.footnotes };
      row.persistedImageCaptions = { ...row.imageCaptions };
      row.saveStatus = "idle";
    },
  });

  assert.deepEqual(updates, [
    ["row-1", "vi", "Chu thich moi", "footnote"],
    ["row-1", "vi", "Chu thich anh moi", "image-caption"],
  ]);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Texto original");
  assert.equal(state.editorChapter.rows[0].footnotes.vi, "Chu thich moi");
  assert.equal(state.editorChapter.rows[0].imageCaptions.vi, "Chu thich anh moi");
});

test("applyEditorAiReview rejects a suggestion after a marker-only footnote change", async () => {
  installTranslateFixture({
    footnotes: { vi: [{ marker: 9, text: "Same note" }] },
  });
  state.editorChapter = {
    ...state.editorChapter,
    ...setEditorAiReview({}, {
      status: "ready",
      error: "",
      rowId: "row-1",
      languageCode: "vi",
      requestKey: "req-marker-change",
      sourceText: "Texto original",
      sourceFootnote: "[1] Same note",
      suggestedText: "",
      suggestedFootnote: "[1] Corrected note",
      suggestedFootnotes: [{ marker: 1, text: "Corrected note" }],
    }),
  };
  let updateCount = 0;

  await applyEditorAiReview(() => {}, {
    updateEditorRowFieldValue() {
      updateCount += 1;
    },
    async persistEditorRowOnBlur() {
      throw new Error("A stale suggestion must not be persisted.");
    },
  });

  assert.equal(updateCount, 0);
  assert.deepEqual(state.editorChapter.rows[0].footnotes.vi, [{ marker: 9, text: "Same note" }]);
});

test("applyEditorAiReview does nothing when the suggestion matches the current translation", async () => {
  installTranslateFixture();
  state.editorChapter = {
    ...state.editorChapter,
    ...setEditorAiReview({}, {
      status: "ready",
      error: "",
      rowId: "row-1",
      languageCode: "vi",
      requestKey: "req-1",
      sourceText: "Texto original",
      suggestedText: "Texto original",
    }),
  };

  let updateCount = 0;
  let persistCount = 0;

  await applyEditorAiReview(() => {}, {
    updateEditorRowFieldValue() {
      updateCount += 1;
    },
    async persistEditorRowOnBlur() {
      persistCount += 1;
    },
  });

  assert.equal(updateCount, 0);
  assert.equal(persistCount, 0);
  assert.equal(state.editorChapter.rows[0].fields.vi, "Texto original");
  assert.equal(rowOneReview().status, "ready");
});

test("saveSelectedTeamAiProviderSecret wraps a shared key for the broker and caches the current version", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: true });

  const brokerKeypair = await generateTeamAiMemberKeypair();
  let savedWrappedKey = null;

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_broker_public_key") {
      return {
        algorithm: "rsa-oaep-sha256-v1",
        publicKeyPem: brokerKeypair.publicKeyPem,
      };
    }
    if (command === "save_team_ai_provider_secret") {
      savedWrappedKey = payload.wrappedKey;
      assert.equal(payload.installationId, 42);
      assert.equal(payload.orgLogin, "team-one");
      assert.equal(payload.providerId, "openai");
      assert.equal(payload.clear, false);
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: "tester",
        providers: {
          openai: {
            configured: true,
            keyVersion: 4,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "save_team_ai_provider_cache") {
      assert.deepEqual(payload, {
        installationId: 42,
        providerId: "openai",
        apiKey: "sk-team-shared",
        keyVersion: 4,
      });
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const secrets = await saveSelectedTeamAiProviderSecret(
    () => {},
    "openai",
    "  sk-team-shared  ",
  );

  assert.equal(
    await decryptTeamAiWrappedKey(savedWrappedKey, brokerKeypair.privateKeyPem),
    "sk-team-shared",
  );
  assert.equal(secrets.providers.openai.keyVersion, 4);
});

test("saveSelectedTeamAiProviderSecret clears broker and local shared keys when the owner saves an empty value", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: true });
  state.aiSettings = {
    ...state.aiSettings,
    teamShared: {
      ...createTeamAiSharedState(),
      teamId: "team-1",
      status: "ready",
      isOwner: true,
      secrets: {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 4,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "save_team_ai_provider_secret") {
      assert.deepEqual(payload, {
        installationId: 42,
        orgLogin: "team-one",
        providerId: "openai",
        wrappedKey: null,
        clear: true,
        sessionToken: "broker-session",
      });
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: null,
        providers: {},
      };
    }
    if (command === "clear_team_ai_provider_cache") {
      assert.deepEqual(payload, {
        installationId: 42,
        providerId: "openai",
      });
      return null;
    }
    if (command === "clear_ai_provider_secret") {
      assert.deepEqual(payload, {
        installationId: 42,
        providerId: "openai",
      });
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const secrets = await saveSelectedTeamAiProviderSecret(
    () => {},
    "openai",
    "   ",
  );

  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    [
      "save_team_ai_provider_secret",
      "clear_team_ai_provider_cache",
      "clear_ai_provider_secret",
    ],
  );
  assert.equal(state.aiSettings.teamShared.status, "ready");
  assert.equal(state.aiSettings.teamShared.isOwner, true);
  assert.equal(state.aiSettings.teamShared.secrets.providers.openai, null);
  assert.deepEqual(secrets.providers, {
    openai: null,
    gemini: null,
    claude: null,
    deepseek: null,
  });
});

test("loadSelectedTeamAiState falls back to the stored team snapshot when the broker is unavailable", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });

  invokeHandler = async (command) => {
    if (command === "load_team_ai_settings") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "openai",
            modelId: "gpt-5.4-mini",
          },
          actions: {},
        },
      };
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 5,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadSelectedTeamAiState(() => {});

  state.aiSettings = {
    ...state.aiSettings,
    teamShared: createTeamAiSharedState(),
  };
  invokeHandler = async (command) => {
    if (command === "load_team_ai_settings" || command === "load_team_ai_secrets_metadata") {
      throw new Error("Could not reach the GitHub App broker.");
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const teamShared = await loadSelectedTeamAiState(() => {}, { force: true });

  assert.equal(teamShared.status, "ready");
  assert.equal(
    teamShared.error,
    "Could not reach the GitHub App broker. Using the last known team AI settings.",
  );
  assert.equal(teamShared.settings.actionPreferences.unified.providerId, "openai");
  assert.equal(teamShared.secrets.providers.openai.keyVersion, 5);
});

test("loadSelectedTeamAiState ignores stale responses after switching teams", async () => {
  resetSessionState();
  state.teams = [
    createTeamRecord({ teamId: "team-1", teamName: "Team One", githubOrg: "team-one", installationId: 42 }),
    createTeamRecord({ teamId: "team-2", teamName: "Team Two", githubOrg: "team-two", installationId: 84 }),
  ];
  state.selectedTeamId = "team-1";
  state.auth = {
    ...state.auth,
    session: {
      sessionToken: "broker-session",
      login: "tester",
      name: null,
      avatarUrl: null,
    },
  };
  setActiveStorageLogin("tester");

  const teamOneSettings = createDeferred();
  const teamOneSecrets = createDeferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings") {
      if (payload.installationId === 42) {
        return teamOneSettings.promise;
      }
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-21T12:00:00.000Z",
        updatedBy: "owner-2",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "openai",
            modelId: "gpt-5.4-mini",
          },
          actions: {},
        },
      };
    }
    if (command === "load_team_ai_secrets_metadata") {
      if (payload.installationId === 42) {
        return teamOneSecrets.promise;
      }
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-21T12:00:00.000Z",
        updatedBy: "owner-2",
        providers: {
          openai: {
            configured: true,
            keyVersion: 8,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const staleLoadPromise = loadSelectedTeamAiState(() => {}, { force: true });

  state.selectedTeamId = "team-2";
  const currentTeamShared = await loadSelectedTeamAiState(() => {}, { force: true });

  teamOneSettings.resolve({
    schemaVersion: 1,
    updatedAt: "2026-04-20T12:00:00.000Z",
    updatedBy: "owner-1",
    actionPreferences: {
      detailedConfiguration: false,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
      actions: {},
    },
  });
  teamOneSecrets.resolve({
    schemaVersion: 1,
    updatedAt: "2026-04-20T12:00:00.000Z",
    updatedBy: "owner-1",
    providers: {
      openai: null,
      gemini: {
        configured: true,
        keyVersion: 4,
        algorithm: "rsa-oaep-sha256-v1",
      },
      claude: null,
      deepseek: null,
    },
  });

  const staleResult = await staleLoadPromise;

  assert.equal(staleResult, null);
  assert.equal(currentTeamShared.teamId, "team-2");
  assert.equal(state.aiSettings.teamShared.teamId, "team-2");
  assert.equal(
    state.aiSettings.teamShared.settings.actionPreferences.unified.providerId,
    "openai",
  );
});

test("ensureSelectedTeamAiProviderReady reports a clear issue error when the broker is unavailable and no cached team key exists", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });

  invokeHandler = async (command) => {
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 7,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadSelectedTeamAiState(() => {});

  const memberKeypair = await generateTeamAiMemberKeypair();
  state.aiSettings = {
    ...state.aiSettings,
    teamShared: createTeamAiSharedState(),
  };
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 42);
      return null;
    }
    if (command === "load_team_ai_settings" || command === "load_team_ai_secrets_metadata") {
      throw new Error("Could not reach the GitHub App broker.");
    }
    if (command === "load_team_ai_provider_cache") {
      return {
        apiKey: null,
        keyVersion: null,
      };
    }
    if (command === "load_team_ai_member_keypair") {
      return memberKeypair;
    }
    if (command === "issue_team_ai_provider_secret") {
      throw new Error("Could not reach the GitHub App broker.");
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await assert.rejects(
    () => ensureSelectedTeamAiProviderReady(() => {}, "openai"),
    /team ai key could not be issued right now/i,
  );
});

test("ensureSelectedTeamAiProviderReady uses an existing cached key without fetching a newer version", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  installReadyTeamAiState({ secrets: createTeamAiSecrets("openai", 6) });
  let issueCount = 0;

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return "sk-still-accepted";
    }
    if (command === "load_team_ai_provider_cache") {
      return { apiKey: "sk-still-accepted", keyVersion: 5 };
    }
    if (command === "issue_team_ai_provider_secret") {
      issueCount += 1;
      throw new Error("Ordinary actions must not fetch a newer key");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const result = await ensureSelectedTeamAiProviderReady(() => {}, "openai");

  assert.deepEqual(result, {
    ok: true,
    source: "team-cache",
    keyVersion: 5,
  });
  assert.equal(issueCount, 0);
  assert.equal(
    invokeLog.some((entry) => entry.command === "load_team_ai_secrets_metadata"),
    false,
  );
});

test("ensureSelectedTeamAiProviderReady does not load shared provider caches for viewers", async () => {
  resetSessionState();
  installSelectedTeam({ membershipRole: "viewer" });
  installReadyTeamAiState({ secrets: createTeamAiSecrets("openai", 6) });

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return null;
    }
    throw new Error(`Viewer provider readiness must not invoke ${command}`);
  };

  const result = await ensureSelectedTeamAiProviderReady(() => {}, "openai");

  assert.deepEqual(result, { ok: false, reason: "read_only" });
  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    ["load_ai_provider_secret"],
  );
});

test("ensureSelectedTeamAiProviderReady stops when the selected team changes during local key loading", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  installReadyTeamAiState({ secrets: createTeamAiSecrets("openai", 6) });
  const localKey = createDeferred();

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return localKey.promise;
    }
    throw new Error(`Stale provider readiness must not invoke ${command}`);
  };

  const resultPromise = ensureSelectedTeamAiProviderReady(() => {}, "openai");
  state.teams = [createTeamRecord({
    teamId: "team-2",
    teamName: "Team Two",
    githubOrg: "team-two",
    installationId: 84,
  })];
  state.selectedTeamId = "team-2";
  installReadyTeamAiState({
    teamId: "team-2",
    settings: createTeamAiSettings("gemini", "gemini-3-flash-preview"),
    secrets: createTeamAiSecrets("gemini", 3),
  });
  localKey.resolve("sk-old-team-key");

  assert.deepEqual(await resultPromise, { ok: false, reason: "stale" });
  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    ["load_ai_provider_secret"],
  );
  assert.equal(state.aiSettings.teamShared.teamId, "team-2");
});

test("an access-loss response from stale key issuance does not overwrite the newly selected team", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  installReadyTeamAiState({ secrets: createTeamAiSecrets("openai", 7) });
  const memberKeypair = await generateTeamAiMemberKeypair();
  const issuance = createDeferred();
  let issueStarted = false;

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return null;
    }
    if (command === "load_team_ai_provider_cache") {
      return { apiKey: null, keyVersion: null };
    }
    if (command === "load_team_ai_member_keypair") {
      return memberKeypair;
    }
    if (command === "issue_team_ai_provider_secret") {
      issueStarted = true;
      return issuance.promise;
    }
    if (command === "clear_team_ai_provider_cache") {
      return null;
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const resultPromise = assert.rejects(
    () => ensureSelectedTeamAiProviderReady(() => {}, "openai"),
    /no longer have access to this team/i,
  );
  for (let index = 0; index < 10 && !issueStarted; index += 1) {
    await Promise.resolve();
  }
  assert.equal(issueStarted, true);

  state.teams = [createTeamRecord({
    teamId: "team-2",
    teamName: "Team Two",
    githubOrg: "team-two",
    installationId: 84,
  })];
  state.selectedTeamId = "team-2";
  installReadyTeamAiState({
    teamId: "team-2",
    settings: createTeamAiSettings("gemini", "gemini-3-flash-preview"),
    secrets: createTeamAiSecrets("gemini", 3),
  });
  issuance.reject(Object.assign(new Error("You no longer have access to this team."), {
    status: 403,
  }));

  await resultPromise;
  assert.equal(state.aiSettings.teamShared.teamId, "team-2");
  assert.equal(state.aiSettings.teamShared.status, "ready");
  assert.equal(
    state.aiSettings.teamShared.settings.actionPreferences.unified.providerId,
    "gemini",
  );
});

test("an AI command rejected for an invalid team key refreshes the key and retries once", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });

  const memberKeypair = await generateTeamAiMemberKeypair();
  const issuedWrappedKey = await encryptTeamAiPlaintext(
    "sk-current-team-key",
    memberKeypair.publicKeyPem,
  );
  let aiCallCount = 0;
  let issueCount = 0;

  invokeHandler = async (command, payload = {}) => {
    if (command === "run_ai_translation") {
      aiCallCount += 1;
      if (aiCallCount === 1) {
        throw new Error(
          "The saved OpenAI API key was rejected. Update it in AI Settings and try again.",
        );
      }
      return { translatedText: "Recovered translation" };
    }
    if (command === "load_ai_provider_secret") {
      return null;
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        providers: {
          openai: {
            configured: true,
            keyVersion: 8,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_team_ai_provider_cache") {
      return { apiKey: "sk-rejected-team-key", keyVersion: 7 };
    }
    if (command === "load_team_ai_member_keypair") {
      return memberKeypair;
    }
    if (command === "issue_team_ai_provider_secret") {
      issueCount += 1;
      return {
        providerId: "openai",
        keyVersion: 8,
        wrappedKey: issuedWrappedKey,
      };
    }
    if (command === "save_team_ai_provider_cache") {
      assert.deepEqual(payload, {
        installationId: 42,
        providerId: "openai",
        apiKey: "sk-current-team-key",
        keyVersion: 8,
      });
      return null;
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const result = await invoke("run_ai_translation", {
    request: {
      providerId: "openai",
      modelId: "gpt-5.4-mini",
      installationId: 42,
    },
  });

  assert.equal(result.translatedText, "Recovered translation");
  assert.equal(aiCallCount, 2);
  assert.equal(issueCount, 1);
});

test("an invalid team key is not reissued when team metadata has the same key version", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  let aiCallCount = 0;
  let issueCount = 0;

  invokeHandler = async (command) => {
    if (command === "run_ai_translation") {
      aiCallCount += 1;
      throw new Error(
        "The saved OpenAI API key was rejected. Update it in AI Settings and try again.",
      );
    }
    if (command === "load_team_ai_provider_cache") {
      return { apiKey: "sk-rejected-team-key", keyVersion: 8 };
    }
    if (command === "load_team_ai_secrets_metadata") {
      return createTeamAiSecrets("openai", 8);
    }
    if (command === "issue_team_ai_provider_secret") {
      issueCount += 1;
      throw new Error("The unchanged key must not be fetched");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await assert.rejects(
    () => invoke("run_ai_translation", {
      request: {
        providerId: "openai",
        modelId: "gpt-5.4-mini",
        installationId: 42,
      },
    }),
    /saved OpenAI API key was rejected/i,
  );

  assert.equal(aiCallCount, 1);
  assert.equal(issueCount, 0);
  assert.equal(
    invokeLog.some((entry) => entry.command === "load_team_ai_settings"),
    false,
  );
});

test("concurrent invalid-key recoveries share one team key refresh", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });

  const memberKeypair = await generateTeamAiMemberKeypair();
  const issuedWrappedKey = await encryptTeamAiPlaintext(
    "sk-current-team-key",
    memberKeypair.publicKeyPem,
  );
  let issueCount = 0;

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return null;
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        providers: {
          openai: {
            configured: true,
            keyVersion: 9,
            algorithm: "rsa-oaep-sha256-v1",
          },
        },
      };
    }
    if (command === "load_team_ai_provider_cache") {
      return { apiKey: "sk-rejected-team-key", keyVersion: 8 };
    }
    if (command === "load_team_ai_member_keypair") {
      return memberKeypair;
    }
    if (command === "issue_team_ai_provider_secret") {
      issueCount += 1;
      return {
        providerId: "openai",
        keyVersion: 9,
        wrappedKey: issuedWrappedKey,
      };
    }
    if (command === "save_team_ai_provider_cache") {
      return null;
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const results = await Promise.all([
    refreshSelectedTeamAiProviderAfterAuthenticationError("openai", { installationId: 42 }),
    refreshSelectedTeamAiProviderAfterAuthenticationError("openai", { installationId: 42 }),
  ]);

  assert.deepEqual(results, [true, true]);
  assert.equal(issueCount, 1);
});

test("invalid-key recovery does not refresh shared provider caches for viewers", async () => {
  resetSessionState();
  installSelectedTeam({ membershipRole: "read_only" });
  invokeHandler = async (command) => {
    throw new Error(`Viewer key recovery must not invoke ${command}`);
  };

  const result = await refreshSelectedTeamAiProviderAfterAuthenticationError(
    "openai",
    { installationId: 42 },
  );

  assert.equal(result, false);
  assert.equal(invokeLog.length, 0);
});

test("persistSelectedTeamAiActionPreferences does not overwrite the current team after switching teams", async () => {
  resetSessionState();
  state.teams = [
    createTeamRecord({ teamId: "team-1", teamName: "Team One", githubOrg: "team-one", installationId: 42, canDelete: true }),
    createTeamRecord({ teamId: "team-2", teamName: "Team Two", githubOrg: "team-two", installationId: 84, canDelete: true }),
  ];
  state.selectedTeamId = "team-1";
  state.auth = {
    ...state.auth,
    session: {
      sessionToken: "broker-session",
      login: "tester",
      name: null,
      avatarUrl: null,
    },
  };
  setActiveStorageLogin("tester");

  const saveSettings = createDeferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "save_team_ai_settings") {
      if (payload.installationId === 42) {
        return saveSettings.promise;
      }
      throw new Error(`Unexpected installation: ${payload.installationId}`);
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const savePromise = persistSelectedTeamAiActionPreferences(() => {}, {
    detailedConfiguration: false,
    unified: {
      providerId: "openai",
      modelId: "gpt-5.4-mini",
    },
    actions: {},
  });

  assert.equal(state.aiSettings.teamShared.teamId, "team-1");
  assert.equal(state.aiSettings.teamShared.settingsSaveStatus, "saving");

  state.selectedTeamId = "team-2";
  state.aiSettings = {
    ...state.aiSettings,
    teamShared: {
      ...createTeamAiSharedState(),
      teamId: "team-2",
      status: "ready",
      isOwner: true,
      settings: {
        schemaVersion: 1,
        updatedAt: "2026-04-21T12:00:00.000Z",
        updatedBy: "owner-2",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "gemini",
            modelId: "gemini-3-flash-preview",
          },
          actions: {},
        },
      },
      settingsSaveStatus: "idle",
      settingsSaveError: "",
    },
  };

  saveSettings.resolve({
    schemaVersion: 1,
    updatedAt: "2026-04-21T12:30:00.000Z",
    updatedBy: "owner-1",
    actionPreferences: {
      detailedConfiguration: false,
      unified: {
        providerId: "openai",
        modelId: "gpt-5.4-mini",
      },
      actions: {},
    },
  });
  await savePromise;

  assert.equal(state.aiSettings.teamShared.teamId, "team-2");
  assert.equal(state.aiSettings.teamShared.settingsSaveStatus, "idle");
  assert.equal(
    state.aiSettings.teamShared.settings.actionPreferences.unified.providerId,
    "gemini",
  );
});

test("persistSelectedTeamAiActionPreferences clears the saving state after a successful save", async () => {
  resetSessionState();
  state.teams = [
    createTeamRecord({ teamId: "team-1", teamName: "Team One", githubOrg: "team-one", installationId: 42, canDelete: true }),
  ];
  state.selectedTeamId = "team-1";
  state.auth = {
    ...state.auth,
    session: {
      sessionToken: "broker-session",
      login: "tester",
      name: null,
      avatarUrl: null,
    },
  };
  setActiveStorageLogin("tester");
  state.aiSettings = {
    ...state.aiSettings,
    teamShared: {
      ...createTeamAiSharedState(),
      teamId: "team-1",
      status: "ready",
      isOwner: true,
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "save_team_ai_settings") {
      assert.equal(payload.installationId, 42);
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-25T12:00:00.000Z",
        updatedBy: "owner-1",
        actionPreferences: payload.actionPreferences,
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await persistSelectedTeamAiActionPreferences(() => {}, {
    detailedConfiguration: false,
    unified: {
      providerId: "openai",
      modelId: "gpt-5.4-mini",
    },
    actions: {},
  });

  assert.equal(state.aiSettings.teamShared.settingsSaveStatus, "idle");
  assert.equal(state.aiSettings.teamShared.settingsSaveError, "");
  assert.equal(aiActionControlsAreBusy(state.aiSettings), false);
});

test("ensureSelectedTeamAiProviderReady clears team AI caches when team access is lost", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  installReadyTeamAiState({ secrets: createTeamAiSecrets("openai", 7) });

  const memberKeypair = await generateTeamAiMemberKeypair();
  const clearedProviderIds = [];

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 42);
      return null;
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 7,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_team_ai_provider_cache") {
      return {
        apiKey: null,
        keyVersion: null,
      };
    }
    if (command === "load_team_ai_member_keypair") {
      return memberKeypair;
    }
    if (command === "issue_team_ai_provider_secret") {
      throw Object.assign(new Error("You no longer have access to this team."), {
        status: 403,
      });
    }
    if (command === "clear_team_ai_provider_cache") {
      clearedProviderIds.push(payload.providerId);
      assert.equal(payload.installationId, 42);
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await assert.rejects(
    () => ensureSelectedTeamAiProviderReady(() => {}, "openai"),
    /no longer have access to this team/i,
  );

  assert.deepEqual(
    [...clearedProviderIds].sort(),
    ["claude", "deepseek", "gemini", "openai"],
  );
  assert.equal(state.aiSettings.teamShared.status, "error");
  assert.match(state.aiSettings.teamShared.error, /no longer have access to this team/i);
});

test("AI key load and save flows populate and persist aiSettings state", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings = {
    ...state.aiSettings,
    returnScreen: "teams",
  };

  let savedPayload = null;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return "sk-existing";
    }
    if (command === "validate_ai_provider_secret" || command === "list_ai_provider_models") {
      return [
        { id: "gpt-5.4", label: "gpt-5.4" },
        { id: "gpt-5.4-mini", label: "gpt-5.4-mini" },
      ];
    }
    if (command === "save_ai_provider_secret") {
      savedPayload = payload;
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadAiProviderSecret(() => {});
  assert.equal(state.aiSettings.status, "ready");
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  assert.equal(state.aiSettings.hasLoaded, true);

  updateAiProviderSecretDraft("  sk-updated  ");
  await saveAiProviderSecret(() => {});

  assert.deepEqual(savedPayload, {
    providerId: "openai",
    apiKey: "  sk-updated  ",
  });
  assert.equal(state.aiSettings.status, "ready");
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  assert.equal(state.aiSettings.successMessage, "OpenAI key saved.");
  assert.deepEqual(
    state.aiSettings.actionConfig.modelOptionsByProvider.openai.options,
    [
      { id: "gpt-5.4", label: "gpt-5.4" },
      { id: "gpt-5.4-mini", label: "gpt-5.4-mini" },
    ],
  );

  updateAiProviderSecretDraft("sk-next");
  assert.equal(state.aiSettings.successMessage, "");
});

function installKeyCheckSaveHandler({ listModels }) {
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return payload.providerId === "openai" ? "sk-openai" : null;
    }
    if (command === "save_ai_provider_secret") {
      return null;
    }
    if (command === "validate_ai_provider_secret" || command === "list_ai_provider_models") {
      return listModels();
    }

    throw new Error(`Unexpected command: ${command}`);
  };
}

test("new API key stays visible until verification succeeds, then is discarded from settings", async () => {
  resetSessionState();
  state.screen = "aiKey";
  const check = createDeferred();
  const checking = createDeferred();
  installKeyCheckSaveHandler({
    listModels: () => {
      checking.resolve();
      return check.promise;
    },
  });
  updateAiProviderSecretDraft("sk-new");
  const saving = saveAiProviderSecret(() => {});
  await checking.promise;
  assert.equal(state.aiSettings.status, "saving");
  assert.equal(state.aiSettings.apiKey, "sk-new");
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
  check.resolve([{ id: "gpt-6-astra", label: "gpt-6-astra" }]);
  await saving;
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  assert.equal(state.aiSettings.status, "ready");
  const saveCount = invokeLog.filter(({ command }) => command === "save_ai_provider_secret").length;
  await saveAiProviderSecret(() => {});
  assert.equal(invokeLog.filter(({ command }) => command === "save_ai_provider_secret").length, saveCount);
});

test("a failed key save leaves the entered draft visible", async () => {
  resetSessionState();
  state.screen = "aiKey";
  invokeHandler = async () => { throw new Error("Could not save key"); };
  updateAiProviderSecretDraft("sk-unsaved");
  await saveAiProviderSecret(() => {});
  assert.equal(state.aiSettings.apiKey, "sk-unsaved");
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
  assert.equal(state.aiSettings.status, "error");
});

test("key check badge says the provider is unreachable on a transient provider failure", async () => {
  resetSessionState();
  state.screen = "aiKey";
  installKeyCheckSaveHandler({
    listModels: () => {
      throw new Error("OpenAI is temporarily unavailable. Please try again in a few minutes.");
    },
  });

  const badgeTexts = [];
  const render = () => {
    badgeTexts.push(getNoticeBadgeText());
  };

  updateAiProviderSecretDraft("sk-new");
  await saveAiProviderSecret(render);

  assert.equal(state.aiSettings.status, "error");
  assert.equal(state.aiSettings.apiKey, "sk-new");
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
  assert.ok(badgeTexts.includes("Couldn't reach OpenAI to check this key — try again later"));
  assert.ok(!badgeTexts.includes("This OpenAI key is not working"));
  assert.notEqual(getNoticeBadgeText(), "Checking key...");
});

test("key check badge still reports a not-working key on a non-transient failure", async () => {
  resetSessionState();
  state.screen = "aiKey";
  installKeyCheckSaveHandler({
    listModels: () => {
      throw new Error("Incorrect API key provided.");
    },
  });

  const badgeTexts = [];
  const render = () => {
    badgeTexts.push(getNoticeBadgeText());
  };

  updateAiProviderSecretDraft("sk-new");
  await saveAiProviderSecret(render);

  assert.equal(state.aiSettings.status, "error");
  assert.equal(state.aiSettings.apiKey, "sk-new");
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
  assert.ok(badgeTexts.includes("This OpenAI key is not working"));
  assert.notEqual(getNoticeBadgeText(), "Checking key...");
});

test("key check badge is cleared when the settings scope changes mid-check", async () => {
  resetSessionState();
  state.screen = "aiKey";
  installKeyCheckSaveHandler({
    listModels: () => {
      state.screen = "teams";
      return [{ id: "gpt-5.4", label: "gpt-5.4" }];
    },
  });

  updateAiProviderSecretDraft("sk-new");
  await saveAiProviderSecret(() => {});

  assert.equal(getNoticeBadgeText(), "");
});


test("candidate verification cannot be satisfied by concurrent background discovery", async () => {
  resetSessionState();
  state.screen = "aiKey";
  const discovery = createDeferred();
  const discovering = createDeferred();
  const validation = createDeferred();
  const validating = createDeferred();
  let stored = "sk-working";
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? stored : null;
    if (command === "list_ai_provider_models") { discovering.resolve(); return discovery.promise; }
    if (command === "validate_ai_provider_secret") {
      assert.deepEqual(payload, { providerId: "openai", apiKey: "sk-invalid" });
      validating.resolve();
      return validation.promise;
    }
    if (command === "save_ai_provider_secret") { stored = payload.apiKey; return; }
    throw new Error(`Unexpected command: ${command}`);
  };
  const background = refreshAiSavedProviders(() => {});
  await discovering.promise;
  updateAiProviderSecretDraft("sk-invalid");
  const saving = saveAiProviderSecret(() => {});
  await validating.promise;
  discovery.resolve([{ id: "gpt-6-astra", label: "gpt-6-astra" }]);
  await background;
  assert.equal(state.aiSettings.status, "saving");
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
  assert.equal(stored, "sk-working");
  validation.reject(new Error("Incorrect API key provided."));
  await saving;
  assert.equal(stored, "sk-working");
  assert.equal(state.aiSettings.status, "error");
  assert.equal(state.aiSettings.apiKey, "sk-invalid");
  assert.equal(invokeLog.some(({ command }) => command === "save_ai_provider_secret"), false);
});

test("a stale discovery cannot replace models verified for the newly saved key", async () => {
  resetSessionState();
  state.screen = "aiKey";
  const discovery = createDeferred();
  const discovering = createDeferred();
  let stored = "sk-old";
  const verifiedModels = [{ id: "gpt-6-astra", label: "gpt-6-astra" }];
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? stored : null;
    if (command === "list_ai_provider_models") { discovering.resolve(); return discovery.promise; }
    if (command === "validate_ai_provider_secret") return verifiedModels;
    if (command === "save_ai_provider_secret") { stored = payload.apiKey; return; }
    throw new Error(`Unexpected command: ${command}`);
  };
  const background = refreshAiSavedProviders(() => {});
  await discovering.promise;
  updateAiProviderSecretDraft("sk-new");
  await saveAiProviderSecret(() => {});
  assert.equal(stored, "sk-new");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  discovery.reject(new Error("Old request failed"));
  await background;
  assert.deepEqual(state.aiSettings.actionConfig.modelOptionsByProvider.openai.options, verifiedModels);
  assert.equal(state.aiSettings.actionConfig.modelOptionsByProvider.openai.error, "");
});

test("a rejected team replacement leaves the shared credential and local cache untouched", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: true });
  installReadyTeamAiState();
  state.screen = "aiKey";
  const secretsBefore = cloneValue(state.aiSettings.teamShared.secrets);
  invokeHandler = async (command) => {
    assert.equal(command, "validate_ai_provider_secret");
    throw new Error("Incorrect API key provided.");
  };
  updateAiProviderSecretDraft("sk-invalid-team-key");
  await saveAiProviderSecret(() => {});
  assert.equal(state.aiSettings.status, "error");
  assert.deepEqual(state.aiSettings.teamShared.secrets, secretsBefore);
  assert.deepEqual(invokeLog.map(({ command }) => command), ["validate_ai_provider_secret"]);
});

for (const phase of ["verification", "storage"]) {
  test(`leaving Settings during ${phase} still finalizes the saved key`, async () => {
    resetSessionState();
    state.screen = "aiKey";
    const pending = createDeferred();
    const started = createDeferred();
    let stored = "sk-old";
    invokeHandler = async (command, payload = {}) => {
      if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? stored : null;
      if (command === "validate_ai_provider_secret") {
        if (phase === "verification") { started.resolve(); await pending.promise; }
        return [{ id: "gpt-6-astra", label: "gpt-6-astra" }];
      }
      if (command === "save_ai_provider_secret") {
        if (phase === "storage") { started.resolve(); await pending.promise; }
        stored = payload.apiKey;
        return;
      }
      throw new Error(`Unexpected command: ${command}`);
    };
    updateAiProviderSecretDraft("sk-new");
    const saving = saveAiProviderSecret(() => {});
    await started.promise;
    state.screen = "teams";
    pending.resolve();
    await saving;
    assert.equal(stored, "sk-new");
    assert.equal(state.screen, "teams");
    assert.equal(state.aiSettings.apiKey, "");
    assert.equal(state.aiSettings.apiKeyIsSaved, true);
    state.screen = "aiKey";
    await loadAiProviderSecret(() => {});
    assert.equal(state.aiSettings.apiKey, "");
    assert.equal(state.aiSettings.apiKeyIsSaved, true);
  });
}

test("reopening Settings during verification preserves the pending save and blocks duplicates", async () => {
  resetSessionState();
  state.screen = "aiKey";
  const validation = createDeferred();
  const validating = createDeferred();
  let stored = "sk-old";
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? stored : null;
    if (command === "validate_ai_provider_secret") { validating.resolve(); return validation.promise; }
    if (command === "save_ai_provider_secret") { stored = payload.apiKey; return; }
    throw new Error(`Unexpected command: ${command}`);
  };
  updateAiProviderSecretDraft("sk-new");
  const saving = saveAiProviderSecret(() => {});
  await validating.promise;
  state.screen = "teams";
  state.screen = "aiKey";
  await loadAiProviderSecret(() => {});
  assert.equal(state.aiSettings.status, "saving");
  await saveAiProviderSecret(() => {});
  assert.equal(invokeLog.filter(({ command }) => command === "validate_ai_provider_secret").length, 1);
  validation.resolve([{ id: "gpt-6-astra", label: "gpt-6-astra" }]);
  await saving;
  assert.equal(stored, "sk-new");
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
});

test("switching teams during candidate verification prevents a stale credential write", async () => {
  resetSessionState();
  state.screen = "aiKey";
  const validation = createDeferred();
  const validating = createDeferred();
  invokeHandler = async (command) => {
    assert.equal(command, "validate_ai_provider_secret");
    validating.resolve();
    return validation.promise;
  };
  updateAiProviderSecretDraft("sk-team-a");
  const saving = saveAiProviderSecret(() => {});
  await validating.promise;
  state.selectedTeamId = "team-b";
  updateAiProviderSecretDraft("sk-team-b");
  validation.resolve([{ id: "gpt-6-astra", label: "gpt-6-astra" }]);
  await saving;
  assert.deepEqual(invokeLog.map(({ command }) => command), ["validate_ai_provider_secret"]);
  assert.equal(state.aiSettings.apiKey, "sk-team-b");
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
});

test("failed removal keeps the saved key available for a successful retry", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings.status = "ready";
  state.aiSettings.apiKeyIsSaved = true;
  let stored = "sk-working";
  let attempts = 0;
  invokeHandler = async (command, payload = {}) => {
    if (command === "clear_ai_provider_secret") {
      if (++attempts === 1) throw new Error("Could not delete key");
      stored = null;
      return;
    }
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? stored : null;
    throw new Error(`Unexpected command: ${command}`);
  };
  await removeAiProviderSecret(() => {});
  assert.equal(stored, "sk-working");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  assert.equal(state.aiSettings.status, "error");
  await removeAiProviderSecret(() => {});
  assert.equal(stored, null);
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
  assert.equal(state.aiSettings.status, "ready");
});


test("a late local read cannot restore a successfully removed key", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings.status = "ready";
  state.aiSettings.apiKeyIsSaved = true;
  const removing = createDeferred();
  const removal = createDeferred();
  const staleRead = createDeferred();
  let reads = 0;
  invokeHandler = async (command, payload = {}) => {
    if (command === "clear_ai_provider_secret") { removing.resolve(); return removal.promise; }
    if (command === "load_ai_provider_secret") {
      if (payload.providerId === "openai" && ++reads === 1) return staleRead.promise;
      return null;
    }
    throw new Error(`Unexpected command: ${command}`);
  };
  const deleting = removeAiProviderSecret(() => {});
  await removing.promise;
  const loading = loadAiProviderSecret(() => {});
  removal.resolve();
  await deleting;
  staleRead.resolve("sk-deleted");
  await loading;
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
  assert.equal(state.aiSettings.apiKey, "");
});

test("a failed settings read cannot interrupt candidate verification", async () => {
  resetSessionState();
  state.screen = "aiKey";
  const validation = createDeferred();
  const validating = createDeferred();
  invokeHandler = async (command) => {
    if (command === "validate_ai_provider_secret") { validating.resolve(); return validation.promise; }
    if (command === "load_ai_provider_secret") throw new Error("Local read failed");
    if (command === "save_ai_provider_secret") throw new Error("Local write failed");
    throw new Error(`Unexpected command: ${command}`);
  };
  updateAiProviderSecretDraft("sk-new");
  const saving = saveAiProviderSecret(() => {});
  await validating.promise;
  await loadAiProviderSecret(() => {});
  assert.equal(state.aiSettings.status, "saving");
  await saveAiProviderSecret(() => {});
  assert.equal(invokeLog.filter(({ command }) => command === "validate_ai_provider_secret").length, 1);
  validation.resolve([{ id: "gpt-6-astra", label: "gpt-6-astra" }]);
  await saving;
  assert.equal(state.aiSettings.status, "error");
  assert.equal(state.aiSettings.error, "Local write failed");
  assert.equal(state.aiSettings.apiKey, "sk-new");
  assert.equal(state.aiSettings.apiKeyIsSaved, false);
});

test("empty Save does not delete a credential", async () => {
  resetSessionState();
  state.screen = "aiKey";
  updateAiProviderSecretDraft("   ");
  await saveAiProviderSecret(() => {});
  assert.equal(invokeLog.length, 0);
});

function installOpenAiAstraModelListHandler() {
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return payload.providerId === "openai" ? "sk-openai" : null;
    }
    if (command === "validate_ai_provider_secret" || command === "list_ai_provider_models") {
      return [
        { id: "gpt-6-astra", label: "gpt-6-astra" },
        { id: "gpt-5.6-sol", label: "gpt-5.6-sol" },
        { id: "gpt-5.6-terra", label: "gpt-5.6-terra" },
        { id: "gpt-5.6-luna", label: "gpt-5.6-luna" },
      ];
    }

    throw new Error(`Unexpected command: ${command}`);
  };
}

test("model list refresh keeps a chosen OpenAI model that is no longer listed", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: { providerId: "openai", modelId: "gpt-5.4-mini" },
    },
  };
  installOpenAiAstraModelListHandler();

  await refreshAiSavedProviders(() => {});

  assert.deepEqual(state.aiSettings.actionConfig.unified, {
    providerId: "openai",
    modelId: "gpt-5.4-mini",
  });
});

test("model list refresh repicks the never-configured default to the newest flagship", async () => {
  resetSessionState();
  state.screen = "aiKey";
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-6-astra");
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return payload.providerId === "openai" ? "sk-openai" : null;
    }
    if (command === "validate_ai_provider_secret" || command === "list_ai_provider_models") {
      // The default is no longer listed, as happens once newer models ship.
      return [
        { id: "gpt-6.1-astra", label: "gpt-6.1-astra" },
        { id: "gpt-6.1-terra", label: "gpt-6.1-terra" },
        { id: "gpt-5.6-sol", label: "gpt-5.6-sol" },
      ];
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await refreshAiSavedProviders(() => {});

  assert.deepEqual(state.aiSettings.actionConfig.unified, {
    providerId: "openai",
    modelId: "gpt-6.1-astra",
  });
});

test("AI key provider selection loads and saves keys independently by provider", async () => {
  resetSessionState();
  state.screen = "aiKey";

  const storedKeys = {
    openai: "sk-openai",
    gemini: "gm-existing",
    claude: null,
    deepseek: "ds-existing",
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      return storedKeys[payload.providerId] ?? null;
    }
    if (command === "validate_ai_provider_secret" || command === "list_ai_provider_models") {
      return [{ id: "gpt-5.4-mini", label: "gpt-5.4-mini" }];
    }
    if (command === "save_ai_provider_secret") {
      storedKeys[payload.providerId] = String(payload.apiKey ?? "").trim() || null;
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadAiProviderSecret(() => {});
  assert.equal(state.aiSettings.providerId, "openai");
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);

  await selectAiProvider(() => {}, "gemini");
  assert.equal(state.aiSettings.providerId, "gemini");
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);

  updateAiProviderSecretDraft("  gm-updated  ");
  await saveAiProviderSecret(() => {});

  assert.equal(storedKeys.gemini, "gm-updated");
  assert.equal(storedKeys.openai, "sk-openai");
  assert.equal(state.aiSettings.successMessage, "Gemini key saved.");

  await selectAiProvider(() => {}, "openai");
  assert.equal(state.aiSettings.providerId, "openai");
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);

  assert.deepEqual(
    invokeLog
      .filter((entry) => entry.command === "save_ai_provider_secret")
      .map((entry) => entry.payload),
    [{
      providerId: "gemini",
      apiKey: "  gm-updated  ",
    }],
  );
});

test("saveAiProviderSecret initializes shared team action preferences for the saved provider", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: true });
  state.screen = "aiKey";

  const brokerKeypair = await generateTeamAiMemberKeypair();
  let cachedTeamApiKey = null;
  const savedTeamSettingsPayloads = [];

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_broker_public_key") {
      return {
        algorithm: "rsa-oaep-sha256-v1",
        publicKeyPem: brokerKeypair.publicKeyPem,
      };
    }
    if (command === "save_team_ai_provider_secret") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 4,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "save_team_ai_provider_cache") {
      cachedTeamApiKey = payload.apiKey;
      return null;
    }
    if (command === "load_team_ai_settings") {
      return null;
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: null,
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 4,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 42);
      return cachedTeamApiKey;
    }
    if (command === "load_team_ai_provider_cache") {
      return {
        apiKey: cachedTeamApiKey,
        keyVersion: 4,
      };
    }
    if (command === "validate_ai_provider_secret" || command === "list_ai_provider_models") {
      return [
        { id: "gpt-5.4", label: "gpt-5.4" },
        { id: "gpt-5.4-mini", label: "gpt-5.4-mini" },
      ];
    }
    if (command === "save_team_ai_settings") {
      savedTeamSettingsPayloads.push(payload);
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: payload.actionPreferences,
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  updateAiProviderSecretDraft("  sk-team-openai  ");
  await saveAiProviderSecret(() => {});
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(state.aiSettings.providerId, "openai");
  assert.equal(state.aiSettings.successMessage, "OpenAI key saved.");
  assert.ok(savedTeamSettingsPayloads.length >= 1);
  assert.equal(savedTeamSettingsPayloads[0].actionPreferences.unified.providerId, "openai");
  assert.equal(savedTeamSettingsPayloads[0].actionPreferences.unified.modelId, "gpt-5.4");
});

test("ensureSharedAiActionConfigurationLoaded applies the saved team action preferences", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };
  saveStoredTeamAiSnapshot(42, "team-one", {
    settings: createTeamAiSettings(),
    secrets: createTeamAiSecrets(),
    lastInspectedTeamMetadataHeadOid: "head-1",
  }, "tester");
  invokeHandler = async (command) => {
    throw new Error(`Ordinary action configuration load must not invoke ${command}`);
  };

  await ensureSharedAiActionConfigurationLoaded(() => {});

  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-5.4-mini");
});

test("ensureSharedAiActionConfigurationLoaded leaves a ready team state alone", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  state.aiSettings = {
    ...state.aiSettings,
    teamShared: {
      ...createTeamAiSharedState(),
      teamId: "team-1",
      status: "ready",
      isOwner: false,
      settings: {
        schemaVersion: 1,
        updatedAt: "2026-04-15T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "gemini",
            modelId: "gemini-3-flash-preview",
          },
          actions: {},
        },
      },
      secrets: {
        schemaVersion: 1,
        updatedAt: "2026-04-15T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: null,
          gemini: {
            configured: true,
            keyVersion: 4,
            algorithm: "rsa-oaep-sha256-v1",
          },
          claude: null,
          deepseek: null,
        },
      },
    },
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };

  invokeHandler = async (command) => {
    throw new Error(`Ordinary action configuration load must not invoke ${command}`);
  };

  await ensureSharedAiActionConfigurationLoaded(() => {});

  assert.equal(state.aiSettings.actionConfig.unified.providerId, "gemini");
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gemini-3-flash-preview");
  assert.equal(invokeLog.length, 0);
});

test("team metadata reconciliation persists the locally loaded action preferences", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false, login: "tester" });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };

  invokeHandler = async (command) => {
    if (command === "load_local_team_ai_metadata_snapshot") {
      return {
        currentHeadOid: "head-2",
        settings: createTeamAiSettings(),
        secrets: { providers: {} },
      };
    }
    if (command === "load_team_ai_provider_cache") {
      return { apiKey: null, keyVersion: null };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await reconcileSelectedTeamAiAfterMetadataSync(state.teams[0], {
    currentHeadOid: "head-2",
  });

  const storedTeamPreferences = loadStoredTeamAiActionPreferences("tester", 42);
  assert.equal(storedTeamPreferences.unified.providerId, "openai");
  assert.equal(storedTeamPreferences.unified.modelId, "gpt-5.4-mini");
  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-5.4-mini");
});

test("team metadata reconciliation does not load shared provider caches for viewers", async () => {
  resetSessionState();
  installSelectedTeam({ membershipRole: "readonly", login: "viewer" });

  invokeHandler = async (command) => {
    if (command === "load_local_team_ai_metadata_snapshot") {
      return {
        currentHeadOid: "head-viewer",
        settings: createTeamAiSettings(),
        secrets: createTeamAiSecrets("openai", 6),
      };
    }
    throw new Error(`Viewer metadata reconciliation must not invoke ${command}`);
  };

  const result = await reconcileSelectedTeamAiAfterMetadataSync(state.teams[0], {
    currentHeadOid: "head-viewer",
  });

  assert.equal(result, true);
  assert.deepEqual(
    invokeLog.map((entry) => entry.command),
    ["load_local_team_ai_metadata_snapshot"],
  );
  assert.equal(
    state.aiSettings.teamShared.lastInspectedTeamMetadataHeadOid,
    "head-viewer",
  );
  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");
});

test("team metadata reconciliation skips key issuance when versions match and ignores the same head", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  let localSnapshotLoads = 0;
  let issueCount = 0;

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_local_team_ai_metadata_snapshot") {
      localSnapshotLoads += 1;
      return {
        currentHeadOid: "head-matching-key",
        settings: createTeamAiSettings(),
        secrets: createTeamAiSecrets("openai", 5),
      };
    }
    if (command === "load_team_ai_provider_cache") {
      return payload.providerId === "openai"
        ? { apiKey: "sk-current-team-key", keyVersion: 5 }
        : { apiKey: null, keyVersion: null };
    }
    if (command === "issue_team_ai_provider_secret") {
      issueCount += 1;
      throw new Error("A matching key must not be fetched");
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const firstResult = await reconcileSelectedTeamAiAfterMetadataSync(state.teams[0], {
    currentHeadOid: "head-matching-key",
  });
  const secondResult = await reconcileSelectedTeamAiAfterMetadataSync(state.teams[0], {
    currentHeadOid: "head-matching-key",
  });

  assert.equal(firstResult, true);
  assert.equal(secondResult, false);
  assert.equal(localSnapshotLoads, 1);
  assert.equal(issueCount, 0);
  assert.equal(
    state.aiSettings.teamShared.lastInspectedTeamMetadataHeadOid,
    "head-matching-key",
  );
});

test("team metadata reconciliation fetches a key in the background when its version changes", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  const memberKeypair = await generateTeamAiMemberKeypair();
  const issuedWrappedKey = await encryptTeamAiPlaintext(
    "sk-new-team-key",
    memberKeypair.publicKeyPem,
  );
  let issueCount = 0;

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_local_team_ai_metadata_snapshot") {
      return {
        currentHeadOid: "head-new-key",
        settings: createTeamAiSettings(),
        secrets: createTeamAiSecrets("openai", 6),
      };
    }
    if (command === "load_ai_provider_secret") {
      return null;
    }
    if (command === "load_team_ai_provider_cache") {
      return payload.providerId === "openai"
        ? { apiKey: "sk-old-team-key", keyVersion: 5 }
        : { apiKey: null, keyVersion: null };
    }
    if (command === "load_team_ai_member_keypair") {
      return memberKeypair;
    }
    if (command === "issue_team_ai_provider_secret") {
      issueCount += 1;
      return {
        providerId: "openai",
        keyVersion: 6,
        wrappedKey: issuedWrappedKey,
      };
    }
    if (command === "save_team_ai_provider_cache") {
      assert.deepEqual(payload, {
        installationId: 42,
        providerId: "openai",
        apiKey: "sk-new-team-key",
        keyVersion: 6,
      });
      return null;
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const result = await reconcileSelectedTeamAiAfterMetadataSync(state.teams[0], {
    currentHeadOid: "head-new-key",
  });

  assert.equal(result, true);
  assert.equal(issueCount, 1);
  assert.equal(
    state.aiSettings.teamShared.lastInspectedTeamMetadataHeadOid,
    "head-new-key",
  );
});

test("applyStoredSelectedTeamAiActionPreferences prefers the team-scoped selection over the generic selection", () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false, login: "tester" });
  saveStoredAiActionPreferences({
    detailedConfiguration: false,
    unified: {
      providerId: "gemini",
      modelId: "gemini-3-flash-preview",
    },
    actions: {},
  }, "tester", null);
  saveStoredAiActionPreferences({
    detailedConfiguration: false,
    unified: {
      providerId: "openai",
      modelId: "gpt-5.4-mini",
    },
    actions: {},
  }, "tester", 42);

  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };

  const applied = applyStoredSelectedTeamAiActionPreferences(() => {});

  assert.equal(applied, true);
  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-5.4-mini");
});

test("loadSelectedChapterEditorData applies cached team action preferences without a broker refresh", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false, login: "tester" });
  state.screen = "translate";
  state.selectedProjectId = "project-1";
  state.selectedChapterId = "chapter-1";
  state.projects = [{
    id: "project-1",
    name: "Project One",
    chapters: [{
      id: "chapter-1",
      name: "Chapter One",
      selectedSourceLanguageCode: "es",
      selectedTargetLanguageCode: "vi",
      languages: [
        { code: "es", name: "Spanish" },
        { code: "vi", name: "Vietnamese" },
      ],
      linkedGlossary: null,
    }],
  }];
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };
  saveStoredAiActionPreferences(
    createTeamAiSettings().actionPreferences,
    "tester",
    42,
  );

  invokeHandler = async (command) => {
    if (command === "load_gtms_chapter_editor_data") {
      return {
        chapterId: "chapter-1",
        fileTitle: "Chapter One",
        languages: [
          { code: "es", name: "Spanish" },
          { code: "vi", name: "Vietnamese" },
        ],
        selectedSourceLanguageCode: "es",
        selectedTargetLanguageCode: "vi",
        wordCounts: { es: 1 },
        rows: [{
          rowId: "row-1",
          fields: {
            es: "Hola",
            vi: "",
          },
          fieldStates: {},
        }],
      };
    }
    if (command === "load_team_ai_settings") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "openai",
            modelId: "gpt-5.4-mini",
          },
          actions: {},
        },
      };
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 5,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadSelectedChapterEditorDataFlow(() => {}, {}, {
    applyEditorUiState,
    normalizeEditorRows,
    applyChapterMetadataToState() {},
    loadActiveEditorFieldHistory() {},
    async flushDirtyEditorRows() {
      return true;
    },
    persistEditorChapterSelections() {},
  });
  await Promise.resolve();

  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-5.4-mini");
  assert.equal(
    invokeLog.some((entry) => entry.command === "load_team_ai_settings"),
    false,
  );
});

test("the local fluency tone survives chapter reloads and team switches for the same login", async () => {
  resetSessionState();
  installSelectedTeam({ login: "tone-user" });
  state.screen = "translate";
  state.selectedChapterId = "chapter-1";
  const chapters = [{ id: "chapter-1" }, { id: "chapter-2" }];
  state.projects = [{ id: "project-1", name: "Project One", chapters }];
  const loadPayload = (command, { input }) => {
    assert.equal(command, "load_gtms_chapter_editor_data");
    return {
      chapterId: input.chapterId,
      languages: [{ code: "es", role: "source" }, { code: "vi", role: "target" }],
      rows: [{ rowId: "row-1", fields: { es: "Hola", vi: "Xin chào" } }],
    };
  };
  invokeHandler = loadPayload;
  assert.equal(loadEditorFluencyTone().id, "direct");

  assert.ok(await reloadSelectedChapterEditorData());
  saveEditorFluencyTone("poetic");
  assert.ok(await reloadSelectedChapterEditorData());
  assert.equal(loadEditorFluencyTone().id, "poetic");

  const started = createDeferred();
  const resume = createDeferred();
  invokeHandler = async (...args) => {
    started.resolve();
    await resume.promise;
    return loadPayload(...args);
  };
  const refresh = reloadSelectedChapterEditorData(undefined, { preserveVisibleRows: true });
  await started.promise;
  saveEditorFluencyTone("direct");
  resume.resolve();
  assert.ok(await refresh);
  assert.equal(loadEditorFluencyTone().id, "direct");

  invokeHandler = loadPayload;
  state.selectedChapterId = "chapter-2";
  assert.ok(await reloadSelectedChapterEditorData());
  assert.equal(loadEditorFluencyTone().id, "direct");

  saveEditorFluencyTone("formal");
  installSelectedTeam({ login: "tone-user", teamId: "team-2", installationId: 43 });
  assert.ok(await reloadSelectedChapterEditorData());
  assert.equal(loadEditorFluencyTone().id, "formal");

  setActiveStorageLogin("another-tone-user");
  assert.equal(loadEditorFluencyTone().id, "direct");
  setActiveStorageLogin("tone-user");
  assert.equal(loadEditorFluencyTone().id, "formal");
});

test("loadSelectedChapterEditorData does not carry preview language from the previously opened chapter", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false, login: "tester" });
  state.screen = "translate";
  state.selectedProjectId = "project-1";
  state.offline = {
    ...state.offline,
    isEnabled: true,
  };
  state.projects = [{
    id: "project-1",
    name: "Project One",
    chapters: [
      {
        id: "chapter-tri",
        name: "Spanish to Vietnamese",
        selectedSourceLanguageCode: "es",
        selectedTargetLanguageCode: "vi",
        languages: [
          { code: "es", name: "Spanish" },
          { code: "en", name: "English" },
          { code: "vi", name: "Vietnamese" },
        ],
        linkedGlossary: null,
      },
      {
        id: "chapter-en",
        name: "English Only",
        selectedSourceLanguageCode: "en",
        selectedTargetLanguageCode: "en",
        languages: [
          { code: "en", name: "English" },
        ],
        linkedGlossary: null,
      },
    ],
  }];

  const payloads = {
    "chapter-tri": {
      chapterId: "chapter-tri",
      fileTitle: "Spanish to Vietnamese",
      languages: [
        { code: "es", name: "Spanish" },
        { code: "en", name: "English" },
        { code: "vi", name: "Vietnamese" },
      ],
      selectedSourceLanguageCode: "es",
      selectedTargetLanguageCode: "vi",
      wordCounts: { es: 1 },
      rows: [{
        rowId: "row-1",
        fields: {
          es: "Hola",
          en: "Hello",
          vi: "Xin chao",
        },
        fieldStates: {},
      }],
    },
    "chapter-en": {
      chapterId: "chapter-en",
      fileTitle: "English Only",
      languages: [
        { code: "en", name: "English" },
      ],
      selectedSourceLanguageCode: "en",
      selectedTargetLanguageCode: "en",
      wordCounts: { en: 1 },
      rows: [{
        rowId: "row-1",
        fields: {
          en: "Only English",
        },
        fieldStates: {},
      }],
    },
  };

  invokeHandler = async (command, payload) => {
    if (command === "load_gtms_chapter_editor_data") {
      return payloads[payload?.input?.chapterId];
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  const operations = {
    applyEditorUiState,
    normalizeEditorRows,
    applyChapterMetadataToState() {},
    loadActiveEditorFieldHistory() {},
    async flushDirtyEditorRows() {
      return true;
    },
    persistEditorChapterSelections() {},
  };

  state.selectedChapterId = "chapter-tri";
  await loadSelectedChapterEditorDataFlow(() => {}, {}, operations);
  assert.equal(selectedEditorPreviewLanguageCode(state.editorChapter), "vi");
  state.editorChapter = {
    ...state.editorChapter,
    previewLanguageCode: selectedEditorPreviewLanguageCode(state.editorChapter),
  };

  state.selectedChapterId = "chapter-en";
  await loadSelectedChapterEditorDataFlow(() => {}, {}, operations);
  assert.equal(selectedEditorPreviewLanguageCode(state.editorChapter), "en");
  state.editorChapter = {
    ...state.editorChapter,
    previewLanguageCode: selectedEditorPreviewLanguageCode(state.editorChapter),
  };

  state.selectedChapterId = "chapter-tri";
  await loadSelectedChapterEditorDataFlow(() => {}, {}, operations);

  assert.equal(state.editorChapter.previewLanguageCode, null);
  assert.equal(selectedEditorPreviewLanguageCode(state.editorChapter), "vi");
});

test("loadSelectedChapterEditorData starts on the conflict filter for chapters with imported conflicts", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false, login: "tester" });
  state.screen = "translate";
  state.selectedProjectId = "project-1";
  state.selectedChapterId = "chapter-1";
  state.offline = {
    ...state.offline,
    isEnabled: true,
  };
  state.projects = [{
    id: "project-1",
    name: "Project One",
    chapters: [{
      id: "chapter-1",
      name: "Chapter One",
      selectedSourceLanguageCode: "es",
      selectedTargetLanguageCode: "vi",
      hasImportedEditorConflicts: true,
      languages: [
        { code: "es", name: "Spanish" },
        { code: "vi", name: "Vietnamese" },
      ],
      linkedGlossary: null,
    }],
  }];

  invokeHandler = async (command) => {
    if (command === "load_gtms_chapter_editor_data") {
      return {
        chapterId: "chapter-1",
        fileTitle: "Chapter One",
        languages: [
          { code: "es", name: "Spanish" },
          { code: "vi", name: "Vietnamese" },
        ],
        selectedSourceLanguageCode: "es",
        selectedTargetLanguageCode: "vi",
        wordCounts: { es: 1 },
        rows: [{
          rowId: "row-1",
          fields: {
            es: "Hola",
            vi: "",
          },
          fieldStates: {},
        }],
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadSelectedChapterEditorDataFlow(() => {}, {}, {
    applyEditorUiState,
    normalizeEditorRows,
    applyChapterMetadataToState() {},
    loadActiveEditorFieldHistory() {},
    async flushDirtyEditorRows() {
      return true;
    },
    persistEditorChapterSelections() {},
  });

  assert.equal(state.editorChapter.filters.rowFilterMode, EDITOR_ROW_FILTER_MODE_HAS_CONFLICT);
});

function installCachedAiSettingsPage() {
  resetSessionState();
  installSelectedTeam({ canDelete: true });
  state.screen = "aiKey";
  const settings = createTeamAiSettings("openai", "gpt-5.6-sol");
  const secrets = createTeamAiSecrets();
  saveStoredTeamAiSnapshot(42, "team-one", { settings, secrets }, "tester");
  installReadyTeamAiState({ settings, secrets, isOwner: true });
  state.aiSettings = {
    ...state.aiSettings,
    status: "ready",
    apiKey: "",
    apiKeyIsSaved: true,
    hasLoaded: true,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: settings.actionPreferences.unified,
      availableProvidersStatus: "ready",
      savedProviderIds: ["openai"],
      modelOptionsByProvider: {
        ...state.aiSettings.actionConfig.modelOptionsByProvider,
        openai: {
          status: "ready",
          error: "",
          hasLoaded: true,
          options: ["gpt-6-astra", "gpt-5.6-sol"].map((id) => ({ id, label: id })),
        },
      },
    },
  };
  return { settings, secrets };
}

test("AI settings shows local data during remote refresh and preserves a newer model save", async () => {
  const { settings, secrets } = installCachedAiSettingsPage();
  const broker = createDeferred();
  const models = createDeferred();
  const modelsStarted = createDeferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings") return broker.promise;
    if (command === "load_team_ai_secrets_metadata") return secrets;
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? "sk-local" : null;
    if (command === "load_team_ai_provider_cache") return { apiKey: "sk-local", keyVersion: 5 };
    if (command === "list_ai_provider_models") {
      modelsStarted.resolve();
      return models.promise;
    }
    if (command === "probe_ai_provider_model") return null;
    if (command === "save_team_ai_settings") return { ...settings, actionPreferences: payload.actionPreferences };
    throw new Error(`Unexpected command: ${command}`);
  };

  const loading = loadAiSettingsPage(() => {});
  await modelsStarted.promise;
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  assert.equal(state.aiSettings.status, "ready");
  assert.equal(aiActionControlsAreBusy(), false);
  assert.equal(state.aiSettings.actionConfig.modelOptionsByProvider.openai.isRefreshing, true);
  assert.equal(invokeLog.some(({ command }) => command === "save_team_ai_settings"), false);

  await updateAiActionModel(() => {}, "unified", "gpt-6-astra");
  broker.resolve(settings);
  models.resolve([{ id: "gpt-6-astra", label: "gpt-6-astra" }]);
  await loading;
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-6-astra");
  assert.equal(state.aiSettings.teamShared.settings.actionPreferences.unified.modelId, "gpt-6-astra");
  assert.equal(aiActionControlsAreBusy(), false);
});

test("AI settings seeds disk metadata and starts model discovery before the broker responds", async () => {
  const { settings, secrets } = installCachedAiSettingsPage();
  state.aiSettings.teamShared = createTeamAiSharedState();
  state.aiSettings.hasLoaded = false;
  state.aiSettings.apiKeyIsSaved = false;
  state.aiSettings.apiKey = "";
  state.aiSettings.actionConfig.savedProviderIds = [];
  state.aiSettings.actionConfig.availableProvidersStatus = "idle";
  state.aiSettings.actionConfig.modelOptionsByProvider.openai = {
    status: "idle", error: "", hasLoaded: false, options: [],
  };
  const broker = createDeferred();
  const models = createDeferred();
  const modelsStarted = createDeferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings") return broker.promise;
    if (command === "load_team_ai_secrets_metadata") return secrets;
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? "sk-local" : null;
    if (command === "load_team_ai_provider_cache") return { apiKey: "sk-local", keyVersion: 5 };
    if (command === "list_ai_provider_models") {
      modelsStarted.resolve();
      return models.promise;
    }
    throw new Error(`Unexpected command: ${command}`);
  };
  const loading = loadAiSettingsPage(() => {});
  await modelsStarted.promise;
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-5.6-sol");
  assert.deepEqual(state.aiSettings.actionConfig.savedProviderIds, ["openai"]);
  models.resolve([{ id: "gpt-5.6-sol", label: "gpt-5.6-sol" }]);
  broker.resolve(settings);
  await loading;
});

test("AI settings keeps cached models usable when background refresh fails", async () => {
  installCachedAiSettingsPage();
  const cachedOptions = cloneValue(state.aiSettings.actionConfig.modelOptionsByProvider.openai.options);
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? "sk-local" : null;
    if (command === "load_team_ai_provider_cache") return { apiKey: "sk-local", keyVersion: 5 };
    throw new Error("Network request failed");
  };
  await loadAiSettingsPage(() => {});
  const models = state.aiSettings.actionConfig.modelOptionsByProvider.openai;
  assert.deepEqual(models.options, cachedOptions);
  assert.equal(models.status, "ready");
  assert.match(models.error, /Network request failed/);
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
  assert.equal(aiActionControlsAreBusy(), false);
});

test("a delayed local key read preserves an edited draft", async () => {
  installCachedAiSettingsPage();
  const key = createDeferred();
  invokeHandler = async () => key.promise;
  const loading = loadAiProviderSecret(() => {});
  assert.equal(state.aiSettings.status, "ready");
  updateAiProviderSecretDraft("sk-edited");
  key.resolve("sk-old");
  await loading;
  assert.equal(state.aiSettings.apiKey, "sk-edited");
});

test("AI settings releases an interrupted discovery so returning can retry", async () => {
  installCachedAiSettingsPage();
  state.auth.session = null;
  const models = createDeferred();
  const started = createDeferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") return payload.providerId === "openai" ? "sk-local" : null;
    if (command === "list_ai_provider_models") {
      started.resolve();
      return models.promise;
    }
    throw new Error(`Unexpected command: ${command}`);
  };
  const loading = loadAiSettingsPage(() => {});
  await started.promise;
  state.screen = "projects";
  models.resolve([{ id: "stale-model", label: "stale-model" }]);
  await loading;
  assert.equal(state.aiSettings.actionConfig.modelOptionsByProvider.openai.isRefreshing, false);
  assert.equal(state.aiSettings.actionConfig.modelOptionsByProvider.openai.options[0].id, "gpt-6-astra");
  state.screen = "aiKey";
  await loadAiSettingsPage(() => {});
  assert.equal(invokeLog.filter(({ command }) => command === "list_ai_provider_models").length, 2);
});

test("loadAiSettingsPage refreshes a stale ready team state", async () => {
  resetSessionState();
  installSelectedTeam({ canDelete: false });
  state.aiSettings = {
    ...state.aiSettings,
    providerId: "gemini",
    teamShared: {
      ...createTeamAiSharedState(),
      teamId: "team-1",
      status: "ready",
      isOwner: false,
      settings: {
        schemaVersion: 1,
        updatedAt: "2026-04-15T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "gemini",
            modelId: "gemini-3-flash-preview",
          },
          actions: {},
        },
      },
      secrets: {
        schemaVersion: 1,
        updatedAt: "2026-04-15T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: null,
          gemini: {
            configured: true,
            keyVersion: 4,
            algorithm: "rsa-oaep-sha256-v1",
          },
          claude: null,
          deepseek: null,
        },
      },
    },
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
      savedProviderIds: ["gemini"],
      modelOptionsByProvider: {
        ...state.aiSettings.actionConfig.modelOptionsByProvider,
        gemini: {
          status: "ready",
          error: "",
          options: [{ id: "gemini-3-flash-preview", label: "gemini-3-flash-preview" }],
          hasLoaded: true,
        },
      },
    },
  };

  let loadSettingsCalls = 0;
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings") {
      loadSettingsCalls += 1;
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "openai",
            modelId: "gpt-5.4-mini",
          },
          actions: {},
        },
      };
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 5,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 42);
      return null;
    }
    if (command === "load_team_ai_provider_cache") {
      return {
        apiKey: "sk-shared-openai",
        keyVersion: 5,
      };
    }
    if (command === "list_ai_provider_models") {
      return [
        { id: "gpt-5.4-mini", label: "gpt-5.4-mini" },
      ];
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadAiSettingsPage(() => {});

  assert.equal(loadSettingsCalls, 1);
  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-5.4-mini");
  assert.deepEqual(state.aiSettings.actionConfig.savedProviderIds, ["openai"]);
});

test("loadAiProviderSecret ignores stale responses after switching teams", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.teams = [
    createTeamRecord({ teamId: "team-1", teamName: "Team One", githubOrg: "team-one", installationId: 42 }),
    createTeamRecord({ teamId: "team-2", teamName: "Team Two", githubOrg: "team-two", installationId: 84 }),
  ];
  state.selectedTeamId = "team-1";
  state.auth = {
    ...state.auth,
    session: {
      sessionToken: "broker-session",
      login: "tester",
      name: null,
      avatarUrl: null,
    },
  };
  setActiveStorageLogin("tester");

  const teamOneSecret = createDeferred();
  invokeHandler = async (command, payload = {}) => {
    if (command === "load_ai_provider_secret") {
      if (payload.installationId === 42) {
        return teamOneSecret.promise;
      }
      if (payload.installationId === 84) {
        return "team-2-secret";
      }
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const staleLoadPromise = loadAiProviderSecret(() => {}, { providerId: "openai" });

  state.selectedTeamId = "team-2";
  await loadAiProviderSecret(() => {}, { providerId: "openai" });

  teamOneSecret.resolve("team-1-secret");
  await staleLoadPromise;

  assert.equal(state.selectedTeamId, "team-2");
  assert.equal(state.aiSettings.apiKey, "");
  assert.equal(state.aiSettings.apiKeyIsSaved, true);
});

test("runEditorAiReview loads shared team action preferences before choosing the provider", async () => {
  installTranslateFixture();
  installSelectedTeam({ canDelete: false });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "load_team_ai_settings") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        actionPreferences: {
          detailedConfiguration: false,
          unified: {
            providerId: "openai",
            modelId: "gpt-5.4-mini",
          },
          actions: {},
        },
      };
    }
    if (command === "load_team_ai_secrets_metadata") {
      return {
        schemaVersion: 1,
        updatedAt: "2026-04-16T12:00:00.000Z",
        updatedBy: "owner",
        providers: {
          openai: {
            configured: true,
            keyVersion: 5,
            algorithm: "rsa-oaep-sha256-v1",
          },
          gemini: null,
          claude: null,
          deepseek: null,
        },
      };
    }
    if (command === "load_ai_provider_secret") {
      assert.equal(payload.installationId, 42);
      return null;
    }
    if (command === "load_team_ai_provider_cache") {
      return {
        apiKey: "sk-shared-openai",
        keyVersion: 5,
      };
    }
    if (command === "run_ai_review") {
      if (payload.request.latestTranslation === "Texto revisado") {
        assert.equal(payload.request.providerId, "openai");
        assert.equal(payload.request.modelId, "gpt-5.4-mini");
        return { reviewed: true, suggestedText: "" };
      }
      assert.deepEqual(payload, {
        request: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
          reviewMode: "grammar",
          text: "Texto original",
          latestTranslation: "Texto original",
          footnotes: [],
          imageCaption: "",
          sourceText: "Hola",
          sourceFootnotes: [],
          sourceImageCaption: "",
          sourceLanguageCode: "es",
          targetLanguageCode: "vi",
          sourceLanguage: "Spanish",
          targetLanguage: "Vietnamese",
          languageCode: "vi",
          glossaryHints: [],
          qaHints: [],
          alternateLanguageTexts: [],
          rowWindow: [],
          targetLanguageHistory: [],
          installationId: 42,
        },
      });
      return {
        suggestedText: "Texto revisado",
      };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiReview(() => {});

  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");
  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gpt-5.4-mini");
  assert.equal(rowOneReview().status, "ready");
});

test("runEditorAiTranslate does not refresh team metadata before an ordinary action", async () => {
  localStorageState.clear();
  installTranslateFixture();
  installSelectedTeam({
    canDelete: false,
    installationId: 4134,
    login: "member-shared-error",
  });
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      unified: {
        providerId: "gemini",
        modelId: "gemini-3-flash-preview",
      },
    },
  };

  invokeHandler = async (command) => {
    if (command === "run_ai_translation") {
      throw new Error("run_ai_translation should not be called");
    }
    if (command === "load_ai_provider_secret") {
      return null;
    }
    if (command === "load_team_ai_provider_cache") {
      return { apiKey: null, keyVersion: null };
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await runEditorAiTranslate(() => {}, "translate1", {
    updateEditorRowFieldValue() {},
    async persistEditorRowOnBlur() {},
  });

  assert.equal(state.aiReviewMissingKeyModal.isOpen, true);
  assert.equal(
    invokeLog.some((entry) => entry.command === "run_ai_translation"),
    false,
  );
  assert.equal(
    invokeLog.some((entry) => entry.command === "load_team_ai_settings"),
    false,
  );
  assert.equal(
    invokeLog.some((entry) => entry.command === "load_team_ai_secrets_metadata"),
    false,
  );
});

test("AI Settings shows the about modal by default and can persist dismissal", async () => {
  resetSessionState();
  state.screen = "aiKey";

  invokeHandler = async (command) => {
    if (command === "load_ai_provider_secret") {
      return null;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await loadAiSettingsPage(() => {});
  assert.equal(state.aiSettings.aboutModal.isOpen, true);
  assert.equal(state.aiSettings.aboutModal.dontShowAgain, false);

  updateAiSettingsAboutModalDontShowAgain(true);
  assert.equal(state.aiSettings.aboutModal.dontShowAgain, true);

  dismissAiSettingsAboutModal(() => {});
  assert.equal(state.aiSettings.aboutModal.isOpen, false);
  assert.equal(loadStoredAiSettingsAboutDismissed(), true);

  await loadAiSettingsPage(() => {});
  assert.equal(state.aiSettings.aboutModal.isOpen, false);
});

test("AI action preferences round-trip through persistent storage", () => {
  saveStoredAiActionPreferences({
    detailedConfiguration: true,
    unified: {
      providerId: "openai",
      modelId: "gpt-5.4-mini",
    },
    actions: {
      translate1: {
        providerId: "openai",
        modelId: "gpt-5.4-mini",
      },
      translate2: {
        providerId: "gemini",
        modelId: "gemini-2.0-flash",
      },
      review: {
        providerId: "claude",
        modelId: "claude-sonnet-4-20250514",
      },
      discuss: {
        providerId: "deepseek",
        modelId: "deepseek-chat",
      },
      research: {
        providerId: "claude",
        modelId: "claude-opus-5-5",
      },
    },
  }, "tester");

  assert.deepEqual(
    loadStoredAiActionPreferences("tester"),
    {
      detailedConfiguration: true,
      unified: {
        providerId: "openai",
        modelId: "gpt-5.4-mini",
      },
      actions: {
        translate1: {
          providerId: "openai",
          modelId: "gpt-5.4-mini",
        },
        translate2: {
          providerId: "gemini",
          modelId: "gemini-2.0-flash",
        },
        review: {
          providerId: "claude",
          modelId: "claude-sonnet-4-20250514",
        },
        discuss: {
          providerId: "deepseek",
          modelId: "deepseek-chat",
        },
        research: {
          providerId: "claude",
          modelId: "claude-opus-5-5",
        },
      },
    },
  );
});

test("AI action preferences are scoped per team installation", () => {
  saveStoredAiActionPreferences({
    detailedConfiguration: false,
    unified: {
      providerId: "openai",
      modelId: "gpt-5.4-mini",
    },
    actions: {},
  }, "tester", 101);

  saveStoredAiActionPreferences({
    detailedConfiguration: false,
    unified: {
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
    },
    actions: {},
  }, "tester", 202);

  assert.equal(
    loadStoredAiActionPreferences("tester", 101).unified.providerId,
    "openai",
  );
  assert.equal(
    loadStoredAiActionPreferences("tester", 202).unified.providerId,
    "gemini",
  );
});

test("updateAiActionModel redirects Gemini Pro selections to the newest flash model and opens the rate-limit warning modal on failure", async () => {
  resetSessionState();
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      savedProviderIds: ["gemini"],
      unified: {
        providerId: "gemini",
        modelId: "gemini-2.5-flash",
      },
      modelOptionsByProvider: {
        ...state.aiSettings.actionConfig.modelOptionsByProvider,
        gemini: {
          status: "ready",
          error: "",
          options: [
            { id: "gemini-2.5-pro", label: "gemini-2.5-pro" },
            { id: "gemini-3-pro-preview", label: "gemini-3-pro-preview" },
            { id: "gemini-2.5-flash", label: "gemini-2.5-flash" },
            { id: "gemini-3-flash-preview", label: "gemini-3-flash-preview" },
          ],
          hasLoaded: true,
        },
      },
    },
  };

  invokeHandler = async (command, payload = {}) => {
    if (command === "probe_ai_provider_model") {
      assert.deepEqual(payload, {
        request: {
          providerId: "gemini",
          modelId: "gemini-3-flash-preview",
        },
      });
      throw new Error("Resource has been exhausted (e.g. check quota).");
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  await updateAiActionModel(() => {}, "unified", "gemini-3-pro-preview");

  assert.equal(state.aiSettings.actionConfig.unified.modelId, "gemini-3-flash-preview");
  assert.equal(state.aiSettings.modelErrorModal.isOpen, true);
  assert.equal(
    state.aiSettings.modelErrorModal.banner,
    "Resource has been exhausted (e.g. check quota).",
  );
  assert.equal(
    state.aiSettings.modelErrorModal.message,
    "A rate limit on Gemini indicates that either you have not set up billing for your Google AI account or you have set up billing but you used up all the tokens that your usage plan allows in a given time period.",
  );
});

test("OpenAI no-credit model probes show billing guidance instead of model advice", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      savedProviderIds: ["openai"],
      unified: {
        providerId: "openai",
        modelId: "gpt-5.4",
      },
      modelOptionsByProvider: {
        ...state.aiSettings.actionConfig.modelOptionsByProvider,
        openai: {
          status: "ready",
          error: "",
          options: [{ id: "gpt-5.4", label: "gpt-5.4" }],
          hasLoaded: true,
        },
      },
    },
  };

  invokeHandler = async (command) => {
    if (command === "probe_ai_provider_model") {
      throw new Error(
        "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
      );
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await updateAiActionModel(() => {}, "unified", "gpt-5.4");

  assert.equal(state.aiSettings.modelErrorModal.eyebrow, "OPENAI BILLING");
  assert.equal(
    state.aiSettings.modelErrorModal.title,
    "Your OpenAI account has run out of credits.",
  );
  assert.equal(state.aiSettings.modelErrorModal.banner, "");
  assert.equal(
    state.aiSettings.modelErrorModal.message,
    "Add credits at https://platform.openai.com/settings/organization/billing/ and try again.",
  );
});

test("Claude no-credit model probes show billing guidance instead of model advice", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      savedProviderIds: ["claude"],
      unified: {
        providerId: "claude",
        modelId: "claude-opus-5-5",
      },
      modelOptionsByProvider: {
        ...state.aiSettings.actionConfig.modelOptionsByProvider,
        claude: {
          status: "ready",
          error: "",
          options: [{ id: "claude-opus-5-5", label: "claude-opus-5-5" }],
          hasLoaded: true,
        },
      },
    },
  };

  invokeHandler = async (command) => {
    if (command === "probe_ai_provider_model") {
      throw new Error(
        "Claude returned an error: Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.",
      );
    }
    throw new Error(`Unexpected command: ${command}`);
  };

  await updateAiActionModel(() => {}, "unified", "claude-opus-5-5");

  assert.equal(state.aiSettings.modelErrorModal.eyebrow, "CLAUDE BILLING");
  assert.equal(
    state.aiSettings.modelErrorModal.title,
    "Your Claude account has run out of credits.",
  );
  assert.equal(state.aiSettings.modelErrorModal.banner, "");
  assert.equal(
    state.aiSettings.modelErrorModal.message,
    "Add credits at https://platform.claude.com/settings/billing and try again.",
  );
});

test("AI action controls stay disabled with a badge while model validation is running", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      savedProviderIds: ["openai", "gemini"],
      unified: {
        providerId: "openai",
        modelId: "gpt-5.4",
      },
      modelOptionsByProvider: {
        ...state.aiSettings.actionConfig.modelOptionsByProvider,
        openai: {
          status: "ready",
          error: "",
          options: [{ id: "gpt-5.4", label: "gpt-5.4" }],
          hasLoaded: true,
        },
        gemini: {
          status: "ready",
          error: "",
          options: [{ id: "gemini-3-flash-preview", label: "gemini-3-flash-preview" }],
          hasLoaded: true,
        },
      },
    },
  };

  let resolveProbe = null;
  invokeHandler = async (command) => {
    if (command === "probe_ai_provider_model") {
      return new Promise((resolve) => {
        resolveProbe = resolve;
      });
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  const validationPromise = updateAiActionModel(() => {}, "unified", "gpt-5.4");
  assert.equal(state.aiSettings.modelValidationStatus, "loading");
  assert.equal(aiActionControlsAreBusy(state.aiSettings), true);
  assert.equal(
    getAiActionControlsBusyMessage(state.aiSettings),
    "Checking the selected OpenAI model...",
  );

  updateAiActionProvider(() => {}, "unified", "gemini");
  assert.equal(state.aiSettings.actionConfig.unified.providerId, "openai");

  resolveProbe?.(null);
  await validationPromise;

  updateAiActionProvider(() => {}, "unified", "gemini");
  assert.equal(state.aiSettings.actionConfig.unified.providerId, "gemini");
});

test("AI action controls stay disabled with a badge while provider models are loading", async () => {
  resetSessionState();
  state.screen = "aiKey";
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      savedProviderIds: ["openai", "gemini"],
      unified: {
        providerId: "openai",
        modelId: "gpt-5.4",
      },
      modelOptionsByProvider: {
        ...state.aiSettings.actionConfig.modelOptionsByProvider,
        openai: {
          status: "ready",
          error: "",
          options: [{ id: "gpt-5.4", label: "gpt-5.4" }],
          hasLoaded: true,
        },
        gemini: {
          status: "idle",
          error: "",
          options: [],
          hasLoaded: false,
        },
      },
    },
  };

  let modelsPromise = null;
  let resolveModels = null;
  invokeHandler = (command) => {
    if (command === "list_ai_provider_models") {
      modelsPromise = new Promise((resolve) => {
        resolveModels = resolve;
      });
      return modelsPromise;
    }

    throw new Error(`Unexpected command: ${command}`);
  };

  updateAiActionProvider(() => {}, "unified", "gemini");

  assert.deepEqual(state.aiSettings.actionMenuLoadingProviderIds, ["gemini"]);
  assert.equal(aiActionControlsAreBusy(state.aiSettings), true);
  assert.equal(
    getAiActionControlsBusyMessage(state.aiSettings),
    "Loading Gemini models...",
  );

  resolveModels?.([{ id: "gemini-3-flash-preview", label: "gemini-3-flash-preview" }]);
  await modelsPromise;
  for (let index = 0; index < 5 && state.aiSettings.actionMenuLoadingProviderIds.length > 0; index += 1) {
    await Promise.resolve();
  }

  assert.equal(state.aiSettings.actionMenuLoadingProviderIds.length, 0);
});

test("explainAiModelProbeError falls back to the generic copy for unrecognized errors", () => {
  assert.equal(
    explainAiModelProbeError("openai", "Something weird happened."),
    "Please try selecting a different model.",
  );
});

test("pickPreferredAiModelId prefers general OpenAI models and maps old pro selections to general", () => {
  const options = [
    { id: "gpt-5.5", label: "gpt-5.5" },
    { id: "gpt-5.5-mini", label: "gpt-5.5-mini" },
    { id: "gpt-5.5-nano", label: "gpt-5.5-nano" },
  ];

  assert.equal(
    pickPreferredAiModelId("openai", options, "gpt-5.4"),
    "gpt-5.5",
  );
  assert.equal(
    pickPreferredAiModelId("openai", options, "gpt-5.4-pro"),
    "gpt-5.5",
  );
  assert.equal(
    pickPreferredAiModelId("openai", options, "gpt-5.4-mini"),
    "gpt-5.5-mini",
  );
  assert.equal(
    pickPreferredAiModelId("openai", options, "gpt-5.4-nano"),
    "gpt-5.5-nano",
  );
  assert.equal(
    pickPreferredAiModelId("openai", options),
    "gpt-5.5",
  );
});

test("pickPreferredAiModelId treats sol, terra, and luna as OpenAI families", () => {
  const options = [
    { id: "gpt-5.6-sol", label: "gpt-5.6-sol" },
    { id: "gpt-5.6-terra", label: "gpt-5.6-terra" },
    { id: "gpt-5.6-luna", label: "gpt-5.6-luna" },
    { id: "gpt-5.5", label: "gpt-5.5" },
    { id: "gpt-5.5-mini", label: "gpt-5.5-mini" },
  ];

  assert.equal(
    pickPreferredAiModelId("openai", options),
    "gpt-5.6-sol",
  );
  assert.equal(
    pickPreferredAiModelId("openai", options, "gpt-5.6-terra"),
    "gpt-5.6-terra",
  );
  assert.equal(
    pickPreferredAiModelId("openai", options, "gpt-5.4-mini"),
    "gpt-5.5-mini",
  );
  assert.equal(
    pickPreferredAiModelId(
      "openai",
      [...options, { id: "gpt-5.6", label: "gpt-5.6" }],
    ),
    "gpt-5.6",
  );
});

test("pickPreferredAiModelId keeps Gemini selections on the newest non-Pro family models", () => {
  const options = [
    { id: "gemini-2.5-pro", label: "gemini-2.5-pro" },
    { id: "gemini-3-pro-preview", label: "gemini-3-pro-preview" },
    { id: "gemini-2.5-flash", label: "gemini-2.5-flash" },
    { id: "gemini-3-flash-preview", label: "gemini-3-flash-preview" },
    { id: "gemini-2.5-flash-lite", label: "gemini-2.5-flash-lite" },
    {
      id: "gemini-2.5-flash-lite-preview-09-2025",
      label: "gemini-2.5-flash-lite-preview-09-2025",
    },
  ];

  assert.equal(
    pickPreferredAiModelId("gemini", options, "gemini-2.5-pro"),
    "gemini-3-flash-preview",
  );
  assert.equal(
    pickPreferredAiModelId("gemini", options, "gemini-2.5-flash-lite"),
    "gemini-2.5-flash-lite-preview-09-2025",
  );
  assert.equal(
    pickPreferredAiModelId("gemini", options, "gemini-3-flash-preview"),
    "gemini-3-flash-preview",
  );
  assert.equal(
    pickPreferredAiModelId("gemini", options),
    "gemini-3-flash-preview",
  );
});

test("AI review visibility retains suggestions after edits and same-chapter UI keeps ai review state", () => {
  const visible = resolveVisibleEditorAiReview(
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      ...setEditorAiReview({}, {
        status: "ready",
        error: "",
        rowId: "row-1",
        languageCode: "vi",
        requestKey: "req-1",
        sourceText: "Texto original",
        suggestedText: "Texto revisado",
      }),
    },
    "row-1",
    "vi",
    "Texto cambiado",
  );

  assert.equal(visible.showSuggestion, true);
  assert.equal(visible.isStale, true);

  const nextState = applyEditorUiState(
    {
      chapterId: "chapter-1",
      languages: [{ code: "vi" }],
      rows: [{ rowId: "row-1" }],
    },
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      activeRowId: "row-1",
      activeLanguageCode: "vi",
      reviewExpandedSectionKeys: new Set(["ai-review"]),
      ...setEditorAiReview({}, {
        status: "ready",
        error: "",
        rowId: "row-1",
        languageCode: "vi",
        requestKey: "req-2",
        sourceText: "Texto original",
        suggestedText: "Texto revisado",
      }),
    },
  );

  assert.deepEqual([...nextState.reviewExpandedSectionKeys], ["ai-review"]);
  assert.equal(rowOneReview(nextState).status, "ready");
  assert.equal(rowOneReview(nextState).suggestedText, "Texto revisado");
});

test("AI review visibility treats marker-only footnote changes as stale", () => {
  const visible = resolveVisibleEditorAiReview(
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      ...setEditorAiReview({}, {
        status: "ready",
        rowId: "row-1",
        languageCode: "vi",
        requestKey: "req-markers",
        sourceText: "Texto original",
        sourceFootnote: "[1] Same note",
        suggestedFootnote: "[1] Corrected note",
        suggestedFootnotes: [{ marker: 1, text: "Corrected note" }],
      }),
    },
    "row-1",
    "vi",
    "Texto original",
    "[9] Same note",
  );

  assert.equal(visible.isStale, true);
  assert.equal(visible.showSuggestion, true);
});

test("AI review visibility treats unchanged suggestions as looks good instead of actionable", () => {
  const visible = resolveVisibleEditorAiReview(
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      ...setEditorAiReview({}, {
        status: "ready",
        error: "",
        rowId: "row-1",
        languageCode: "vi",
        requestKey: "req-1",
        sourceText: "Texto original",
        suggestedText: "Texto original",
      }),
    },
    "row-1",
    "vi",
    "Texto original",
  );

  assert.equal(visible.isStale, false);
  assert.equal(visible.showSuggestion, false);
  assert.equal(visible.showLooksGoodMessage, true);
  assert.equal(visible.fullReviewPassed, false);
});

test("AI review visibility scopes clean grammar and full review results separately", () => {
  const grammarVisible = resolveVisibleEditorAiReview(
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      ...setEditorAiReview({}, {
        status: "ready",
        error: "",
        rowId: "row-1",
        languageCode: "vi",
        requestKey: "req-1",
        sourceText: "Texto original",
        suggestedText: "",
        reviewMode: "grammar",
        reviewed: true,
      }),
    },
    "row-1",
    "vi",
    "Texto original",
  );

  assert.equal(grammarVisible.showLooksGoodMessage, true);
  assert.equal(grammarVisible.fullReviewPassed, false);

  const fullVisible = resolveVisibleEditorAiReview(
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      ...setEditorAiReview({}, {
        status: "ready",
        error: "",
        rowId: "row-1",
        languageCode: "vi",
        requestKey: "req-2",
        sourceText: "Texto original",
        suggestedText: "",
        reviewMode: "meaning",
        reviewed: true,
      }),
    },
    "row-1",
    "vi",
    "Texto original",
  );

  assert.equal(fullVisible.showLooksGoodMessage, true);
  assert.equal(fullVisible.fullReviewPassed, true);
});

test("AI review visibility invalidates clean review results after text changes", () => {
  const visible = resolveVisibleEditorAiReview(
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      ...setEditorAiReview({}, {
        status: "ready",
        error: "",
        rowId: "row-1",
        languageCode: "vi",
        requestKey: "req-1",
        sourceText: "Texto original",
        suggestedText: "",
        reviewMode: "meaning",
        reviewed: true,
      }),
    },
    "row-1",
    "vi",
    "Texto cambiado",
  );

  assert.equal(visible.isStale, true);
  assert.equal(visible.showLooksGoodMessage, false);
  assert.equal(visible.fullReviewPassed, false);
});

test("AI translate visibility suppresses stale errors for changed source text", () => {
  const visible = resolveVisibleEditorAiTranslateAction(
    {
      ...createEditorChapterState(),
      chapterId: "chapter-1",
      aiTranslate: {
        ...createEditorChapterState().aiTranslate,
        translate1: {
          status: "error",
          error: "Boom",
          rowId: "row-1",
          sourceLanguageCode: "es",
          targetLanguageCode: "vi",
          requestKey: "req-1",
          sourceText: "Hola",
        },
      },
    },
    "translate1",
    "row-1",
    "es",
    "vi",
    "Texto cambiado",
  );

  assert.equal(visible.showError, false);
  assert.equal(visible.isStale, true);
});
