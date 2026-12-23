import { renderEditorExportModal } from "../screens/editor-export-modal.js";

// Project discovery publishes many useful snapshots. Keep applying those through
// Query, but draw the mounted list only when discovery finishes. User actions use
// the ordinary render path and remain immediate.
const BACKGROUND_SCOPE = "projects-background";
const EXPORT_DIALOG = '[data-modal-dialog="editor-export"]';
const mounted = new WeakMap();

export function projectBackgroundRender(render) {
  return (options = {}) => render?.({ ...options, scope: options.scope ?? BACKGROUND_SCOPE });
}

export function projectRefreshInProgress(state) {
  return state.projectsPage?.isRefreshing === true
    || state.projectsPageSync?.status === "syncing"
    || state.projectDiscovery?.status === "loading";
}

export function deferProjectsBackgroundRender(root, state, options = {}) {
  const previous = mounted.get(root);
  return options.scope === BACKGROUND_SCOPE && state.screen === "projects"
    && previous?.teamId === state.selectedTeamId && previous.hasProjects
    && (options.projectUpdatePending === true || projectRefreshInProgress(state));
}

export function exportDialogRenderKey(state) {
  const modal = state.editorChapter?.exportModal;
  if (!modal?.isOpen) return "";
  // Discovery refreshes chapter summaries even without remote edits. Only a
  // change to what this dialog renders should invalidate its mounted preview.
  const html = renderEditorExportModal(state, { includeRedundancyProgress: false });
  return JSON.stringify([state.selectedTeamId, modal.projectId, modal.chapterId, html]);
}

export function rememberProjectsExportRender(root, state) {
  const previous = mounted.get(root);
  if (state.screen === "projects" && previous?.teamId === state.selectedTeamId) {
    previous.exportDialogKey = exportDialogRenderKey(state);
  }
}

// Replace siblings around the retained backdrop, never removing or moving that
// backdrop. Detach/reinsert would interrupt native popups and text selection.
function replaceAround(root, template, retained, placeholder) {
  for (const child of [...root.childNodes]) if (child !== retained) child.remove();
  while (template.content.firstChild !== placeholder) root.insertBefore(template.content.firstChild, retained);
  placeholder.remove();
  root.append(template.content);
}

/** Returns false when a completed background notification has no visible change. */
export function commitProjectsPageHtml(root, html, state, options = {}) {
  if (state.screen !== "projects") {
    mounted.delete(root);
    root.innerHTML = html;
    return true;
  }
  const previous = mounted.get(root);
  const background = options.scope === BACKGROUND_SCOPE && previous?.teamId === state.selectedTeamId;
  const exportDialogKey = exportDialogRenderKey(state);
  const next = {
    teamId: state.selectedTeamId,
    hasProjects: state.projects.length > 0 || (state.deletedProjects?.length ?? 0) > 0,
    exportDialogKey,
  };
  // The render key already compared the whole list, including offscreen
  // changes. Only an open export needs a separate page/dialog comparison.
  if (!exportDialogKey) {
    root.innerHTML = html;
    mounted.set(root, next);
    return true;
  }

  const template = root.ownerDocument.createElement("template");
  template.innerHTML = html;
  const placeholder = template.content.querySelector(EXPORT_DIALOG)?.closest(".modal-backdrop");
  const retained = root.querySelector(EXPORT_DIALOG)?.closest(".modal-backdrop");
  // Compare the page independently of the dialog and the separately patched
  // status surface. Typing in the dialog must not invalidate the project list.
  const comparison = template.content.cloneNode(true);
  comparison.querySelector(EXPORT_DIALOG)?.closest(".modal-backdrop")?.remove();
  comparison.querySelector(".team-ui-debug")?.remove();
  const container = root.ownerDocument.createElement("div");
  container.append(comparison);
  const pageHtml = container.innerHTML;
  const preserveExport = background && retained && placeholder && previous.exportDialogKey === exportDialogKey;
  if (preserveExport && previous.pageHtml === pageHtml) {
    return false;
  }
  if (preserveExport) replaceAround(root, template, retained, placeholder);
  else root.replaceChildren(template.content);
  mounted.set(root, { ...next, pageHtml });
  return true;
}
