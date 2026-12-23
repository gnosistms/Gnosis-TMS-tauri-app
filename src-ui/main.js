import { reconcileEditorRowConnection } from "./app/editor-row-connection.js";
import { buildEditorScreenViewModel } from "./app/editor-screen-model.js";
import { renderReviewLastUpdate } from "./screens/translate-review-pane.js";
import { updateBookRedundancyView } from "./screens/project-book-redundancy.js";
import { renderProjectBookPreview } from "./app/project-book-preview-render.js";
import { sizeBookDropcaps } from "./app/project-book-dropcap.js";
import { commitProjectsPageHtml, deferProjectsBackgroundRender, rememberProjectsExportRender } from "./app/projects-background-render.js";
import { updateProjectSearchProgressCard } from "./screens/project-search-progress.js";
import {
  beginStoredBrokerSessionInspection,
  prepareStoredBrokerSessionRestore,
  registerBrokerAuthListener,
  registerGithubAppInstallListener,
  restoreStoredBrokerSession,
} from "./app/auth-flow.js";
import { registerAppEvents } from "./app/events.js";
import { registerWordPressExportListeners } from "./app/editor-export-wordpress-flow.js";
import { registerTeamChapterCopyListeners } from "./app/editor-export-team-copy-flow.js";
import { registerProjectTransferListeners } from "./app/project-transfer-flow.js";
import { registerChapterPdfExportListeners } from "./app/editor-export-flow.js";
import { registerEditorImageCaptionListeners } from "./app/editor-image-flow.js";
import {
  initializeEditorVirtualization,
  syncEditorRowConnection,
} from "./app/editor-virtualization.js";
import { loadUserTeams, setGithubAppInstallation } from "./app/team-setup-flow.js";
import { syncLanguagePickerAlphabetIndexes } from "./app/language-picker-alphabet-index.js";
import { renderResearchModals, researchModalHostContains, researchModalOpen } from "./app/research-modal-host.js";
import { editorMediaPlayerOpen, renderEditorMediaPlayerHost } from "./app/editor-media-player-host.js";
import { initializeConnectivity } from "./app/offline-connectivity.js";
import {
  noteStartupStep,
  rememberLaunchedVersion,
  startStartupWatch,
  stopStartupWatch,
} from "./app/startup-watch.js";
import { registerLoadingSpinnerContinuity } from "./app/loading-spinner-continuity.js";
import {
  initializePersistentStorage,
  setPersistentStoreFailureReporter,
} from "./app/persistent-store.js";
import {
  initTelemetry,
  installTelemetryCrashHandlers,
  reportCommandFailure,
} from "./app/telemetry.js";
import { openTelemetryDisclosureIfNeeded } from "./app/telemetry-disclosure-flow.js";
import { app, initializeWindowPresentation } from "./app/runtime.js";
import {
  clearEditorScrollDebugEntries,
  editorScrollDebugPathHint,
  flushEditorScrollDebugLog,
  logEditorScrollDebug,
  readEditorScrollDebugEntries,
} from "./app/editor-scroll-debug.js";
import { measureEditorGlossaryAlignment } from "./app/editor-glossary-alignment-debug.js";
import {
  syncEditorAssistantDraftTextareaHeights,
  syncEditorCommentDraftTextareaHeights,
  syncEditorConflictResolutionTextareaHeights,
  syncEditorRowTextareaHeights,
  syncGlossaryVariantTextareaHeights,
} from "./app/autosize.js";
import {
  applyEditorRegressionFixture,
  applyEditorRegressionRestore,
  applyEditorRegressionSoftDelete,
  readEditorRegressionSnapshot,
} from "./app/editor-regression-fixture.js";
import { applyProjectsPageFixture } from "./app/projects-page-fixture.js";
import { patchMountedEditorRows } from "./app/editor-row-patch.js";
import { readDevRuntimeFlags } from "./app/dev-runtime-flags.js";
import {
  captureFocusedInputState,
  restoreFocusedInputState,
  shouldRestoreFocusedInputStateForScope,
} from "./app/focused-input-state.js";
import {
  captureModalRenderState,
  reconcileModalRenderState,
} from "./app/events/modal-dialog.js";
import { buildEditorFieldSelector } from "./app/editor-utils.js";
import {
  EDITOR_MODE_PREVIEW,
  normalizeEditorMode,
} from "./app/editor-preview.js";
import { anyEditorOperationIsActive, getEditorOperationQueueSnapshot } from "./app/editor-operation-queue.js";
import { getRepoWriteQueueSnapshot } from "./app/repo-write-queue.js";
import { hasPendingEditorWrites } from "./app/editor-persistence-flow.js";
import { clearEditorFluencyAhead } from "./app/editor-fluency-ahead.js";
import {
  persistCurrentEditorLocation,
  prepareEditorLocationBeforeRender,
  queuePendingEditorLocationRestore,
  restorePendingEditorLocation,
  scheduleEditorLocationSave,
} from "./app/editor-location.js";
import { refreshCurrentScreen as refreshCurrentScreenFlow } from "./app/navigation.js";
import {
  captureRenderScrollSnapshot,
  captureVisibleTranslateLocation,
  captureVisibleTranslateRowLocation,
  queueTranslateRowAnchor,
  readPendingTranslateAnchor,
  resolveTranslateRowAnchor,
  restoreRenderScrollSnapshot,
  restoreTranslateRowAnchor,
} from "./app/scroll-state.js";
import {
  readSessionAnchor,
  updateSessionAnchor,
} from "./app/editor-scroll-session.js";
import {
  createEditorPendingSelectionState,
  hydratePersistentAppState,
  state,
} from "./app/state.js";
import { noteGlossaryBackgroundSyncScrollActivity } from "./app/glossary-background-sync.js";
import { noteQaListBackgroundSyncScrollActivity } from "./app/qa-background-sync.js";
import {
  startEditorBackgroundSyncSession,
  syncEditorBackgroundNow,
} from "./app/editor-background-sync.js";
import {
  flushDirtyEditorRows,
  noteEditorBackgroundSyncScrollActivity,
  captureTargetLanguageManagerPickerScrollTop,
  restoreEditorFieldHistory,
  restoreTargetLanguageManagerPickerScrollTop,
  runEditorAiTranslate,
  scheduleDirtyEditorRowScan,
  toggleEditorReplaceEnabled,
} from "./app/translate-flow.js";
import { registerTranslateEditorDomEvents } from "./app/translate-editor-dom-events.js";
import {
  configureAppUpdateInstallation,
  registerAppUpdateProgressListener,
  startAppUpdateChecks,
} from "./app/updater-flow.js";
import { renderAppUpdateSurface } from "./app/app-update-surface.js";
import { renderAppUpdateModal } from "./screens/app-update-modal.js";
import { renderAiModelNotice } from "./screens/ai-model-notification.js";
import { currentAiModelNotice, startAiModelNotifications, syncAiModelNotice } from "./app/ai-model-notifications.js";
import { renderConnectionFailureModal } from "./screens/connection-failure-modal.js";
import { renderEditorAiTranslateAllModal } from "./screens/editor-ai-translate-all-modal.js";
import { renderEditorDeriveGlossariesModal } from "./screens/editor-derive-glossaries-modal.js";
import { renderEditorImagePreviewOverlay } from "./screens/editor-image-preview-overlay.js";
import { renderEditorInsertLinkModal } from "./screens/editor-insert-link-modal.js";
import { renderEditorMultipleH1Modal } from "./screens/editor-multiple-h1-modal.js";
import { renderGlossariesScreen } from "./screens/glossaries.js";
import { renderGlossaryEditorScreen } from "./screens/glossary-editor.js";
import { renderGlossaryResearchReportScreen } from "./screens/glossary-research-report.js";
import { renderGlossaryResearchStudio } from "./screens/glossary-research-studio.js";
import { cleanResearchDisplay } from "./app/glossary-research-studio-citations.js";
import { captureStudioDisclosures, restoreStudioDisclosures } from "./app/glossary-research-studio-disclosures.js";
import { renderNavigationLoadingModal } from "./screens/navigation-loading-modal.js";
import { buildProjectsScreenListState, renderProjectsScreen } from "./screens/projects.js";
import { renderProjectsListItemsRange } from "./screens/project-list-flat-render.js";
import {
  initializeProjectsVirtualization,
  setProjectsVirtualizationDisabled,
} from "./app/projects-virtual-list.js";
import {
  deferProjectsRenderWhileSelectEngaged,
  installProjectsRenderHold,
} from "./app/projects-render-hold.js";
import { deferRenderWhileComposing } from "./app/ime-composition-hold.js";
import { reconcileProjectsScrollOnRender } from "./app/projects-scroll-store.js";
import { buildProjectsRenderKey } from "./app/projects-render-key.js";
import { renderQaListEditorScreen } from "./screens/qa-list-editor.js";
import { renderQaScreen } from "./screens/qa.js";
import { renderTeamResourceMigrationModal } from "./screens/team-resource-migration-modal.js";
import { renderTelemetryDisclosureModal } from "./screens/telemetry-disclosure-modal.js";
import { renderAiKeyScreen } from "./screens/ai-key.js";
import { renderStartScreen } from "./screens/start.js";
import { renderTeamsScreen } from "./screens/teams/index.js";
import {
  renderTranslateEditorBody,
  renderTranslateHeaderDetail,
  renderTranslateScreen,
  renderTranslateSidebar,
} from "./screens/translate.js";
import { renderUsersScreen } from "./screens/users.js";
import {
  buildPageRefreshAction,
  renderFloatingStatusSurface,
} from "./lib/ui.js";
import {
  getNoticeBadgeText,
  getScopedSyncBadgeText,
  getStatusSurfaceItems,
} from "./app/status-feedback.js";
import { createEditorCloseGuard } from "./app/editor-close-guard.js";
import { beginEditorCloseWait } from "./app/editor-close-wait-flow.js";
import { exitAppAfterCloseWait } from "./app/app-window-close.js";

