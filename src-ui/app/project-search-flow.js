import { selectedProjectsTeam } from "./project-chapter-flow.js";
import { loadProjectSearchReplacePreview } from "./project-search-replace-flow.js";
import { invokeWithSearchProgress } from "./project-search-progress.js";
import { createProjectSearchReplaceState, createProjectsSearchState, state } from "./state.js";
import {
  applyProjectSearchToEditor,
  openTranslateChapter,
} from "./translate-flow.js";

const PROJECT_SEARCH_DEBOUNCE_MS = 200;
const MIN_PROJECT_SEARCH_QUERY_LENGTH = 2;

let pendingProjectSearchTimeout = null;
let activeProjectSearchVersion = 0;
const pendingProjectSearchIndexRefreshes = new Map();
const indexesWithSavedChanges = new Set();

function clearPendingProjectSearchTimeout() {
  if (pendingProjectSearchTimeout) {
    clearTimeout(pendingProjectSearchTimeout);
    pendingProjectSearchTimeout = null;
  }
}

function setProjectSearchIdle(query = "", caseSensitive = false) {
  state.projectsSearch = {
    ...createProjectsSearchState(),
    caseSensitive,
    query,
  };
}

function projectSearchRequestIsCurrent(selectedTeam, query, searchVersion) {
  return (
    searchVersion === activeProjectSearchVersion
    && state.projectsSearch.query.trim() === query
    && selectedProjectsTeam()?.installationId === selectedTeam.installationId
  );
}

function waitForSearchIndex(refresh, onProgress) {
  refresh.onProgress = onProgress;
  onProgress(refresh.progress);
  return refresh.promise;
}

async function runProjectSearch(render, query, searchVersion, caseSensitive) {
  const selectedTeam = selectedProjectsTeam();
  if (!selectedTeam?.installationId) {
    state.projectsSearch = {
      ...state.projectsSearch,
      status: "error",
      error: "Projects search requires a GitHub App-connected team.",
    };
    render();
    return;
  }

  const isCurrent = () => projectSearchRequestIsCurrent(selectedTeam, query, searchVersion);
  const onProgress = (progress) => {
    if (!isCurrent() || state.projectsSearch.status !== "searching") return;
    state.projectsSearch = { ...state.projectsSearch, progress };
    render?.({ scope: "project-search-progress" });
  };
  const searchIndex = () => {
    onProgress(null);
    const replace = state.projectsSearch.replace;
    return invokeWithSearchProgress("search_projects", {
      installationId: selectedTeam.installationId, query, caseSensitive,
      ...(replace.enabled ? { replaceLanguage: replace.languageCode } : {}),
    }, onProgress);
  };

  try {
    const installationId = selectedTeam.installationId;
    const pendingIndexRefresh = pendingProjectSearchIndexRefreshes.get(installationId)
      ?? (indexesWithSavedChanges.has(installationId) && startProjectSearchIndexRefresh(render, selectedTeam));
    if (pendingIndexRefresh) {
      try {
        await waitForSearchIndex(pendingIndexRefresh, onProgress);
      } catch (error) {
        if (indexesWithSavedChanges.has(installationId)) throw error;
        // Fall back to whatever index is currently available.
      }
      if (!isCurrent()) {
        return;
      }
    }

    let response = await searchIndex();

    if (!isCurrent()) {
      return;
    }

    if (response?.indexStatus === "indexing") {
      await waitForSearchIndex(startProjectSearchIndexRefresh(render, selectedTeam), onProgress);
      if (!isCurrent()) {
        return;
      }
      response = await searchIndex();
    }

    if (!isCurrent()) {
      return;
    }

    if (response?.indexStatus === "indexing") {
      throw new Error("The project search index could not be prepared. Please try again.");
    }

    const nextResults = [...(response?.results ?? [])];

    state.projectsSearch = {
      ...state.projectsSearch,
      status: response?.queryTooShort === true ? "too-short" : "ready",
      progress: null,
      error: "",
      results: nextResults,
      replace: { ...state.projectsSearch.replace, languages: response?.replaceLanguages ?? {} },
      total: Number.isFinite(response?.total) ? response.total : nextResults.length,
      strongTotal: Number.isFinite(response?.strongTotal)
        ? response.strongTotal
        : nextResults.filter((row) => row?.qualityTier !== "weaker").length,
      weakerTotal: Number.isFinite(response?.weakerTotal)
        ? response.weakerTotal
        : nextResults.filter((row) => row?.qualityTier === "weaker").length,
      totalCapped: response?.totalCapped === true,
      indexStatus: typeof response?.indexStatus === "string" ? response.indexStatus : "ready",
      queryTooShort: response?.queryTooShort === true,
      minimumQueryLength:
        Number.isFinite(response?.minimumQueryLength) && response.minimumQueryLength > 0
          ? response.minimumQueryLength
          : MIN_PROJECT_SEARCH_QUERY_LENGTH,
    };
    if (state.projectsSearch.replace?.enabled && state.projectsSearch.status === "ready") {
      void loadProjectSearchReplacePreview(render);
    } else {
      render();
    }

    if (response?.indexStatus === "stale") {
      void refreshProjectSearchIndex(render, selectedTeam.id).catch(() => {
        // Keep the last usable index and its results available.
      });
    }
  } catch (error) {
    if (!isCurrent()) {
      return;
    }

    state.projectsSearch = {
      ...state.projectsSearch,
      status: "error",
      progress: null,
      error: error?.message ?? String(error),
    };
    render();
  }
}

