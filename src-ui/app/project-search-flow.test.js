import test from "node:test";
import assert from "node:assert/strict";

globalThis.HTMLElement = class {};
globalThis.document = {
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
};

const invokedCommands = [];
const searchInputs = [];
const refreshInputs = [];
const progressListeners = new Set();
let searchResponses = [];
let refreshError = null;
let refreshResponse = null;
const readySearchResponse = () => ({
  results: [{
    projectId: "project-1",
    projectTitle: "Project",
    chapterId: "chapter-1",
    chapterTitle: "Chapter",
    rowId: "row-1",
    rowOrderKey: "a0",
    score: 10,
    excerpts: [],
  }],
  total: 1,
  strongTotal: 1,
  weakerTotal: 0,
  totalCapped: false,
  indexStatus: "ready",
  queryTooShort: false,
  minimumQueryLength: 2,
});
globalThis.window = {
  __TAURI__: {
    event: {
      async listen(name, handler) {
        assert.equal(name, "project-search-progress");
        progressListeners.add(handler);
        return () => progressListeners.delete(handler);
      },
    },
    core: {
      async invoke(command, args) {
        invokedCommands.push(command);
        if (command === "search_projects") {
          searchInputs.push(args.input);
          return searchResponses.length > 0 ? searchResponses.shift() : readySearchResponse();
        }
        if (command === "refresh_project_search_index") {
          refreshInputs.push(args.input);
          if (refreshError) {
            throw refreshError;
          }
          return refreshResponse ?? { indexStatus: "ready" };
        }
        return null;
      },
    },
  },
  __TAURI_INTERNALS__: null,
  setTimeout,
  clearTimeout,
  requestAnimationFrame(callback) {
    callback();
    return 1;
  },
};

const {
  openProjectSearchChapter,
  clearProjectSearch,
  refreshProjectSearchIndex,
  resetProjectSearchState,
  toggleProjectSearchCaseSensitive,
  toggleProjectSearchChapter,
  toggleProjectSearchProject,
  toggleProjectSearchWeakerMatches,
  updateProjectSearchQuery,
} = await import("./project-search-flow.js");
const { createEditorChapterState, createProjectsSearchState, state } = await import("./state.js");

test("project search expansion toggles preserve the other tree level", () => {
  const previousSearch = state.projectsSearch;
  try {
    state.projectsSearch = createProjectsSearchState();
    let renderCount = 0;
    const render = () => {
      renderCount += 1;
    };

    toggleProjectSearchProject(render, "project-1");
    toggleProjectSearchChapter(render, "chapter-1");

    assert.deepEqual([...state.projectsSearch.expandedProjectIds], ["project-1"]);
    assert.deepEqual([...state.projectsSearch.expandedChapterIds], ["chapter-1"]);
    assert.equal(renderCount, 2);

    toggleProjectSearchProject(render, "project-1");
    assert.deepEqual([...state.projectsSearch.expandedProjectIds], []);
    assert.deepEqual([...state.projectsSearch.expandedChapterIds], ["chapter-1"]);
  } finally {
    state.projectsSearch = previousSearch;
  }
});

test("changing the project search query resets tree expansion", () => {
  const previousSearch = state.projectsSearch;
  try {
    state.projectsSearch = {
      ...createProjectsSearchState(),
      query: "old query",
      expandedProjectIds: new Set(["project-1"]),
      expandedChapterIds: new Set(["chapter-1"]),
      includeWeakerMatches: true,
    };

    updateProjectSearchQuery(() => {}, "x");

    assert.equal(state.projectsSearch.query, "x");
    assert.equal(state.projectsSearch.status, "too-short");
    assert.deepEqual([...state.projectsSearch.expandedProjectIds], []);
    assert.deepEqual([...state.projectsSearch.expandedChapterIds], []);
    assert.equal(state.projectsSearch.includeWeakerMatches, false);
  } finally {
    state.projectsSearch = previousSearch;
  }
});

