import assert from "node:assert/strict";
import test from "node:test";

const calls = [];
let batchBackend;
globalThis.window = {
  setTimeout,
  clearTimeout,
  __TAURI__: {
    core: {
      async invoke(command, { input }) {
        calls.push({ command, input });
        if (batchBackend) return batchBackend(command, input);
        if (command === "load_project_replace_rows") {
          return input.chapters.map(({ projectId, chapterId }) => ({
            projectId,
            chapterId,
            rows: [{ rowId: "row", fields: { en: "Term" }, footnotes: {} }],
          }));
        }
        if (command === "update_gtms_editor_row_fields_batch") {
          return input.chapterId === "changed"
            ? { conflicts: [{ rowId: "row" }], rowIds: [] }
            : { rowIds: ["row"] };
        }
        if (command === "refresh_project_search_index") return { indexStatus: "ready" };
        throw new Error(`Unexpected command ${command}`);
      },
    },
  },
};

const { createProjectsSearchState, state } = await import("./state.js");
const {
  confirmProjectReplaceReview,
  loadProjectSearchReplacePreview,
  openProjectReplaceReview,
  selectProjectReplaceRows,
} = await import("./project-search-replace-flow.js");
const { refreshProjectSearchIndex, resetProjectSearchState, updateProjectSearchQuery } = await import("./project-search-flow.js");

test("a conflicting chapter leaves other confirmed replacements intact and reports both outcomes", async () => {
  const previous = { screen: state.screen, teams: state.teams, projects: state.projects,
    selectedTeamId: state.selectedTeamId, projectsSearch: state.projectsSearch };
  try {
    state.screen = "projects";
    state.teams = [{ id: "team", installationId: 42, membershipRole: "owner" }];
    state.selectedTeamId = "team";
    state.projects = [{ id: "project", name: "project-repo", chapters: [{ id: "changed" }, { id: "ready" }] }];
    state.projectsSearch = {
      ...createProjectsSearchState(),
      status: "ready",
      query: "Term",
      results: ["changed", "ready"].map((chapterId) => ({
        projectId: "project", projectTitle: "Project", chapterId, chapterTitle: chapterId, rowId: "row",
      })),
    };
    state.projectsSearch.replace.enabled = true;
    state.projectsSearch.replace.replaceQuery = "New term";

    const render = () => {};
    await loadProjectSearchReplacePreview(render);
    selectProjectReplaceRows(render, "all", "all", true);
    openProjectReplaceReview(render);
    assert.deepEqual(calls.map(({ command }) => command), ["load_project_replace_rows"]);

    await confirmProjectReplaceReview(render);

    assert.deepEqual(calls.map(({ command }) => command), [
      "load_project_replace_rows",
      "update_gtms_editor_row_fields_batch",
      "update_gtms_editor_row_fields_batch",
      "refresh_project_search_index",
    ]);
    const replace = state.projectsSearch.replace;
    assert.equal(replace.enabled, true);
    assert.equal(replace.selectedKeys.size, 0);
    assert.equal(replace.outcome.updatedRows, 1);
    assert.equal(replace.outcome.updatedChapters, 1);
    assert.equal(replace.outcome.errors[0].chapter, "Project › changed");
    assert.match(replace.outcome.errors[0].message, /changed before saving/);
  } finally {
    resetProjectSearchState();
    Object.assign(state, previous);
  }
});

test("a search after 100 replacements finds every new value when an older refresh overlaps the save", { timeout: 8000 }, async (t) => {
  const previous = { screen: state.screen, teams: state.teams, projects: state.projects,
    selectedTeamId: state.selectedTeamId, projectsSearch: state.projectsSearch };
  const rowIds = Array.from({ length: 100 }, (_, index) => String(index + 1));
  const disk = new Map(rowIds.map((id) => [id, "Old term"]));
  let index = new Map(disk);
  let refreshCount = 0;
  const earlierScan = Promise.withResolvers();
  const releaseScan = Promise.withResolvers();
  const committed = Promise.withResolvers();
  let ready;
  function render() {
    const search = state.projectsSearch;
    if (search.replace.outcome?.updatedRows === 100) committed.resolve();
    if (search.status === "ready" && search.replace.status === "ready") ready?.resolve();
  }
  function searchFor(query) {
    ready = Promise.withResolvers();
    updateProjectSearchQuery(render, query);
    return ready.promise;
  }
  t.after(() => {
    releaseScan.resolve();
    resetProjectSearchState();
    batchBackend = null;
    Object.assign(state, previous);
  });
  batchBackend = async (command, input) => {
    switch (command) {
      case "refresh_project_search_index": {
        const snapshot = new Map(disk);
        if (++refreshCount === 1) {
          earlierScan.resolve();
          await releaseScan.promise;
        }
        index = snapshot;
        return { indexStatus: "ready" };
      }
      case "search_projects":
        return { indexStatus: "ready", results: rowIds.filter((id) => index.get(id) === input.query)
          .map((rowId) => ({ projectId: "p", chapterId: "c", rowId })) };
      case "load_project_replace_rows":
        return input.chapters.map((chapter) => ({ ...chapter, rows: chapter.rowIds.map((rowId) =>
          ({ rowId, fields: { en: disk.get(rowId) }, footnotes: {} })) }));
      case "update_gtms_editor_row_fields_batch":
        assert.equal(input.summaryOnly, true);
        assert.equal(input.rows.length, 100);
        for (const row of input.rows) {
          assert.equal(row.baseFields.en, disk.get(row.rowId));
          disk.set(row.rowId, row.fields.en);
        }
        return { rowIds: input.rows.map((row) => row.rowId) };
      default:
        throw new Error(command);
    }
  };
  Object.assign(state, { screen: "projects", teams: [{ id: "team", installationId: 42, membershipRole: "owner" }],
    selectedTeamId: "team", projects: [{ id: "p", name: "project", chapters: [{ id: "c" }] }],
    projectsSearch: createProjectsSearchState() });
  Object.assign(state.projectsSearch.replace, { enabled: true, replaceQuery: "New term" });
  await searchFor("Old term");
  selectProjectReplaceRows(render, "all", "all", true);
  openProjectReplaceReview(render);
  const earlier = refreshProjectSearchIndex(render);
  await earlierScan.promise;
  const save = confirmProjectReplaceReview(render);
  await committed.promise;
  releaseScan.resolve();
  await Promise.all([earlier, save]);

  await searchFor("New term");
  assert.deepEqual(state.projectsSearch.replace.rows.map((row) => row.rowId), rowIds);
  await searchFor("Old term");
  assert.equal(state.projectsSearch.results.length, 0);
  assert.equal(refreshCount, 2);
});
