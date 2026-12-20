import { resolveAiReviewProviderAndModel } from "./ai-settings-flow.js";
import { runEditorAiReviewModel } from "./editor-ai-review-model.js";
import {
  EDITOR_AI_REVIEW_MODE_FLUENCY,
  editorAiReviewTargetSections,
  selectedEditorReviewSourceLanguageCode,
} from "./editor-ai-review-request.js";
import { currentEditorAiReviewForSelection } from "./editor-ai-review-state.js";
import { rowHasUnresolvedEditorConflict } from "./editor-conflicts.js";
import { editorChapterFiltersAreActive } from "./editor-filters.js";
import { loadEditorFluencyTone } from "./editor-fluency-tone.js";
import { buildEditorScreenViewModel } from "./editor-screen-model.js";
import { srtGroupSnapshot } from "./editor-srt-group-ai.js";
import { pendingSrtGroupEdits } from "./editor-srt-group-edit-flow.js";
import { combineSrtRows, srtDisplayRowId, srtGroupForRow, srtGroupingEnabled } from "./editor-srt-grouping.js";
import { findEditorRowById } from "./editor-utils.js";
import { editorSessionCanWrite, getProjectLifecycleWritePolicy } from "./editor-write-permission.js";
import { findChapterContextById, selectedProjectsTeam, selectedProjectsTeamInstallationId } from "./project-context.js";
import { queryClient } from "./query-client.js";
import { authSessionGeneration, state } from "./state.js";

// One disposable query for the editor. Never put text in its key or publish the
// result to aiReviews until the normal foreground checks have passed.
const queryKey = ["editorFluencyAhead"];
let latestFluency;

function reviewIdentity({ chapterState: chapter, rows, sourceLanguageCode, targetLanguageCode,
  providerId, modelId, installationId, fluencyTone }) {
  return {
    input: JSON.stringify([authSessionGeneration, state.selectedTeamId, installationId,
      chapter.projectId, chapter.chapterId, chapter.aiReviewStorageKey, chapter.writePermissionSnapshot?.capturedAt,
      sourceLanguageCode, targetLanguageCode, chapter.languages, providerId, modelId, fluencyTone,
      srtGroupingEnabled(chapter), srtGroupSnapshot(rows)]),
    glossary: chapter.glossary?.matcherModel,
    derived: chapter.derivedGlossariesByRowId?.[rows[0].rowId]?.matcherModel,
    sentenceGlossary: chapter.srtGroupGlossaries?.[rows.map((row) => row.rowId).join(":")]?.matcherModel,
  };
}

function matches(a, b) {
  return a.input === b.input && a.glossary === b.glossary && a.derived === b.derived
    && a.sentenceGlossary === b.sentenceGlossary;
}

function currentSettings(options) {
  const chapter = state.editorChapter;
  if (state.screen !== "translate" || state.offline?.isEnabled || chapter?.status !== "ready"
    || chapter.chapterId !== state.selectedChapterId || chapter.chapterId !== options.chapterState.chapterId
    || chapter.projectId !== options.chapterState.projectId || !editorSessionCanWrite(chapter)
    || selectedEditorReviewSourceLanguageCode(chapter) !== options.sourceLanguageCode
    || selectedProjectsTeamInstallationId() !== options.installationId
    || loadEditorFluencyTone().id !== options.fluencyTone) return false;
  const { providerId, modelId } = resolveAiReviewProviderAndModel();
  const context = findChapterContextById(chapter.chapterId);
  return providerId === options.providerId && modelId === options.modelId
    && getProjectLifecycleWritePolicy({ ...context, team: selectedProjectsTeam() }).allowed;
}

function reviewableMembers(chapter, rowId) {
  const rows = srtGroupingEnabled(chapter)
    ? srtGroupForRow(chapter, rowId) : [findEditorRowById(rowId, chapter)];
  if (rows[0]?.rowId !== rowId || rows.some((row) => row.lifecycleState === "deleted" || row.remotelyDeleted
    || rowHasUnresolvedEditorConflict(row) || (row.saveStatus ?? "idle") !== "idle"
    || (row.freshness ?? "fresh") !== "fresh")
    || pendingSrtGroupEdits(chapter, { rowIds: [rowId] }).length) return null;
  return rows;
}

function nextReview(options) {
  const chapter = state.editorChapter;
  const code = options.targetLanguageCode;
  // In an unfiltered file the next sentence starts immediately after the last
  // cue. Avoid building the screen model for every paragraph of a long file.
  if (chapter.rows.some(rowHasUnresolvedEditorConflict)) return null;
  const filtered = editorChapterFiltersAreActive(chapter.filters);
  const order = filtered ? buildEditorScreenViewModel(state).contentRows : chapter.rows;
  const anchor = filtered ? options.rows[0] : options.rows.at(-1);
  const index = order.findIndex((row) => row.rowId === anchor.rowId);
  if (index < 0) return null;
  const next = order.find((row, i) => i > index && row.rowId && row.lifecycleState !== "deleted");
  if (!next) return null;
  const rows = reviewableMembers(chapter, next.rowId);
  if (!rows?.some((row) => {
    const target = editorAiReviewTargetSections(row, code, EDITOR_AI_REVIEW_MODE_FLUENCY);
    return target.latestTranslation.trim() || target.imageCaption.trim() || target.footnotes.some((note) => note.text.trim());
  })) return null;
  const sentenceGroupRow = rows.length > 1 ? combineSrtRows(rows, chapter.languages, chapter) : null;
  const group = sentenceGroupRow && { ...sentenceGroupRow.srtGroup, sourceCode: options.sourceLanguageCode };
  const prior = currentEditorAiReviewForSelection(chapter, next.rowId, code, group);
  if (prior.status === "loading" || prior.status === "applying") return null;
  return { ...options, chapterState: chapter, rows, sentenceGroupRow };
}

