import {
  deletedRowGroupIdAfterSoftDelete,
  expandedDeletedRowGroupIdsAfterRestore,
  expandedDeletedRowGroupIdsAfterSoftDelete,
} from "./editor-deleted-rows.js";
import { normalizeStoredAiActionPreferences } from "./ai-action-config.js";
import { buildEditorGlossaryModel } from "./editor-glossary-highlighting.js";
import { editorAiReviewStorageKey } from "./editor-ai-review-state.js";
import { setActiveStorageLogin } from "./team-storage.js";
import {
  createEditorChapterGlossaryState,
  createEditorChapterState,
  createEditorHistoryState,
  createEditorMainFieldEditorState,
  createEditorPendingSelectionState,
} from "./state.js";

const FIXTURE_MODE = "editor-regression";
const DEFAULT_LANGUAGES = [
  { code: "es", name: "Spanish", role: "source" },
  { code: "vi", name: "Vietnamese", role: "target" },
];
const DEFAULT_GLOSSARY_TERMS = [
  {
    termId: "fixture-term-alpha",
    lifecycleState: "active",
    sourceTerms: ["alpha"],
    targetTerms: ["alpha"],
    notesToTranslators: "",
    footnote: "",
  },
];

function normalizePositiveInteger(value, fallback) {
  const nextValue = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(nextValue) && nextValue > 0 ? nextValue : fallback;
}

function padFixtureIndex(index) {
  return String(index).padStart(4, "0");
}

function normalizeFixtureTermList(values) {
  return (Array.isArray(values) ? values : [])
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
}

function normalizeFixtureGlossaryTerm(term, index) {
  if (typeof term === "string" && term.trim()) {
    return {
      termId: `fixture-term-${padFixtureIndex(index + 1)}`,
      lifecycleState: "active",
      sourceTerms: [term.trim()],
      targetTerms: [term.trim()],
      notesToTranslators: "",
      footnote: "",
    };
  }

  if (!term || typeof term !== "object") {
    return null;
  }

  const sourceTerms = normalizeFixtureTermList(
    Array.isArray(term.sourceTerms)
      ? term.sourceTerms
      : (typeof term.sourceTerm === "string" ? [term.sourceTerm] : []),
  );
  const targetTerms = normalizeFixtureTermList(
    Array.isArray(term.targetTerms)
      ? term.targetTerms
      : (typeof term.targetTerm === "string" ? [term.targetTerm] : sourceTerms),
  );
  if (sourceTerms.length === 0 && targetTerms.length === 0) {
    return null;
  }

  const termId =
    typeof term.termId === "string" && term.termId.trim()
      ? term.termId.trim()
      : `fixture-term-${padFixtureIndex(index + 1)}`;

  return {
    termId,
    lifecycleState: term.lifecycleState === "deleted" ? "deleted" : "active",
    sourceTerms,
    targetTerms,
    notesToTranslators:
      typeof term.notesToTranslators === "string" ? term.notesToTranslators : "",
    footnote: typeof term.footnote === "string" ? term.footnote : "",
  };
}

