import {
  clearActiveStorageLogin,
  splitStoredTeamRecords,
  loadStoredTeamPendingMutations,
} from "./team-storage.js";
import {
  AI_TRANSLATE_ACTION_IDS,
  createAiActionConfigurationState,
} from "./ai-action-config.js";
import { DEFAULT_AI_PROVIDER_ID } from "./ai-provider-config.js";
import {
  EDITOR_MODE_TRANSLATE,
  normalizeEditorMode,
  normalizeEditorPreviewSearchState,
} from "./editor-preview.js";
import { loadStoredAiActionPreferences } from "./ai-action-preferences.js";
import { loadStoredEditorFontSizePx } from "./editor-preferences.js";
import { createResourcePageState } from "./resource-page-controller.js";
import { createSyncState } from "./sync-state.js";
import { DEFAULT_PDF_FOOTNOTE_LINK_MODE, DEFAULT_PDF_PAPER_SIZE } from "./editor-export-options.js";
import { loadKnownAppUpdate } from "./app-update-storage.js";

export const DEFAULT_EDITOR_FONT_SIZE_PX = 20;
export const EDITOR_FONT_SIZE_OPTIONS = [16, 18, 20, 22, 24, 26, 28];

export function coerceEditorFontSizePx(value) {
  const nextValue = Number.parseInt(String(value ?? ""), 10);
  return EDITOR_FONT_SIZE_OPTIONS.includes(nextValue) ? nextValue : DEFAULT_EDITOR_FONT_SIZE_PX;
}

// Changes only when login intent changes, never for an automatic token refresh.
export let authSessionGeneration = 0;

export function invalidateAuthSession() {
  authSessionGeneration += 1;
}

import {
  createEditorGlossaryEntryState,
  createGlossaryResearchReportState,
  createGlossaryResearchState,
} from "./glossary-research-state.js";

export const state = {
  screen: "start",
  expandedProjects: new Set(),
  expandedDeletedFiles: new Set(),
  selectedTeamId: null,
  selectedProjectId: null,
  selectedGlossaryId: null,
  selectedQaListId: null,
  selectedChapterId: null,
  teams: [],
  deletedTeams: [],
  projects: [],
  deletedProjects: [],
  glossaries: [],
  qaLists: [],
  users: [],
  auth: {
    status: "booting",
    message: "",
    session: null,
    pendingAutoOpenSingleTeam: false,
  },
  appUpdate: createAppUpdateState(),
  offline: createOfflineState(),
  connectionFailure: createConnectionFailureState(),
  navigationLoadingModal: createNavigationLoadingModalState(),
  teamResourceMigrationModal: createTeamResourceMigrationModalState(),
  telemetryDisclosureModal: createTelemetryDisclosureModalState(),
  statusBadges: createStatusBadgesState(),
  orgDiscovery: {
    status: "idle",
    error: "",
  },
  projectDiscovery: createProjectDiscoveryState(),
  glossaryDiscovery: createGlossaryDiscoveryState(),
  qaListDiscovery: createQaListDiscoveryState(),
  teamsPage: createResourcePageState(),
  projectsPage: createResourcePageState(),
  membersPage: createResourcePageState(),
  projectsSearch: createProjectsSearchState(),
  glossariesPage: createResourcePageState(),
  qaListsPage: createResourcePageState(),
  projectImport: createProjectImportState(),
  projectAddTranslation: createProjectAddTranslationState(),
  glossaryImport: createGlossaryImportState(),
  qaListImport: createQaListImportState(),
  projectRepoSyncByProjectId: {},
  projectRepoConflictRecovery: createProjectRepoConflictRecoveryState(),
  projectOldLayoutDiscard: createProjectOldLayoutDiscardState(),
  glossaryOldLayoutDiscard: createRepoOldLayoutDiscardState(),
  qaListOldLayoutDiscard: createRepoOldLayoutDiscardState(),
  glossaryRepoSyncByRepoName: {},
  editorChapter: createEditorChapterState(),
  editorCloseWait: createEditorCloseWaitState(),
  aiSettings: createAiSettingsState(),
  targetLanguageManager: createTargetLanguageManagerState(),
  glossaryEditor: createGlossaryEditorState(),
  qaListEditor: createQaListEditorState(),
  userDiscovery: {
    status: "idle",
    error: "",
  },
  projectSyncVersion: 0,
  projectDiscoveryRequestId: 0,
  pendingTeamMutations: [],
  pendingChapterMutations: [],
  pageSync: createSyncState(),
  projectsPageSync: createProjectsPageSyncState(),
  teamSetup: createTeamSetupState(),
  teamRename: createTeamRenameState(),
  teamPermanentDeletion: createTeamPermanentDeletionState(),
  teamLeave: createTeamLeaveState(),
  teamMemberRemoval: createTeamMemberRemovalState(),
  memberRemovalAccessNotice: createMemberRemovalAccessNoticeState(),
  teamMemberOwnerPromotion: createTeamMemberOwnerPromotionState(),
  teamMemberOwnerDemotion: createTeamMemberOwnerDemotionState(),
  projectCreation: createProjectCreationState(),
  inviteUser: createInviteUserState(),
  projectRename: createProjectRenameState(),
  projectTransfer: createProjectTransferState(),
  projectPermanentDeletion: createProjectPermanentDeletionState(),
  projectClearDeletedFiles: createProjectClearDeletedFilesState(),
  chapterRename: createChapterRenameState(),
  chapterPermanentDeletion: createChapterPermanentDeletionState(),
  glossaryCreation: createGlossaryCreationState(),
  qaListCreation: createQaListCreationState(),
  glossaryRename: createGlossaryRenameState(),
  qaListRename: createQaListRenameState(),
  glossaryPermanentDeletion: createGlossaryPermanentDeletionState(),
  qaListPermanentDeletion: createQaListPermanentDeletionState(),
  glossaryTermEditor: createGlossaryTermEditorState(),
  glossaryResearch: createGlossaryResearchState(),
  editorGlossaryEntry: createEditorGlossaryEntryState(),
  glossaryResearchReport: createGlossaryResearchReportState(),
  qaTermEditor: createQaTermEditorState(),
  aiReviewMissingKeyModal: createAiReviewMissingKeyModalState(),
  showDeletedProjects: false,
  showDeletedTeams: false,
  showDeletedGlossaries: false,
  showDeletedQaLists: false,
};