// Install crash handlers as early as possible so first-run crashes are captured (and
// buffered until the consent gate opens). See plans/telemetry-plan.md.
installTelemetryCrashHandlers();

// Route recoverable persistent-store failures (stale resource id + its recovery) through
// telemetry as scrubbed, non-fatal reports. Injected here so the leaf store module stays
// telemetry-free (avoids a persistent-store -> telemetry -> telemetry-consent import
// cycle). reportCommandFailure no-ops until the consent gate opens, so early wiring is
// safe.
setPersistentStoreFailureReporter(reportCommandFailure);

const screenRenderers = {
  start: () => renderStartScreen(state),
  aiKey: () => renderAiKeyScreen(state),
  teams: () => renderTeamsScreen(state),
  projects: () => renderProjectsScreen(state),
  users: () => renderUsersScreen(state),
  glossaries: () => renderGlossariesScreen(state),
  qa: () => renderQaScreen(state),
  qaListEditor: () => renderQaListEditorScreen(state),
  glossaryEditor: () => renderGlossaryEditorScreen(state),
  glossaryResearchReport: () => renderGlossaryResearchReportScreen(state),
  glossaryResearchStudio: () => renderGlossaryResearchStudio(state),
  translate: () => renderTranslateScreen(state),
};

const titles = {
  start: "Gnosis TMS",
  aiKey: "AI Settings - Gnosis TMS",
  teams: "Translation Teams - Gnosis TMS",
  projects: "Projects - Gnosis TMS",
  users: "Members - Gnosis TMS",
  glossaries: "Glossaries - Gnosis TMS",
  qa: "QA Lists - Gnosis TMS",
  qaListEditor: "QA List Editor - Gnosis TMS",
  glossaryEditor: "Glossary Editor - Gnosis TMS",
  glossaryResearchReport: "Research Report - Gnosis TMS",
  glossaryResearchStudio: "Glossary Research Studio - Gnosis TMS",
  translate: "Translate - Gnosis TMS",
};

let bootstrapPromise = Promise.resolve();

function currentStatusSurfaceModel() {
  const noticeText = getNoticeBadgeText();

  if (state.screen === "projects") {
    return {
      pageSync: state.projectsPageSync,
      syncBadgeText: getScopedSyncBadgeText("projects"),
      noticeText,
      statusItems: getStatusSurfaceItems("projects"),
    };
  }

  const scopedScreens = {
    teams: "teams",
    users: "members",
    glossaries: "glossaries",
    glossaryEditor: "glossaryEditor",
    qa: "qa",
    qaListEditor: "qaListEditor",
  };
  const scope = scopedScreens[state.screen] ?? null;

  return {
    pageSync: state.pageSync,
    syncBadgeText: scope ? getScopedSyncBadgeText(scope) : "",
    noticeText,
    statusItems: scope ? getStatusSurfaceItems(scope) : null,
  };
}

function renderStatusSurfaceOnly() {
  const screen = app.firstElementChild;
  if (!(screen instanceof HTMLElement) || !screen.classList.contains("screen--page")) {
    return false;
  }

  const nextHtml = renderFloatingStatusSurface(currentStatusSurfaceModel()).trim();
  const currentSurface = screen.querySelector(":scope > .team-ui-debug");
  if (currentSurface instanceof HTMLElement) {
    if (nextHtml) {
      currentSurface.outerHTML = nextHtml;
    } else {
      currentSurface.remove();
    }
    return true;
  }

  if (nextHtml) {
    screen.insertAdjacentHTML("beforeend", nextHtml);
  }
  return true;
}

function renderPageTitleActionOnly() {
  if (state.screen !== "translate") {
    return false;
  }

  const titleRow = app.querySelector(".page-header__title-row");
  if (!(titleRow instanceof HTMLElement)) {
    return false;
  }

  const nextHtml = buildPageRefreshAction(state).trim();
  const currentAction = titleRow.querySelector(".title-icon-button");
  if (currentAction instanceof HTMLElement) {
    currentAction.outerHTML = nextHtml;
    return true;
  }

  if (nextHtml) {
    titleRow.insertAdjacentHTML("beforeend", nextHtml);
    return true;
  }

  return false;
}

