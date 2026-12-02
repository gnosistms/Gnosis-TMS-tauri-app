import { saveBookSettings } from "./project-book-settings.js";
import { exportDefaultKey, loadProjectExportBlocks } from "./project-export-context.js";
import { formatErrorForDisplay } from "./error-display.js";
import { invoke, listen, openExternalUrl } from "./runtime.js";
import { findChapterContext, selectedProjectsTeam } from "./project-context.js";
import {
  buildEditorPreviewDocument,
  extractWordPressLeadingHeadingTitle,
  selectedEditorPreviewLanguageCode,
  serializeEditorPreviewWordPress,
} from "./editor-preview.js";
import {
  createEditorExportModalState,
  createEditorExportWordPressState,
  createWordPressExportSuccessModalState,
  state,
} from "./state.js";
import { showNoticeBadge } from "./status-feedback.js";
import { waitForEditorOperationQueueIdle } from "./editor-operation-queue.js";
import { assertQueuedEditorRowsReady } from "./editor-queued-write.js";
import { reloadSelectedChapterEditorData } from "./editor-chapter-reload.js";
import {
  projectRepoScope,
  waitForRepoWriteQueueIdle,
} from "./repo-write-queue.js";
import {
  clearStoredWordPressAssociationsForSite,
  findStoredWordPressDestination,
  lastStoredWordPressDestination,
  loadStoredEditorExportDefault,
  saveStoredEditorExportDefault,
  upsertStoredWordPressDestination,
} from "./editor-export-defaults.js";
import { getActiveStorageLogin } from "./team-storage.js";

function currentExportModal() {
  return state.editorChapter?.exportModal ?? null;
}

export function currentWordPressExportState() {
  return currentExportModal()?.wordpress ?? null;
}

function updateExportModal(patch) {
  state.editorChapter = {
    ...state.editorChapter,
    exportModal: {
      ...(currentExportModal() ?? createEditorExportModalState()),
      ...patch,
    },
  };
  saveBookSettings(currentExportModal());
}

function updateWordPressState(patch) {
  updateExportModal({
    wordpress: {
      ...(currentWordPressExportState() ?? createEditorExportWordPressState()),
      ...patch,
    },
  });
}

function failWordPressAction(render, error) {
  updateExportModal({ status: "idle", error: formatErrorForDisplay(error) });
  updateWordPressState({ exportStage: "" });
  render();
}

