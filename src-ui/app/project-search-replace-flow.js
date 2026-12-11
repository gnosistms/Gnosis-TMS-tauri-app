import { buildEditorReplaceCommitMessage } from "./editor-replace.js";
import {
  assertEditorWritePermissionForContext,
  getProjectLifecycleWritePolicy,
} from "./editor-write-permission.js";
import {
  assertQueuedEditorRowsReady,
  editorChapterInvalidationKey,
} from "./editor-queued-write.js";
import { formatErrorForDisplay } from "./error-display.js";
import { selectedProjectsTeam } from "./project-context.js";
import { refreshProjectSearchIndex, updateProjectSearchQuery } from "./project-search-flow.js";
import { invokeWithSearchProgress } from "./project-search-progress.js";
import {
  buildProjectReplaceReview,
  buildProjectReplaceRows,
  projectReplaceChapterKey,
  projectReplaceRowKey,
  projectReplaceScopedRows,
} from "./project-search-replace-model.js";
import { enqueueRepoWrite, projectRepoScope, publishRepoInvalidation } from "./repo-write-queue.js";
import { canEditProjectFileContent } from "./resource-capabilities.js";
import { invoke } from "./runtime.js";
import { createProjectSearchReplaceState, state } from "./state.js";

let previewVersion = 0;

function updateReplace(changes) {
  state.projectsSearch = {
    ...state.projectsSearch,
    replace: { ...state.projectsSearch.replace, ...changes },
  };
}

function chapterContext(projectId, chapterId) {
  const project = state.projects.find((entry) => entry.id === projectId);
  const chapter = project?.chapters?.find((entry) => entry.id === chapterId);
  return { project, chapter };
}

function displayChapter(chapter) {
  return [chapter.projectTitle, chapter.chapterTitle].filter(Boolean).join(" › ");
}

function chaptersForPreview(team, rows) {
  const chapters = new Map();
  for (const row of rows) {
    const { projectId, chapterId, rowId, projectTitle, chapterTitle } = row;
    if (!projectId || !chapterId || !rowId) continue;

    const key = projectReplaceChapterKey(row);
    let request = chapters.get(key);
    if (!request) {
      const { project, chapter } = chapterContext(projectId, chapterId);
      if (!project?.name || !getProjectLifecycleWritePolicy({ team, project, chapter }).allowed) {
        continue;
      }
      request = { projectId, repoName: project.name, chapterId, rowIds: [], projectTitle, chapterTitle };
      chapters.set(key, request);
    }
    request.rowIds.push(rowId);
  }
  return chapters;
}

export async function loadProjectSearchReplacePreview(render) {
  const search = state.projectsSearch;
  const team = selectedProjectsTeam();
  if (!search.replace?.enabled || search.status !== "ready" || !canEditProjectFileContent(team)
    || !Number.isFinite(team.installationId)) {
    render?.();
    return;
  }

  const version = ++previewVersion;
  const isCurrent = () => version === previewVersion
    && state.selectedTeamId === team.id
    && state.projectsSearch.requestId === search.requestId
    && state.projectsSearch.results === search.results
    && state.projectsSearch.status === "ready"
    && state.projectsSearch.replace?.enabled;
  const chapters = chaptersForPreview(team, search.results);
  updateReplace({
    status: "loading", rows: [], readErrors: [], error: "",
    progress: { phase: "preview", completed: 0, total: chapters.size },
  });
  render?.();

  try {
    const result = chapters.size ? await invokeWithSearchProgress("load_project_replace_rows", {
      installationId: team.installationId,
      chapters: [...chapters.values()].map(({ projectId, repoName, chapterId, rowIds }) => ({
        projectId, repoName, chapterId, rowIds,
      })),
    }, (progress) => {
      if (!isCurrent()) return;
      updateReplace({ progress });
      render?.({ scope: "project-search-progress" });
    }) : [];
    if (!isCurrent()) return;
    if (!Array.isArray(result)) throw new Error("Could not read the matching project rows.");

    updateReplace({
      status: "ready",
      progress: null,
      rows: buildProjectReplaceRows(search, result),
      readErrors: result.filter((chapter) => chapter.error).map((chapter) => ({
        chapter: displayChapter(chapters.get(projectReplaceChapterKey(chapter)) ?? {}),
        message: formatErrorForDisplay(chapter.error),
      })),
    });
  } catch (error) {
    if (!isCurrent()) return;
    updateReplace({ status: "error", progress: null, error: formatErrorForDisplay(error?.message ?? String(error)) });
  }
  render?.();
}

export function toggleProjectSearchReplace(render, enabled) {
  if (!canEditProjectFileContent(selectedProjectsTeam()) || state.projectsSearch.replace?.review?.status === "saving") {
    return;
  }
  const { replaceQuery, languageCode } = state.projectsSearch.replace ?? createProjectSearchReplaceState();
  previewVersion += 1;
  updateReplace({ ...createProjectSearchReplaceState(), enabled, replaceQuery, languageCode });
  if (state.projectsSearch.query.trim()) {
    updateProjectSearchQuery(render, state.projectsSearch.query);
  } else {
    render?.();
  }
}

export function updateProjectReplaceText(render, replaceQuery) {
  const replace = state.projectsSearch.replace;
  if (!replace?.enabled || replace.review || replace.replaceQuery === replaceQuery) return;
  updateReplace({ replaceQuery, outcome: null });
  render?.();
}