export function refreshProjectSearchIndex(render, teamId = state.selectedTeamId, { afterWrite = false } = {}) {
  const selectedTeam = state.teams.find((team) => team.id === teamId) ?? null;
  if (!selectedTeam?.installationId) {
    return Promise.resolve(null);
  }
  if (afterWrite) indexesWithSavedChanges.add(selectedTeam.installationId);
  return startProjectSearchIndexRefresh(render, selectedTeam, afterWrite).promise;
}

function startProjectSearchIndexRefresh(render, selectedTeam, afterWrite = false) {
  const installationId = selectedTeam.installationId;
  const pendingRefresh = pendingProjectSearchIndexRefreshes.get(installationId);
  if (pendingRefresh && (!afterWrite || pendingRefresh.queued)) {
    return pendingRefresh;
  }

  const hadUsableIndex = (
    state.projectsSearch?.indexStatus === "stale"
    || (state.projectsSearch?.results?.length ?? 0) > 0
  );

  if (selectedProjectsTeam()?.installationId === installationId) {
    state.projectsSearch = {
      ...state.projectsSearch,
      indexStatus: "refreshing",
    };
    render?.();
  }

  const refresh = { progress: { phase: "indexing" }, onProgress: null, promise: null, queued: !!pendingRefresh };
  const isLatest = () => pendingProjectSearchIndexRefreshes.get(installationId) === refresh;
  const run = () => {
    refresh.queued = false;
    return invokeWithSearchProgress("refresh_project_search_index", { installationId }, (progress) => {
      refresh.progress = progress;
      refresh.onProgress?.(progress);
    });
  };
  // A pass that has already started may have read the old HEAD. All writes
  // before the queued pass starts can share that one follow-up.
  refresh.promise = (pendingRefresh ? pendingRefresh.promise.then(run, run) : run())
    .then((response) => {
      if (isLatest()) indexesWithSavedChanges.delete(installationId);
      if (isLatest() && selectedProjectsTeam()?.installationId === installationId) {
        state.projectsSearch = {
          ...state.projectsSearch,
          indexStatus: typeof response?.indexStatus === "string" ? response.indexStatus : "ready",
        };
        render?.();
      }
      return response;
    })
    .catch((error) => {
      if (isLatest() && selectedProjectsTeam()?.installationId === installationId) {
        state.projectsSearch = {
          ...state.projectsSearch,
          indexStatus: hadUsableIndex ? "stale" : "error",
        };
        render?.();
      }
      throw error;
    })
    .finally(() => {
      if (pendingProjectSearchIndexRefreshes.get(installationId) === refresh) {
        pendingProjectSearchIndexRefreshes.delete(installationId);
      }
    });

  pendingProjectSearchIndexRefreshes.set(installationId, refresh);
  return refresh;
}