function createWordPressJobId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `wp-job-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

// Defaults the pane to overwriting the remembered post from the chapter's
// last successful WordPress export.
export function seedWordPressOverwriteDefault(storedDestination, connection = null) {
  const postId = Number.parseInt(String(storedDestination?.postId ?? ""), 10);
  if (!Number.isFinite(postId) || postId <= 0) {
    return;
  }

  const postTitle = String(storedDestination?.postTitle ?? "").trim();
  const siteId = String(storedDestination?.siteId ?? "").trim();
  updateWordPressState({
    connectionStatus: siteId ? "connected" : "unknown",
    connection: connection ?? (siteId ? {
      siteId,
      kind: String(storedDestination?.siteKind ?? ""),
      siteUrl: String(storedDestination?.siteUrl ?? ""),
      displayName: "",
    } : null),
    mode: "overwrite",
    selectedPostId: postId,
    searchResults: [{
      id: postId,
      title: postTitle || `Post ${postId}`,
      status: "",
      link: "",
      modified: "",
    }],
    searchStatus: "done",
  });
}

// Prepares the pane when the WordPress option is shown: loads the stored
// connection once and seeds the new-post title from the open file.
export function ensureWordPressPaneReady(render, operations = {}) {
  const wordpress = currentWordPressExportState();
  if (!wordpress) {
    return;
  }

  if (wordpress.selectedPostId == null) {
    const stored = loadStoredEditorExportDefault(exportDefaultKey());
    const destination = lastStoredWordPressDestination(stored?.wordpress);
    if (destination) seedWordPressOverwriteDefault(destination);
  }

  if (!wordpress.title) {
    // Prefer the chapter's leading H1 (it becomes the post title and is
    // stripped from the exported content); fall back to the file title.
    const languageCode = selectedEditorPreviewLanguageCode(state.editorChapter);
    const blocks = buildEditorPreviewDocument(state.editorChapter?.rows, languageCode);
    const headingTitle = extractWordPressLeadingHeadingTitle(blocks);
    const title = currentExportModal()?.projectTitle || headingTitle || String(state.editorChapter?.fileTitle ?? "");
    if (title) {
      updateWordPressState({ title });
    }
  }

  if (wordpress.connectionStatus === "unknown") {
    void loadWordPressConnection(render, operations);
  }
}

export async function loadWordPressConnection(render, operations = {}) {
  const invokeCommand = operations.invoke ?? invoke;
  if (!invokeCommand) {
    updateWordPressState({ connectionStatus: "disconnected" });
    return;
  }

  updateWordPressState({ connectionStatus: "loading" });
  render();
  try {
    const connections = await invokeCommand("list_wordpress_connections", {
      storageLogin: getActiveStorageLogin() ?? "",
    });
    const sortedConnections = Array.isArray(connections) ? connections : [];
    const current = currentWordPressExportState();
    const selected = sortedConnections.find((item) => item.siteId === current?.connection?.siteId);
    if (selected) {
      updateWordPressState({ connectionStatus: "connected", connection: selected, connections: sortedConnections });
    } else if (!current?.connection?.siteId) {
      const stored = loadStoredEditorExportDefault(exportDefaultKey());
      const legacyDestination = stored?.wordpress?.legacyDestination;
      if (legacyDestination?.postId && sortedConnections.length === 1) {
        const connection = sortedConnections[0];
        const migrated = {
          ...legacyDestination,
          siteId: connection.siteId,
          siteKind: connection.kind,
          siteUrl: connection.siteUrl,
        };
        saveStoredEditorExportDefault(exportDefaultKey(), {
          ...stored,
          wordpress: {
            lastSiteId: connection.siteId,
            destinations: [
              ...(stored.wordpress.destinations ?? [])
                .filter((item) => item.siteId !== connection.siteId),
              migrated,
            ],
          },
        });
        seedWordPressOverwriteDefault(migrated, connection);
        updateWordPressState({ connectionStatus: "connected", connection, connections: sortedConnections });
      } else {
        updateWordPressState({ connectionStatus: "disconnected", connection: null, connections: sortedConnections });
      }
    } else {
      // Preserve a remembered destination even if its credential disappeared.
      updateWordPressState({ connectionStatus: "connected", connections: sortedConnections, reauthRequired: true });
    }
  } catch (error) {
    updateWordPressState(currentWordPressExportState()?.connection?.siteId
      ? { connectionStatus: "connected", reauthRequired: true }
      : { connectionStatus: "disconnected", connection: null });
    updateExportModal({ error: formatErrorForDisplay(error) });
  }
  render();
}

export async function connectWordPress(render, operations = {}) {
  const invokeCommand = operations.invoke ?? invoke;
  const openUrl = operations.openExternalUrl ?? openExternalUrl;
  if (!invokeCommand) {
    failWordPressAction(render, "Connecting to WordPress.com requires the desktop app runtime.");
    return;
  }

  const wordpress = currentWordPressExportState();
  const target = wordpress?.connection;
  const inspection = wordpress?.inspection;
  const blog = target?.blogId || inspection?.blogId || target?.siteUrl || wordpress?.siteUrl || "";
  updateExportModal({ error: "" });
  updateWordPressState(target
    ? { authInProgress: true }
    : { connectionStatus: "connecting" });
  render();
  try {
    const { authUrl } = await invokeCommand("begin_wordpress_auth", {
      storageLogin: getActiveStorageLogin() ?? "",
      blog,
      expectedBlogId: target?.blogId ?? null,
    });
    openUrl(authUrl);
  } catch (error) {
    updateWordPressState(target
      ? { connectionStatus: "connected", reauthRequired: true, authInProgress: false }
      : { connectionStatus: "disconnected" });
    failWordPressAction(render, error);
  }
}

export function showWordPressSitePicker(render) {
  updateWordPressState({
    connectionStatus: "disconnected", connection: null, reauthRequired: false,
    searchResults: [], searchStatus: "idle", selectedPostId: null,
  });
  updateExportModal({ error: "" });
  render();
}

export function selectWordPressSite(render, siteId) {
  const wordpress = currentWordPressExportState();
  const connection = wordpress?.connections?.find((item) => item.siteId === siteId);
  if (!connection) return;
  const stored = loadStoredEditorExportDefault(exportDefaultKey());
  const destination = findStoredWordPressDestination(stored?.wordpress, siteId);
  updateWordPressState({
    connectionStatus: "connected", connection, reauthRequired: false,
    mode: "create", searchResults: [], searchStatus: "idle", selectedPostId: null,
    addStage: "idle", inspection: null, password: "",
  });
  if (destination) seedWordPressOverwriteDefault(destination, connection);
  updateExportModal({ error: "" });
  render();
}

export async function forgetWordPressSite(render, siteId, operations = {}) {
  const invokeCommand = operations.invoke ?? invoke;
  if (!invokeCommand || !siteId) return;
  const confirmForget = operations.confirm ?? globalThis.confirm;
  if (typeof confirmForget === "function" && !confirmForget("Forget this site and unlink every file that uses it?")) return;
  try {
    await invokeCommand("forget_wordpress_connection", {
      storageLogin: getActiveStorageLogin() ?? "", siteId,
    });
    clearStoredWordPressAssociationsForSite(siteId);
    const wordpress = currentWordPressExportState();
    const connections = (wordpress?.connections ?? []).filter((item) => item.siteId !== siteId);
    updateWordPressState({
      connections,
      ...(wordpress?.connection?.siteId === siteId ? {
        connectionStatus: "disconnected", connection: null, selectedPostId: null,
        searchResults: [], searchStatus: "idle", reauthRequired: false,
      } : {}),
    });
    updateExportModal({ error: "" });
    render();
  } catch (error) {
    failWordPressAction(render, error);
  }
}

export function showAddWordPressSite(render) {
  updateWordPressState({ addStage: "address", siteUrl: "", inspection: null, username: "", password: "", allowInsecure: false });
  updateExportModal({ error: "" });
  render();
}

export function cancelAddWordPressSite(render) {
  updateWordPressState({ addStage: "idle", inspection: null, password: "" });
  updateExportModal({ error: "" });
  render();
}

export function updateWordPressConnectionField(field, value) {
  if (!["siteUrl", "username", "password", "allowInsecure"].includes(field)) return;
  updateWordPressState({ [field]: field === "allowInsecure" ? Boolean(value) : String(value ?? "") });
}

export async function inspectWordPressSite(render, operations = {}) {
  const invokeCommand = operations.invoke ?? invoke;
  const wordpress = currentWordPressExportState();
  if (!invokeCommand || !wordpress?.siteUrl?.trim()) return;
  updateWordPressState({ addStage: "inspecting" });
  updateExportModal({ error: "" });
  render();
  try {
    const inspection = await invokeCommand("inspect_wordpress_site", { siteUrl: wordpress.siteUrl.trim() });
    updateWordPressState({ inspection, siteUrl: inspection.siteUrl || wordpress.siteUrl });
    if (inspection.kind === "wordpressCom") {
      updateWordPressState({ addStage: "oauth" });
      await connectWordPress(render, operations);
      return;
    }
    updateWordPressState({ addStage: "credentials", username: "", password: "", allowInsecure: false });
    render();
  } catch (error) {
    updateWordPressState({ addStage: "inconclusive" });
    failWordPressAction(render, error);
  }
}

export async function saveSelfHostedWordPressSite(render, operations = {}) {
  const invokeCommand = operations.invoke ?? invoke;
  const wordpress = currentWordPressExportState();
  if (!invokeCommand || !wordpress?.inspection) return;
  updateWordPressState({ addStage: "connecting" });
  updateExportModal({ error: "" });
  render();
  try {
    const connection = await invokeCommand("save_self_hosted_wordpress_connection", {
      storageLogin: getActiveStorageLogin() ?? "",
      siteUrl: wordpress.inspection.siteUrl,
      apiRoot: wordpress.inspection.apiRoot,
      username: wordpress.username,
      password: wordpress.password,
      allowInsecure: wordpress.allowInsecure,
    });
    const connections = [...(wordpress.connections ?? []).filter((item) => item.siteId !== connection.siteId), connection]
      .sort((a, b) => (a.displayName || a.siteUrl).localeCompare(b.displayName || b.siteUrl));
    updateWordPressState({
      connectionStatus: "connected", connection, connections, reauthRequired: false,
      addStage: "idle", inspection: null, password: "",
    });
    render();
  } catch (error) {
    updateWordPressState({ addStage: "credentials" });
    failWordPressAction(render, error);
  }
}

export function reconnectWordPress(render) {
  const connection = currentWordPressExportState()?.connection;
  if (!connection) return;
  if (connection.kind === "wordpressCom") {
    void connectWordPress(render);
    return;
  }
  updateWordPressState({
    addStage: "credentials",
    inspection: { kind: "selfHosted", siteUrl: connection.siteUrl, apiRoot: connection.apiRoot },
    siteUrl: connection.siteUrl,
    username: connection.username || "",
    password: "",
    allowInsecure: connection.siteUrl?.startsWith("http://") || false,
  });
  render();
}

export function setWordPressExportMode(render, mode) {
  if (mode !== "create" && mode !== "overwrite") {
    return;
  }
  updateWordPressState({ mode });
  updateExportModal({ error: "" });
  render();
}

export function updateWordPressTitle(value) {
  updateWordPressState({ title: String(value ?? "") });
}

export function updateWordPressSearchQuery(value) {
  updateWordPressState({ searchQuery: String(value ?? "") });
}

export async function searchWordPressPosts(render, operations = {}) {
  const invokeCommand = operations.invoke ?? invoke;
  const wordpress = currentWordPressExportState();
  if (
    !invokeCommand || wordpress?.mode !== "overwrite"
    || wordpress.searchStatus === "searching" || currentExportModal()?.status === "exporting"
  ) {
    return;
  }

  const searchRequestId = createWordPressJobId();
  const isCurrentSearch = () => {
    const modal = currentExportModal();
    return modal?.isOpen && modal.wordpress?.searchStatus === "searching"
      && modal.wordpress.searchRequestId === searchRequestId
      && modal.wordpress.connection?.siteId === wordpress.connection?.siteId;
  };
  updateWordPressState({ searchStatus: "searching", searchRequestId, searchResults: [], selectedPostId: null });
  updateExportModal({ error: "" });
  render();
  try {
    const results = await invokeCommand("search_wordpress_posts", {
      storageLogin: getActiveStorageLogin() ?? "",
      siteId: wordpress.connection?.siteId ?? "",
      search: wordpress.searchQuery ?? "",
    });
    if (!isCurrentSearch()) return;
    const posts = Array.isArray(results) ? results : [];
    const selectedPost = posts.length === 1
      ? posts[0]
      : posts.find((post) => post.id === wordpress.selectedPostId);
    updateWordPressState({
      searchStatus: "done",
      searchResults: posts,
      selectedPostId: selectedPost?.id ?? null,
    });
    render();
  } catch (error) {
    if (!isCurrentSearch()) return;
    updateWordPressState({ searchStatus: "error", searchResults: [] });
    if (String(error).includes("WORDPRESS_REAUTH_REQUIRED:")) {
      updateWordPressState({ reauthRequired: true });
    }
    failWordPressAction(render, error);
  }
}

export function selectWordPressPost(render, postId) {
  const wordpress = currentWordPressExportState();
  const normalizedId = Number.parseInt(postId, 10);
  if (
    !wordpress
    || !Number.isFinite(normalizedId)
    || !wordpress.searchResults.some((post) => post.id === normalizedId)
  ) {
    return;
  }

  updateWordPressState({ selectedPostId: normalizedId });
  updateExportModal({ error: "" });
  render();
}

export function selectedWordPressPost(wordpress) {
  if (!wordpress || wordpress.selectedPostId == null) {
    return null;
  }
  return wordpress.searchResults.find((post) => post.id === wordpress.selectedPostId) ?? null;
}

function editorOperationMatchesChapter(operation, repoScope, chapterId) {
  return operation?.repoScope === repoScope
    && operation?.metadata?.chapterId === chapterId;
}

async function prepareWordPressExportSnapshot(render, team, context, operations = {}) {
  const chapterId = state.editorChapter?.chapterId ?? "";
  const repoScope = projectRepoScope({ team, project: context?.project ?? null });
  if (!chapterId || !repoScope) {
    throw new Error("Could not identify the open file for export.");
  }

  const flushDirtyRows = operations.flushDirtyEditorRows;
  if (typeof flushDirtyRows !== "function") {
    throw new Error("Could not prepare the latest saved file for WordPress export.");
  }
  const flushed = await flushDirtyRows(render, { waitForDurable: true });
  if (flushed === false) {
    throw new Error("Finish saving or resolve the file before exporting to WordPress.");
  }

  const matchesChapter = (operation) =>
    editorOperationMatchesChapter(operation, repoScope, chapterId);
  const waitForEditorOperations =
    operations.waitForEditorOperations ?? waitForEditorOperationQueueIdle;
  const waitForRepoQueue = operations.waitForRepoQueue ?? waitForRepoWriteQueueIdle;
  await waitForEditorOperations(matchesChapter);
  await waitForRepoQueue(repoScope);

  const assertRowsReady = operations.assertRowsReady ?? assertQueuedEditorRowsReady;
  const assertReady = () => {
    const activeRowIds = (Array.isArray(state.editorChapter?.rows) ? state.editorChapter.rows : [])
      .filter((row) => row?.lifecycleState !== "deleted")
      .map((row) => row?.rowId ?? row?.id ?? "")
      .filter(Boolean);
    assertRowsReady({
      chapterId,
      rowIds: activeRowIds,
      forbidPendingWrites: true,
      message: "Finish saving, refresh, or resolve the file before exporting to WordPress.",
    });
  };
  assertReady();

  const reloadChapter = operations.reloadChapter ?? reloadSelectedChapterEditorData;
  await reloadChapter(render, { preserveVisibleRows: true });
  if (state.editorChapter?.chapterId !== chapterId || state.editorChapter?.status !== "ready") {
    throw new Error("The file changed while preparing the WordPress export. Please try again.");
  }
  assertReady();
}

export async function submitWordPressExport(render, operations = {}, options = {}) {
  const invokeCommand = operations.invoke ?? invoke;
  const refreshWordPressImages = options.refreshWordPressImages === true;
  const modal = currentExportModal();
  const wordpress = currentWordPressExportState();
  if (!modal?.isOpen || modal.status === "exporting" || !wordpress) {
    return;
  }
  if (!invokeCommand) {
    failWordPressAction(render, "WordPress export requires the desktop app runtime.");
    return;
  }
  if (wordpress.connectionStatus !== "connected") {
    failWordPressAction(render, "Choose a connected WordPress site first.");
    return;
  }
  if (wordpress.mode === "create" && !String(wordpress.title ?? "").trim()) {
    failWordPressAction(render, "Enter a title for the new post.");
    return;
  }
  const overwritePost = selectedWordPressPost(wordpress);
  if (wordpress.mode === "overwrite" && !overwritePost) {
    failWordPressAction(render, "Choose the post to overwrite first.");
    return;
  }

  const team = selectedProjectsTeam();
  const context = findChapterContext(modal.chapterId);
  const languageCode = String(modal.projectId ? modal.languageCode : selectedEditorPreviewLanguageCode(state.editorChapter) ?? "").trim();
  if (!Number.isFinite(team?.installationId) || !context?.project || !languageCode) {
    failWordPressAction(render, "Could not find the open file.");
    return;
  }

  updateExportModal({ status: "exporting", error: "" });
  updateWordPressState({ exportStage: "Preparing the latest saved chapter..." });
  render();

  let projectBlocks = null;
  try {
    if (modal.projectId) projectBlocks = await loadProjectExportBlocks(modal, operations);
    else await prepareWordPressExportSnapshot(render, team, context, operations);
  } catch (error) {
    failWordPressAction(render, error);
    return;
  }

  const refreshedWordPress = currentWordPressExportState();
  const refreshedTeam = selectedProjectsTeam();
  const refreshedContext = findChapterContext(modal.projectId ? modal.chapterId : state.editorChapter?.chapterId);
  const refreshedLanguageCode = String(
    modal.projectId ? modal.languageCode : selectedEditorPreviewLanguageCode(state.editorChapter) ?? "",
  ).trim();
  if (
    !refreshedWordPress
    || !Number.isFinite(refreshedTeam?.installationId)
    || !refreshedContext?.project
    || !refreshedLanguageCode
  ) {
    failWordPressAction(render, "The file changed while preparing the WordPress export. Please try again.");
    return;
  }
  const refreshedOverwritePost = selectedWordPressPost(refreshedWordPress);
  if (refreshedWordPress.mode === "overwrite" && !refreshedOverwritePost) {
    failWordPressAction(render, "Choose the post to overwrite first.");
    return;
  }

  const blocks = projectBlocks ?? buildEditorPreviewDocument(state.editorChapter?.rows, refreshedLanguageCode);
  if (projectBlocks) blocks.unshift({ kind: "text", textStyle: "heading1", text: modal.projectTitle, rowId: `project-title:${modal.projectId}`, languageCode: refreshedLanguageCode, footnotes: [] });
  const { content, footnotes, title: headingTitle } = serializeEditorPreviewWordPress(blocks, {
    wholeBook: Boolean(modal.projectId),
  });
  if (!content.trim()) {
    failWordPressAction(render, "There is nothing to export.");
    return;
  }

  const jobId = createWordPressJobId();
  updateWordPressState({ jobId, exportStage: "Starting the export..." });
  render();

  try {
    await invokeCommand("export_chapter_to_wordpress", {
      input: {
        storageLogin: getActiveStorageLogin() ?? "",
        siteId: refreshedWordPress.connection?.siteId ?? "",
        installationId: refreshedTeam.installationId,
        repoName: refreshedContext.project.name,
        projectId: refreshedContext.project.id ?? null,
        jobId,
        mode: refreshedWordPress.mode,
        postId: refreshedWordPress.mode === "overwrite" ? refreshedOverwritePost.id : null,
        // Create uses the (editable) title field; overwrite only updates the
        // post title when the chapter's leading H1 supplies one.
        title: refreshedWordPress.mode === "create"
          ? String(refreshedWordPress.title ?? "").trim()
          : headingTitle ?? "",
        content,
        footnotes,
        refreshWordPressImages,
      },
    });
  } catch (error) {
    failWordPressAction(render, error);
  }
}

export function handleWordPressAuthEvent(payload, render) {
  if (!currentWordPressExportState()) {
    return;
  }

  if (String(payload?.storageLogin ?? "").toLowerCase() !== String(getActiveStorageLogin() ?? "").toLowerCase()) {
    return;
  }
  if (payload?.status === "success" && payload?.connection) {
    const previous = currentWordPressExportState();
    const connections = [...(previous?.connections ?? []).filter((item) => item.siteId !== payload.connection.siteId), payload.connection]
      .sort((a, b) => (a.displayName || a.siteUrl).localeCompare(b.displayName || b.siteUrl));
    updateWordPressState({
      connectionStatus: "connected",
      connection: payload.connection,
      connections,
      reauthRequired: false,
      authInProgress: false,
      addStage: "idle",
      inspection: null,
    });
    updateExportModal({ error: "" });
  } else {
    updateWordPressState(currentWordPressExportState()?.connection
      ? { connectionStatus: "connected", reauthRequired: true, authInProgress: false, addStage: "idle" }
      : { connectionStatus: "disconnected", authInProgress: false, addStage: "address" });
    updateExportModal({
      error: payload?.message ?? "WordPress.com sign-in did not complete.",
    });
  }
  render();
}

export function handleWordPressExportProgressEvent(payload, render) {
  const wordpress = currentWordPressExportState();
  if (!wordpress || !payload?.jobId || payload.jobId !== wordpress.jobId) {
    return;
  }

  if (payload.status === "progress") {
    updateWordPressState({ exportStage: String(payload.message ?? "") });
    render();
    return;
  }

  if (payload.status === "success") {
    updateWordPressState({ exportStage: "", jobId: "" });
    updateExportModal({ isOpen: false, status: "idle", error: "" });
    const postId = Number.parseInt(String(payload.postId ?? ""), 10);
    if (Number.isFinite(postId) && postId > 0) {
      upsertStoredWordPressDestination(exportDefaultKey(), {
        siteId: wordpress.connection?.siteId ?? "",
        siteKind: wordpress.connection?.kind ?? "",
        siteUrl: wordpress.connection?.siteUrl ?? "",
        postId,
        postTitle: String(payload.postTitle ?? "").trim(),
      });
    }

    // A published post links to the live page; anything else (draft, pending,
    // private, future) links to the WordPress editor for preview + publish.
    const isPublished = String(payload.postStatus ?? "").trim().toLowerCase() === "publish";
    const postLink = String(payload.postLink ?? "").trim();
    const editLink = String(payload.postEditLink ?? "").trim();
    const successUrl = isPublished ? (postLink || editLink) : (editLink || postLink);
    if (successUrl && (currentExportModal()?.projectId || state.editorChapter?.chapterId)) {
      state.editorChapter = {
        ...state.editorChapter,
        wordpressExportSuccessModal: {
          isOpen: true,
          isDraft: !isPublished,
          url: successUrl,
        },
      };
      render();
      return;
    }

    // Full render to remove the modal; showNoticeBadge only repaints the
    // badge surface.
    render();
    showNoticeBadge(payload.message || "Exported to WordPress.", render, 2600);
    return;
  }

  updateWordPressState({ exportStage: "", jobId: "" });
  if (payload.errorCode === "reauthRequired") {
    updateWordPressState({ reauthRequired: true });
  }
  updateExportModal({ status: "idle", error: formatErrorForDisplay(payload.message ?? "WordPress export failed.") });
  render();
}

export function closeWordPressExportSuccessModal(render) {
  if (!state.editorChapter?.wordpressExportSuccessModal?.isOpen) {
    return;
  }

  state.editorChapter = {
    ...state.editorChapter,
    wordpressExportSuccessModal: createWordPressExportSuccessModalState(),
  };
  render();
}

export async function registerWordPressExportListeners(render) {
  if (!listen) {
    return;
  }

  await listen("wordpress-auth-callback", (event) => {
    handleWordPressAuthEvent(event.payload, render);
  });
  await listen("wordpress-export-progress", (event) => {
    handleWordPressExportProgressEvent(event.payload, render);
  });
}