function buildFixtureGlossary(languages, options = {}) {
  const glossaryTerms =
    options?.glossary === true
      ? DEFAULT_GLOSSARY_TERMS
      : (Array.isArray(options?.glossaryTerms) ? options.glossaryTerms : []);
  const normalizedTerms = glossaryTerms
    .map((term, index) => normalizeFixtureGlossaryTerm(term, index))
    .filter(Boolean);
  if (normalizedTerms.length === 0) {
    return {
      linkedGlossary: null,
      glossaryState: createEditorChapterGlossaryState(),
      glossaryList: [],
    };
  }

  const requestedGlossarySourceLanguageCode =
    typeof options?.glossarySourceLanguageCode === "string"
      ? options.glossarySourceLanguageCode.trim()
      : "";
  const requestedGlossaryTargetLanguageCode =
    typeof options?.glossaryTargetLanguageCode === "string"
      ? options.glossaryTargetLanguageCode.trim()
      : "";
  const sourceLanguage =
    languages.find((language) => language.code === requestedGlossarySourceLanguageCode)
    ?? languages.find((language) => language.role === "source")
    ?? languages[0]
    ?? null;
  const targetLanguage =
    languages.find((language) =>
      language.code === requestedGlossaryTargetLanguageCode
      && language.code !== sourceLanguage?.code
    )
    ?? languages.find((language) => language.role === "target" && language.code !== sourceLanguage?.code)
    ?? languages.find((language) => language.code !== sourceLanguage?.code)
    ?? sourceLanguage;
  const linkedGlossary = {
    glossaryId: "fixture-glossary",
    repoName: "fixture/fixture-glossary",
  };
  const glossaryState = {
    ...createEditorChapterGlossaryState(),
    status: "ready",
    glossaryId: linkedGlossary.glossaryId,
    repoName: linkedGlossary.repoName,
    title: "Fixture Glossary",
    sourceLanguage: sourceLanguage
      ? {
          code: sourceLanguage.code,
          name: sourceLanguage.name,
        }
      : null,
    targetLanguage: targetLanguage
      ? {
          code: targetLanguage.code,
          name: targetLanguage.name,
        }
      : null,
    terms: normalizedTerms,
  };
  glossaryState.matcherModel = buildEditorGlossaryModel(glossaryState);

  return {
    linkedGlossary,
    glossaryState,
    glossaryList: [
      {
        id: linkedGlossary.glossaryId,
        glossaryId: linkedGlossary.glossaryId,
        repoName: linkedGlossary.repoName,
        fullName: linkedGlossary.repoName,
        defaultBranchName: "main",
        defaultBranchHeadOid: null,
        title: glossaryState.title,
        lifecycleState: "active",
        sourceLanguage: glossaryState.sourceLanguage,
        targetLanguage: glossaryState.targetLanguage,
      },
    ],
  };
}

function createFixtureRow(index, languages, options = {}) {
  const label = padFixtureIndex(index);
  const rowId = `fixture-row-${label}`;
  // SRT fixture chapters: sequential non-overlapping 3.5 s cues by default;
  // srtTimingByRowId overrides individual rows to stage timing errors.
  const srtTiming =
    options?.srt === true
      ? (options?.srtTimingByRowId && typeof options.srtTimingByRowId === "object"
        && options.srtTimingByRowId[rowId]
        ? structuredClone(options.srtTimingByRowId[rowId])
        : { startMs: (index - 1) * 4000, endMs: (index - 1) * 4000 + 3500 })
      : null;
  const customFields =
    options?.fieldsByRowId && typeof options.fieldsByRowId === "object"
      ? options.fieldsByRowId[rowId] ?? null
      : null;
  const images =
    options?.imagesByRowId && typeof options.imagesByRowId === "object"
      ? structuredClone(options.imagesByRowId[rowId] ?? {})
      : {};
  const storedCommentConfig =
    options?.commentsByRowId && typeof options.commentsByRowId === "object"
      ? options.commentsByRowId[rowId] ?? null
      : null;
  const editorComments = Array.isArray(storedCommentConfig?.comments)
    ? structuredClone(storedCommentConfig.comments)
    : [];
  const commentsRevision = Number.isInteger(storedCommentConfig?.commentsRevision)
    ? storedCommentConfig.commentsRevision
    : editorComments.length;
  const fields = {};
  const footnotes = {};
  const imageCaptions = {};
  const fieldStates = {};

  for (const language of languages) {
    if (customFields && typeof customFields === "object" && typeof customFields[language.code] === "string") {
      fields[language.code] = customFields[language.code];
    } else if (language.code === "es") {
      fields[language.code] = `alpha ${label} source text`;
    } else if (language.code === "vi") {
      fields[language.code] = `alpha ${label} target text`;
    } else {
      fields[language.code] = `alpha ${label} ${language.code} text`;
    }

    fieldStates[language.code] = {
      reviewed: false,
      pleaseCheck: false,
    };
    footnotes[language.code] = "";
    imageCaptions[language.code] = "";
  }

  return {
    rowId,
    orderKey: label,
    lifecycleState: "active",
    commentCount: editorComments.length,
    commentsRevision,
    editorComments,
    textStyle: "paragraph",
    fields,
    persistedFields: { ...fields },
    footnotes,
    persistedFootnotes: { ...footnotes },
    imageCaptions,
    persistedImageCaptions: { ...imageCaptions },
    images,
    srtTiming,
    timings: {},
    baseTimings: {},
    persistedTimings: {},
    fieldStates,
    persistedFieldStates: structuredClone(fieldStates),
    saveStatus: "idle",
    saveError: "",
    markerSaveState: {
      status: "idle",
      languageCode: null,
      kind: null,
      error: "",
    },
    textStyleSaveState: {
      status: "idle",
      error: "",
    },
  };
}