export function hydratePersistentAppState() {
  const knownUpdate = loadKnownAppUpdate();
  if (knownUpdate) state.appUpdate = { ...createAppUpdateState(), ...knownUpdate };
  hydrateStoredTeamState();
  hydrateStoredEditorPreferences();
  hydrateStoredAiSettingsPreferences();
}

function isOrganizationTeamRecord(team) {
  const accountType = String(team?.accountType ?? "").trim().toLowerCase();
  return accountType === "organization";
}

export function hydrateStoredTeamState() {
  const storedTeams = splitStoredTeamRecords();
  state.teams = storedTeams.activeTeams.filter(isOrganizationTeamRecord);
  state.deletedTeams = storedTeams.deletedTeams.filter(isOrganizationTeamRecord);
  state.pendingTeamMutations = loadStoredTeamPendingMutations();
  state.selectedTeamId =
    state.selectedTeamId && state.teams.some((team) => team.id === state.selectedTeamId)
      ? state.selectedTeamId
      : state.teams[0]?.id ?? null;
}

export function hydrateStoredEditorPreferences() {
  state.editorChapter = {
    ...state.editorChapter,
    fontSizePx: coerceEditorFontSizePx(loadStoredEditorFontSizePx()),
  };
}

export function hydrateStoredAiSettingsPreferences() {
  state.aiSettings = {
    ...state.aiSettings,
    actionConfig: {
      ...state.aiSettings.actionConfig,
      ...loadStoredAiActionPreferences(),
    },
  };
}

export function createOfflineState() {
  return {
    checked: false,
    hasConnection: true,
    hasLocalData: false,
    isEnabled: false,
    reconnecting: false,
  };
}

export function createNavigationLoadingModalState() {
  return {
    isOpen: false,
    title: "",
    message: "",
    token: null,
  };
}

export function createTeamResourceMigrationModalState() {
  return {
    isOpen: false,
    targetVersion: "",
    message: "",
    token: null,
  };
}

export function createTelemetryDisclosureModalState() {
  return {
    isOpen: false,
    enabled: true,
  };
}

export function createAppUpdateState() {
  return {
    status: "idle",
    error: "",
    message: "",
    available: false,
    required: false,
    requirement: null,
    version: null,
    currentVersion: null,
    body: null,
    promptVisible: false,
    dismissedVersion: null,
    downloadPercent: null,
    downloadedBytes: 0,
    totalBytes: null,
  };
}

export function createProjectsPageSyncState() {
  return createSyncState();
}

export function createProjectRepoConflictRecoveryState() {
  return {
    teamId: null,
    status: "idle",
    error: "",
  };
}

export function createProjectOldLayoutDiscardState() {
  return createRepoOldLayoutDiscardState();
}

export function createRepoOldLayoutDiscardState() {
  return {
    isOpen: false,
    teamId: null,
    resourceId: "",
    resourceName: "",
    status: "idle",
    error: "",
  };
}

export function createProjectsSearchState() {
  return {
    query: "",
    caseSensitive: false,
    status: "idle",
    progress: null,
    error: "",
    results: [],
    total: 0,
    strongTotal: 0,
    weakerTotal: 0,
    totalCapped: false,
    includeWeakerMatches: false,
    expandedProjectIds: new Set(),
    expandedChapterIds: new Set(),
    indexStatus: "idle",
    requestId: 0,
    queryTooShort: false,
    minimumQueryLength: 2,
    replace: createProjectSearchReplaceState(),
  };
}

export function createProjectSearchReplaceState() {
  return {
    enabled: false,
    replaceQuery: "",
    languageCode: "",
    languages: {},
    selectedKeys: new Set(),
    status: "idle",
    progress: null,
    rows: [],
    readErrors: [],
    error: "",
    review: null,
    outcome: null,
  };
}

export function createProjectDiscoveryState() {
  return {
    status: "idle",
    error: "",
    glossaryWarning: "",
    recoveryMessage: "",
  };
}

