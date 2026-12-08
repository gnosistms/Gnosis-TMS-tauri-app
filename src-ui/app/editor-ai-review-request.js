import { buildEditorAiTranslationGlossaryHints } from "./editor-glossary-highlighting.js";
import {
  buildBatchSourceContext,
  buildRowSourceContextWindow,
} from "./editor-ai-context-window.js";
import {
  buildBatchGlossaryHints,
  rowIdsAreAdjacentCues,
  subtitleCuePositions,
} from "./editor-ai-batch-request.js";
import { editorFootnotesForAiReview } from "./editor-footnotes.js";
import { editorRowGlossaryTermPairs } from "./editor-glossary-highlight-cache.js";
import { extractInlineMarkupBaseText } from "./editor-inline-markup.js";
import { editorFootnotesPlainText } from "./editor-utils.js";
import { languageBaseCode } from "./editor-language-utils.js";
import { srtLinguisticRow } from "./editor-srt-grouping.js";

// "clarity" is AI Review All's "Identify parts that are difficult to
// understand": target text only, flags and comments, never edits.
// See plans/ai-review-clarity-flags-plan.md.
export const EDITOR_AI_REVIEW_MODE_CLARITY = "clarity";
export const EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS = "meaning-comments";
export const EDITOR_AI_REVIEW_MODE_FLUENCY = "fluency";

export const EDITOR_FLUENCY_TONES = [
  { id: "standard", label: "Standard", tooltip: "Don't give the AI translator any specific guidance on tone" },
  { id: "direct", label: "Direct", tooltip: "Simple, clear, direct, modern" },
  { id: "conversational", label: "Conversational", tooltip: "Casual speech, humor, colloquialisms" },
  { id: "formal", label: "Formal", tooltip: "Formal, traditional style" },
  { id: "poetic", label: "Poetic", tooltip: "Literary, poetic or archaic language" },
];

export function editorFluencyTone(id) {
  return EDITOR_FLUENCY_TONES.find((tone) => tone.id === id) ?? EDITOR_FLUENCY_TONES[0];
}

function fluencyTonePayload(fluency, selectedTone) {
  const { id } = editorFluencyTone(selectedTone);
  return fluency && id !== "standard" ? { fluencyTone: id } : {};
}

export function isEditorAiReviewMeaningMode(mode) {
  return mode === "meaning" || mode === EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS;
}

export function isEditorAiReviewCommentMode(mode) {
  return mode === EDITOR_AI_REVIEW_MODE_CLARITY || mode === EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS;
}

export function normalizeEditorRowAiReviewMode(value) {
  const mode = String(value ?? "").trim();
  return mode === "meaning" || mode === EDITOR_AI_REVIEW_MODE_FLUENCY ? mode : "grammar";
}

export function normalizeEditorAiReviewMode(value) {
  const mode = String(value ?? "").trim();
  return isEditorAiReviewCommentMode(mode) ? mode : normalizeEditorRowAiReviewMode(mode);
}

export function readEditorReviewRowFieldText(row, languageCode) {
  if (!languageCode) {
    return "";
  }
  return typeof row?.fields?.[languageCode] === "string"
    ? row.fields[languageCode]
    : String(row?.fields?.[languageCode] ?? "");
}

function readEditorReviewRowFootnote(row, languageCode) {
  if (!languageCode) {
    return "";
  }
  return editorFootnotesPlainText(row?.footnotes?.[languageCode]);
}

export function readEditorReviewRowFootnotes(row, languageCode) {
  if (!languageCode) {
    return [];
  }
  return editorFootnotesForAiReview(row?.footnotes?.[languageCode]);
}

export function readEditorReviewRowImageCaption(row, languageCode) {
  if (!languageCode) {
    return "";
  }
  return typeof row?.imageCaptions?.[languageCode] === "string"
    ? row.imageCaptions[languageCode]
    : String(row?.imageCaptions?.[languageCode] ?? "");
}