function waitForNextAnimationFrames(count = 1) {
  const frameCount = Number.isInteger(count) && count > 0 ? count : 1;
  return new Promise((resolve) => {
    let remaining = frameCount;
    const tick = () => {
      if (remaining <= 0) {
        resolve();
        return;
      }

      remaining -= 1;
      window.requestAnimationFrame(tick);
    };
    tick();
  });
}

function patchFixtureEditorRowState(rowId, updates = {}) {
  if (!rowId || !state.editorChapter?.chapterId || !Array.isArray(state.editorChapter.rows)) {
    return false;
  }

  let rowChanged = false;
  state.editorChapter = {
    ...state.editorChapter,
    rows: state.editorChapter.rows.map((row) => {
      if (!row || row.rowId !== rowId) {
        return row;
      }

      rowChanged = true;
      const fieldUpdates =
        updates?.fields && typeof updates.fields === "object"
          ? updates.fields
          : null;
      const nextFields = fieldUpdates
        ? {
            ...(row.fields ?? {}),
            ...fieldUpdates,
          }
        : (row.fields ?? {});
      const nextPersistedFields = fieldUpdates
        ? {
            ...(row.persistedFields ?? {}),
            ...fieldUpdates,
          }
        : (row.persistedFields ?? row.fields ?? {});

      return {
        ...row,
        ...(fieldUpdates
          ? {
              fields: nextFields,
              persistedFields: nextPersistedFields,
            }
          : {}),
        ...(typeof updates?.textStyle === "string" && updates.textStyle.trim()
          ? { textStyle: updates.textStyle.trim() }
          : {}),
        ...(typeof updates?.freshness === "string" && updates.freshness.trim()
          ? { freshness: updates.freshness.trim() }
          : {}),
        ...(typeof updates?.remotelyDeleted === "boolean"
          ? { remotelyDeleted: updates.remotelyDeleted }
          : {}),
        saveStatus: "idle",
        saveError: "",
      };
    }),
  };

  return rowChanged;
}

// Key of the latest projects-page render, including scoped book updates.
let lastProjectsRenderKey = null;
const PROJECTS_SCOPED_RENDER_SCOPES = new Set(["status-surface", "app-update-progress", "ai-model-notice", "book-redundancy", "project-book-preview"]);

function currentProjectsRenderKey() {
  return buildProjectsRenderKey({
    screenHtml: renderProjectsScreen(state, { fullList: true, includeRedundancyProgress: false }),
    statusSurfaceHtml: renderFloatingStatusSurface(currentStatusSurfaceModel()),
    extraParts: [
      state.selectedTeamId,
      renderAppUpdateModal(state),
      renderNavigationLoadingModal(state),
      renderTeamResourceMigrationModal(state),
      renderTelemetryDisclosureModal(state),
      renderConnectionFailureModal(state),
      state.appUpdate.status,
    ],
  });
}

// A full projects render that would produce the page already on screen is
// skipped: replacing the DOM would only interrupt scrolling. The status
// surface and update badge still refresh, since they are left out of the key.
function skipUnchangedProjectsRender(options) {
  if (
    state.screen !== "projects"
    || PROJECTS_SCOPED_RENDER_SCOPES.has(options?.scope)
    || lastProjectsRenderKey === null
    || app.firstElementChild?.getAttribute("data-screen") !== "projects"
    // Progress only patches badges and overlays. Even computing the comparison
    // key here would render every expanded file, including offscreen ones.
    || deferProjectsBackgroundRender(app, state, options)
    || currentProjectsRenderKey() !== lastProjectsRenderKey
  ) {
    return false;
  }

  renderStatusSurfaceOnly();
  renderAppUpdateSurface(app, state.appUpdate);
  syncAiModelNoticeSurface();
  return true;
}

// A single click can start applying, queue a save and finish applying before
// the next paint. Keep only the broadest pending update. Even a history-only
// patch can move a pressed button out from under the pointer before click.
let sidebarFrame = null;
let pendingSidebarScope = null;
let sidebarPointer = null;

function scheduleSidebarRender(scope) {
  if (pendingSidebarScope !== "translate-sidebar") pendingSidebarScope = scope;
  if (sidebarFrame !== null || sidebarPointer !== null) return;
  sidebarFrame = requestAnimationFrame(() => {
    sidebarFrame = null;
    if (sidebarPointer !== null) return;
    const scope = pendingSidebarScope;
    pendingSidebarScope = null;
    if (state.screen === "translate") renderNow({ scope });
  });
}

function installSidebarPressTracking() {
  app.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    sidebarPointer = event.target.closest(".translate-sidebar-scroll") ? event.pointerId : null;
  }, true);
  const release = (event) => {
    if (event.type !== "blur" && event.pointerId !== sidebarPointer) return;
    sidebarPointer = null;
    if (pendingSidebarScope) scheduleSidebarRender(pendingSidebarScope);
  };
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("blur", release);
}

function render(options = {}) {
  if (options.scope === "translate-history" || (options.scope === "translate-sidebar" && options.defer)) {
    return scheduleSidebarRender(options.scope);
  }
  return renderNow(options);
}

function renderNow(options) {
  if (options?.scope === "project-search-progress") {
    if (state.screen === "projects" && updateProjectSearchProgressCard(app, state.projectsSearch)) {
      lastProjectsRenderKey = null;
    }
    return;
  }
  // A footnote batch only advances the meter. The next full mount can read
  // its latest value from state if the dialog isn't currently on screen.
  if (options?.scope === "book-redundancy" && options.progressOnly) {
    updateBookRedundancyView(app, state, options);
    return;
  }
  // While an input method is composing a word in a field, renders defer so
  // the field isn't replaced mid-word (scrambled Telex/IME text); the hold
  // flushes when the composition ends. See ime-composition-hold.js.
  if (deferRenderWhileComposing(options)) {
    return undefined;
  }
  if (skipUnchangedProjectsRender(options)) {
    return undefined;
  }
  // While a protected projects-page select is engaged, full renders defer so
  // the open dropdown isn't destroyed mid-selection; the hold flushes on
  // commit/disengage. See projects-render-hold.js.
  // A held render may have become a no-op by the time it runs.
  const performRender = () => {
    if (!skipUnchangedProjectsRender(options)) {
      renderWithOptions(options);
    }
  };
  if (deferProjectsRenderWhileSelectEngaged(state, performRender)) {
    return undefined;
  }
  return renderWithOptions(options);
}

function currentTranslateMode() {
  return normalizeEditorMode(state.editorChapter?.mode);
}

function scrollActivePreviewSearchMatchIntoView(root = app) {
  if (state.screen !== "translate" || currentTranslateMode() !== EDITOR_MODE_PREVIEW) {
    return;
  }

  const activeMatch = root.querySelector?.(".translate-preview__search-match.is-active");
  if (!(activeMatch instanceof HTMLElement)) {
    return;
  }

  activeMatch.scrollIntoView({
    block: "center",
    inline: "nearest",
  });
}