test("project search stores aggregated row responses from Tauri", async () => {
  const previousSearch = state.projectsSearch;
  const previousTeams = state.teams;
  const previousSelectedTeamId = state.selectedTeamId;
  try {
    invokedCommands.length = 0;
    searchResponses = [];
    refreshError = null;
    state.teams = [{ id: "team-1", installationId: 125730441 }];
    state.selectedTeamId = "team-1";
    state.projectsSearch = createProjectsSearchState();

    updateProjectSearchQuery(() => {}, "Drukpa");
    await new Promise((resolve) => setTimeout(resolve, 250));

    assert.deepEqual(invokedCommands, ["search_projects"]);
    assert.equal(state.projectsSearch.status, "ready");
    assert.equal(state.projectsSearch.total, 1);
    assert.equal(state.projectsSearch.strongTotal, 1);
    assert.equal(state.projectsSearch.weakerTotal, 0);
    assert.equal(state.projectsSearch.results.length, 1);
    assert.equal(state.projectsSearch.results[0].rowId, "row-1");
  } finally {
    state.projectsSearch = previousSearch;
    state.teams = previousTeams;
    state.selectedTeamId = previousSelectedTeamId;
  }
});

test("weaker-match toggling preserves tree expansion and does not rerun search", () => {
  const previousSearch = state.projectsSearch;
  try {
    invokedCommands.length = 0;
    state.projectsSearch = {
      ...createProjectsSearchState(),
      expandedProjectIds: new Set(["project-1"]),
      expandedChapterIds: new Set(["chapter-1"]),
    };
    let renderCount = 0;

    toggleProjectSearchWeakerMatches(() => { renderCount += 1; });

    assert.equal(state.projectsSearch.includeWeakerMatches, true);
    assert.deepEqual([...state.projectsSearch.expandedProjectIds], ["project-1"]);
    assert.deepEqual([...state.projectsSearch.expandedChapterIds], ["chapter-1"]);
    assert.deepEqual(invokedCommands, []);
    assert.equal(renderCount, 1);
  } finally {
    state.projectsSearch = previousSearch;
  }
});

test("project search prepares an unavailable index and retries the current query", async () => {
  const previousSearch = state.projectsSearch;
  const previousTeams = state.teams;
  const previousSelectedTeamId = state.selectedTeamId;
  try {
    invokedCommands.length = 0;
    refreshError = null;
    searchResponses = [
      {
        results: [], total: 0, totalCapped: false, indexStatus: "indexing",
        queryTooShort: false, minimumQueryLength: 2,
      },
      readySearchResponse(),
    ];
    state.teams = [{ id: "team-1", installationId: 125730441 }];
    state.selectedTeamId = "team-1";
    state.projectsSearch = createProjectsSearchState();

    updateProjectSearchQuery(() => {}, "Drukpa");
    await new Promise((resolve) => setTimeout(resolve, 250));

    assert.deepEqual(invokedCommands, [
      "search_projects",
      "refresh_project_search_index",
      "search_projects",
    ]);
    assert.equal(state.projectsSearch.status, "ready");
    assert.equal(state.projectsSearch.results[0].rowId, "row-1");
  } finally {
    searchResponses = [];
    refreshError = null;
    state.projectsSearch = previousSearch;
    state.teams = previousTeams;
    state.selectedTeamId = previousSelectedTeamId;
  }
});

test("a failed stale-index refresh preserves usable search results", async () => {
  const previousSearch = state.projectsSearch;
  const previousTeams = state.teams;
  const previousSelectedTeamId = state.selectedTeamId;
  try {
    invokedCommands.length = 0;
    refreshError = new Error("offline");
    searchResponses = [{ ...readySearchResponse(), indexStatus: "stale" }];
    state.teams = [{ id: "team-1", installationId: 125730441 }];
    state.selectedTeamId = "team-1";
    state.projectsSearch = createProjectsSearchState();

    updateProjectSearchQuery(() => {}, "Drukpa");
    await new Promise((resolve) => setTimeout(resolve, 250));
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.deepEqual(invokedCommands, ["search_projects", "refresh_project_search_index"]);
    assert.equal(state.projectsSearch.status, "ready");
    assert.equal(state.projectsSearch.indexStatus, "stale");
    assert.equal(state.projectsSearch.results.length, 1);
  } finally {
    searchResponses = [];
    refreshError = null;
    state.projectsSearch = previousSearch;
    state.teams = previousTeams;
    state.selectedTeamId = previousSelectedTeamId;
  }
});