function rowsWithFixtureLifecycleState(rows, rowId, lifecycleState) {
  return (Array.isArray(rows) ? rows : []).map((row) =>
    row?.rowId === rowId
      ? {
          ...row,
          lifecycleState,
        }
      : row
  );
}

function nextFixtureRowIndex(rows) {
  const items = Array.isArray(rows) ? rows : [];
  let maxIndex = 0;

  for (const row of items) {
    const match = /^fixture-row-(\d+)$/.exec(String(row?.rowId ?? ""));
    if (!match) {
      continue;
    }

    const nextIndex = Number.parseInt(match[1], 10);
    if (Number.isInteger(nextIndex) && nextIndex > maxIndex) {
      maxIndex = nextIndex;
    }
  }

  return maxIndex + 1;
}

export function isEditorRegressionFixtureState(appState) {
  return appState?.editorChapter?.fixtureMode === FIXTURE_MODE;
}

export function createEditorRegressionInsertedRow(chapterState) {
  if (!chapterState?.chapterId) {
    return null;
  }

  const languages = Array.isArray(chapterState.languages) && chapterState.languages.length > 0
    ? chapterState.languages
    : DEFAULT_LANGUAGES;
  return createFixtureRow(nextFixtureRowIndex(chapterState.rows), languages);
}

function notifyMockTauriFixture(payload) {
  const mockTauri = globalThis?.__gnosisMockTauri;
  if (!mockTauri || typeof mockTauri.mountEditorFixture !== "function") {
    return;
  }

  try {
    mockTauri.mountEditorFixture(
      typeof structuredClone === "function"
        ? structuredClone(payload)
        : JSON.parse(JSON.stringify(payload)),
    );
  } catch {
    // Ignore test-harness sync failures in the normal app runtime.
  }
}