export function createEditorCloseWaitState() {
  return {
    isOpen: false,
    pendingCount: 0,
    initialCount: 0,
  };
}

export function createStatusBadgesState() {
  return {
    left: {
      visible: false,
      text: "",
    },
    right: {
      visible: false,
      text: "",
      scope: null,
    },
  };
}

export function createConnectionFailureState() {
  return {
    isOpen: false,
    message: "",
    canGoOffline: false,
    reconnecting: false,
    retryAction: null,
  };
}

export function createTeamSetupState() {
  return {
    isOpen: false,
    step: "intro",
    status: "idle",
    error: "",
    githubAppInstallationId: null,
    githubAppInstallation: null,
    invalidInstallationAccountLogin: "",
    invalidInstallationAccountType: "",
    expectedOrganizationName: "",
  };
}

export function createTeamRenameState() {
  return createEntityModalState({
    teamId: null,
    teamName: "",
  });
}

export function createProjectCreationState() {
  return createEntityModalState({
    projectName: "",
  });
}

export function createProjectImportState() {
  return {
    isOpen: false,
    projectId: null,
    projectTitle: "",
    inputMode: "upload",
    linkUrl: "",
    linkErrorModal: null,
    pastedText: "",
    status: "idle",
    error: "",
    result: null,
    pendingFile: null,
    pendingFiles: [],
    pendingFileName: "",
    failedFileNames: [],
    formatFailedFileNames: [],
    isBatch: false,
    batchId: "",
    uploadProgress: null,
    uploadCancelRequested: false,
    selectedSourceLanguageCode: "",
    sourceLanguageScrollTop: 0,
  };
}

export function createProjectAddTranslationState() {
  return {
    isOpen: false,
    step: "input",
    inputMode: "upload",
    requiresSrtFile: false,
    linkUrl: "",
    linkErrorModal: null,
    inputRequestId: 0,
    alignmentRequestId: "",
    subtitleFile: null,
    subtitleMismatch: null,
    subtitleConfirmations: [],
    subtitleMeaningCheckReady: false,
    pendingFileName: "",
    chapterId: "",
    projectId: "",
    repoName: "",
    projectFullName: "",
    chapterName: "",
    pastedText: "",
    targetLanguageCode: "",
    targetBaseLanguageCode: "",
    applyErrorKind: "",
    applyContinueOnMismatch: false,
    sourceLanguageCode: "",
    providerId: "",
    modelId: "",
    jobId: "",
    flow: "",
    status: "idle",
    error: "",
    progress: null,
    mismatch: null,
    existingTranslationCount: 0,
    targetLanguageExists: false,
    result: null,
  };
}

export function createGlossaryImportState() {
  return {
    isOpen: false,
    status: "idle",
    error: "",
  };
}

export function createQaListImportState() {
  return {
    isOpen: false,
    status: "idle",
    error: "",
  };
}

export function createEditorChapterState() {
  return {
    status: "idle",
    error: "",
    projectId: null,
    chapterId: null,
    chapterBaseCommitSha: null,
    fileTitle: "",
    sourceFormats: [],
    srtViewMode: "standard",
    srtPauseSplitEnabled: false,
    srtPauseThresholdMs: 500,
    srtGroupEdits: {},
    srtMarkerModal: null,
    languages: [],
    wordCounts: {},
    selectedSourceLanguageCode: null,
    selectedTargetLanguageCode: null,
    persistedSourceLanguageCode: null,
    persistedTargetLanguageCode: null,
    selectionPersistStatus: "idle",
    writePermissionSnapshot: {
      teamId: null,
      installationId: null,
      projectId: null,
      chapterId: null,
      membershipRole: "",
      canEditProjectFiles: false,
      capturedAt: null,
      source: "",
    },
    writeLock: {
      status: "idle",
      reason: "",
      message: "",
      lockedAt: null,
    },
    mode: EDITOR_MODE_TRANSLATE,
    previewLanguageCode: null,
    previewSearch: createEditorPreviewSearchState(),
    fontSizePx: DEFAULT_EDITOR_FONT_SIZE_PX,
    collapsedLanguageCodes: new Set(),
    filters: createEditorChapterFilterState(),
    replace: createEditorReplaceState(),
    glossary: createEditorChapterGlossaryState(),
    derivedGlossariesByRowId: {},
    activeRowId: null,
    activeLanguageCode: null,
    mainFieldEditor: createEditorMainFieldEditorState(),
    pendingSelection: createEditorPendingSelectionState(),
    footnoteEditor: createEditorFootnoteEditorState(),
    imageCaptionEditor: createEditorImageCaptionEditorState(),
    imageEditor: createEditorImageEditorState(),
    // "<rowId>:<languageCode>" -> image URL whose WordPress caption lookup is running.
    wordpressCaptionSearches: {},
    imageInvalidFileModal: createEditorImageInvalidFileModalState(),
    imageDuplicateOverwriteModal: createEditorImageDuplicateOverwriteModalState(),
    imageReuseModal: createEditorImageReuseModalState(),
    imageCaptionTranslationModal: createEditorImageCaptionTranslationModalState(),
    imagePreviewOverlay: createEditorImagePreviewOverlayState(),
    insertLinkModal: createEditorInsertLinkModalState(),
    wordpressExportSuccessModal: createWordPressExportSuccessModalState(),
    sidebarTab: "review",
    reviewExpandedSectionKeys: new Set(["last-update", "ai-review"]),
    aiReviews: {},
    aiReviewStorageKey: null,
    aiReviewAllModal: createEditorAiReviewAllModalState(),
    aiTranslate: createEditorAiTranslateState(),
    aiTranslateAllModal: createEditorAiTranslateAllModalState(),
    clearTranslationsModal: createEditorClearTranslationsModalState(),
    deriveGlossariesModal: createEditorDeriveGlossariesModalState(),
    assistant: createEditorAssistantState(),
    commentSeenRevisions: {},
    comments: createEditorCommentsState(),
    dirtyRowIds: new Set(),
    history: createEditorHistoryState(),
    deferredStructuralChanges: false,
    backgroundSyncStatus: "idle",
    backgroundSyncError: "",
    replaceUndoModal: createEditorReplaceUndoModalState(),
    conflictResolutionModal: createEditorConflictResolutionModalState(),
    unreviewAllModal: createEditorUnreviewAllModalState(),
    exportModal: createEditorExportModalState(),
    expandedDeletedRowGroupIds: new Set(),
    insertRowModal: createEditorInsertRowModalState(),
    mergeRowModal: createEditorMergeRowModalState(),
    pendingH1RowId: null,
    rowPermanentDeletionModal: createEditorRowPermanentDeletionModalState(),
    rows: [],
  };
}

