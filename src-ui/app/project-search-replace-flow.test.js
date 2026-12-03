import assert from "node:assert/strict";
import test from "node:test";

const calls = [];
globalThis.window = {
  setTimeout,
  clearTimeout,
  __TAURI__: {
    core: {
      async invoke(command, { input }) {
        calls.push({ command, input });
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
const { resetProjectSearchState } = await import("./project-search-flow.js");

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