test("a search joining an index refresh shows its latest counts and ignores superseded work", async () => {
  const previous = { teams: state.teams, selectedTeamId: state.selectedTeamId, projectsSearch: state.projectsSearch };
  const pending = Promise.withResolvers();
  const render = () => {};
  const emit = (payload) => progressListeners.forEach((handler) => handler({ payload }));
  try {
    state.teams = [{ id: "team", installationId: 42 }];
    state.selectedTeamId = "team";
    state.projectsSearch = createProjectsSearchState();
    refreshResponse = pending.promise;
    invokedCommands.length = 0;
    const refresh = refreshProjectSearchIndex(render);
    await new Promise(setImmediate);
    const { progressId } = refreshInputs.at(-1);
    const indexing = { progressId, phase: "indexing", completed: 4, total: 10 };
    emit(indexing);
    assert.equal(state.projectsSearch.progress, null);

    updateProjectSearchQuery(render, "first");
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.deepEqual(state.projectsSearch.progress, indexing);
    updateProjectSearchQuery(render, "second");
    emit({ ...indexing, completed: 5 });
    assert.equal(state.projectsSearch.progress, null);
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(state.projectsSearch.progress.completed, 5);
    emit({ progressId, phase: "upgrading", completed: 1, total: 3 });
    assert.equal(state.projectsSearch.progress.phase, "upgrading");
    pending.resolve({ indexStatus: "ready" });
    await refresh;
    await new Promise(setImmediate);
    emit(indexing);
    assert.deepEqual(invokedCommands, ["refresh_project_search_index", "search_projects"]);
    assert.equal(searchInputs.at(-1).query, "second");
    assert.equal(state.projectsSearch.status, "ready");
    assert.equal(state.projectsSearch.progress, null);
    assert.equal(progressListeners.size, 0);
  } finally {
    pending.resolve({ indexStatus: "ready" });
    refreshResponse = null;
    resetProjectSearchState();
    Object.assign(state, previous);
  }
});

test("chapter search transfers the query and case setting only after navigation succeeds", async () => {
  const previousSearch = state.projectsSearch;
  const previousEditorChapter = state.editorChapter;
  try {
    state.projectsSearch = {
      ...createProjectsSearchState(),
      query: "Raw Query",
      caseSensitive: true,
      results: [{ chapterId: "chapter-1" }],
    };
    const existingChapter = { ...createEditorChapterState(), chapterId: "other-chapter" };
    state.editorChapter = existingChapter;

    const failed = await openProjectSearchChapter(() => {}, "chapter-1", {
      openTranslateChapter: async () => false,
    });
    assert.equal(failed, false);
    assert.equal(state.editorChapter, existingChapter);

    const opened = await openProjectSearchChapter(() => {}, "chapter-1", {
      openTranslateChapter: async (_render, chapterId) => {
        state.editorChapter = { ...createEditorChapterState(), chapterId };
        return true;
      },
    });

    assert.equal(opened, true);
    assert.equal(state.editorChapter.filters.searchQuery, "Raw Query");
    assert.equal(state.editorChapter.filters.caseSensitive, true);
  } finally {
    state.projectsSearch = previousSearch;
    state.editorChapter = previousEditorChapter;
  }
});


test("case toggle reruns search, rejects stale results, and persists through query edits", async () => {
  const previousSearch = state.projectsSearch;
  const previousTeams = state.teams;
  const previousSelectedTeamId = state.selectedTeamId;
  let resolveOldSearch;
  try {
    state.teams = [{ id: "team-1", installationId: 125730441 }];
    state.selectedTeamId = "team-1";
    state.projectsSearch = createProjectsSearchState();
    searchInputs.length = 0;
    searchResponses = [new Promise((resolve) => { resolveOldSearch = resolve; })];
    updateProjectSearchQuery(() => {}, "Drukpa");
    await new Promise((resolve) => setTimeout(resolve, 250));
    toggleProjectSearchCaseSensitive(() => {});
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.deepEqual(searchInputs.map(({ caseSensitive }) => caseSensitive), [false, true]);
    assert.equal(searchInputs[1].query, "Drukpa");
    resolveOldSearch({ ...readySearchResponse(), results: [], total: 0 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(state.projectsSearch.total, 1);
    assert.equal(state.projectsSearch.caseSensitive, true);
    updateProjectSearchQuery(() => {}, "D");
    assert.equal(state.projectsSearch.caseSensitive, true);
    updateProjectSearchQuery(() => {}, "");
    assert.equal(state.projectsSearch.caseSensitive, true);
    clearProjectSearch(() => {});
    assert.equal(state.projectsSearch.caseSensitive, true);
    toggleProjectSearchCaseSensitive(() => {});
    assert.equal(state.projectsSearch.caseSensitive, false);
    resetProjectSearchState();
    assert.equal(state.projectsSearch.caseSensitive, false);
  } finally {
    resolveOldSearch?.(readySearchResponse());
    resetProjectSearchState();
    searchResponses = [];
    state.projectsSearch = previousSearch;
    state.teams = previousTeams;
    state.selectedTeamId = previousSelectedTeamId;
  }
});