export function createEditorPreviewSearchState() {
  return normalizeEditorPreviewSearchState({
    query: "",
    activeMatchIndex: 0,
    totalMatchCount: 0,
  });
}

export function createEditorFootnoteEditorState() {
  return {
    rowId: null,
    languageCode: null,
    marker: null,
  };
}

export function createEditorMainFieldEditorState() {
  return {
    rowId: null,
    languageCode: null,
  };
}

export function createEditorPendingSelectionState() {
  return {
    rowId: null,
    languageCode: null,
    offset: null,
  };
}

export function createEditorImageCaptionEditorState() {
  return {
    rowId: null,
    languageCode: null,
  };
}

export function createEditorImageEditorState() {
  return {
    rowId: null,
    languageCode: null,
    mode: null,
    urlDraft: "",
    invalidUrl: false,
    urlErrorMessage: "",
    status: "idle",
  };
}

export function createEditorImageInvalidFileModalState() {
  return createEntityModalState({
    // Why the file was refused (see editor-upload-refusal.js); "" when it was
    // read and is not a valid image or audio file.
    reason: "",
    fileName: "",
  });
}

export function createEditorImageDuplicateOverwriteModalState() {
  return {
    isOpen: false,
    rowId: null,
    sourceLanguageCode: null,
    destinationLanguageCode: null,
    destinationLanguageName: "",
    sourceImage: null,
    destinationImage: null,
    withCaption: false,
    status: "idle",
    error: "",
  };
}

export function createEditorImageReuseModalState() {
  return {
    isOpen: false,
    requestId: null,
    rowId: null,
    languageCode: null,
    // "image", "audio" or "video", so the warning names what is being inserted.
    mediaKind: "image",
    chapterTitles: [],
    dontShowAgain: false,
  };
}

export function createEditorImageCaptionTranslationModalState() {
  return {
    isOpen: false,
    requestId: null,
    rowId: null,
    sourceLanguageCode: null,
    destinationLanguageCode: null,
    destinationLanguageName: "",
    // "image", "audio" or "video": the media whose caption is translated.
    mediaKind: "image",
  };
}

export function createEditorImagePreviewOverlayState() {
  return {
    isOpen: false,
    rowId: null,
    languageCode: null,
    src: "",
    imageUrl: "",
    media: null,
    title: "",
    caption: "",
  };
}

export function createWordPressExportSuccessModalState() {
  return {
    isOpen: false,
    isDraft: false,
    url: "",
  };
}

export function createEditorInsertLinkModalState() {
  return {
    isOpen: false,
    mode: null,
    rowId: null,
    languageCode: null,
    contentKind: "field",
    footnoteMarker: "",
    selectionStart: 0,
    selectionEnd: 0,
    selectedText: "",
    urlDraft: "",
  };
}

export function createEditorAiReviewState() {
  return {
    status: "idle",
    error: "",
    rowId: null,
    languageCode: null,
    requestKey: null,
    sourceText: "",
    sourceFootnote: "",
    sourceImageCaption: "",
    suggestedText: "",
    suggestedFootnote: "",
    suggestedFootnotes: [],
    suggestedImageCaption: "",
    promptText: "",
    reviewMode: "grammar",
    reviewed: null,
  };
}

export function createEditorAiTranslateActionState() {
  return {
    status: "idle",
    error: "",
    rowId: null,
    sourceLanguageCode: null,
    targetLanguageCode: null,
    requestKey: null,
    sourceText: "",
  };
}