function restorePendingEditorSelection(root = app) {
  const pendingSelection = state.editorChapter?.pendingSelection;
  const rowId =
    typeof pendingSelection?.rowId === "string" && pendingSelection.rowId.trim()
      ? pendingSelection.rowId.trim()
      : "";
  const languageCode =
    typeof pendingSelection?.languageCode === "string" && pendingSelection.languageCode.trim()
      ? pendingSelection.languageCode.trim()
      : "";
  const offset = Number.parseInt(String(pendingSelection?.offset ?? ""), 10);
  if (!rowId || !languageCode || !Number.isInteger(offset) || offset < 0) {
    return false;
  }

  const field = root.querySelector?.(buildEditorFieldSelector(rowId, languageCode));
  state.editorChapter = {
    ...state.editorChapter,
    pendingSelection: createEditorPendingSelectionState(),
  };
  if (!(field instanceof HTMLTextAreaElement)) {
    return false;
  }

  const boundedOffset = Math.max(0, Math.min(field.value.length, offset));
  field.focus({ preventScroll: true });
  field.setSelectionRange(boundedOffset, boundedOffset, "none");
  return true;
}

function resolveTranslateRenderAnchor(options = {}) {
  const includeVisibleFallback = options?.includeVisibleFallback !== false;
  const pendingAnchor = readPendingTranslateAnchor();
  if (pendingAnchor?.rowId) {
    return {
      anchor: pendingAnchor,
      hadPendingAnchor: true,
      usedVisibleFallback: false,
    };
  }

  const activeAnchor = resolveTranslateRowAnchor(document.activeElement);
  if (activeAnchor?.rowId) {
    return {
      anchor: activeAnchor,
      hadPendingAnchor: false,
      usedVisibleFallback: false,
    };
  }

  // Default-safe fallback: the continuously maintained session anchor makes
  // every translate render viewport-preserving even when the mutation that
  // triggered it did not capture its own snapshot.
  const sessionAnchor = readSessionAnchor(state.editorChapter?.chapterId ?? "");
  if (sessionAnchor?.rowId) {
    return {
      anchor: sessionAnchor,
      hadPendingAnchor: false,
      usedVisibleFallback: false,
    };
  }

  const visibleAnchor = includeVisibleFallback ? captureVisibleTranslateLocation() : null;
  return {
    anchor: visibleAnchor,
    hadPendingAnchor: false,
    usedVisibleFallback: Boolean(visibleAnchor?.rowId),
  };
}

function refreshTranslateSessionAnchorAfterRender() {
  if (state.screen !== "translate") {
    return;
  }

  updateSessionAnchor(
    captureVisibleTranslateRowLocation(),
    state.editorChapter?.chapterId ?? "",
  );
}

// A filtered body re-render rebuilds the focused row from scratch, so the new
// field-stack mounts unfocused and only turns orange once focus is restored —
// replaying its 140ms focus transition on every keystroke as a flicker. Suppress
// that transition while the user is actively driving re-renders, then re-enable it
// once typing settles (the focused stack is steady orange by then, so re-enabling
// triggers no transition). Genuine click-focus never re-renders, so it keeps its
// fade-in. The cleanup is a debounce, not a frame counter: rapid keystrokes keep
// resetting it, so the class is reliably present for every intermediate paint.
let editorFieldFocusTransitionResetTimer = null;

function suppressEditorFieldFocusTransitionForRerender(root) {
  if (!(root instanceof HTMLElement)) {
    return;
  }

  root.classList.add("is-restoring-field-focus");
  if (editorFieldFocusTransitionResetTimer !== null) {
    clearTimeout(editorFieldFocusTransitionResetTimer);
  }
  editorFieldFocusTransitionResetTimer = setTimeout(() => {
    editorFieldFocusTransitionResetTimer = null;
    root.classList.remove("is-restoring-field-focus");
  }, 200);
}

function renderTranslateBodyOnly(options = {}) {
  const body = app.querySelector(".page-body.page-body--editor");
  if (!(body instanceof HTMLElement)) {
    renderWithOptions();
    return;
  }

  const focusSnapshot = captureFocusedInputState();
  const assistantTranscriptScrollTop = captureAssistantTranscriptScrollTop(app);
  const scrollSnapshot = captureRenderScrollSnapshot("translate");
  const skipAnchorRestore = options?.skipTranslateAnchorRestore === true;
  const {
    anchor: translateAnchor,
    hadPendingAnchor,
    usedVisibleFallback,
  } = skipAnchorRestore
    ? { anchor: null, hadPendingAnchor: false, usedVisibleFallback: false }
    : resolveTranslateRenderAnchor({
      includeVisibleFallback: false,
    });
  body.innerHTML = renderTranslateEditorBody(state);
  restoreRenderScrollSnapshot("translate", "translate", scrollSnapshot);
  if (!skipAnchorRestore && !hadPendingAnchor && translateAnchor?.rowId) {
    queueTranslateRowAnchor(translateAnchor);
  }
  initializeEditorVirtualization(app, state);
  const restoredPendingLocation = false;
  const restoredAnchor = !skipAnchorRestore && translateAnchor?.rowId
    ? restoreTranslateRowAnchor(translateAnchor)
    : false;
  logEditorScrollDebug("translate-body-rerender", {
    focusedRowId: focusSnapshot?.rowId ?? "",
    anchorRowId: translateAnchor?.rowId ?? "",
    restoredPendingLocation,
    restoredAnchor,
    usedVisibleFallback,
  });
  if (focusSnapshot?.kind === "editor-row-field") {
    suppressEditorFieldFocusTransitionForRerender(body);
  }
  const restoredFocus = shouldRestoreFocusedInputStateForScope(focusSnapshot, "translate-body")
    ? restoreFocusedInputState(focusSnapshot)
    : false;
  if (focusSnapshot?.kind === "editor-row-field" && !restoredFocus && focusSnapshot.rowId) {
    scheduleDirtyEditorRowScan(render, focusSnapshot.rowId);
  }
  syncEditorRowTextareaHeights(body);
  restorePendingEditorSelection(body);
  restoreAssistantTranscriptScrollTop(assistantTranscriptScrollTop, app);
  scrollActivePreviewSearchMatchIntoView(body);
  refreshTranslateSessionAnchorAfterRender();
}

function renderTranslateSidebarOnly() {
  if (currentTranslateMode() === EDITOR_MODE_PREVIEW) {
    return;
  }

  const sidebar = app.querySelector(".translate-sidebar-scroll");
  if (!(sidebar instanceof HTMLElement)) {
    renderWithOptions();
    return;
  }

  const focusSnapshot = captureFocusedInputState();
  const scrollTop = sidebar.scrollTop;
  const assistantTranscriptScrollTop = captureAssistantTranscriptScrollTop(sidebar);
  sidebar.innerHTML = renderTranslateSidebar(state);
  sidebar.scrollTop = scrollTop;
  syncEditorAssistantDraftTextareaHeights(sidebar);
  syncEditorCommentDraftTextareaHeights(sidebar);
  restoreAssistantTranscriptScrollTop(assistantTranscriptScrollTop, sidebar);
  if (shouldRestoreFocusedInputStateForScope(focusSnapshot, "translate-sidebar")) {
    restoreFocusedInputState(focusSnapshot);
  }
}