// Footnote markers identify notes across the row's language columns.
export function editorAiReviewTargetSections(row, targetCode, reviewMode, sourceCode) {
  const latestTranslation = readEditorReviewRowFieldText(row, targetCode);
  const footnotes = readEditorReviewRowFootnotes(row, targetCode);
  const imageCaption = readEditorReviewRowImageCaption(row, targetCode);
  if (reviewMode !== EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS) {
    return { latestTranslation, footnotes, imageCaption };
  }
  const sourceMarkers = new Set(readEditorReviewRowFootnotes(row, sourceCode)
    .filter((note) => note.text.trim()).map((note) => note.marker));
  return {
    latestTranslation: readEditorReviewRowFieldText(row, sourceCode).trim() ? latestTranslation : "",
    footnotes: footnotes.filter((note) => sourceMarkers.has(note.marker)),
    imageCaption: readEditorReviewRowImageCaption(row, sourceCode).trim() ? imageCaption : "",
  };
}

function reviewContextRows(entries, reviewMode) {
  return reviewMode === EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS
    ? entries.filter((entry) => entry.sourceText.trim())
    : entries;
}

// cyrb53: a fast, well-mixed 53-bit string hash.
function hashString(value) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

// Identifies the content an AI Review clarity comment was written about, so a
// repeat run skips rows nobody has edited since. Rust stores and returns it
// unchanged; it is only ever compared with values from this function.
export function editorAiReviewContentFingerprint(row, languageCode) {
  return hashString([
    readEditorReviewRowFieldText(row, languageCode),
    readEditorReviewRowFootnote(row, languageCode),
    readEditorReviewRowImageCaption(row, languageCode),
  ].join("\u0000"));
}

export function editorAiReviewMeaningFingerprint(row, sourceLanguageCode, targetLanguageCode) {
  const { latestTranslation, footnotes, imageCaption } = editorAiReviewTargetSections(
    row, targetLanguageCode, EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS, sourceLanguageCode,
  );
  return hashString([
    sourceLanguageCode,
    editorAiReviewContentFingerprint(row, sourceLanguageCode),
    hashString([latestTranslation, editorFootnotesPlainText(footnotes), imageCaption].join("\u0000")),
  ].join("\u0000"));
}

// Use the same approved target wording as the editor's glossary highlights.
function reviewTargetGlossaryTerms(chapterState, rows, targetLanguageCode) {
  const terms = [];
  const seen = new Set();
  for (const row of rows) {
    for (const term of editorRowGlossaryTermPairs(row, targetLanguageCode, chapterState)) {
      const key = `${term.sourceTerm}\u0000${term.targetTerm}`.toLocaleLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        terms.push(term);
      }
    }
  }
  return terms;
}

function normalizeReviewLanguageLabel(language, fallbackCode = "") {
  const name = typeof language?.name === "string" ? language.name.trim() : "";
  return name || fallbackCode;
}

function rowIdentity(row) {
  return String(row?.rowId ?? row?.id ?? "").trim();
}

export function selectedEditorReviewSourceLanguageCode(chapterState) {
  const selectedCode = String(chapterState?.selectedSourceLanguageCode ?? "").trim();
  if (selectedCode) {
    return selectedCode;
  }
  return (Array.isArray(chapterState?.languages) ? chapterState.languages : [])
    .find((language) => language?.role === "source")?.code
    ?? chapterState?.languages?.[0]?.code
    ?? "";
}

export function selectedEditorReviewTargetLanguageCode(chapterState) {
  const selectedCode = String(chapterState?.selectedTargetLanguageCode ?? "").trim();
  if (selectedCode) {
    return selectedCode;
  }
  const sourceCode = selectedEditorReviewSourceLanguageCode(chapterState);
  return (Array.isArray(chapterState?.languages) ? chapterState.languages : [])
    .find((language) => language?.code && language.code !== sourceCode)?.code
    ?? "";
}

export function editorReviewLanguageByCode(chapterState, languageCode) {
  const code = String(languageCode ?? "").trim();
  return (Array.isArray(chapterState?.languages) ? chapterState.languages : [])
    .find((language) => language?.code === code) ?? null;
}