export function createEditorAiTranslateState() {
  return Object.fromEntries(
    AI_TRANSLATE_ACTION_IDS.map((actionId) => [actionId, createEditorAiTranslateActionState()]),
  );
}

export function createEditorAiTranslateAllModalState() {
  return {
    isOpen: false,
    status: "idle",
    error: "",
    selectedLanguageCodes: [],
    languageProgress: {},
    translatedCount: 0,
    totalCount: 0,
  };
}

export function createEditorAiReviewAllModalState() {
  return {
    isOpen: false,
    step: "configure",
    status: "idle",
    error: "",
    reviewMode: "grammar",
    includeReviewed: false,
    languageCode: null,
    reviewedCount: 0,
    totalTranslationCount: 0,
    completedCount: 0,
    totalCount: 0,
    languageProgress: {},
  };
}

export function createEditorClearTranslationsModalState() {
  return {
    isOpen: false,
    status: "idle",
    error: "",
    step: "select",
    selectedLanguageCodes: [],
  };
}

export function createEditorDeriveGlossariesModalState() {
  return {
    isOpen: false,
    status: "idle",
    error: "",
    selectedLanguageCodes: [],
    languageProgress: {},
    completedCount: 0,
    totalCount: 0,
  };
}

export function createEditorAssistantThreadState() {
  return {
    rowId: null,
    sourceLanguageCode: null,
    targetLanguageCode: null,
    items: [],
    lastPromptedSourceText: "",
    lastPromptedTargetText: "",
    hasPromptedRowTextSnapshot: false,
    lastTouchedAt: null,
  };
}

export function createEditorAssistantChapterArtifactsState() {
  return {
    documentDigestsBySourceLanguage: {},
  };
}

export function createEditorAssistantState() {
  return {
    status: "idle",
    error: "",
    requestKey: null,
    activeThreadKey: null,
    applyingItemId: null,
    composerDraft: "",
    threadsByKey: {},
    chapterArtifacts: createEditorAssistantChapterArtifactsState(),
  };
}

export function createAiSettingsState() {
  return {
    status: "idle",
    error: "",
    successMessage: "",
    providerId: DEFAULT_AI_PROVIDER_ID,
    apiKey: "",
    apiKeyIsSaved: false,
    hasLoaded: false,
    returnScreen: "teams",
    modelValidationRequestId: 0,
    modelValidationStatus: "idle",
    modelValidationProviderId: "",
    actionMenuLoadingProviderIds: [],
    aboutModal: createAiSettingsAboutModalState(),
    modelErrorModal: createAiModelErrorModalState(),
    teamShared: createTeamAiSharedState(),
    actionConfig: createAiActionConfigurationState(),
  };
}

export function createAiReviewMissingKeyModalState() {
  return createEntityModalState({
    providerId: null,
    reason: "owner_missing",
    teamName: "",
  });
}

export function createTeamAiSharedState() {
  return {
    teamId: null,
    status: "idle",
    error: "",
    isOwner: false,
    settings: null,
    secrets: null,
    settingsSaveStatus: "idle",
    settingsSaveError: "",
  };
}

export function createAiSettingsAboutModalState() {
  return createEntityModalState({
    dontShowAgain: false,
  });
}

export function createAiModelErrorModalState() {
  return createEntityModalState({
    eyebrow: "AI MODEL ERROR",
    title: "The AI model you selected is not working",
    banner: "",
    message: "",
  });
}

export function createEditorChapterFilterState() {
  return {
    searchQuery: "",
    caseSensitive: false,
    rowFilterMode: "show-all",
  };
}

export function createEditorReplaceState() {
  return {
    enabled: false,
    replaceQuery: "",
    selectedRowIds: new Set(),
    status: "idle",
    error: "",
  };
}

export function createEditorInsertRowModalState() {
  return createEntityModalState({
    rowId: null,
  });
}

export function createEditorMergeRowModalState() {
  return createEntityModalState({
    rowId: null,
  });
}

export function createEditorRowPermanentDeletionModalState() {
  return createEntityModalState({
    rowId: null,
  });
}

export function createEditorReplaceUndoModalState() {
  return createEntityModalState({
    commitSha: null,
  });
}

export function createEditorUnreviewAllModalState() {
  return createEntityModalState({
    languageCode: null,
  });
}