function renderTranslateHistoryOnly() {
  const sidebar = app.querySelector(".translate-sidebar-scroll");
  const lastUpdate = sidebar?.querySelector('[data-editor-review-section="last-update"]');
  if (lastUpdate) {
    const html = renderReviewLastUpdate(buildEditorScreenViewModel(state));
    if (html) lastUpdate.outerHTML = html.trim();
  } else if (sidebar?.querySelector('[data-action="switch-editor-sidebar-tab:history"][aria-pressed="true"]')) {
    renderTranslateSidebarOnly();
  }
  // Assistant and Comments don't display field history.
}

function captureAssistantTranscriptScrollTop(root = app) {
  const transcript = root?.querySelector?.(".assistant-transcript");
  return transcript instanceof HTMLElement ? transcript.scrollTop : null;
}

function restoreAssistantTranscriptScrollTop(scrollTop, root = app) {
  if (!Number.isFinite(scrollTop)) {
    return;
  }

  const transcript = root?.querySelector?.(".assistant-transcript");
  if (transcript instanceof HTMLElement) {
    transcript.scrollTop = scrollTop;
    requestAnimationFrame(() => {
      const nextTranscript = root?.querySelector?.(".assistant-transcript");
      if (nextTranscript instanceof HTMLElement) {
        nextTranscript.scrollTop = scrollTop;
      }
    });
  }
}

function renderTranslateHeaderOnly() {
  const headerDetail = app.querySelector(".page-header__detail");
  if (!(headerDetail instanceof HTMLElement)) {
    renderWithOptions();
    return;
  }

  const focusSnapshot = captureFocusedInputState();
  headerDetail.innerHTML = renderTranslateHeaderDetail(state);
  if (shouldRestoreFocusedInputStateForScope(focusSnapshot, "translate-header")) {
    restoreFocusedInputState(focusSnapshot);
  }
}

function renderTranslateVisibleRowsOnly(options = {}) {
  const patchResult = patchMountedEditorRows(app, state, options?.rowIds, {
    reason: options?.reason,
  });
  // Main-field activation renders through row patches too, so the pending
  // caret placement must apply here just like after a body render.
  restorePendingEditorSelection(app);
  return patchResult;
}

function renderTranslateAiTranslateAllModalOnly() {
  const html = renderEditorAiTranslateAllModal(state);
  const modalSnapshot = captureModalRenderState(app);
  const modalCard = app.querySelector(".modal-card--ai-translate-all");
  const backdrop = modalCard?.closest?.(".modal-backdrop");
  if (backdrop instanceof HTMLElement) {
    if (html) {
      backdrop.outerHTML = html;
    } else {
      backdrop.remove();
    }
    reconcileModalRenderState(app, modalSnapshot);
    return;
  }

  if (html) {
    app.insertAdjacentHTML("beforeend", html);
  }
  reconcileModalRenderState(app, modalSnapshot);
}

function renderTranslateDeriveGlossariesModalOnly() {
  const html = renderEditorDeriveGlossariesModal(state);
  const modalSnapshot = captureModalRenderState(app);
  const modalCard = app.querySelector(".modal-card--derive-glossaries");
  const backdrop = modalCard?.closest?.(".modal-backdrop");
  if (backdrop instanceof HTMLElement) {
    if (html) {
      backdrop.outerHTML = html;
    } else {
      backdrop.remove();
    }
    reconcileModalRenderState(app, modalSnapshot);
    return;
  }

  if (html) {
    app.insertAdjacentHTML("beforeend", html);
  }
  reconcileModalRenderState(app, modalSnapshot);
}

function renderModalOnly(selector, html) {
  const modalSnapshot = captureModalRenderState(app);
  const modalCard = app.querySelector(selector);
  const backdrop = modalCard?.closest?.(".modal-backdrop");
  if (backdrop instanceof HTMLElement) {
    if (html) {
      backdrop.outerHTML = html;
    } else {
      backdrop.remove();
    }
    reconcileModalRenderState(app, modalSnapshot);
    return;
  }

  if (html) {
    app.insertAdjacentHTML("beforeend", html);
  }
  reconcileModalRenderState(app, modalSnapshot);
}

function patchAiModelNotice(notice) {
  renderModalOnly('[data-modal-dialog="ai-model-notification"]', renderAiModelNotice(notice));
}

function syncAiModelNoticeSurface() {
  syncAiModelNotice(app, patchAiModelNotice);
}

function renderTranslateImagePreviewOverlayOnly() {
  renderEditorMediaPlayerHost(state);
  const html = renderEditorImagePreviewOverlay(state);
  const overlay = app.querySelector(".editor-image-preview-overlay");
  if (overlay instanceof HTMLElement) {
    if (html) {
      overlay.outerHTML = html;
    } else {
      overlay.remove();
    }
    return;
  }

  if (html) {
    app.insertAdjacentHTML("beforeend", html);
  }
}

function renderWithOptions(options = {}) {
  const disconnected = reconcileEditorRowConnection(state);
  try {
    // A partial refresh must remove the excluded row and empty its sidebar.
    if (disconnected && ["translate-visible-rows", "translate-header", "translate-sidebar", "translate-history"].includes(options.scope)) {
      return renderWithOptionsImpl({ ...options, scope: "translate-body" });
    }
    return renderWithOptionsImpl(options);
  } finally {
    syncEditorRowConnection();
    syncAiModelNoticeSurface();
  }
}

function renderProjectsBackgroundSurfaces() {
  renderStatusSurfaceOnly();
  renderAppUpdateSurface(app, state.appUpdate);
  if (app.firstElementChild instanceof HTMLElement) {
    app.firstElementChild.inert = ["preparing", "restarting"].includes(state.appUpdate.status);
  }
  const snapshot = captureModalRenderState(app);
  let changed = false;
  // Discovery can open migration progress or a connection/update prompt. Patch
  // those overlays independently while leaving the projects list and export alone.
  for (const [selector, html] of [
    ['[data-modal-dialog="ai-model-notification"]', renderAiModelNotice(currentAiModelNotice())],
    ['[data-modal-dialog^="app-update:"]', renderAppUpdateModal(state)],
    ['[data-modal-dialog="navigation-loading"]', renderNavigationLoadingModal(state)],
    ['[data-modal-dialog="team-resource-migration"]', renderTeamResourceMigrationModal(state)],
    ['[data-modal-dialog="telemetry-disclosure"]', renderTelemetryDisclosureModal(state)],
    ['[data-modal-dialog="connection-failure"]', renderConnectionFailureModal(state)],
  ]) {
    const current = app.querySelector(selector)?.closest(".modal-backdrop");
    const template = document.createElement("template");
    template.innerHTML = html.trim();
    const next = template.content.firstElementChild;
    if ((current?.outerHTML ?? "") === (next?.outerHTML ?? "")) continue;
    if (current) {
      if (next) current.replaceWith(next);
      else current.remove();
    } else if (next) app.append(next);
    changed = true;
  }
  if (changed) reconcileModalRenderState(app, snapshot);
}