export function applyEditorRegressionFixture(appState, options = {}) {
  const rowCount = normalizePositiveInteger(options?.rowCount, 120);
  const languages = Array.isArray(options?.languages) && options.languages.length > 0
    ? options.languages
    : DEFAULT_LANGUAGES;
  const sourceCode = languages.find((language) => language.role === "source")?.code ?? languages[0]?.code ?? "es";
  const targetCode =
    languages.find((language) => language.role === "target" && language.code !== sourceCode)?.code
    ?? languages.find((language) => language.code !== sourceCode)?.code
    ?? sourceCode;
  const chapterId = "fixture-chapter";
  const projectId = "fixture-project";
  // Matches buildTeamRecordFromInstallation's id derivation for
  // installationId 1, so a mocked installations listing reconciles to the
  // same team and refresh flows keep the fixture team selected.
  const teamId = "github-app-installation-1";
  const fileTitle = typeof options?.fileTitle === "string" && options.fileTitle.trim()
    ? options.fileTitle.trim()
    : "Editor Regression Fixture";
  const rows = Array.from({ length: rowCount }, (_, index) => createFixtureRow(index + 1, languages, options));
  const sourceFormats = options?.srt === true ? ["srt"] : [];
  const fixtureGlossary = buildFixtureGlossary(languages, options);
  const chapter = {
    id: chapterId,
    name: fileTitle,
    status: "active",
    languages,
    wordCounts: { [sourceCode]: rowCount * 3 },
    sourceWordCount: rowCount * 3,
    selectedSourceLanguageCode: sourceCode,
    selectedTargetLanguageCode: targetCode,
    linkedGlossary: fixtureGlossary.linkedGlossary,
    sourceFormats,
  };
  const project = {
    id: projectId,
    name: "fixture-project",
    fullName: "fixture/fixture-project",
    status: "active",
    chapters: [chapter],
  };
  const team = {
    id: teamId,
    name: "Fixture Team",
    installationId: 1,
    canManageProjects: true,
    canDelete: true,
    accountType: "organization",
  };
  const editorChapter = {
    ...createEditorChapterState(),
    fixtureMode: FIXTURE_MODE,
    // "ready" opts a test into editor-location persistence (scroll save/restore
    // across screen and mode switches), which requires a ready chapter.
    status: options?.chapterStatus === "ready" ? "ready" : "idle",
    error: "",
    projectId,
    chapterId,
    fileTitle,
    sourceFormats,
    languages,
    wordCounts: { [sourceCode]: rowCount * 3 },
    selectedSourceLanguageCode: sourceCode,
    selectedTargetLanguageCode: targetCode,
    persistedSourceLanguageCode: sourceCode,
    persistedTargetLanguageCode: targetCode,
    collapsedLanguageCodes: new Set(
      Array.isArray(options?.collapsedLanguageCodes) ? options.collapsedLanguageCodes.filter(Boolean) : [],
    ),
    filters: {
      searchQuery: typeof options?.searchQuery === "string" ? options.searchQuery : "",
      caseSensitive: options?.caseSensitive === true,
      rowFilterMode: typeof options?.rowFilterMode === "string" ? options.rowFilterMode : "show-all",
    },
    replace: {
      enabled: options?.replaceEnabled === true,
      replaceQuery: typeof options?.replaceQuery === "string" ? options.replaceQuery : "",
      selectedRowIds: new Set(
        Array.isArray(options?.selectedRowIds) ? options.selectedRowIds.filter(Boolean) : [],
      ),
      status: "idle",
      error: "",
    },
    activeRowId: rows[0]?.rowId ?? null,
    activeLanguageCode: targetCode,
    aiTranslate: Object.fromEntries(
      Object.entries(createEditorChapterState().aiTranslate).map(([actionId, actionState]) => [
        actionId,
        {
          ...actionState,
          ...(options?.aiTranslate && typeof options.aiTranslate === "object"
            ? options.aiTranslate[actionId]
            : null),
        },
      ]),
    ),
    assistant:
      options?.assistant && typeof options.assistant === "object"
        ? {
          ...createEditorChapterState().assistant,
          ...options.assistant,
        }
        : createEditorChapterState().assistant,
    glossary: fixtureGlossary.glossaryState,
    rows,
  };

  appState.screen = "translate";
  appState.selectedTeamId = teamId;
  appState.selectedProjectId = projectId;
  appState.selectedChapterId = chapterId;
  appState.teams = [team];
  appState.deletedTeams = [];
  appState.projects = [project];
  appState.deletedProjects = [];
  appState.glossaries = fixtureGlossary.glossaryList;
  appState.users = [];
  appState.expandedProjects = new Set([projectId]);
  appState.expandedDeletedFiles = new Set();
  appState.auth = {
    ...appState.auth,
    status: "success",
    message: "",
    session: {
      sessionToken: "fixture-session",
      login: "fixture-user",
      name: "Fixture User",
      avatarUrl: null,
    },
    pendingAutoOpenSingleTeam: false,
  };
  // Login-scoped preferences (editor location, font size) silently no-op
  // without an active storage login, which real auth normally sets.
  setActiveStorageLogin("fixture-user");
  editorChapter.aiReviewStorageKey = editorAiReviewStorageKey(team, projectId, chapterId);
  appState.offline = {
    ...appState.offline,
    checked: true,
    hasConnection: true,
    hasLocalData: true,
    isEnabled: false,
    reconnecting: false,
  };
  appState.aiSettings = {
    ...appState.aiSettings,
    actionConfig: {
      ...appState.aiSettings.actionConfig,
      ...normalizeStoredAiActionPreferences(options.aiActionConfig),
    },
  };
  appState.editorChapter = editorChapter;

  notifyMockTauriFixture({
    rowCount,
    chapterId,
    projectId,
    teamId,
    sourceCode,
    targetCode,
    languages,
    sourceFormats,
    rows,
  });

  return {
    rowCount,
    chapterId,
    projectId,
    teamId,
    sourceCode,
    targetCode,
    firstRowId: rows[0]?.rowId ?? null,
  };
}