export function createEditorExportModalState() {
  return createEntityModalState({
    expandedCategoryIds: ["file"],
    selectedOptionId: "file:html",
    // The chapter this modal exports. Set on open — from the editor or from a
    // projects-page chapter row. languageCode drives file exports only when
    // the chapter is not open in the editor (the editor follows the preview
    // toolbar language).
    chapterId: "",
    projectId: "",
    chapterIds: [],
    projectTitle: "",
    languages: [],
    languageCode: "",
    // Print-oriented option for formats where a hyperlink cannot be clicked: append
    // each footnote link's URL as plain text after the link. On by default — a bare
    // hyperlink is useless on paper, so print/electronic-incompatible formats should
    // surface the URL unless the user opts out.
    footnoteLinksAsPlainText: true,
    pdfFootnoteLinkMode: DEFAULT_PDF_FOOTNOTE_LINK_MODE,
    // Print-oriented option: omit custom-HTML rows from formats that can't render
    // raw HTML (DOCX/RTF/TXT/MD/XLSX/plain text/Vellum). On by default — custom HTML
    // is usually intended for electronic export only.
    omitCustomHtml: true,
    pdfPaperSize: DEFAULT_PDF_PAPER_SIZE,
    pdfGrayscaleImages: false,
    pdfJobId: "",
    pdfStartPending: false,
    pdfStage: "",
    pdfDownloadedBytes: 0,
    pdfTotalBytes: 0,
    pdfProgressCurrent: 0,
    pdfProgressTotal: 0,
    pdfProgressUnit: "",
    pdfProgressIndeterminate: false,
    pdfOutputFileName: "",
    pdfFontStatus: "idle",
    pdfFontInspectionKey: "",
    pdfFontRequiredBytes: 0,
    pdfFontMissingBytes: 0,
    pdfFontFamilies: [],
    pdfFontMessage: "",
    pdfFontReview: null,
    pdfSavedFallbackFonts: [],
    pdfSavedFontsExpanded: false,
    pdfForgettingFontId: "",
    pdfFontInspectionRequestId: 0,
    wordpress: createEditorExportWordPressState(),
    teamCopy: createEditorExportTeamCopyState(),
  });
}

export function createEditorExportTeamCopyState() {
  return {
    targetTeamId: "",
    projectsStatus: "idle",
    projects: [],
    targetProjectId: "",
    copyTitle: "",
    copyStage: "",
    jobId: "",
  };
}

export function createEditorExportWordPressState() {
  return {
    connectionStatus: "unknown",
    connection: null,
    connections: [],
    reauthRequired: false,
    authInProgress: false,
    addStage: "idle",
    siteUrl: "",
    inspection: null,
    username: "",
    password: "",
    allowInsecure: false,
    mode: "create",
    title: "",
    searchQuery: "",
    searchStatus: "idle",
    searchResults: [],
    selectedPostId: null,
    exportStage: "",
    jobId: "",
  };
}

export function createEditorConflictResolutionModalState() {
  return createEntityModalState({
    rowId: null,
    languageCode: null,
    localText: "",
    remoteText: "",
    finalText: "",
    localFootnote: "",
    remoteFootnote: "",
    finalFootnote: "",
    localImageCaption: "",
    remoteImageCaption: "",
    finalImageCaption: "",
    localImageUrl: "",
    remoteImageUrl: "",
    finalImageUrl: "",
    remoteVersion: null,
    hasSharedBase: false,
    showMarkup: false,
    editingPassageId: null,
    review: null,
  });
}

export function createEditorChapterGlossaryState() {
  return {
    status: "idle",
    error: "",
    glossaryId: null,
    repoName: "",
    title: "",
    sourceLanguage: null,
    targetLanguage: null,
    terms: [],
    matcherModel: null,
  };
}

export function createEditorHistoryState() {
  return {
    status: "idle",
    error: "",
    rowId: null,
    languageCode: null,
    requestKey: null,
    restoringCommitSha: null,
    expandedGroupKeys: new Set(),
    entries: [],
  };
}

export function createEditorCommentsState() {
  return {
    status: "idle",
    error: "",
    rowId: null,
    requestKey: null,
    commentsRevision: 0,
    entries: [],
    draft: "",
    deletingCommentId: null,
  };
}

export function createGlossaryEditorState() {
  return {
    status: "idle",
    error: "",
    navigationSource: null,
    glossaryId: null,
    repoName: "",
    repoId: null,
    fullName: "",
    defaultBranchName: "main",
    defaultBranchHeadOid: null,
    title: "",
    lifecycleState: "active",
    sourceLanguage: null,
    targetLanguage: null,
    termCount: 0,
    searchQuery: "",
    terms: [],
  };
}

export function createQaListEditorState() {
  return {
    status: "idle",
    error: "",
    navigationSource: null,
    qaListId: null,
    title: "",
    lifecycleState: "active",
    language: null,
    termCount: 0,
    searchQuery: "",
    terms: [],
  };
}

export function createTargetLanguageManagerState() {
  return createEntityModalState({
    chapterId: null,
    languages: [],
    isPickerOpen: false,
    pickerSelectedLanguageCode: "",
    pickerScrollTop: 0,
  });
}

export function createGlossaryDiscoveryState() {
  return {
    status: "idle",
    error: "",
    brokerWarning: "",
    recoveryMessage: "",
  };
}

export function createQaListDiscoveryState() {
  return {
    status: "idle",
    error: "",
    brokerWarning: "",
    recoveryMessage: "",
  };
}

export function createGlossaryCreationState() {
  return createEntityModalState({
    title: "",
    sourceLanguageCode: "",
    targetLanguageCode: "",
  });
}

export function createQaListCreationState() {
  return createEntityModalState({
    title: "",
    languageCode: "",
  });
}

export function createGlossaryRenameState() {
  return createEntityModalState({
    glossaryId: null,
    glossaryName: "",
  });
}

export function createQaListRenameState() {
  return createEntityModalState({
    qaListId: null,
    qaListName: "",
  });
}