export function buildEditorAiReviewAlternateLanguageTexts(
  chapterState,
  row,
  sourceLanguageCode,
  targetLanguageCode,
) {
  const normalizedSourceLanguageCode = String(sourceLanguageCode ?? "").trim();
  const normalizedTargetLanguageCode = String(targetLanguageCode ?? "").trim();
  return (Array.isArray(chapterState?.languages) ? chapterState.languages : [])
    .map((language) => {
      const languageCode = String(language?.code ?? "").trim();
      return {
        languageCode,
        languageLabel: normalizeReviewLanguageLabel(language, languageCode),
        text: readEditorReviewRowFieldText(row, languageCode),
      };
    })
    .filter((entry) =>
      entry.languageCode
      && entry.languageCode !== normalizedSourceLanguageCode
      && entry.languageCode !== normalizedTargetLanguageCode
      && entry.text.trim()
    );
}

export function buildEditorAiReviewGlossaryHints(
  chapterState,
  row,
  sourceLanguageCode,
  targetLanguageCode,
) {
  const glossaryState = chapterState?.glossary ?? null;
  const glossaryModel = glossaryState?.matcherModel ?? null;
  const glossarySourceLanguageCode =
    String(glossaryState?.sourceLanguage?.code ?? glossaryModel?.sourceLanguage?.code ?? "").trim();
  const glossaryTargetLanguageCode =
    String(glossaryState?.targetLanguage?.code ?? glossaryModel?.targetLanguage?.code ?? "").trim();
  const sourceLanguage = editorReviewLanguageByCode(chapterState, sourceLanguageCode);
  const targetLanguage = editorReviewLanguageByCode(chapterState, targetLanguageCode);
  if (
    !glossaryModel
    || glossarySourceLanguageCode !== languageBaseCode(sourceLanguage)
    || glossaryTargetLanguageCode !== languageBaseCode(targetLanguage)
  ) {
    return [];
  }
  return buildEditorAiTranslationGlossaryHints(
    readEditorReviewRowFieldText(row, sourceLanguageCode),
    languageBaseCode(sourceLanguage),
    languageBaseCode(targetLanguage),
    glossaryModel,
  );
}

function buildFluencyGlossaryHints(chapterState, rows, sourceCode, targetCode, bodyRows = rows) {
  const glossaryModel = chapterState?.glossary?.matcherModel;
  if (!glossaryModel) return [];

  // Keep sections separate so adjacent notes or captions cannot create a match.
  const sourceTexts = new Set(bodyRows
    .filter((row) => readEditorReviewRowFieldText(row, targetCode).trim())
    .map((row) => readEditorReviewRowFieldText(row, sourceCode)));
  for (const row of rows) {
    const targetMarkers = new Set(readEditorReviewRowFootnotes(row, targetCode)
      .filter((note) => note.text.trim()).map((note) => note.marker));
    for (const note of readEditorReviewRowFootnotes(row, sourceCode)) {
      if (targetMarkers.has(note.marker)) sourceTexts.add(note.text);
    }
    if (readEditorReviewRowImageCaption(row, targetCode).trim()) {
      sourceTexts.add(readEditorReviewRowImageCaption(row, sourceCode));
    }
  }
  return buildBatchGlossaryHints(
    [...sourceTexts].map((text) => extractInlineMarkupBaseText(text)),
    languageBaseCode(editorReviewLanguageByCode(chapterState, sourceCode)),
    languageBaseCode(editorReviewLanguageByCode(chapterState, targetCode)),
    glossaryModel,
  );
}