export function updateProjectSearchQuery(render, query, { preserveReplaceOutcome = false } = {}) {
  const caseSensitive = state.projectsSearch?.caseSensitive === true;
  const previousReplace = state.projectsSearch?.replace ?? createProjectSearchReplaceState();
  if (previousReplace.review?.status === "saving") return;
  clearPendingProjectSearchTimeout();
  activeProjectSearchVersion += 1;

  const replace = {
    ...createProjectSearchReplaceState(),
    enabled: previousReplace.enabled,
    replaceQuery: previousReplace.replaceQuery,
    languageCode: previousReplace.languageCode,
    languages: previousReplace.languages,
    outcome: preserveReplaceOutcome ? previousReplace.outcome : null,
  };
  const normalizedQuery = String(query ?? "").trim();
  if (!normalizedQuery) {
    setProjectSearchIdle("", caseSensitive);
    render();
    return;
  }

  if (Array.from(normalizedQuery).length < MIN_PROJECT_SEARCH_QUERY_LENGTH) {
    state.projectsSearch = {
      ...createProjectsSearchState(),
      caseSensitive,
      query,
      status: "too-short",
      queryTooShort: true,
      minimumQueryLength: MIN_PROJECT_SEARCH_QUERY_LENGTH,
      replace,
    };
    render();
    return;
  }

  state.projectsSearch = {
    ...createProjectsSearchState(),
    caseSensitive,
    query,
    status: "searching",
    requestId: activeProjectSearchVersion,
    replace,
    ...(preserveReplaceOutcome ? {
      expandedProjectIds: state.projectsSearch.expandedProjectIds,
      expandedChapterIds: state.projectsSearch.expandedChapterIds,
    } : {}),
  };
  render();

  const searchVersion = activeProjectSearchVersion;
  pendingProjectSearchTimeout = window.setTimeout(() => {
    pendingProjectSearchTimeout = null;
    void runProjectSearch(render, normalizedQuery, searchVersion, caseSensitive);
  }, PROJECT_SEARCH_DEBOUNCE_MS);
}

export function toggleProjectSearchCaseSensitive(render) {
  if (state.projectsSearch.replace?.review?.status === "saving") return;
  state.projectsSearch = {
    ...state.projectsSearch,
    caseSensitive: state.projectsSearch?.caseSensitive !== true,
  };
  updateProjectSearchQuery(render, state.projectsSearch.query);
}

export function clearProjectSearch(render) {
  if (state.projectsSearch.replace?.review?.status === "saving") return;
  clearPendingProjectSearchTimeout();
  activeProjectSearchVersion += 1;
  setProjectSearchIdle("", state.projectsSearch?.caseSensitive === true);
  render();
}

export function resetProjectSearchState() {
  clearPendingProjectSearchTimeout();
  activeProjectSearchVersion += 1;
  setProjectSearchIdle("");
}

function toggleSearchExpansion(render, stateKey, itemId) {
  const normalizedId = String(itemId ?? "").trim();
  if (!normalizedId) {
    return;
  }
  const nextIds = new Set(state.projectsSearch?.[stateKey] ?? []);
  if (nextIds.has(normalizedId)) {
    nextIds.delete(normalizedId);
  } else {
    nextIds.add(normalizedId);
  }
  state.projectsSearch = {
    ...state.projectsSearch,
    [stateKey]: nextIds,
  };
  render();
}

export function toggleProjectSearchProject(render, projectId) {
  toggleSearchExpansion(render, "expandedProjectIds", projectId);
}

export function toggleProjectSearchChapter(render, chapterId) {
  toggleSearchExpansion(render, "expandedChapterIds", chapterId);
}

export function toggleProjectSearchWeakerMatches(render) {
  state.projectsSearch = {
    ...state.projectsSearch,
    includeWeakerMatches: state.projectsSearch?.includeWeakerMatches !== true,
  };
  render();
}

export async function openProjectSearchChapter(render, chapterId, operations = {}) {
  const normalizedChapterId = String(chapterId ?? "").trim();
  const chapterExists = (state.projectsSearch?.results ?? [])
    .some((row) => String(row?.chapterId ?? "") === normalizedChapterId);
  if (!normalizedChapterId || !chapterExists) {
    return false;
  }

  const searchQuery = typeof state.projectsSearch?.query === "string"
    ? state.projectsSearch.query
    : "";
  const caseSensitive = state.projectsSearch?.caseSensitive === true;
  const openChapter = operations.openTranslateChapter ?? openTranslateChapter;
  const applySearch = operations.applyProjectSearchToEditor ?? applyProjectSearchToEditor;
  const opened = await openChapter(render, normalizedChapterId);
  if (opened !== true) {
    return false;
  }
  applySearch(render, searchQuery, { caseSensitive });
  return true;
}
