import {
  createSearchField,
  escapeHtml,
  loadingPrimaryButton,
  primaryButton,
  secondaryButton,
} from "../lib/ui.js";
import { countProjectReplacements, projectReplaceRowKey } from "../app/project-search-replace-model.js";

function rowCount(count) {
  return `${count} ${count === 1 ? "row" : "rows"}`;
}

function matchCount(count) {
  return `${count} ${count === 1 ? "match" : "matches"}`;
}

function languagesForResults(replace) {
  const names = new Map();
  for (const row of replace.rows) {
    for (const { languageCode, languageName } of row.excerpts) names.set(languageCode, languageName);
  }
  if (replace.languageCode && !names.has(replace.languageCode)) {
    names.set(replace.languageCode, replace.languageCode);
  }
  return Array.from(names).sort(([, left], [, right]) => left.localeCompare(right));
}

export function renderProjectSearchReplaceTools(searchField, replace) {
  const enabled = replace?.enabled === true;
  const replaceField = enabled ? createSearchField({
    placeholder: "Replace with",
    value: replace.replaceQuery,
    showIcon: false,
    className: "project-search-replace__input",
    inputAttributes: {
      "data-project-replace-input": true,
      "aria-label": "Replace with",
    },
  }) : "";
  const languages = enabled ? languagesForResults(replace) : [];
  return `
    <div class="project-search-replace-tools">
      ${searchField}
      <label class="replace-toggle">
        <input type="checkbox" class="editor-checkbox" data-project-replace-toggle${enabled ? " checked" : ""} />
        <span class="replace-toggle__label">Replace</span>
      </label>
      ${replaceField}
      ${enabled ? `
        <select class="project-search-replace__language" data-project-replace-language aria-label="Replacement language">
          <option value="">All languages</option>
          ${languages.map(([code, name]) => `<option value="${escapeHtml(code)}"${code === replace.languageCode ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}
        </select>
      ` : ""}
    </div>
  `;
}

export function renderProjectReplaceCheckbox(replace, rows, scope, key, label) {
  const selected = rows.filter((row) => replace.selectedKeys.has(projectReplaceRowKey(row))).length;
  const checked = selected > 0 && selected === rows.length;
  const mixed = selected > 0 && !checked;
  return `<input type="checkbox" class="editor-checkbox project-search-replace__checkbox"
    data-project-replace-select="${scope}" value="${escapeHtml(key)}"
    aria-label="${escapeHtml(label)}"${checked ? " checked" : ""}
    ${mixed ? 'data-project-replace-mixed aria-checked="mixed"' : ""}${rows.length ? "" : " disabled"} />`;
}

export function renderProjectReplaceSelection(replace, rows) {
  const selected = rows.filter((row) => replace.selectedKeys.has(projectReplaceRowKey(row)));
  const changes = countProjectReplacements(selected, replace.replaceQuery);
  return `
    <div class="project-search-replace__selection">
      <label class="replace-toggle">
        ${renderProjectReplaceCheckbox(replace, rows, "all", "all", "Select all listed rows")}
        <span>Select all listed rows</span>
      </label>
      <div class="project-search-replace__actions">
        <span aria-live="polite">${rowCount(selected.length)} selected · ${changes} ${changes === 1 ? "replacement" : "replacements"}</span>
        ${primaryButton("Review changes", "review-project-replace", { compact: true, disabled: changes === 0 })}
      </div>
    </div>
  `;
}

export function buildProjectReplaceExcerptMarkup(excerpt, replacement, selected) {
  const { visibleText, matches } = excerpt;
  const first = matches[0];
  const startOffset = Math.max(0, first.start - 48);
  const endOffset = Math.min(visibleText.length, Math.max(startOffset + 178, first.end + 20));
  let markup = startOffset ? "…" : "";
  let cursor = startOffset;
  for (const { start, end } of matches) {
    if (end > endOffset) break;
    const original = visibleText.slice(start, end);
    markup += escapeHtml(visibleText.slice(cursor, start));
    if (selected && original !== replacement) {
      markup += `<del class="project-search-replace__before">${escapeHtml(original)}</del>`;
      if (replacement) markup += ` <ins class="project-search-replace__after">${escapeHtml(replacement)}</ins>`;
    } else {
      markup += `<mark class="translation-language-panel__search-match">${escapeHtml(original)}</mark>`;
    }
    cursor = end;
  }
  return markup + escapeHtml(visibleText.slice(cursor, endOffset)) + (endOffset < visibleText.length ? "…" : "");
}

export function renderProjectReplaceFeedback(replace) {
  const { outcome, readErrors } = replace;
  const issues = [...(outcome?.errors ?? []), ...readErrors];
  if (!outcome && !issues.length) return "";
  const message = outcome?.updatedRows
    ? `Replaced text in ${rowCount(outcome.updatedRows)} across ${outcome.updatedChapters} ${outcome.updatedChapters === 1 ? "chapter" : "chapters"}.`
    : outcome && !issues.length ? "The reviewed rows already contain the replacement text." : "";
  return `
    <div class="message-box ${issues.length ? "message-box--warning" : "message-box--success"}" role="status">
      ${message ? `<p class="message-box__text">${escapeHtml(message)}</p>` : ""}
      ${issues.length ? `<ul class="project-search-replace__issues">
        ${issues.map(({ chapter, message }) => `<li><strong>${escapeHtml(chapter)}</strong> · ${escapeHtml(message)}</li>`).join("")}
      </ul>` : ""}
    </div>
  `;
}

export function renderProjectReplaceReviewModal(replace) {
  const review = replace?.review;
  if (!review) return "";
  const saving = review.status === "saving";
  const rows = review.chapters.reduce((total, chapter) => total + chapter.updates.length, 0);
  const matches = review.chapters.reduce((total, chapter) => total + chapter.matchCount, 0);
  const projects = new Set(review.chapters.map(({ projectId }) => projectId)).size;
  const verb = review.replacement ? "Replace" : "Remove";
  const language = languagesForResults(replace).find(([code]) => code === review.languageCode)?.[1] ?? "All languages";
  return `
    <div class="modal-backdrop">
      <section class="card modal-card modal-card--compact" role="dialog" aria-modal="true"
        aria-labelledby="project-replace-review-title" data-modal-dialog="project-replace-review" tabindex="-1">
        <div class="card__body modal-card__body">
          <h2 class="modal__title" id="project-replace-review-title">Review replacements</h2>
          <p class="project-search-replace__review-text">
            <del class="project-search-replace__before">${escapeHtml(review.query)}</del>
            ${review.replacement ? ` → <ins class="project-search-replace__after">${escapeHtml(review.replacement)}</ins>` : ""}
          </p>
          <p class="modal__supporting">${escapeHtml(language)} · ${review.caseSensitive ? "Case sensitive" : "Case insensitive"}</p>
          <p class="modal__supporting">
            ${verb} ${matchCount(matches)} in ${rowCount(rows)} across ${review.chapters.length}
            ${review.chapters.length === 1 ? "chapter" : "chapters"} in ${projects} ${projects === 1 ? "project" : "projects"}.
          </p>
          <ul class="project-search-replace__issues">
            ${review.chapters.map((chapter) => `<li>${escapeHtml(chapter.projectTitle)} › ${escapeHtml(chapter.chapterTitle)} · ${rowCount(chapter.updates.length)}</li>`).join("")}
          </ul>
          <div class="modal__actions">
            ${secondaryButton("Cancel", "cancel-project-replace", { disabled: saving, modalCancel: true, modalDefault: true })}
            ${loadingPrimaryButton({
              label: `${verb} ${matchCount(matches)}`,
              loadingLabel: "Replacing…",
              action: "confirm-project-replace",
              isLoading: saving,
            })}
          </div>
        </div>
      </section>
    </div>
  `;
}