function renderWithOptionsImpl(options = {}) {
  if (!options.scope || options.scope === "translate-body" || options.scope === "translate-sidebar") {
    if (sidebarFrame !== null) cancelAnimationFrame(sidebarFrame);
    sidebarFrame = null;
    pendingSidebarScope = null;
  }
  if (options.scope === "translate-history") {
    renderTranslateHistoryOnly();
    return;
  }
  if (options.scope === "ai-model-notice") {
    patchAiModelNotice(currentAiModelNotice());
    return;
  }
  const bookUpdated = options.scope === "book-redundancy" ? updateBookRedundancyView(app, state, options)
    : options.scope === "project-book-preview" ? renderProjectBookPreview(app, state) : false;
  if (bookUpdated) {
    rememberProjectsExportRender(app, state);
    // A scoped book update changes the visible export dialog too. Keep the
    // projects no-op key current so reverting an edit cannot skip its repaint.
    lastProjectsRenderKey = state.screen === "projects" ? currentProjectsRenderKey() : null;
    return;
  }
  if (deferProjectsBackgroundRender(app, state, options)) {
    renderProjectsBackgroundSurfaces();
    return;
  }
  if (options?.scope === "app-update-progress") {
    renderAppUpdateSurface(app, state.appUpdate);
    return;
  }
  if (options?.scope === "status-surface") {
    if (!renderStatusSurfaceOnly()) {
      renderWithOptions();
    }
    renderPageTitleActionOnly();
    return;
  }

  if (options?.scope === "translate-visible-rows" && state.screen === "translate") {
    return renderTranslateVisibleRowsOnly(options);
  }

  if (options?.scope === "translate-body" && state.screen === "translate") {
    renderTranslateBodyOnly(options);
    return;
  }

  if (options?.scope === "translate-header" && state.screen === "translate") {
    renderTranslateHeaderOnly();
    return;
  }

  if (options?.scope === "translate-sidebar" && state.screen === "translate") {
    renderTranslateSidebarOnly();
    return;
  }

  if (options?.scope === "translate-ai-translate-all-modal" && state.screen === "translate") {
    renderTranslateAiTranslateAllModalOnly();
    return;
  }

  if (options?.scope === "translate-derive-glossaries-modal" && state.screen === "translate") {
    renderTranslateDeriveGlossariesModalOnly();
    return;
  }

  if (options?.scope === "translate-image-preview-overlay" && state.screen === "translate") {
    renderTranslateImagePreviewOverlayOnly();
    return;
  }

  if (options?.scope === "insert-link-modal") {
    renderModalOnly(".modal-card--insert-link", renderEditorInsertLinkModal(state, options.linkScope));
    return;
  }

  if (options?.scope === "translate-multiple-h1-modal" && state.screen === "translate") {
    renderModalOnly('[data-modal-dialog="editor-multiple-h1"]', renderEditorMultipleH1Modal(state));
    return;
  }

  const previousScreen = app.firstElementChild?.getAttribute("data-screen") ?? null;
  if (previousScreen === "translate" && state.screen !== "translate") clearEditorFluencyAhead();
  const previousTranslateWasPreview =
    previousScreen === "translate"
    && app.querySelector(".translate-layout--preview") instanceof HTMLElement;
  const enteringPreviewMode =
    previousScreen === "translate"
    && state.screen === "translate"
    && !previousTranslateWasPreview
    && currentTranslateMode() === EDITOR_MODE_PREVIEW;
  prepareEditorLocationBeforeRender(previousScreen, state, {
    wasPreviewMode: previousTranslateWasPreview,
  });
  // Must run before the screen renderer: the projects initial window is
  // computed from the session anchor this reconciliation seeds or clears.
  reconcileProjectsScrollOnRender(previousScreen, state);
  // Focus inside a research window stays where it is: that window is not rebuilt.
  const focusSnapshot = researchModalHostContains(document.activeElement) ? null : captureFocusedInputState();
  const {
    anchor: translateAnchor,
    hadPendingAnchor,
    usedVisibleFallback,
  } =
    previousScreen === "translate" && state.screen === "translate" && !enteringPreviewMode
      ? resolveTranslateRenderAnchor({ includeVisibleFallback: false })
      : { anchor: null, hadPendingAnchor: false, usedVisibleFallback: false };
  const scrollSnapshot = captureRenderScrollSnapshot(previousScreen);
  const targetLanguageManagerPickerScrollTop = captureTargetLanguageManagerPickerScrollTop();
  const renderScreen = screenRenderers[state.screen] ?? screenRenderers.start;
  const assistantTranscriptScrollTop =
    previousScreen === "translate" && state.screen === "translate"
      ? captureAssistantTranscriptScrollTop(app)
      : null;
  const modalSnapshot = captureModalRenderState(app);
  lastProjectsRenderKey = state.screen === "projects" ? currentProjectsRenderKey() : null;
  const studioDisclosures = captureStudioDisclosures(app);
  const focusedBeforeRender = document.activeElement;
  const html =
    renderScreen()
    + renderAiModelNotice(currentAiModelNotice())
    + renderAppUpdateModal(state)
    + renderNavigationLoadingModal(state)
    + renderTeamResourceMigrationModal(state)
    + renderTelemetryDisclosureModal(state)
    + renderConnectionFailureModal(state);
  if (!commitProjectsPageHtml(app, html, state, options)) {
    renderStatusSurfaceOnly();
    return;
  }
  if (state.screen === "glossaryResearchReport") {
    cleanResearchDisplay(app, state.glossaryResearchReport?.run?.sample?.items, true);
  } else if (state.glossaryTermEditor?.researchOrigin || state.glossaryTermEditor?.studioEntry) {
    cleanResearchDisplay(app.querySelector('[data-modal-dialog="glossary-term-editor"]'), state.glossaryResearchStudio?.study?.passages);
  }
  restoreStudioDisclosures(app, studioDisclosures);
  renderAppUpdateSurface(app, state.appUpdate);
  if (app.firstElementChild instanceof HTMLElement) {
    app.firstElementChild.inert = ["preparing", "restarting"].includes(state.appUpdate.status);
  }
  syncGlossaryVariantTextareaHeights(app);
  sizeBookDropcaps(app);
  if (app.firstElementChild instanceof HTMLElement) {
    app.firstElementChild.dataset.screen = state.screen;
  }
  if (!enteringPreviewMode) {
    restoreRenderScrollSnapshot(previousScreen, state.screen, scrollSnapshot);
  }
  if (!hadPendingAnchor && translateAnchor?.rowId) {
    queueTranslateRowAnchor(translateAnchor);
  }
  queuePendingEditorLocationRestore(state);
  initializeEditorVirtualization(app, state);
  initializeProjectsVirtualization(app, state, {
    buildListState: buildProjectsScreenListState,
    renderItemsRange: renderProjectsListItemsRange,
  });
  for (const checkbox of app.querySelectorAll("[data-project-replace-mixed]")) {
    checkbox.indeterminate = true;
  }
  const restoredPendingLocation = restorePendingEditorLocation(state);
  let restoredAnchor = false;
  if (!restoredPendingLocation && translateAnchor?.rowId) {
    restoredAnchor = restoreTranslateRowAnchor(translateAnchor);
  }
  if (previousScreen === "translate" && state.screen === "translate") {
    logEditorScrollDebug("translate-full-rerender", {
      focusedRowId: focusSnapshot?.rowId ?? "",
      anchorRowId: translateAnchor?.rowId ?? "",
      restoredPendingLocation,
      restoredAnchor,
      usedVisibleFallback,
    });
  }
  const restoredFocus = document.activeElement === focusedBeforeRender
    || (shouldRestoreFocusedInputStateForScope(focusSnapshot, "full")
      ? restoreFocusedInputState(focusSnapshot)
      : false);
  // Restore modal scroll only after its textareas have their final heights.
  syncEditorConflictResolutionTextareaHeights(app);
  // An open research window or media player owns the dialog focus; see
  // research-modal-host.js and editor-media-player-host.js.
  if (!researchModalOpen() && !editorMediaPlayerOpen()) {
    reconcileModalRenderState(app, modalSnapshot);
  }
  if (focusSnapshot?.kind === "editor-row-field" && !restoredFocus && focusSnapshot.rowId) {
    scheduleDirtyEditorRowScan(render, focusSnapshot.rowId);
  }
  syncEditorRowTextareaHeights(app);
  restorePendingEditorSelection(app);
  syncEditorAssistantDraftTextareaHeights(app);
  syncEditorCommentDraftTextareaHeights(app);
  restoreAssistantTranscriptScrollTop(assistantTranscriptScrollTop, app);
  scrollActivePreviewSearchMatchIntoView(app);
  syncLanguagePickerAlphabetIndexes(app);
  renderResearchModals(state);
  renderEditorMediaPlayerHost(state);
  restoreTargetLanguageManagerPickerScrollTop(targetLanguageManagerPickerScrollTop);
  refreshTranslateSessionAnchorAfterRender();
  document.title = titles[state.screen] ?? "Gnosis TMS";
  syncTauriEditorCloseGuardRegistration();
}