export function buildEditorAiReviewRequest({
  chapterState,
  row,
  sourceLanguageCode,
  targetLanguageCode,
  providerId,
  modelId,
  reviewMode,
  fluencyTone,
  targetLanguageHistory = [],
  qaHints = [],
  installationId = null,
}) {
  const normalizedReviewMode = normalizeEditorAiReviewMode(reviewMode);
  const clarity = normalizedReviewMode === EDITOR_AI_REVIEW_MODE_CLARITY;
  const meaning = isEditorAiReviewMeaningMode(normalizedReviewMode);
  const fluency = normalizedReviewMode === EDITOR_AI_REVIEW_MODE_FLUENCY;
  const includeSourceSections = meaning || fluency;
  const rowId = rowIdentity(row);
  const sourceLanguage = editorReviewLanguageByCode(chapterState, sourceLanguageCode);
  const targetLanguage = editorReviewLanguageByCode(chapterState, targetLanguageCode);
  const target = editorAiReviewTargetSections(row, targetLanguageCode, normalizedReviewMode, sourceLanguageCode);
  const includeBodyContext = meaning
    && (normalizedReviewMode !== EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS || Boolean(target.latestTranslation.trim()));
  const request = {
    providerId,
    modelId,
    reviewMode: normalizedReviewMode,
    ...fluencyTonePayload(fluency, fluencyTone),
    // Splits the clarity context window into the rows before and after.
    ...(clarity ? { rowId } : {}),
    text: target.latestTranslation,
    ...target,
    sourceText: clarity ? "" : readEditorReviewRowFieldText(row, sourceLanguageCode),
    sourceFootnotes: includeSourceSections
      ? readEditorReviewRowFootnotes(row, sourceLanguageCode)
      : [],
    sourceImageCaption: includeSourceSections
      ? readEditorReviewRowImageCaption(row, sourceLanguageCode)
      : "",
    sourceLanguageCode,
    targetLanguageCode,
    sourceLanguage: normalizeReviewLanguageLabel(sourceLanguage, sourceLanguageCode),
    targetLanguage: normalizeReviewLanguageLabel(targetLanguage, targetLanguageCode),
    languageCode: languageBaseCode(targetLanguage) || targetLanguageCode,
    glossaryHints: meaning
      ? buildEditorAiReviewGlossaryHints(chapterState, row, sourceLanguageCode, targetLanguageCode)
      : fluency
        ? buildFluencyGlossaryHints(chapterState, [row], sourceLanguageCode, targetLanguageCode)
        : [],
    ...(clarity || fluency ? { glossaryTerms: reviewTargetGlossaryTerms(chapterState, [row], targetLanguageCode) } : {}),
    qaHints: Array.isArray(qaHints) ? qaHints : [],
    alternateLanguageTexts: includeBodyContext
      ? buildEditorAiReviewAlternateLanguageTexts(chapterState, row, sourceLanguageCode, targetLanguageCode)
      : [],
    // The clarity window is sized and filled from the target text: its reader
    // never sees the source.
    rowWindow: meaning || clarity
      ? reviewContextRows(buildRowSourceContextWindow(
        chapterState, rowId, clarity ? targetLanguageCode : sourceLanguageCode, targetLanguageCode,
      ), normalizedReviewMode)
      : [],
    targetLanguageHistory: includeBodyContext && Array.isArray(targetLanguageHistory)
      ? targetLanguageHistory
      : [],
  };
  return Number.isFinite(installationId)
    ? { ...request, installationId }
    : request;
}