async function prepareNext(options, requestKey) {
  // Tauri can't unsend a request. Let an obsolete one drain before starting
  // another background call. A clicked row never waits for this slot.
  const previous = queryClient.getQueryCache().find({ queryKey });
  if (previous) await previous.promise?.catch(() => {});
  const chapter = state.editorChapter;
  if (latestFluency?.requestKey !== requestKey || latestFluency.generation !== authSessionGeneration
    || !currentSettings(options) || srtDisplayRowId(chapter, chapter.activeRowId) !== options.rows[0].rowId) return;
  const next = nextReview(options);
  if (!next) return;
  const meta = { ...reviewIdentity(next), fromRowId: options.rows[0].rowId,
    rowId: next.rows[0].rowId, languageCode: next.targetLanguageCode };
  if (previous) {
    if (previous.state.status === "success" && !previous.meta.reserved
      && !previous.meta.obsolete && matches(previous.meta, meta)) return;
    queryClient.getQueryCache().remove(previous);
  }
  await queryClient.fetchQuery({
    // Keep this one result until consumption, replacement or chapter exit,
    // even if the translator spends more than five minutes on the current row.
    queryKey, meta, networkMode: "always", gcTime: Infinity,
    queryFn: ({ signal }) => {
      const checkCurrent = () => {
        if (meta.foregroundCheck) return meta.foregroundCheck();
        const chapterState = state.editorChapter;
        const rows = reviewableMembers(chapterState, next.rows[0].rowId);
        if (signal.aborted || meta.obsolete || !currentSettings(next) || !rows
          || !matches(meta, reviewIdentity({ ...next, chapterState, rows }))) {
          throw new Error("The text changed during review. Run the review again.");
        }
      };
      return runEditorAiReviewModel(next, checkCurrent);
    },
  });
}

export function clearEditorFluencyAhead() {
  latestFluency = null;
  const cache = queryClient.getQueryCache();
  const ahead = cache.find({ queryKey });
  // A clicked review owns its promise and releases it on settlement.
  if (ahead && !ahead.meta.reserved) cache.remove(ahead);
}

// Reserve the promise before saves or provider checks can yield. A later click
// can replace the cache entry without losing this click's result or error.
export function beginEditorReview(requestKey, mode, rowId, languageCode) {
  if (mode === EDITOR_AI_REVIEW_MODE_FLUENCY) {
    latestFluency = { requestKey, rowId, generation: authSessionGeneration };
  } else if (rowId !== latestFluency?.rowId) {
    latestFluency = null;
  }
  const cache = queryClient.getQueryCache();
  const ahead = cache.find({ queryKey });
  if (!ahead || ahead.meta.reserved || ahead.meta.obsolete) return;
  if (ahead.state.status === "error") {
    // A failure that predates the click gets one fresh attempt on demand.
    cache.remove(ahead);
    return;
  }
  const { meta, promise } = ahead;
  // Reviews of the current row can replace its sidebar without affecting the next row.
  if (rowId === meta.fromRowId) return;
  if (mode !== EDITOR_AI_REVIEW_MODE_FLUENCY || languageCode !== meta.languageCode || rowId !== meta.rowId) {
    meta.obsolete = true;
    return;
  }
  meta.reserved = true;
  // Removing a pending query cancels it. Release it after settlement even
  // when a missing key or a failed save ends the click early.
  const release = () => cache.remove(ahead);
  promise.then(release, release);
  return { meta, promise };
}

export async function runRequestedEditorReview(options, checkCurrent, reserved) {
  if (options.reviewMode !== EDITOR_AI_REVIEW_MODE_FLUENCY) return runEditorAiReviewModel(options, checkCurrent);

  checkCurrent();
  let result;
  if (reserved) {
    if (matches(reserved.meta, reviewIdentity(options))) {
      reserved.meta.foregroundCheck = checkCurrent;
      result = await reserved.promise;
    } else {
      reserved.meta.obsolete = true;
    }
  }
  result ??= await runEditorAiReviewModel(options, checkCurrent);
  checkCurrent();
  return result;
}

// Schedule only after publication. By the time the timer runs the user may
// have applied the result or replaced it with a different review on this row.
export function scheduleNextFluencyReview(options, requestKey) {
  if (options.reviewMode !== EDITOR_AI_REVIEW_MODE_FLUENCY) return;
  setTimeout(() => { prepareNext(options, requestKey).catch(() => {}); }, 0);
}