export function updateProjectReplaceLanguage(render, languageCode) {
  const replace = state.projectsSearch.replace;
  if (!replace?.enabled || replace.review || replace.languageCode === languageCode) return;
  updateReplace({ languageCode, selectedKeys: new Set(), outcome: null });
  if (state.projectsSearch.query.trim()) updateProjectSearchQuery(render, state.projectsSearch.query);
  else render?.();
}

export function selectProjectReplaceRows(render, scope, key, selected) {
  const replace = state.projectsSearch.replace;
  if (!replace?.enabled || replace.status !== "ready" || replace.review) return;
  const selectedKeys = new Set(replace.selectedKeys);
  for (const row of projectReplaceScopedRows(replace)) {
    const rowKey = projectReplaceRowKey(row);
    const inScope = scope === "all"
      || (scope === "project" && row.projectId === key)
      || (scope === "chapter" && projectReplaceChapterKey(row) === key)
      || (scope === "row" && rowKey === key);
    if (!inScope) continue;
    if (selected) selectedKeys.add(rowKey);
    else selectedKeys.delete(rowKey);
  }
  updateReplace({ selectedKeys, outcome: null });
  render?.();
}

export function openProjectReplaceReview(render) {
  const search = state.projectsSearch;
  const team = selectedProjectsTeam();
  if (!search.replace?.enabled || search.replace.status !== "ready" || search.replace.review
    || !canEditProjectFileContent(team)) return;
  const review = buildProjectReplaceReview(search);
  if (!review.chapters.length) return;
  updateReplace({ review: { ...review, teamId: team.id, installationId: team.installationId } });
  render?.();
}

export function cancelProjectReplaceReview(render) {
  const review = state.projectsSearch.replace?.review;
  if (!review || review.status === "saving") return;
  updateReplace({ review: null });
  render?.();
}

async function saveChapterReplacements(team, chapter, query) {
  const context = chapterContext(chapter.projectId, chapter.chapterId);
  assertEditorWritePermissionForContext({ team, ...context });
  const scope = projectRepoScope({ team, project: context.project });
  const rowIds = chapter.updates.map(({ rowId }) => rowId);
  return enqueueRepoWrite({
    scope,
    kind: "editor:projectSearchReplace",
    sourceScreen: "projects",
    recordFailure: false,
    run: async () => {
      const currentTeam = selectedProjectsTeam();
      if (currentTeam?.id !== team.id || currentTeam.installationId !== team.installationId) {
        throw new Error("The selected team changed before this chapter could be updated.");
      }
      const context = chapterContext(chapter.projectId, chapter.chapterId);
      assertEditorWritePermissionForContext({ team: currentTeam, ...context });
      assertQueuedEditorRowsReady({
        chapterId: chapter.chapterId,
        rowIds,
        forbidPendingText: true,
      });
      const result = await invoke("update_gtms_editor_row_fields_batch", { input: {
        installationId: team.installationId,
        projectId: chapter.projectId,
        repoName: context.project.name,
        chapterId: chapter.chapterId,
        rows: chapter.updates,
        commitMessage: buildEditorReplaceCommitMessage(query, rowIds.length),
        operation: "editor-replace",
        summaryOnly: true,
      } });
      if (result?.conflicts?.length) {
        throw new Error("This chapter changed before saving. Review its updated matches and try again.");
      }
      if (!Array.isArray(result?.rowIds)) {
        throw new Error("The chapter did not return a replacement result.");
      }
      if (result.rowIds.length) {
        publishRepoInvalidation({
          keys: [editorChapterInvalidationKey(scope, chapter.chapterId)],
          repoScope: scope,
          sourceScreen: "projects",
          metadata: { projectId: chapter.projectId, chapterId: chapter.chapterId },
        });
      }
      return result.rowIds.length;
    },
  });
}

export async function confirmProjectReplaceReview(render) {
  const team = selectedProjectsTeam();
  const review = state.projectsSearch.replace?.review;
  if (review?.status !== "ready" || !canEditProjectFileContent(team)
    || review.teamId !== team.id || review.installationId !== team.installationId) return;
  const saving = { ...review, status: "saving" };
  updateReplace({ review: saving });
  render?.();

  const outcome = { updatedRows: 0, updatedChapters: 0, errors: [] };
  for (const chapter of review.chapters) {
    try {
      const updatedRows = await saveChapterReplacements(team, chapter, review.query);
      if (updatedRows > 0) {
        outcome.updatedRows += updatedRows;
        outcome.updatedChapters += 1;
      }
    } catch (error) {
      outcome.errors.push({ chapter: displayChapter(chapter), message: formatErrorForDisplay(error?.message ?? String(error)) });
    }
  }

  const finishedSearch = state.projectsSearch.replace?.review === saving ? state.projectsSearch : null;
  if (finishedSearch) {
    updateReplace({ review: null, selectedKeys: new Set(), rows: [], status: "loading", outcome });
  }
  const refresh = outcome.updatedRows > 0
    ? refreshProjectSearchIndex(render, team.id, { afterWrite: true }).catch(() => {})
    : null;
  if (finishedSearch && state.selectedTeamId === team.id && state.projectsSearch.replace?.enabled) {
    // The new search observes the refresh and can show its progress immediately.
    updateProjectSearchQuery(render, state.projectsSearch.query, { preserveReplaceOutcome: true });
  }
  await refresh;
}
