import { escapeHtml } from "../lib/ui.js";

const phases = {
  searching: ["Searching projects…"],
  indexing: ["Updating the search index…", "project", "projects"],
  upgrading: ["Optimizing the search index…", "index", "indexes"],
  lookup: ["Looking up matches…", "lookup", "lookups"],
  checkingMatches: ["Finding exact matches…"],
  checkingCase: ["Checking letter case…"],
  ranking: ["Ranking matching passages…", "passage", "passages"],
  preview: ["Preparing replacements…", "file", "files"],
};

function progressContent(progress) {
  const [title, singular, plural] = phases[progress?.phase] ?? phases.searching;
  const { completed, total } = progress ?? {};
  const measured = Number.isInteger(total) && total > 0 && Number.isInteger(completed)
    && completed >= 0 && completed <= total;
  const detail = measured ? `${completed} of ${total} ${total === 1 ? singular : plural}` : "";
  return `
    <h2 class="card__title card__title--small" id="project-search-progress-title">${title}</h2>
    <progress class="project-search-progress" aria-labelledby="project-search-progress-title"
      ${measured ? `value="${completed}" max="${total}" aria-valuetext="${escapeHtml(detail)}"` : ""}></progress>
    ${detail ? `<p class="card__subtitle">${escapeHtml(detail)}</p>` : ""}
  `;
}

export function renderProjectSearchProgress(progress) {
  return `<article class="card card--hero card--empty">
    <div class="card__body" data-project-search-progress>${progressContent(progress)}</div>
  </article>`;
}

export function updateProjectSearchProgressCard(root, search) {
  const body = root?.querySelector("[data-project-search-progress]");
  if (!body) return false;
  body.innerHTML = progressContent(search.status === "searching" ? search.progress : search.replace.progress);
  return true;
}