export function applyEditorRegressionSoftDelete(appState, rowId) {
  const editorChapter = appState?.editorChapter;
  if (!editorChapter?.chapterId || !rowId) {
    return null;
  }

  const targetRow = Array.isArray(editorChapter.rows)
    ? editorChapter.rows.find((row) => row?.rowId === rowId)
    : null;
  if (!targetRow || targetRow.lifecycleState === "deleted") {
    return null;
  }

  const previousRows = editorChapter.rows;
  const nextRows = rowsWithFixtureLifecycleState(previousRows, rowId, "deleted");
  const expandedDeletedRowGroupIds = expandedDeletedRowGroupIdsAfterSoftDelete(
    previousRows,
    rowId,
    editorChapter.expandedDeletedRowGroupIds,
    nextRows,
  );
  const nextDeletedGroupId = deletedRowGroupIdAfterSoftDelete(previousRows, rowId);
  const selectedRowIds =
    editorChapter.replace?.selectedRowIds instanceof Set
      ? new Set([...editorChapter.replace.selectedRowIds].filter((candidate) => candidate !== rowId))
      : new Set();

  appState.editorChapter = {
    ...editorChapter,
    rows: nextRows,
    expandedDeletedRowGroupIds,
    activeRowId: editorChapter.activeRowId === rowId ? null : editorChapter.activeRowId,
    activeLanguageCode: editorChapter.activeRowId === rowId ? null : editorChapter.activeLanguageCode,
    mainFieldEditor:
      editorChapter.mainFieldEditor?.rowId === rowId
        ? createEditorMainFieldEditorState()
        : editorChapter.mainFieldEditor,
    pendingSelection:
      editorChapter.pendingSelection?.rowId === rowId
        ? createEditorPendingSelectionState()
        : editorChapter.pendingSelection,
    history:
      editorChapter.activeRowId === rowId
        ? createEditorHistoryState()
        : editorChapter.history,
    replace: {
      ...editorChapter.replace,
      selectedRowIds,
    },
  };

  return {
    rowId,
    deletedGroupId: nextDeletedGroupId,
    expandedDeletedRowGroupIds: [...expandedDeletedRowGroupIds],
  };
}

export function applyEditorRegressionRestore(appState, rowId) {
  const editorChapter = appState?.editorChapter;
  if (!editorChapter?.chapterId || !rowId) {
    return null;
  }

  const targetRow = Array.isArray(editorChapter.rows)
    ? editorChapter.rows.find((row) => row?.rowId === rowId)
    : null;
  if (!targetRow || targetRow.lifecycleState !== "deleted") {
    return null;
  }

  const previousRows = editorChapter.rows;
  const nextRows = rowsWithFixtureLifecycleState(previousRows, rowId, "active");
  const expandedDeletedRowGroupIds = expandedDeletedRowGroupIdsAfterRestore(
    previousRows,
    rowId,
    editorChapter.expandedDeletedRowGroupIds,
    nextRows,
  );

  appState.editorChapter = {
    ...editorChapter,
    rows: nextRows,
    expandedDeletedRowGroupIds,
  };

  return {
    rowId,
    expandedDeletedRowGroupIds: [...expandedDeletedRowGroupIds],
  };
}