export function createGlossaryPermanentDeletionState() {
  return createEntityModalState({
    glossaryId: null,
    glossaryName: "",
    confirmationText: "",
  });
}

export function createQaListPermanentDeletionState() {
  return createEntityModalState({
    qaListId: null,
    qaListName: "",
    confirmationText: "",
  });
}

export function createInviteUserState() {
  return {
    isOpen: false,
    step: "form",
    query: "",
    role: "Translator",
    selectedUserId: null,
    selectedSuggestion: null,
    suggestions: [],
    suggestionsStatus: "idle",
    status: "idle",
    error: "",
  };
}

export function createTeamPermanentDeletionState() {
  return createEntityModalState({
    teamId: null,
    teamName: "",
    confirmationText: "",
  });
}

export function createTeamLeaveState() {
  return createEntityModalState({
    teamId: null,
    teamName: "",
  });
}

export function createTeamMemberRemovalState() {
  return createEntityModalState({
    teamId: null,
    teamName: "",
    username: "",
    memberName: "",
    requiresConfirmation: false,
    confirmationText: "",
  });
}

export function createMemberRemovalAccessNoticeState() {
  return {
    isOpen: false,
    username: "",
  };
}

export function createTeamMemberOwnerPromotionState() {
  return createEntityModalState({
    teamId: null,
    teamName: "",
    username: "",
    memberName: "",
  });
}

export function createTeamMemberOwnerDemotionState() {
  return createEntityModalState({
    teamId: null,
    teamName: "",
    username: "",
    memberName: "",
    targetRole: "Translator",
    confirmationText: "",
  });
}

export function createProjectRenameState() {
  return createEntityModalState({
    projectId: null,
    projectName: "",
  });
}

export function createProjectTransferState() {
  return {
    isOpen: false,
    projectId: "",
    sourceTitle: "",
    targetTeamId: "",
    projectName: "",
    glossaryId: "",
    glossaries: [],
    targetProjects: [],
    resourcesStatus: "idle",
    status: "idle",
    stage: "",
    jobId: "",
    error: "",
  };
}

export function createChapterRenameState() {
  return createEntityModalState({
    projectId: null,
    chapterId: null,
    chapterName: "",
  });
}

export function createChapterPermanentDeletionState() {
  return createEntityModalState({
    projectId: null,
    chapterId: null,
    chapterName: "",
    confirmationText: "",
  });
}

export function createGlossaryTermEditorState() {
  return createEntityModalState({
    glossaryId: null,
    termId: null,
    notice: "",
    sourceTerms: [""],
    targetTerms: [""],
    targetVariantNotes: [""],
    sourceTermDuplicateWarning: "",
    redundantSourceVariantIndices: [],
    notesToTranslators: "",
    footnote: "",
    untranslated: false,
  });
}

export function createQaTermEditorState() {
  return createEntityModalState({
    qaListId: null,
    termId: null,
    text: "",
    notes: "",
    isCaseSensitive: false,
    isRegularExpression: false,
  });
}

export function resetInviteUser() {
  state.inviteUser = createInviteUserState();
}

export function createProjectPermanentDeletionState() {
  return createEntityModalState({
    teamId: null,
    projectId: null,
    projectName: "",
    confirmationText: "",
  });
}

export function createProjectClearDeletedFilesState() {
  return createEntityModalState({
    projectId: null,
    projectName: "",
    confirmationText: "",
  });
}

export function resetTeamSetup() {
  state.teamSetup = createTeamSetupState();
}

export function resetTeamRename() {
  state.teamRename = createTeamRenameState();
}

export function resetProjectCreation() {
  state.projectCreation = createProjectCreationState();
}

export function resetTeamPermanentDeletion() {
  state.teamPermanentDeletion = createTeamPermanentDeletionState();
}

export function resetTeamLeave() {
  state.teamLeave = createTeamLeaveState();
}

export function resetTeamMemberRemoval() {
  state.teamMemberRemoval = createTeamMemberRemovalState();
}

export function resetMemberRemovalAccessNotice() {
  state.memberRemovalAccessNotice = createMemberRemovalAccessNoticeState();
}

export function resetTeamMemberOwnerPromotion() {
  state.teamMemberOwnerPromotion = createTeamMemberOwnerPromotionState();
}

export function resetTeamMemberOwnerDemotion() {
  state.teamMemberOwnerDemotion = createTeamMemberOwnerDemotionState();
}

export function resetProjectRename() {
  state.projectRename = createProjectRenameState();
}

export function resetProjectTransfer() {
  state.projectTransfer = createProjectTransferState();
}

export function resetChapterRename() {
  state.chapterRename = createChapterRenameState();
}

export function resetChapterPermanentDeletion() {
  state.chapterPermanentDeletion = createChapterPermanentDeletionState();
}

export function resetProjectPermanentDeletion() {
  state.projectPermanentDeletion = createProjectPermanentDeletionState();
}

export function resetProjectClearDeletedFiles() {
  state.projectClearDeletedFiles = createProjectClearDeletedFilesState();
}

export function resetProjectsSearch() {
  state.projectsSearch = createProjectsSearchState();
}

export function resetGlossaryTermEditor() {
  state.glossaryTermEditor = createGlossaryTermEditorState();
}