app.addEventListener("scroll", (event) => {
  if (state.screen === "glossaryEditor") {
    noteGlossaryBackgroundSyncScrollActivity();
  }
  if (state.screen === "qaListEditor") {
    noteQaListBackgroundSyncScrollActivity();
  }

  const container = event.target instanceof Element ? event.target.closest(".translate-main-scroll") : null;
  if (!(container instanceof HTMLElement)) {
    return;
  }

  noteEditorBackgroundSyncScrollActivity();
  scheduleEditorLocationSave(state);
}, true);

// Stricter than the Restart-to-update guard below on purpose: a running remote
// sync blocks a close, but the close wait has a force-close escape, while the
// update guard has none. Keep the two in step when either changes.
function editorHasPendingDurableWrites() {
  const repoWriteSnapshot = getRepoWriteQueueSnapshot();
  return (
    state.screen === "translate"
    && (
      hasPendingEditorWrites(state.editorChapter)
      || anyEditorOperationIsActive()
      || repoWriteSnapshot.hasActiveLocalWrites
      || repoWriteSnapshot.hasRunningRemoteSync
    )
  );
}

// Block on every active repo operation except remote sync. Imports, project
// creates, renames and rebuilds land in the repoMaintenance bucket and can be
// lost mid-commit if the process dies. A remote sync only pushes or pulls
// already-committed state and resumes on the next launch, so a stalled one must
// never hold the update hostage.
configureAppUpdateInstallation(async () => {
  const saved = await flushDirtyEditorRows(render);
  if (!saved || hasPendingEditorWrites(state.editorChapter)
      || anyEditorOperationIsActive()
      || getRepoWriteQueueSnapshot().hasActiveNonSyncWrites) {
    throw new Error("Changes are still being saved. Please wait, resolve any save errors, and try Restart to update again.");
  }
});

// Set when the user force-closes past pending writes so the close guard and
// beforeunload do not re-block a close the user already approved.
let editorCloseForceApproved = false;

function closeAppWindow({ force = false } = {}) {
  if (force) {
    editorCloseForceApproved = true;
  }
  void exitAppAfterCloseWait();
}

const editorCloseGuard = createEditorCloseGuard({
  hasPendingDurableWrites: editorHasPendingDurableWrites,
  onCloseBlocked: () =>
    beginEditorCloseWait(render, {
      hasPendingDurableWrites: editorHasPendingDurableWrites,
      closeWindow: closeAppWindow,
    }),
});

window.addEventListener("beforeunload", (event) => {
  persistCurrentEditorLocation(state);
  if (editorCloseForceApproved || !editorHasPendingDurableWrites()) {
    return;
  }

  event.preventDefault();
  event.returnValue = "Editor changes are still saving. Leave after saving finishes.";
});

// The guard only has work on the translate screen (editorHasPendingDurableWrites
// is false everywhere else), but a registered onCloseRequested listener forces every
// close through a Rust → JS → Rust round trip before the window can die. Registration
// therefore follows the screen: attached on translate, detached elsewhere so other
// screens keep the native instant close.
let editorCloseGuardUnlistenPromise = null;

function syncTauriEditorCloseGuardRegistration() {
  const wantGuard = state.screen === "translate";
  if (wantGuard === Boolean(editorCloseGuardUnlistenPromise)) {
    return;
  }

  if (!wantGuard) {
    const unlistenPromise = editorCloseGuardUnlistenPromise;
    editorCloseGuardUnlistenPromise = null;
    void unlistenPromise.then((unlisten) => unlisten?.()).catch(() => {});
    return;
  }

  const getCurrentWindow = window.__TAURI__?.window?.getCurrentWindow;
  if (typeof getCurrentWindow !== "function") {
    return;
  }

  try {
    const currentWindow = getCurrentWindow();
    if (typeof currentWindow?.onCloseRequested !== "function") {
      return;
    }

    editorCloseGuardUnlistenPromise = currentWindow.onCloseRequested((event) => {
      persistCurrentEditorLocation(state);
      if (editorCloseForceApproved) {
        return;
      }

      const { allowClose } = editorCloseGuard.handleCloseRequest();
      if (!allowClose) {
        event?.preventDefault?.();
      }
    });
  } catch {}
}

syncTauriEditorCloseGuardRegistration();

