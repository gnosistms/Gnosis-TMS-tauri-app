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
import { combineSrtRows, srtGroupForRow, srtGroupingEnabled } from "./editor-srt-grouping.js";
import { findEditorRowById } from "./editor-utils.js";
import { editorSessionCanWrite, getProjectLifecycleWritePolicy } from "./editor-write-permission.js";
import { findChapterContextById, selectedProjectsTeam, selectedProjectsTeamInstallationId } from "./project-context.js";
import { queryClient } from "./query-client.js";
import { authSessionGeneration, state } from "./state.js";

// One disposable query for the editor. Never put text in its key or publish the
// result to aiReviews until the normal foreground checks have passed.
const queryKey = ["editorFluencyAhead"];
let latestRequestKey;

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
    || chapter.activeLanguageCode !== options.targetLanguageCode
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

async function prepareNext(options, request, generation) {
  // Tauri can't unsend a request. Let an obsolete one drain before starting
  // another background call. A clicked row never waits for this slot.
  const previous = queryClient.getQueryCache().find({ queryKey });
  if (previous) await previous.promise?.catch(() => {});
  const chapter = state.editorChapter;
  if (latestRequestKey !== request.requestKey || generation !== authSessionGeneration
    || !currentSettings(options) || chapter.activeRowId !== options.rows[0].rowId) return;
  const review = currentEditorAiReviewForSelection(chapter, request.rowId, request.languageCode, request.group);
  if (review.requestKey !== request.requestKey || review.status !== "ready") return;
  const next = nextReview(options);
  if (!next) return;
  const meta = { ...reviewIdentity(next), fromRowId: request.rowId };
  if (previous) {
    if (previous.state.status === "success" && !previous.meta.obsolete && matches(previous.meta, meta)) return;
    queryClient.getQueryCache().remove(previous);
  }
  await queryClient.fetchQuery({
    queryKey, meta, networkMode: "always",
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

// Capture the click before saves or provider checks can yield. A background
// failure that predates the click gets one fresh attempt on demand.
export function beginEditorReview(requestKey, mode) {
  latestRequestKey = requestKey;
  const cache = queryClient.getQueryCache();
  const ahead = cache.find({ queryKey });
  if (!ahead || ahead.meta.foregroundCheck) return;
  if (ahead.state.status === "error") {
    cache.remove(ahead);
  } else if (mode !== EDITOR_AI_REVIEW_MODE_FLUENCY) {
    // An outstanding provider call may finish, but it must not start another pass.
    ahead.meta.obsolete = true;
  }
}

export async function runRequestedEditorReview(options, request, checkCurrent) {
  if (options.reviewMode !== EDITOR_AI_REVIEW_MODE_FLUENCY) return runEditorAiReviewModel(options, checkCurrent);

  checkCurrent();
  const generation = authSessionGeneration;
  const ahead = queryClient.getQueryCache().find({ queryKey });
  let result;
  if (ahead && !ahead.meta.foregroundCheck) {
    if (!ahead.meta.obsolete && matches(ahead.meta, reviewIdentity(options))) {
      // Once claimed, this review belongs to the click even if the user
      // immediately starts reviewing another row.
      ahead.meta.foregroundCheck = checkCurrent;
      try {
        result = await ahead.promise;
      } finally {
        queryClient.getQueryCache().remove(ahead);
      }
    } else if (ahead.meta.fromRowId !== request.rowId) {
      ahead.meta.obsolete = true;
    }
  }
  result ??= await runEditorAiReviewModel(options, checkCurrent);
  checkCurrent();
  // The caller validates and publishes first. Only a successful click advances.
  setTimeout(() => { prepareNext(options, request, generation).catch(() => {}); }, 0);
  return result;
}