export function readEditorRegressionSnapshot(appState) {
  const rows =
    Array.isArray(appState.editorChapter?.rows)
      ? appState.editorChapter.rows
        .filter((row) => typeof row?.rowId === "string" && row.rowId)
        .map((row) => ({
          rowId: row.rowId,
          orderKey: typeof row.orderKey === "string" ? row.orderKey : "",
          lifecycleState: row.lifecycleState === "deleted" ? "deleted" : "active",
          commentCount: Number.isInteger(row.commentCount) ? row.commentCount : 0,
          commentsRevision: Number.isInteger(row.commentsRevision) ? row.commentsRevision : 0,
          textStyle: row.textStyle ?? "paragraph",
          fields:
            row?.fields && typeof row.fields === "object"
              ? { ...row.fields }
              : {},
          footnotes:
            row?.footnotes && typeof row.footnotes === "object"
              ? { ...row.footnotes }
              : {},
          imageCaptions:
            row?.imageCaptions && typeof row.imageCaptions === "object"
              ? { ...row.imageCaptions }
              : {},
          images:
            row?.images && typeof row.images === "object"
              ? { ...row.images }
              : {},
          fieldStates:
            row?.fieldStates && typeof row.fieldStates === "object"
              ? { ...row.fieldStates }
              : {},
        }))
      : [];
  const rowFootnotes =
    Array.isArray(appState.editorChapter?.rows)
      ? Object.fromEntries(
        appState.editorChapter.rows
          .filter((row) => typeof row?.rowId === "string" && row.rowId)
          .map((row) => [
            row.rowId,
            row?.footnotes && typeof row.footnotes === "object"
              ? { ...row.footnotes }
              : {},
          ]),
      )
      : {};
  const rowImageCaptions =
    Array.isArray(appState.editorChapter?.rows)
      ? Object.fromEntries(
        appState.editorChapter.rows
          .filter((row) => typeof row?.rowId === "string" && row.rowId)
          .map((row) => [
            row.rowId,
            row?.imageCaptions && typeof row.imageCaptions === "object"
              ? { ...row.imageCaptions }
              : {},
          ]),
      )
      : {};

  return {
    screen: appState.screen,
    selectedTeamId: appState.selectedTeamId,
    selectedProjectId: appState.selectedProjectId,
    selectedChapterId: appState.selectedChapterId,
    chapterId: appState.editorChapter?.chapterId ?? null,
    fileTitle: appState.editorChapter?.fileTitle ?? "",
    languages:
      Array.isArray(appState.editorChapter?.languages)
        ? appState.editorChapter.languages.map((language) => ({ ...language }))
        : [],
    wordCounts:
      appState.editorChapter?.wordCounts && typeof appState.editorChapter.wordCounts === "object"
        ? { ...appState.editorChapter.wordCounts }
        : {},
    rows,
    activeRowId: appState.editorChapter?.activeRowId ?? null,
    activeLanguageCode: appState.editorChapter?.activeLanguageCode ?? null,
    mainFieldEditor:
      appState.editorChapter?.mainFieldEditor && typeof appState.editorChapter.mainFieldEditor === "object"
        ? {
          rowId: appState.editorChapter.mainFieldEditor.rowId ?? null,
          languageCode: appState.editorChapter.mainFieldEditor.languageCode ?? null,
        }
        : null,
    pendingSelection:
      appState.editorChapter?.pendingSelection && typeof appState.editorChapter.pendingSelection === "object"
        ? {
          rowId: appState.editorChapter.pendingSelection.rowId ?? null,
          languageCode: appState.editorChapter.pendingSelection.languageCode ?? null,
          offset: appState.editorChapter.pendingSelection.offset ?? null,
        }
        : null,
    footnoteEditor:
      appState.editorChapter?.footnoteEditor && typeof appState.editorChapter.footnoteEditor === "object"
        ? {
            rowId: appState.editorChapter.footnoteEditor.rowId ?? null,
            languageCode: appState.editorChapter.footnoteEditor.languageCode ?? null,
          }
        : null,
    imageCaptionEditor:
      appState.editorChapter?.imageCaptionEditor && typeof appState.editorChapter.imageCaptionEditor === "object"
        ? {
            rowId: appState.editorChapter.imageCaptionEditor.rowId ?? null,
            languageCode: appState.editorChapter.imageCaptionEditor.languageCode ?? null,
          }
        : null,
    dirtyRowIds:
      appState.editorChapter?.dirtyRowIds instanceof Set
        ? [...appState.editorChapter.dirtyRowIds]
        : [],
    rowFootnotes,
    rowImageCaptions,
    expandedDeletedRowGroupIds:
      appState.editorChapter?.expandedDeletedRowGroupIds instanceof Set
        ? [...appState.editorChapter.expandedDeletedRowGroupIds]
        : [],
    commentSeenRevisions:
      appState.editorChapter?.commentSeenRevisions && typeof appState.editorChapter.commentSeenRevisions === "object"
        ? { ...appState.editorChapter.commentSeenRevisions }
        : {},
    filters: appState.editorChapter?.filters
      ? {
          searchQuery: appState.editorChapter.filters.searchQuery ?? "",
          caseSensitive: appState.editorChapter.filters.caseSensitive === true,
          rowFilterMode: appState.editorChapter.filters.rowFilterMode ?? "show-all",
        }
      : null,
    replace: appState.editorChapter?.replace
      ? {
          enabled: appState.editorChapter.replace.enabled === true,
          replaceQuery: appState.editorChapter.replace.replaceQuery ?? "",
          selectedRowIds:
            appState.editorChapter.replace.selectedRowIds instanceof Set
              ? [...appState.editorChapter.replace.selectedRowIds]
              : [],
        }
      : null,
  };
}