export function resetQaTermEditor() {
  state.qaTermEditor = createQaTermEditorState();
}

export function resetGlossaryCreation() {
  state.glossaryCreation = createGlossaryCreationState();
}

export function resetQaListCreation() {
  state.qaListCreation = createQaListCreationState();
}

export function resetGlossaryImport() {
  state.glossaryImport = createGlossaryImportState();
}

export function resetQaListImport() {
  state.qaListImport = createQaListImportState();
}

export function resetGlossaryRename() {
  state.glossaryRename = createGlossaryRenameState();
}

export function resetQaListRename() {
  state.qaListRename = createQaListRenameState();
}

export function resetGlossaryPermanentDeletion() {
  state.glossaryPermanentDeletion = createGlossaryPermanentDeletionState();
}

export function resetQaListPermanentDeletion() {
  state.qaListPermanentDeletion = createQaListPermanentDeletionState();
}

export function resetSessionState() {
  invalidateAuthSession();
  clearActiveStorageLogin();
  const offlineState = {
    ...state.offline,
    isEnabled: false,
    reconnecting: false,
  };
  state.auth = {
    status: "idle",
    message: "",
    session: null,
    pendingAutoOpenSingleTeam: false,
  };
  // Updates belong to the installed app, not the signed-in account.
  state.teams = [];
  state.deletedTeams = [];
  state.selectedTeamId = null;
  state.projects = [];
  state.deletedProjects = [];
  state.selectedProjectId = null;
  state.glossaries = [];
  state.selectedGlossaryId = null;
  state.qaLists = [];
  state.selectedQaListId = null;
  state.users = [];
  state.orgDiscovery = { status: "idle", error: "" };
  state.projectDiscovery = createProjectDiscoveryState();
  state.glossaryDiscovery = createGlossaryDiscoveryState();
  state.qaListDiscovery = createQaListDiscoveryState();
  state.teamsPage = createResourcePageState();
  state.projectsPage = createResourcePageState();
  state.membersPage = createResourcePageState();
  state.glossariesPage = createResourcePageState();
  state.qaListsPage = createResourcePageState();
  state.projectsSearch = createProjectsSearchState();
  state.projectImport = createProjectImportState();
  state.projectAddTranslation = createProjectAddTranslationState();
  state.glossaryImport = createGlossaryImportState();
  state.qaListImport = createQaListImportState();
  state.projectRepoSyncByProjectId = {};
  state.projectRepoConflictRecovery = createProjectRepoConflictRecoveryState();
  state.projectOldLayoutDiscard = createProjectOldLayoutDiscardState();
  state.glossaryOldLayoutDiscard = createRepoOldLayoutDiscardState();
  state.qaListOldLayoutDiscard = createRepoOldLayoutDiscardState();
  state.editorChapter = createEditorChapterState();
  state.editorCloseWait = createEditorCloseWaitState();
  state.aiSettings = createAiSettingsState();
  state.selectedChapterId = null;
  state.targetLanguageManager = createTargetLanguageManagerState();
  state.glossaryEditor = createGlossaryEditorState();
  state.qaListEditor = createQaListEditorState();
  state.userDiscovery = { status: "idle", error: "" };
  state.projectSyncVersion = 0;
  state.projectDiscoveryRequestId = 0;
  state.pendingTeamMutations = [];
  state.pendingChapterMutations = [];
  state.pageSync = createSyncState();
  state.projectsPageSync = createProjectsPageSyncState();
  state.offline = offlineState;
  state.connectionFailure = createConnectionFailureState();
  state.navigationLoadingModal = createNavigationLoadingModalState();
  state.teamResourceMigrationModal = createTeamResourceMigrationModalState();
  state.statusBadges = createStatusBadgesState();
  resetTeamSetup();
  resetTeamRename();
  resetTeamPermanentDeletion();
  resetTeamLeave();
  resetTeamMemberRemoval();
  resetMemberRemovalAccessNotice();
  resetTeamMemberOwnerPromotion();
  resetTeamMemberOwnerDemotion();
  resetProjectCreation();
  resetInviteUser();
  resetProjectRename();
  resetProjectTransfer();
  resetChapterRename();
  resetChapterPermanentDeletion();
  resetProjectPermanentDeletion();
  resetProjectClearDeletedFiles();
  resetProjectsSearch();
  resetGlossaryCreation();
  resetGlossaryImport();
  resetGlossaryRename();
  resetGlossaryPermanentDeletion();
  resetGlossaryTermEditor();
  resetQaListCreation();
  resetQaListImport();
  resetQaListRename();
  resetQaListPermanentDeletion();
  resetQaTermEditor();
  state.aiReviewMissingKeyModal = createAiReviewMissingKeyModalState();
  state.showDeletedProjects = false;
  state.showDeletedTeams = false;
  state.showDeletedGlossaries = false;
  state.showDeletedQaLists = false;
  state.expandedProjects = new Set();
  state.expandedDeletedFiles = new Set();
}

function createEntityModalState(fields = {}) {
  return {
    isOpen: false,
    status: "idle",
    error: "",
    ...fields,
  };
}