export function buildEditorAiReviewBatchRequest({
  chapterState,
  rows,
  sourceLanguageCode,
  targetLanguageCode,
  providerId,
  modelId,
  reviewMode,
  fluencyTone,
  targetLanguageHistoryByRowId = new Map(),
  qaHintsByRowId = new Map(),
  installationId = null,
  sentenceGroupRow = null,
}) {
  const normalizedReviewMode = normalizeEditorAiReviewMode(reviewMode);
  const meaning = isEditorAiReviewMeaningMode(normalizedReviewMode);
  const clarity = normalizedReviewMode === EDITOR_AI_REVIEW_MODE_CLARITY;
  const fluency = normalizedReviewMode === EDITOR_AI_REVIEW_MODE_FLUENCY;
  const includeSourceSections = meaning || fluency;
  const rowList = Array.isArray(rows) ? rows : [];
  const glossaryBodyRows = fluency && sentenceGroupRow ? [sentenceGroupRow] : rowList;
  const sourceLanguage = editorReviewLanguageByCode(chapterState, sourceLanguageCode);
  const targetLanguage = editorReviewLanguageByCode(chapterState, targetLanguageCode);

  const rowInputs = rowList.map((row) => {
    const rowId = rowIdentity(row);
    const target = editorAiReviewTargetSections(row, targetLanguageCode, normalizedReviewMode, sourceLanguageCode);
    const includeBodyContext = meaning
      && (normalizedReviewMode !== EDITOR_AI_REVIEW_MODE_MEANING_COMMENTS || Boolean(target.latestTranslation.trim()));
    return {
      rowId,
      ...target,
      sourceText: includeSourceSections ? readEditorReviewRowFieldText(row, sourceLanguageCode) : "",
      sourceFootnotes: includeSourceSections ? readEditorReviewRowFootnotes(row, sourceLanguageCode) : [],
      sourceImageCaption: includeSourceSections ? readEditorReviewRowImageCaption(row, sourceLanguageCode) : "",
      alternateLanguageTexts: includeBodyContext
        ? buildEditorAiReviewAlternateLanguageTexts(chapterState, row, sourceLanguageCode, targetLanguageCode)
        : [],
      targetLanguageHistory: includeBodyContext
        ? (targetLanguageHistoryByRowId.get(rowId) ?? [])
        : [],
      qaHints: qaHintsByRowId.get(rowId) ?? [],
    };
  });

  const glossaryHints = meaning
    ? buildBatchGlossaryHints(
      rowList.map((row) => readEditorReviewRowFieldText(srtLinguisticRow(row, chapterState), sourceLanguageCode)),
      languageBaseCode(sourceLanguage),
      languageBaseCode(targetLanguage),
      chapterState?.glossary?.matcherModel ?? null,
    )
    : fluency
      ? buildFluencyGlossaryHints(chapterState, rowList, sourceLanguageCode, targetLanguageCode, glossaryBodyRows)
      : [];

  // Clarity context is sized and filled from the target text (see the single-row
  // request above).
  const contextLanguageCode = clarity ? targetLanguageCode : sourceLanguageCode;
  const { contextBefore, contextAfter } = (meaning || clarity) && rowList.length > 0
    ? buildBatchSourceContext(
      chapterState,
      rowIdentity(rowList[0]),
      rowIdentity(rowList[rowList.length - 1]),
      contextLanguageCode,
      targetLanguageCode,
    )
    : { contextBefore: [], contextAfter: [] };

  const request = {
    providerId,
    modelId,
    reviewMode: normalizedReviewMode,
    ...fluencyTonePayload(fluency, fluencyTone),
    sourceLanguageCode,
    targetLanguageCode,
    languageCode: languageBaseCode(targetLanguage) || targetLanguageCode,
    sourceLanguage: normalizeReviewLanguageLabel(sourceLanguage, sourceLanguageCode),
    targetLanguage: normalizeReviewLanguageLabel(targetLanguage, targetLanguageCode),
    glossaryHints,
    ...(clarity || fluency ? { glossaryTerms: reviewTargetGlossaryTerms(chapterState, glossaryBodyRows, targetLanguageCode) } : {}),
    contextBefore: reviewContextRows(contextBefore, normalizedReviewMode),
    contextAfter: reviewContextRows(contextAfter, normalizedReviewMode),
    rows: rowInputs,
  };
  // Translate All may have moved words between adjacent subtitle cues, so a
  // meaning review of such rows must read them together with their neighbours.
  if (
    meaning
    && rowIdsAreAdjacentCues(subtitleCuePositions(chapterState), rowInputs.map((row) => row.rowId))
  ) {
    request.subtitleCues = true;
  }
  return Number.isFinite(installationId)
    ? { ...request, installationId }
    : request;
}