window.__gnosisDebug = {
  waitForBootstrap() {
    return bootstrapPromise.catch(() => undefined);
  },
  showStartAuthMessage(message, status = "expired") {
    state.screen = "start";
    state.auth.status = status;
    state.auth.message = message;
    render();
  },
  clearStartAuthMessage() {
    state.screen = "start";
    state.auth.status = "idle";
    state.auth.message = "";
    render();
  },
  editorScrollDebugPathHint() {
    return editorScrollDebugPathHint();
  },
  flushEditorScrollDebugLog() {
    return flushEditorScrollDebugLog();
  },
  readEditorScrollDebugEntries() {
    return readEditorScrollDebugEntries();
  },
  clearEditorScrollDebugEntries() {
    clearEditorScrollDebugEntries();
    return [];
  },
  async measureEditorGlossaryAlignment(options = {}) {
    await bootstrapPromise.catch(() => undefined);
    return measureEditorGlossaryAlignment(options);
  },
  async mountEditorFixture(options = {}) {
    await bootstrapPromise.catch(() => undefined);
    const summary = applyEditorRegressionFixture(state, options);
    render();
    return {
      ...summary,
      state: readEditorRegressionSnapshot(state),
    };
  },
  async mountProjectsFixture(options = {}) {
    await bootstrapPromise.catch(() => undefined);
    const summary = applyProjectsPageFixture(state, options);
    render();
    return summary;
  },
  renderProjectsBackground() {
    render({ scope: "projects-background" });
  },
  setProjectsVirtualizationDisabled(disabled = true) {
    const applied = setProjectsVirtualizationDisabled(disabled);
    // The comparison key deliberately ignores the virtual window.
    lastProjectsRenderKey = null;
    render();
    return { virtualizationDisabled: applied };
  },
  async flushDirtyRows() {
    await flushDirtyEditorRows(render);
    return readEditorRegressionSnapshot(state);
  },
  async runEditorBackgroundSync(options = {}) {
    await bootstrapPromise.catch(() => undefined);
    startEditorBackgroundSyncSession(render);
    const payload = await syncEditorBackgroundNow(render, {
      skipDirtyFlush: options?.skipDirtyFlush === true,
      afterLocalCommit: options?.afterLocalCommit === true,
    });
    await waitForNextAnimationFrames(2);
    return {
      payload,
      state: readEditorRegressionSnapshot(state),
    };
  },
  async refreshCurrentScreen() {
    await bootstrapPromise.catch(() => undefined);
    await refreshCurrentScreenFlow(render);
    await waitForNextAnimationFrames(2);
    return readEditorRegressionSnapshot(state);
  },
  softDeleteFixtureRow(rowId) {
    const summary = applyEditorRegressionSoftDelete(state, rowId);
    if (summary) {
      render();
    }
    return summary;
  },
  restoreFixtureRow(rowId) {
    const summary = applyEditorRegressionRestore(state, rowId);
    if (summary) {
      render();
    }
    return summary;
  },
  readEditorState() {
    return readEditorRegressionSnapshot(state);
  },
  readQueueState() {
    return {
      editorOperations: getEditorOperationQueueSnapshot(),
      repoWrites: getRepoWriteQueueSnapshot(),
    };
  },
  async patchFixtureRow(rowId, updates = {}) {
    const rowChanged = patchFixtureEditorRowState(rowId, updates);
    if (!rowChanged) {
      return {
        patchedVisible: false,
        state: readEditorRegressionSnapshot(state),
      };
    }

    const patchSummary = render({
      scope: "translate-visible-rows",
      rowIds: [rowId],
      reason: "debug-row-patch",
    });
    await waitForNextAnimationFrames(2);
    return {
      ...patchSummary,
      state: readEditorRegressionSnapshot(state),
    };
  },
  setEditorReplaceEnabled(enabled) {
    toggleEditorReplaceEnabled(render, enabled === true);
    return readEditorRegressionSnapshot(state);
  },
  async runEditorAiTranslate(actionId = "translate1") {
    await runEditorAiTranslate(render, actionId);
    return readEditorRegressionSnapshot(state);
  },
  async restoreEditorFieldHistory(commitSha) {
    await restoreEditorFieldHistory(render, commitSha);
    return readEditorRegressionSnapshot(state);
  },
  setEditorRowSyncState(rowId, updates = {}) {
    if (!rowId || !state.editorChapter?.chapterId || !Array.isArray(state.editorChapter.rows)) {
      return readEditorRegressionSnapshot(state);
    }

    state.editorChapter = {
      ...state.editorChapter,
      rows: state.editorChapter.rows.map((row) => {
        if (!row || row.rowId !== rowId) {
          return row;
        }

        return {
          ...row,
          ...(typeof updates?.freshness === "string" ? { freshness: updates.freshness } : {}),
          ...(typeof updates?.remotelyDeleted === "boolean" ? { remotelyDeleted: updates.remotelyDeleted } : {}),
        };
      }),
    };
    return readEditorRegressionSnapshot(state);
  },
};

async function bootstrap() {
  startStartupWatch();
  registerLoadingSpinnerContinuity(app);
  render();
  await initializePersistentStorage();
  noteStartupStep("storage_ready");
  rememberLaunchedVersion();
  const needsTelemetryDisclosure = openTelemetryDisclosureIfNeeded(render);
  if (!needsTelemetryDisclosure) {
    // Telemetry needs the persistent store (consent + install id); fire-and-forget so it
    // never delays startup. No-ops until a DSN is configured.
    void initTelemetry();
  }
  hydratePersistentAppState();
  noteStartupStep("app_state_loaded");
  await initializeWindowPresentation();
  noteStartupStep("window_ready");
  registerAppEvents(render);
  installSidebarPressTracking();
  registerTranslateEditorDomEvents(app, render);
  const devRuntimeFlags = readDevRuntimeFlags();
  if (devRuntimeFlags.editorFixture) {
    stopStartupWatch();
    applyEditorRegressionFixture(state, devRuntimeFlags.editorFixture);
    render();
    return;
  }

  const storedBrokerSession = await prepareStoredBrokerSessionRestore();
  noteStartupStep("saved_login_loaded");
  const brokerSessionInspection = beginStoredBrokerSessionInspection(storedBrokerSession);
  void registerBrokerAuthListener(render, loadUserTeams);
  void registerGithubAppInstallListener(render, setGithubAppInstallation);
  void registerWordPressExportListeners(render);
  void registerTeamChapterCopyListeners(render);
  void registerProjectTransferListeners(render);
  void registerChapterPdfExportListeners(render);
  void registerEditorImageCaptionListeners(render);
  void registerAppUpdateProgressListener(render);
  startAppUpdateChecks(render);
  startAiModelNotifications(syncAiModelNoticeSurface);
  render();
  void initializeConnectivity(render, () => restoreStoredBrokerSession(
    render,
    loadUserTeams,
    storedBrokerSession,
    { inspection: brokerSessionInspection },
  ));
}

bootstrapPromise = bootstrap();
void bootstrapPromise;
