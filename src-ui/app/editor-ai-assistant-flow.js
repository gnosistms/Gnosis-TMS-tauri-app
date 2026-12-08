import {
  applyStoredSelectedTeamAiActionPreferences,
  ensureSharedAiActionConfigurationLoaded,
  openAiMissingKeyModal,
  resolveAiActionProviderAndModel,
} from "./ai-settings-flow.js";
import { formatAiProviderActionError } from "./ai-provider-error.js";
import { ensureSelectedTeamAiProviderReady } from "./team-ai-flow.js";
import { resolveEditorAiTranslateLanguages } from "./editor-ai-translate-target.js";
import {
  findChapterContextById,
  selectedProjectsTeam,
  selectedProjectsTeamInstallationId,
} from "./project-context.js";
import { invoke, waitForNextPaint } from "./runtime.js";
import { state } from "./state.js";
import { editorFootnotesPlainText, findEditorRowById } from "./editor-utils.js";
import { editorFootnotesForAiReview, mergeEditorFootnoteCorrections } from "./editor-footnotes.js";
import { assistantDraftFields, assistantDraftFieldPending } from "./editor-assistant-draft-fields.js";
import { resolveEditorDiffPart } from "./editor-ai-review-diff.js";
import { applyEditorRowFieldValue } from "./editor-persistence-state.js";
import { composeSrtGroupText } from "./editor-srt-group-text.js";
import { renderEditorRowScoped } from "./editor-row-scoped-render.js";
import { srtLinguisticRow, srtGroupForRow, srtGroupingEnabled } from "./editor-srt-grouping.js";
import { updateSrtGroupDraft, pendingSrtGroupEdits } from "./editor-srt-group-edit-flow.js";
import { srtGroupSnapshot } from "./editor-srt-group-ai.js";
import { formatAiHistoryModelLabel } from "./editor-history.js";
import {
  buildEditorAssistantThreadKey,
  createEditorAssistantItemId,
  createEditorAssistantRequestKey,
  currentEditorAssistantThread,
  normalizeEditorAssistantDraftFootnotes,
  normalizeEditorAssistantState,
  appendEditorAssistantItems,
  applyEditorAssistantActiveThreadKey,
  applyEditorAssistantComposerDraft,
  applyEditorAssistantDocumentDigest,
  applyEditorAssistantItemApplied,
  applyEditorAssistantItemApplying,
  applyEditorAssistantItemApplyFailed,
  applyEditorAssistantPending,
  applyEditorAssistantPromptedRowTextSnapshot,
  applyEditorAssistantThinking,
  clearEditorAssistantPending,
  updateEditorAssistantItem,
} from "./editor-ai-assistant-state.js";
import { showNoticeBadge } from "./status-feedback.js";
import {
  applyEditorDerivedGlossaryEntry,
  buildEditorDerivedGlossaryContext,
  buildEditorGlossaryRevisionKey,
  editorDerivedGlossaryIsStale,
  resolveEditorDerivedGlossarySourceText,
  resolveReadyEditorDerivedGlossaryEntry,
} from "./editor-derived-glossary-state.js";
import {
  buildEditorAiTranslationGlossaryHints,
  buildEditorDerivedGlossaryModel,
} from "./editor-glossary-highlighting.js";
import { ensureEditorGlossaryReady } from "./editor-glossary-flow.js";
import { buildDerivedGlossaryTermInputs } from "./editor-derived-glossary-flow.js";
import { saveStoredEditorDerivedGlossaryEntryForChapter } from "./editor-derived-glossary-cache.js";
import { saveStoredEditorAssistantChapterData } from "./editor-ai-assistant-cache.js";
import { buildRowSourceContextWindow } from "./editor-ai-context-window.js";

const DEFAULT_ROW_CONTEXT_COUNT = 3;
const MAX_CONCORDANCE_HITS = 10;
const ASSISTANT_HISTORY_SOURCE_FILE_IMPORT = "file_import";
const ASSISTANT_HISTORY_SOURCE_AI_MODEL = "ai_model";
const ASSISTANT_HISTORY_SOURCE_CURRENT_USER = "current_user";
const ASSISTANT_HISTORY_SOURCE_OTHER_USER = "other_user";
const ASSISTANT_HISTORY_SOURCE_UNKNOWN = "unknown";

function renderAssistantSidebar(render) {
  render?.({ scope: "translate-sidebar" });
}

export function scrollAssistantTranscriptToBottom(root = globalThis.document) {
  const transcript = root?.querySelector?.(".assistant-transcript");
  if (!transcript || typeof transcript.scrollTop !== "number") {
    return false;
  }

  const scrollHeight = Number(transcript.scrollHeight);
  if (!Number.isFinite(scrollHeight)) {
    return false;
  }

  transcript.scrollTop = scrollHeight;
  return true;
}

export function scheduleAssistantTranscriptScrollToBottom() {
  if (!globalThis.document) {
    return;
  }

  void waitForNextPaint().then(() => {
    scrollAssistantTranscriptToBottom();
  });
}

function renderAssistantSidebarAtBottom(render) {
  renderAssistantSidebar(render);
  scheduleAssistantTranscriptScrollToBottom();
}

function maybeInstallationPayload() {
  const installationId = selectedProjectsTeamInstallationId();
  return installationId === null ? {} : { installationId };
}

function withSelectedInstallation(request = {}) {
  const installationId = selectedProjectsTeamInstallationId();
  return installationId === null ? request : { ...request, installationId };
}

function errorMeansMissingAiKey(message) {
  const normalizedMessage = String(message ?? "").trim().toLowerCase();
  return (
    normalizedMessage.includes("api key is saved yet")
    || normalizedMessage.includes("save one first")
  );
}

function readRowFieldText(row, languageCode) {
  if (!languageCode) {
    return "";
  }

  return typeof row?.fields?.[languageCode] === "string"
    ? row.fields[languageCode]
    : String(row?.fields?.[languageCode] ?? "");
}

function normalizeAssistantHistoryIdentity(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function authorLoginFromAssistantHistoryEntry(entry) {
  const explicitLogin = normalizeAssistantHistoryIdentity(entry?.authorLogin);
  if (explicitLogin) {
    return explicitLogin;
  }

  const email = normalizeAssistantHistoryIdentity(entry?.authorEmail);
  const [localPart, domain] = email.split("@");
  if (!localPart || domain !== "users.noreply.github.com") {
    return "";
  }

  return localPart.includes("+")
    ? localPart.slice(localPart.lastIndexOf("+") + 1).trim()
    : localPart.trim();
}

function assistantHistoryAuthorType(entry, currentUserLogin) {
  const currentLogin = normalizeAssistantHistoryIdentity(currentUserLogin);
  const authorLogin = authorLoginFromAssistantHistoryEntry(entry);
  const authorName = normalizeAssistantHistoryIdentity(entry?.authorName);
  if (currentLogin && (authorLogin === currentLogin || authorName === currentLogin)) {
    return ASSISTANT_HISTORY_SOURCE_CURRENT_USER;
  }
  if (authorLogin || authorName || String(entry?.authorEmail ?? "").trim()) {
    return ASSISTANT_HISTORY_SOURCE_OTHER_USER;
  }
  return ASSISTANT_HISTORY_SOURCE_UNKNOWN;
}

export function classifyEditorAssistantTargetHistoryEntry(entry, currentUserLogin) {
  const operationType = normalizeAssistantHistoryIdentity(entry?.operationType);
  const aiModel = String(entry?.aiModel ?? "").trim();
  const authorType = assistantHistoryAuthorType(entry, currentUserLogin);

  if (operationType === "import") {
    return {
      sourceType: ASSISTANT_HISTORY_SOURCE_FILE_IMPORT,
      sourceLabel: "file_import",
      authorType,
    };
  }

  if (aiModel || operationType.startsWith("ai-")) {
    return {
      sourceType: ASSISTANT_HISTORY_SOURCE_AI_MODEL,
      sourceLabel: formatAiHistoryModelLabel(aiModel) || aiModel || "ai_model",
      authorType,
    };
  }

  if (authorType === ASSISTANT_HISTORY_SOURCE_CURRENT_USER) {
    return {
      sourceType: ASSISTANT_HISTORY_SOURCE_CURRENT_USER,
      sourceLabel: "current_user",
      authorType,
    };
  }

  if (authorType === ASSISTANT_HISTORY_SOURCE_OTHER_USER) {
    return {
      sourceType: ASSISTANT_HISTORY_SOURCE_OTHER_USER,
      sourceLabel: "other_user",
      authorType,
    };
  }

  return {
    sourceType: ASSISTANT_HISTORY_SOURCE_UNKNOWN,
    sourceLabel: "unknown",
    authorType,
  };
}

function assistantHistoryEntryText(entry) {
  return String(entry?.plainText ?? entry?.text ?? "");
}

function assistantHistoryEntryIdentity(entry) {
  return authorLoginFromAssistantHistoryEntry(entry)
    || normalizeAssistantHistoryIdentity(entry?.authorEmail)
    || normalizeAssistantHistoryIdentity(entry?.authorName);
}

function assistantHistoryCollapseKey(entry, classification) {
  switch (classification.sourceType) {
    case ASSISTANT_HISTORY_SOURCE_CURRENT_USER:
      return ASSISTANT_HISTORY_SOURCE_CURRENT_USER;
    case ASSISTANT_HISTORY_SOURCE_OTHER_USER:
      return [
        ASSISTANT_HISTORY_SOURCE_OTHER_USER,
        assistantHistoryEntryIdentity(entry) || "unknown",
      ].join(":");
    case ASSISTANT_HISTORY_SOURCE_AI_MODEL:
      return [
        ASSISTANT_HISTORY_SOURCE_AI_MODEL,
        normalizeAssistantHistoryIdentity(entry?.aiModel)
          || normalizeAssistantHistoryIdentity(classification.sourceLabel)
          || "ai_model",
      ].join(":");
    case ASSISTANT_HISTORY_SOURCE_FILE_IMPORT:
      return ASSISTANT_HISTORY_SOURCE_FILE_IMPORT;
    default:
      return [
        ASSISTANT_HISTORY_SOURCE_UNKNOWN,
        assistantHistoryEntryIdentity(entry) || "unknown",
      ].join(":");
  }
}

function createAssistantTargetHistoryFallback(context, sourceLabel = "current_editor_text") {
  const text = String(context?.targetText ?? "");
  if (!text.trim()) {
    return [];
  }

  return [{
    revisionNumber: 1,
    sourceType: ASSISTANT_HISTORY_SOURCE_UNKNOWN,
    sourceLabel,
    authorType: ASSISTANT_HISTORY_SOURCE_UNKNOWN,
    authorName: "",
    authorLogin: "",
    authorEmail: "",
    operationType: "",
    aiModel: "",
    committedAt: "",
    text,
  }];
}

export function buildEditorAssistantTargetLanguageHistory(entries, context, currentUserLogin) {
  const newestFirstEntries = Array.isArray(entries) ? entries : [];
  const oldestFirstEntries = newestFirstEntries.slice().reverse();
  if (oldestFirstEntries.length === 0) {
    return createAssistantTargetHistoryFallback(context);
  }

  const currentText = String(context?.targetText ?? "");
  const latestCommittedText = assistantHistoryEntryText(oldestFirstEntries.at(-1));
  const entriesWithDraft = [...oldestFirstEntries];
  if (currentText !== latestCommittedText) {
    const currentLogin = normalizeAssistantHistoryIdentity(currentUserLogin);
    entriesWithDraft.push({
      authorName: currentLogin,
      authorLogin: currentLogin,
      authorEmail: "",
      operationType: "working-draft",
      aiModel: "",
      committedAt: "",
      text: currentText,
    });
  }

  const collapsedEntries = [];
  for (const entry of entriesWithDraft) {
    const classification = classifyEditorAssistantTargetHistoryEntry(entry, currentUserLogin);
    const collapseKey = assistantHistoryCollapseKey(entry, classification);
    const historyEntry = {
      collapseKey,
      ...classification,
      authorName: String(entry?.authorName ?? "").trim(),
      authorLogin: authorLoginFromAssistantHistoryEntry(entry),
      authorEmail: String(entry?.authorEmail ?? "").trim(),
      operationType: String(entry?.operationType ?? "").trim(),
      aiModel: String(entry?.aiModel ?? "").trim(),
      committedAt: String(entry?.committedAt ?? "").trim(),
      text: assistantHistoryEntryText(entry),
    };
    if (collapsedEntries.at(-1)?.collapseKey === collapseKey) {
      collapsedEntries[collapsedEntries.length - 1] = historyEntry;
    } else {
      collapsedEntries.push(historyEntry);
    }
  }

  return collapsedEntries.map(({ collapseKey: _collapseKey, ...entry }, index) => ({
    revisionNumber: index + 1,
    ...entry,
  }));
}

export async function loadAssistantTargetLanguageHistory(context) {
  const fallback = createAssistantTargetHistoryFallback(context);
  const team = selectedProjectsTeam();
  const chapterContext = findChapterContextById(context?.chapterId);
  if (!Number.isFinite(team?.installationId) || !chapterContext?.project?.name) {
    return fallback;
  }

  try {
    const payload = await invoke("load_gtms_editor_field_history", {
      input: {
        installationId: team.installationId,
        projectId: chapterContext.project.id,
        repoName: chapterContext.project.name,
        chapterId: context.chapterId,
        rowId: context.rowId,
        languageCode: context.targetLanguageCode,
      },
    });

    return buildEditorAssistantTargetLanguageHistory(
      payload?.entries,
      context,
      state.auth?.session?.login,
    );
  } catch {
    return fallback;
  }
}

function normalizeLanguageLabel(language, fallbackCode = "") {
  const name = typeof language?.name === "string" ? language.name.trim() : "";
  return name || fallbackCode;
}

export function buildEditorAssistantAlternateLanguageTexts(
  row,
  languages,
  sourceLanguageCode,
  targetLanguageCode,
) {
  const normalizedSourceLanguageCode =
    typeof sourceLanguageCode === "string" ? sourceLanguageCode.trim() : "";
  const normalizedTargetLanguageCode =
    typeof targetLanguageCode === "string" ? targetLanguageCode.trim() : "";

  return (Array.isArray(languages) ? languages : [])
    .map((language) => {
      const languageCode = typeof language?.code === "string" ? language.code.trim() : "";
      return {
        languageCode,
        languageLabel: normalizeLanguageLabel(language, languageCode),
        text: readRowFieldText(row, languageCode),
      };
    })
    .filter((entry) =>
      entry.languageCode
      && entry.text.trim()
      && entry.languageCode !== normalizedSourceLanguageCode
      && entry.languageCode !== normalizedTargetLanguageCode
    );
}

function buildCurrentDerivedGlossaryContext(context, glossaryState, glossarySourceLanguageCode) {
  const currentGlossarySourceText = readRowFieldText(context.row, glossarySourceLanguageCode);
  return buildEditorDerivedGlossaryContext({
    translationSourceLanguageCode: context.sourceLanguageCode,
    glossarySourceLanguageCode,
    targetLanguageCode: context.targetLanguageCode,
    translationSourceText: context.sourceText,
    glossarySourceText: currentGlossarySourceText,
    glossarySourceTextOrigin: currentGlossarySourceText.trim() ? "row" : "generated",
    glossaryRevisionKey: buildEditorGlossaryRevisionKey(glossaryState),
  });
}

function assistantConfigRender(render) {
  return (options = null) => {
    if (!render) {
      return;
    }

    if (options?.scope === "translate-sidebar" || options?.scope === "translate-body") {
      render(options);
      return;
    }

    render({ scope: "translate-sidebar" });
  };
}

function assistantRequestMatches(chapterId, threadKey, requestKey) {
  const assistant = normalizeEditorAssistantState(state.editorChapter?.assistant);
  return (
    state.editorChapter?.chapterId === chapterId
    && assistant.activeThreadKey === threadKey
    && assistant.requestKey === requestKey
  );
}

function persistAssistantState(chapterState = state.editorChapter) {
  const team = selectedProjectsTeam();
  if (!team || !chapterState?.projectId || !chapterState?.chapterId) {
    return;
  }

  saveStoredEditorAssistantChapterData(
    team,
    chapterState.projectId,
    chapterState.chapterId,
    chapterState.assistant,
  );
}

function currentAssistantContext(chapterState = state.editorChapter, overrides = {}) {
  if (!chapterState?.chapterId || !chapterState?.activeRowId) {
    return null;
  }

  const row = srtLinguisticRow(findEditorRowById(chapterState.activeRowId, chapterState), chapterState);
  if (!row) {
    return null;
  }

  const translateLanguages = resolveEditorAiTranslateLanguages(chapterState);
  const languages = Array.isArray(chapterState.languages) ? chapterState.languages : [];
  const sourceLanguageCode =
    typeof overrides.sourceLanguageCode === "string" && overrides.sourceLanguageCode.trim()
      ? overrides.sourceLanguageCode.trim()
      : translateLanguages.sourceLanguageCode;
  const targetLanguageCode =
    typeof overrides.targetLanguageCode === "string" && overrides.targetLanguageCode.trim()
      ? overrides.targetLanguageCode.trim()
      : translateLanguages.targetLanguageCode;
  const sourceLanguage = languages.find((language) => language.code === sourceLanguageCode) ?? null;
  const targetLanguage = languages.find((language) => language.code === targetLanguageCode) ?? null;
  if (!sourceLanguage || !targetLanguage) {
    return null;
  }

  const sourceText = readRowFieldText(row, sourceLanguageCode);
  const targetText = readRowFieldText(row, targetLanguageCode);
  const threadKey = buildEditorAssistantThreadKey(row.rowId, sourceLanguageCode, targetLanguageCode);

  return {
    chapterState,
    chapterId: chapterState.chapterId,
    projectId: chapterState.projectId,
    row,
    rowId: row.rowId,
    threadKey,
    sourceLanguageCode,
    targetLanguageCode,
    sourceLanguage,
    targetLanguage,
    sourceLanguageLabel: normalizeLanguageLabel(sourceLanguage, sourceLanguageCode),
    targetLanguageLabel: normalizeLanguageLabel(targetLanguage, targetLanguageCode),
    sourceText,
    targetText,
    targetFootnotes: editorFootnotesForAiReview(row.footnotes?.[targetLanguageCode]),
    targetImageCaption: row.imageCaptions?.[targetLanguageCode] ?? "",
    sourceFootnote: editorFootnotesPlainText(row.footnotes?.[sourceLanguageCode]),
    sourceImageCaption: row.imageCaptions?.[sourceLanguageCode] ?? "",
    alternateLanguageTexts: buildEditorAssistantAlternateLanguageTexts(
      row,
      languages,
      sourceLanguageCode,
      targetLanguageCode,
    ),
  };
}

function updateActiveAssistantThreadKey() {
  const context = currentAssistantContext();
  if (!context?.threadKey) {
    return;
  }

  state.editorChapter = applyEditorAssistantActiveThreadKey(
    state.editorChapter,
    context.threadKey,
  );
}

function normalizeForSearch(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFKC");
}

function resolveMentionedLanguage(phrase, languages, preferredCodes = []) {
  const normalizedPhrase = normalizeForSearch(phrase);
  if (!normalizedPhrase) {
    return null;
  }

  const rankedLanguages = [
    ...preferredCodes
      .map((code) => languages.find((language) => language.code === code))
      .filter(Boolean),
    ...languages.filter((language) => !preferredCodes.includes(language.code)),
  ];

  for (const language of rankedLanguages) {
    const code = normalizeForSearch(language?.code);
    const name = normalizeForSearch(language?.name);
    if (normalizedPhrase === code || normalizedPhrase === name) {
      return language;
    }
  }

  for (const language of rankedLanguages) {
    const code = normalizeForSearch(language?.code);
    const name = normalizeForSearch(language?.name);
    if (
      (code && normalizedPhrase.includes(code))
      || (name && normalizedPhrase.includes(name))
    ) {
      return language;
    }
  }

  return null;
}

function createToolEvent(text, summary = text) {
  return {
    id: createEditorAssistantItemId(),
    type: "tool-event",
    createdAt: new Date().toISOString(),
    text,
    summary,
  };
}

function createAssistantUserMessage(message, context) {
  return {
    id: createEditorAssistantItemId(),
    type: "user-message",
    createdAt: new Date().toISOString(),
    text: message,
    summary: message,
    sourceLanguageCode: context?.sourceLanguageCode ?? null,
    targetLanguageCode: context?.targetLanguageCode ?? null,
  };
}

function createAssistantMessage(payload, context) {
  return {
    id: createEditorAssistantItemId(),
    type: "assistant-message",
    createdAt: new Date().toISOString(),
    text: payload.assistantText,
    summary: payload.assistantText,
    sourceLanguageCode: context?.sourceLanguageCode ?? null,
    targetLanguageCode: context?.targetLanguageCode ?? null,
    promptText: payload.promptText ?? "",
    details: payload.details ?? {},
  };
}

function createAssistantErrorMessage(payload, context) {
  return {
    id: createEditorAssistantItemId(),
    type: "assistant-error",
    createdAt: new Date().toISOString(),
    text: payload.errorText,
    summary: payload.errorText,
    sourceLanguageCode: context?.sourceLanguageCode ?? null,
    targetLanguageCode: context?.targetLanguageCode ?? null,
    promptText: payload.promptText ?? "",
    details: payload.details ?? {},
  };
}

function removeDraftTextFromAssistantText(assistantText, draftText) {
  const text = typeof assistantText === "string" ? assistantText.trim() : "";
  const draft = typeof draftText === "string" ? draftText.trim() : "";
  if (!text || !draft) {
    return text;
  }

  if (text === draft) {
    return "";
  }

  if (text.includes(draft)) {
    return text.replace(draft, "").trim();
  }

  const escapedDraft = draft.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const whitespaceFlexibleDraft = escapedDraft.replace(/\s+/g, "\\s+");
  return text.replace(new RegExp(whitespaceFlexibleDraft), "").trim();
}

function createAssistantTurnMessage(payload, context) {
  const draftTranslationText = typeof payload.draftTranslationText === "string"
    ? payload.draftTranslationText.trim()
    : "";
  const draftTranslationFootnotes = normalizeEditorAssistantDraftFootnotes(payload.draftTranslationFootnotes);
  const draftTranslationImageCaption = typeof payload.draftTranslationImageCaption === "string"
    ? payload.draftTranslationImageCaption.trim()
    : "";
  const draftTexts = [
    draftTranslationText,
    ...draftTranslationFootnotes.map((entry) => entry.text),
    draftTranslationImageCaption,
  ];
  if (!draftTexts.some(Boolean)) {
    return createAssistantMessage(payload, context);
  }

  return {
    id: createEditorAssistantItemId(),
    type: "draft-translation",
    createdAt: new Date().toISOString(),
    text: draftTexts.reduce(removeDraftTextFromAssistantText, payload.assistantText),
    summary: "Draft translation",
    sourceLanguageCode: context?.sourceLanguageCode ?? null,
    targetLanguageCode: context?.targetLanguageCode ?? null,
    promptText: payload.promptText ?? "",
    draftTranslationText,
    draftTranslationFootnotes,
    draftTranslationImageCaption,
    details: {
      ...payload.details,
      // Captions from the Translate action only fill empty fields.
      ...(draftTranslationImageCaption ? { replaceExistingCaption: true } : {}),
    },
  };
}

const ASSISTANT_MALFORMED_RESPONSE_ERROR_PREFIX = "AI_ASSISTANT_MALFORMED_RESPONSE_JSON:";

function parseAssistantTurnError(error) {
  const messageText = error instanceof Error ? error.message : String(error);
  const prefixIndex = messageText.indexOf(ASSISTANT_MALFORMED_RESPONSE_ERROR_PREFIX);
  if (prefixIndex < 0) {
    return {
      messageText,
      rawModelResponse: "",
      promptText: "",
    };
  }

  const jsonText = messageText.slice(prefixIndex + ASSISTANT_MALFORMED_RESPONSE_ERROR_PREFIX.length);
  try {
    const payload = JSON.parse(jsonText);
    return {
      messageText:
        typeof payload?.message === "string" && payload.message.trim()
          ? payload.message.trim()
          : "The AI assistant returned a malformed response.",
      rawModelResponse: typeof payload?.rawResponse === "string" ? payload.rawResponse : "",
      promptText: typeof payload?.promptText === "string" ? payload.promptText : "",
    };
  } catch {
    return {
      messageText: "The AI assistant returned a malformed response.",
      rawModelResponse: jsonText,
      promptText: "",
    };
  }
}

function fallbackAssistantErrorDetails(context, providerId, modelId) {
  return {
    kind: "chat",
    providerId,
    modelId,
    rowId: context?.rowId ?? "",
    sourceLanguageCode: context?.sourceLanguageCode ?? "",
    targetLanguageCode: context?.targetLanguageCode ?? "",
    sourceLanguageLabel: context?.sourceLanguageLabel ?? "",
    targetLanguageLabel: context?.targetLanguageLabel ?? "",
    sourceText: context?.sourceText ?? "",
    targetText: context?.targetText ?? "",
    targetLanguageHistory: [],
    rowWindow: [],
    glossaryHints: [],
    concordanceHits: [],
    documentDigest: "",
  };
}

function createApplyResultMessage(text, context) {
  return {
    id: createEditorAssistantItemId(),
    type: "apply-result",
    createdAt: new Date().toISOString(),
    text,
    summary: text,
    sourceLanguageCode: context?.sourceLanguageCode ?? null,
    targetLanguageCode: context?.targetLanguageCode ?? null,
  };
}

function buildAssistantTranscriptEntries(thread, options = {}) {
  const items = Array.isArray(thread?.items) ? thread.items : [];
  const excludedIds = new Set(Array.isArray(options.excludeItemIds) ? options.excludeItemIds : []);
  return items
    .filter((item) => !excludedIds.has(item?.id))
    .map((item) => {
      if (item.type === "user-message") {
        return {
          role: "user",
          text: item.text,
        };
      }

      if (item.type === "tool-event") {
        return {
          role: "tool",
          text: item.text,
        };
      }

      const parts = [item.text];
      if (item.type === "draft-translation") {
        if (item.draftTranslationText) parts.push(`Draft translation:\n${item.draftTranslationText}`);
        if (item.draftTranslationFootnote) parts.push(`Draft footnote:\n${item.draftTranslationFootnote}`);
        for (const { marker, text } of item.draftTranslationFootnotes ?? []) {
          parts.push(`Draft footnote [${marker}]:\n${text}`);
        }
        if (item.draftTranslationImageCaption) {
          parts.push(`Draft image caption:\n${item.draftTranslationImageCaption}`);
        }
      }
      return {
        role: "assistant",
        text: parts.filter(Boolean).join("\n").trim(),
      };
    })
    .filter((entry) => entry.text.trim().length > 0);
}

function computeStableHash(input) {
  let hash = 2166136261;
  const text = String(input ?? "");
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${hash >>> 0}`;
}

function buildDocumentRevisionKey(chapterState, sourceLanguageCode) {
  const glossaryRevisionKey = buildEditorGlossaryRevisionKey(chapterState?.glossary);
  const rows = Array.isArray(chapterState?.rows) ? chapterState.rows : [];
  return computeStableHash(
    rows
      .map((row) => `${row?.rowId ?? ""}:${readRowFieldText(row, sourceLanguageCode)}`)
      .join("\n\u241E")
      + `::${glossaryRevisionKey}`,
  );
}

function summarizeRowsForDigest(rows, sourceLanguageCode, limit = 15000) {
  let output = "";
  for (const row of Array.isArray(rows) ? rows : []) {
    const text = readRowFieldText(row, sourceLanguageCode).trim();
    if (!text) {
      continue;
    }

    const nextChunk = `${row.rowId}: ${text}\n`;
    if (output.length + nextChunk.length > limit) {
      break;
    }
    output += nextChunk;
  }
  return output.trim();
}

function resolveDocumentDigest(chapterState, sourceLanguageCode) {
  const revisionKey = buildDocumentRevisionKey(chapterState, sourceLanguageCode);
  const assistant = normalizeEditorAssistantState(chapterState?.assistant);
  const existingDigest = assistant.chapterArtifacts.documentDigestsBySourceLanguage?.[sourceLanguageCode];
  if (existingDigest?.revisionKey === revisionKey && existingDigest.summary.trim()) {
    return {
      digest: existingDigest,
      needsRefresh: false,
    };
  }

  return {
    digest: existingDigest ?? null,
    needsRefresh: true,
    revisionKey,
  };
}

function resolveRowIndex(rows, rowId) {
  return (Array.isArray(rows) ? rows : []).findIndex((row) => row?.rowId === rowId);
}

function buildAssistantSummaryRowWindow(
  chapterState,
  rowId,
  sourceLanguageCode,
  targetLanguageCode,
  rowCount,
) {
  const rows = Array.isArray(chapterState?.rows) ? chapterState.rows : [];
  const rowIndex = resolveRowIndex(rows, rowId);
  if (rowIndex < 0) {
    return [];
  }

  const count = Math.max(1, rowCount);
  const startIndex = Math.max(0, rowIndex - count + 1);
  return rows.slice(startIndex, rowIndex + 1).map((row) => ({
    rowId: row.rowId,
    sourceText: readRowFieldText(row, sourceLanguageCode),
    targetText: readRowFieldText(row, targetLanguageCode),
  }));
}

function buildConcordanceHits(chapterState, sourceLanguageCode, targetLanguageCode, term) {
  const normalizedTerm = normalizeForSearch(term);
  if (!normalizedTerm) {
    return [];
  }

  return (Array.isArray(chapterState?.rows) ? chapterState.rows : [])
    .filter((row) => normalizeForSearch(readRowFieldText(row, sourceLanguageCode)).includes(normalizedTerm))
    .slice(0, MAX_CONCORDANCE_HITS)
    .map((row) => ({
      rowId: row.rowId,
      sourceSnippet: readRowFieldText(row, sourceLanguageCode),
      targetSnippet: readRowFieldText(row, targetLanguageCode),
    }));
}

function translationIntentRegex(message) {
  const normalizedMessage = String(message ?? "").trim();
  return {
    retranslateWithContext: /(?:read\s+the\s+previous(?:\s+(\d+))?\s+rows?.*translate again|translate again.*previous(?:\s+(\d+))?\s+rows?)/i.exec(normalizedMessage),
    literal: /\btranslate more literally\b/i.test(normalizedMessage),
    natural: /\b(refine|make|rewrite).*\bmore natural\b|\bsound more natural\b/i.test(normalizedMessage),
    sourceOverride: /\btranslate from\s+(.+?)\s+to\s+(.+?)\s+instead of translating from\s+(.+?)(?:[.!?]|$)/i.exec(normalizedMessage),
    summarizeDocument: /\b(read|summarize|summary).*\b(entire|whole)\s+document\b|\bdocument\b.*\bsummar/i.test(normalizedMessage),
    summarizeRows: /\bsummar(?:ize|y).*(?:last|previous)\s*(\d+)?\s*rows?\b/i.exec(normalizedMessage),
    concordance: /\bword\s+(.+?)\s+is used in the document\b|\bhow\s+the\s+word\s+(.+?)\s+is used\b/i.exec(normalizedMessage),
    explainMeaning: /\bexplain\b.*\bmeaning\b|\bwhat does .* mean\b/i.test(normalizedMessage),
  };
}

function classifyAssistantIntent(message, context) {
  const matches = translationIntentRegex(message);
  const result = {
    kind: "chat",
    toolEvents: [],
    sourceLanguageCode: context.sourceLanguageCode,
    targetLanguageCode: context.targetLanguageCode,
    rowWindow: [],
    includeDocumentDigest: false,
    documentText: "",
    concordanceHits: [],
    sourceOverrideLabel: "",
    summary: "",
  };

  if (matches.sourceOverride) {
    const languages = Array.isArray(context.chapterState?.languages) ? context.chapterState.languages : [];
    const sourceLanguage = resolveMentionedLanguage(matches.sourceOverride[1], languages, [context.sourceLanguageCode]);
    const targetLanguage = resolveMentionedLanguage(matches.sourceOverride[2], languages, [context.targetLanguageCode]);
    if (sourceLanguage?.code && targetLanguage?.code && sourceLanguage.code !== targetLanguage.code) {
      result.kind = "translate_refinement";
      result.sourceLanguageCode = sourceLanguage.code;
      result.targetLanguageCode = targetLanguage.code;
      result.toolEvents.push(
        createToolEvent(
          `Switched translation direction to ${normalizeLanguageLabel(sourceLanguage, sourceLanguage.code)} -> ${normalizeLanguageLabel(targetLanguage, targetLanguage.code)}.`,
        ),
      );
      return result;
    }
  }

  if (matches.retranslateWithContext) {
    result.kind = "translate_refinement";
    result.toolEvents.push(
      createToolEvent(
        `Prepared source context around the active row.`,
      ),
    );
    return result;
  }

  if (matches.literal) {
    result.kind = "translate_refinement";
    return result;
  }

  if (matches.natural) {
    result.kind = "translate_refinement";
    return result;
  }

  if (matches.summarizeDocument) {
    result.includeDocumentDigest = true;
    result.documentText = summarizeRowsForDigest(
      context.chapterState?.rows,
      context.sourceLanguageCode,
    );
    result.toolEvents.push(
      createToolEvent("Read the current document to build or reuse a chapter digest."),
    );
    return result;
  }

  if (matches.summarizeRows) {
    const count = Number.parseInt(matches.summarizeRows[1] || "", 10);
    const rowCount = Number.isInteger(count) && count > 0 ? count : DEFAULT_ROW_CONTEXT_COUNT;
    result.rowWindow = buildAssistantSummaryRowWindow(
      context.chapterState,
      context.rowId,
      context.sourceLanguageCode,
      context.targetLanguageCode,
      rowCount,
    );
    result.toolEvents.push(createToolEvent(`Read the last ${rowCount} rows.`));
    return result;
  }

  if (matches.concordance) {
    const term = (matches.concordance[1] || matches.concordance[2] || "").trim().replace(/^["']|["']$/g, "");
    result.concordanceHits = buildConcordanceHits(
      context.chapterState,
      context.sourceLanguageCode,
      context.targetLanguageCode,
      term,
    );
    if (term) {
      result.toolEvents.push(
        createToolEvent(`Searched the current document for uses of "${term}".`),
      );
    }
    return result;
  }

  if (matches.explainMeaning) {
    return result;
  }

  return result;
}

async function resolveAssistantGlossaryHints(context, providerId, modelId, allowDerivedPreparation = false) {
  if (!context.sourceText.trim()) {
    return { glossaryHints: [], glossarySourceText: "" };
  }

  const glossaryState = await ensureEditorGlossaryReady(context.chapterState, context.chapterId);
  const glossaryModel = glossaryState?.matcherModel ?? null;
  const glossarySourceLanguageCode =
    typeof glossaryState?.sourceLanguage?.code === "string" && glossaryState.sourceLanguage.code.trim()
      ? glossaryState.sourceLanguage.code.trim()
      : typeof glossaryModel?.sourceLanguage?.code === "string" && glossaryModel.sourceLanguage.code.trim()
        ? glossaryModel.sourceLanguage.code.trim()
        : "";
  const glossaryTargetLanguageCode =
    typeof glossaryState?.targetLanguage?.code === "string" && glossaryState.targetLanguage.code.trim()
      ? glossaryState.targetLanguage.code.trim()
      : typeof glossaryModel?.targetLanguage?.code === "string" && glossaryModel.targetLanguage.code.trim()
        ? glossaryModel.targetLanguage.code.trim()
        : "";

  if (
    !glossarySourceLanguageCode
    || !glossaryTargetLanguageCode
    || glossaryTargetLanguageCode !== context.targetLanguageCode
  ) {
    return { glossaryHints: [], glossarySourceText: "" };
  }

  if (glossarySourceLanguageCode === context.sourceLanguageCode) {
    return {
      glossaryHints: buildEditorAiTranslationGlossaryHints(
        context.sourceText,
        context.sourceLanguageCode,
        context.targetLanguageCode,
        glossaryModel,
      ),
      glossarySourceText: context.sourceText,
    };
  }

  const cachedDerivedEntry = resolveReadyEditorDerivedGlossaryEntry(
    context.chapterState,
    context.rowId,
  );
  const derivedContext = buildCurrentDerivedGlossaryContext(
    context,
    glossaryState,
    glossarySourceLanguageCode,
  );
  const canUseCachedDerivedEntry =
    cachedDerivedEntry && !editorDerivedGlossaryIsStale(cachedDerivedEntry, derivedContext);
  if (canUseCachedDerivedEntry) {
    return {
      glossaryHints: buildEditorAiTranslationGlossaryHints(
        context.sourceText,
        context.sourceLanguageCode,
        context.targetLanguageCode,
        cachedDerivedEntry.matcherModel ?? null,
      ),
      glossarySourceText: cachedDerivedEntry.glossarySourceText,
    };
  }

  if (!allowDerivedPreparation) {
    return { glossaryHints: [], glossarySourceText: "" };
  }

  const glossaryTerms = buildDerivedGlossaryTermInputs(glossaryState);
  if (glossaryTerms.length === 0) {
    return { glossaryHints: [], glossarySourceText: "" };
  }

  const preparedGlossarySource = resolveEditorDerivedGlossarySourceText(
    context.row,
    context.sourceLanguageCode,
    glossarySourceLanguageCode,
  );
  const payload = await invoke("prepare_editor_ai_translated_glossary", {
    request: withSelectedInstallation({
      providerId,
      modelId,
      translationSourceText: context.sourceText,
      translationSourceLanguage: context.sourceLanguageLabel,
      glossarySourceLanguage: normalizeLanguageLabel(
        glossaryState?.sourceLanguage ?? glossaryModel?.sourceLanguage,
        glossarySourceLanguageCode,
      ),
      targetLanguage: context.targetLanguageLabel,
      glossarySourceText: preparedGlossarySource.glossarySourceText,
      glossaryTerms,
    }),
  });

  const glossarySourceText =
    typeof payload?.glossarySourceText === "string"
      ? payload.glossarySourceText
      : derivedContext.glossarySourceText;
  const entries = Array.isArray(payload?.entries) ? payload.entries : [];
  const derivedEntry = {
    status: "ready",
    error: "",
    requestKey: createEditorAssistantRequestKey("derived-glossary"),
    ...derivedContext,
    glossarySourceText,
    glossarySourceTextOrigin: preparedGlossarySource.glossarySourceTextOrigin === "row" ? "row" : "generated",
    entries,
    matcherModel: buildEditorDerivedGlossaryModel({
      sourceLanguage: context.sourceLanguage,
      targetLanguage: context.targetLanguage,
      entries,
      glossaryId: glossaryState?.glossaryId ?? null,
      repoName: glossaryState?.repoName ?? "",
      title: glossaryState?.title ?? "",
    }),
  };
  state.editorChapter = applyEditorDerivedGlossaryEntry(
    state.editorChapter,
    context.rowId,
    derivedEntry,
  );
  const team = selectedProjectsTeam();
  if (team && context.projectId) {
    saveStoredEditorDerivedGlossaryEntryForChapter(
      team,
      context.projectId,
      context.chapterId,
      context.rowId,
      derivedEntry,
    );
  }

  return {
    glossaryHints: buildEditorAiTranslationGlossaryHints(
      context.sourceText,
      context.sourceLanguageCode,
      context.targetLanguageCode,
      derivedEntry.matcherModel ?? null,
    ),
    glossarySourceText,
  };
}

function rowTextUpdatesSinceLastAssistantPrompt(thread, context) {
  if (thread?.hasPromptedRowTextSnapshot !== true) {
    return {};
  }

  return {
    ...(thread.lastPromptedSourceText !== context.sourceText
      ? { updatedSourceText: context.sourceText }
      : {}),
    ...(thread.lastPromptedTargetText !== context.targetText
      ? { updatedTargetText: context.targetText }
      : {}),
  };
}

function buildAssistantTurnRequestPayload(
  intent,
  message,
  context,
  thread,
  providerId,
  modelId,
  glossaryHints,
  documentDigest,
  options = {},
) {
  return withSelectedInstallation({
    providerId,
    modelId,
    kind: intent.kind,
    userMessage: message,
    transcript: buildAssistantTranscriptEntries(thread, {
      excludeItemIds: options.excludeItemIds,
    }),
    row: {
      rowId: context.rowId,
      sourceLanguageCode: context.sourceLanguageCode,
      sourceLanguageLabel: context.sourceLanguageLabel,
      sourceText: context.sourceText,
      targetLanguageCode: context.targetLanguageCode,
      targetLanguageLabel: context.targetLanguageLabel,
      targetText: context.targetText,
      targetFootnotes: context.targetFootnotes,
      targetImageCaption: context.targetImageCaption,
      sourceFootnote: context.sourceFootnote,
      sourceImageCaption: context.sourceImageCaption,
      ...rowTextUpdatesSinceLastAssistantPrompt(thread, context),
      alternateLanguageTexts: context.alternateLanguageTexts,
      targetLanguageHistory: Array.isArray(options.targetLanguageHistory)
        ? options.targetLanguageHistory
        : [],
    },
    rowWindow: buildRowSourceContextWindow(
      context.chapterState,
      context.rowId,
      context.sourceLanguageCode,
      context.targetLanguageCode,
    ),
    glossaryHints,
    documentDigest: documentDigest?.summary ?? "",
    documentRevisionKey: documentDigest?.revisionKey ?? "",
    concordanceHits: intent.concordanceHits,
    replyLanguageHint: "",
  });
}

function responseDetails(intent, context, providerId, modelId, requestPayload) {
  return {
    kind: intent.kind,
    providerId,
    modelId,
    rowId: context.rowId,
    sourceLanguageCode: context.sourceLanguageCode,
    targetLanguageCode: context.targetLanguageCode,
    sourceLanguageLabel: context.sourceLanguageLabel,
    targetLanguageLabel: context.targetLanguageLabel,
    sourceText: context.sourceText,
    targetText: context.targetText,
    targetLanguageHistory: requestPayload.row?.targetLanguageHistory ?? [],
    rowWindow: requestPayload.rowWindow ?? [],
    glossaryHints: requestPayload.glossaryHints ?? [],
    concordanceHits: requestPayload.concordanceHits ?? [],
    documentDigest: requestPayload.documentDigest ?? "",
  };
}

async function ensureAssistantProviderReady(render, providerId) {
  const configRender = assistantConfigRender(render);
  const usedStoredTeamActionPreferences = applyStoredSelectedTeamAiActionPreferences(configRender);
  try {
    await ensureSharedAiActionConfigurationLoaded(configRender);
  } catch (error) {
    if (selectedProjectsTeam()?.canDelete !== true && !usedStoredTeamActionPreferences) {
      throw error;
    }
  }
  const ensureKeyResult = await ensureSelectedTeamAiProviderReady(configRender, providerId);
  if (!ensureKeyResult?.ok) {
    openAiMissingKeyModal(providerId);
    render?.();
    return false;
  }

  return true;
}

export function updateEditorAssistantComposerDraft(nextValue) {
  state.editorChapter = applyEditorAssistantComposerDraft(state.editorChapter, nextValue);
  updateActiveAssistantThreadKey();
}

export async function runEditorAiAssistant(render) {
  if (state.offline?.isEnabled === true) {
    showNoticeBadge("This operation is not supported in offline mode", render);
    return;
  }

  updateActiveAssistantThreadKey();
  const message = normalizeEditorAssistantState(state.editorChapter?.assistant).composerDraft.trim();
  const baseContext = currentAssistantContext();
  if (!baseContext?.threadKey || !message) {
    return;
  }

  const userItem = createAssistantUserMessage(message, baseContext);
  state.editorChapter = appendEditorAssistantItems(
    state.editorChapter,
    baseContext.threadKey,
    [userItem],
    {
      rowId: baseContext.rowId,
      sourceLanguageCode: baseContext.sourceLanguageCode,
      targetLanguageCode: baseContext.targetLanguageCode,
    },
  );
  state.editorChapter = applyEditorAssistantComposerDraft(state.editorChapter, "");
  const requestKey = createEditorAssistantRequestKey(baseContext.threadKey);
  state.editorChapter = applyEditorAssistantPending(
    state.editorChapter,
    baseContext.threadKey,
    requestKey,
  );
  persistAssistantState();
  renderAssistantSidebarAtBottom(render);

  let providerIdForError = "";
  let modelIdForError = "";
  let intentForError = null;
  let contextForError = baseContext;
  let requestPayloadForError = null;

  try {
    const { providerId, modelId } = resolveAiActionProviderAndModel("discuss");
    providerIdForError = providerId;
    modelIdForError = modelId;
    if (!modelId) {
      throw new Error("Select a model for Discuss on the AI Settings page first.");
    }
    const providerReady = await ensureAssistantProviderReady(render, providerId);
    if (!providerReady) {
      state.editorChapter = clearEditorAssistantPending(
        state.editorChapter,
        baseContext.threadKey,
        requestKey,
      );
      persistAssistantState();
      return;
    }

    state.editorChapter = applyEditorAssistantThinking(
      state.editorChapter,
      baseContext.threadKey,
      requestKey,
    );
    persistAssistantState();
    renderAssistantSidebarAtBottom(render);

    const intent = classifyAssistantIntent(message, baseContext);
    intentForError = intent;
    const currentRequestItemIds = [
      userItem.id,
      ...intent.toolEvents.map((item) => item.id),
    ];
    if (intent.toolEvents.length > 0) {
      state.editorChapter = appendEditorAssistantItems(
        state.editorChapter,
        baseContext.threadKey,
        intent.toolEvents.map((item) => ({
          ...item,
          sourceLanguageCode: baseContext.sourceLanguageCode,
          targetLanguageCode: baseContext.targetLanguageCode,
        })),
        {
          rowId: baseContext.rowId,
          sourceLanguageCode: baseContext.sourceLanguageCode,
          targetLanguageCode: baseContext.targetLanguageCode,
        },
      );
      persistAssistantState();
      renderAssistantSidebarAtBottom(render);
    }

    const context = currentAssistantContext(state.editorChapter, {
      sourceLanguageCode: intent.sourceLanguageCode,
      targetLanguageCode: intent.targetLanguageCode,
    });
    contextForError = context ?? baseContext;
    if (!context?.threadKey) {
      throw new Error("Select both the source and target language before using AI Assistant.");
    }

    const glossaryResult = await resolveAssistantGlossaryHints(
      context,
      providerId,
      modelId,
      intent.kind === "translate_refinement",
    );
    const digestState = intent.includeDocumentDigest
      ? resolveDocumentDigest(state.editorChapter, context.sourceLanguageCode)
      : { digest: null, needsRefresh: false, revisionKey: "" };
    const documentDigest =
      digestState.needsRefresh && intent.includeDocumentDigest && intent.documentText.trim()
        ? {
          summary: intent.documentText,
          revisionKey: digestState.revisionKey,
        }
        : digestState.digest
          ? {
            summary: digestState.digest.summary,
            revisionKey: digestState.digest.revisionKey,
          }
          : null;
    const thread = currentEditorAssistantThread(state.editorChapter, context.threadKey);
    const targetLanguageHistory = await loadAssistantTargetLanguageHistory(context);
    const requestPayload = buildAssistantTurnRequestPayload(
      intent,
      message,
      context,
      thread,
      providerId,
      modelId,
      glossaryResult.glossaryHints,
      documentDigest,
      {
        excludeItemIds: currentRequestItemIds,
        targetLanguageHistory,
      },
    );
    requestPayloadForError = requestPayload;
    const payload = await invoke("run_ai_assistant_turn", {
      request: requestPayload,
      ...maybeInstallationPayload(),
    });

    if (!assistantRequestMatches(baseContext.chapterId, baseContext.threadKey, requestKey)) {
      return;
    }

    state.editorChapter = clearEditorAssistantPending(
      state.editorChapter,
      baseContext.threadKey,
      requestKey,
    );
    state.editorChapter = applyEditorAssistantPromptedRowTextSnapshot(
      state.editorChapter,
      context.threadKey,
      requestPayload.row?.sourceText ?? "",
      requestPayload.row?.targetText ?? "",
    );

    if (intent.includeDocumentDigest && payload?.assistantText && documentDigest?.revisionKey) {
      state.editorChapter = applyEditorAssistantDocumentDigest(
        state.editorChapter,
        context.sourceLanguageCode,
        {
          summary: payload.assistantText,
          revisionKey: documentDigest.revisionKey,
          createdAt: new Date().toISOString(),
        },
      );
    }

    const itemDetails = {
      ...responseDetails(intent, context, providerId, modelId, requestPayload),
      rawModelResponse: typeof payload?.rawResponse === "string" ? payload.rawResponse : "",
    };
    state.editorChapter = appendEditorAssistantItems(
      state.editorChapter,
      context.threadKey,
      [
        createAssistantTurnMessage({
          ...payload,
          assistantText: payload?.assistantText ?? "",
          details: itemDetails,
        }, context),
      ],
      {
        rowId: context.rowId,
        sourceLanguageCode: context.sourceLanguageCode,
        targetLanguageCode: context.targetLanguageCode,
      },
    );
    persistAssistantState();
    renderAssistantSidebarAtBottom(render);
  } catch (error) {
    const parsedError = parseAssistantTurnError(error);
    if (errorMeansMissingAiKey(parsedError.messageText)) {
      const { providerId } = resolveAiActionProviderAndModel("discuss");
      openAiMissingKeyModal(providerId);
      state.editorChapter = clearEditorAssistantPending(
        state.editorChapter,
        baseContext.threadKey,
        requestKey,
      );
      persistAssistantState();
      render?.();
      return;
    }

    if (!assistantRequestMatches(baseContext.chapterId, baseContext.threadKey, requestKey)) {
      return;
    }

    const errorContext = contextForError ?? baseContext;
    const errorDetails =
      intentForError && requestPayloadForError
        ? responseDetails(
          intentForError,
          errorContext,
          providerIdForError,
          modelIdForError,
          requestPayloadForError,
        )
        : fallbackAssistantErrorDetails(errorContext, providerIdForError, modelIdForError);
    if (parsedError.rawModelResponse) {
      errorDetails.rawModelResponse = parsedError.rawModelResponse;
    }

    state.editorChapter = clearEditorAssistantPending(
      state.editorChapter,
      baseContext.threadKey,
      requestKey,
    );
    state.editorChapter = appendEditorAssistantItems(
      state.editorChapter,
      baseContext.threadKey,
      [
        createAssistantErrorMessage({
          errorText: formatAiProviderActionError(
            providerIdForError,
            parsedError.messageText,
          ),
          promptText: parsedError.promptText,
          details: errorDetails,
        }, errorContext),
      ],
      {
        rowId: errorContext.rowId,
        sourceLanguageCode: errorContext.sourceLanguageCode,
        targetLanguageCode: errorContext.targetLanguageCode,
      },
    );
    persistAssistantState();
    renderAssistantSidebarAtBottom(render);
  }
}

function writeAssistantDraft(context, item, fields, selection, group, updateEditorRowFieldValue) {
  const code = context.targetLanguageCode;
  const applyBody = selection ? selection.field.kind === "field" : Boolean(item.draftTranslationText);
  const groupedBody = applyBody && group.length > 1;
  if (groupedBody) {
    let text = item.draftTranslationText;
    if (selection) {
      const parts = group.map((row) => row.rowId === selection.field.rowId ? selection.value : row.fields?.[code] ?? "");
      text = composeSrtGroupText(parts, context.row.srtTexts[code].markers);
    }
    updateSrtGroupDraft(context.rowId, code, text, { forceSave: true });
  } else if (applyBody) {
    updateEditorRowFieldValue(context.rowId, code, selection?.value ?? item.draftTranslationText);
  }
  for (const field of selection ? [selection.field] : fields) {
    if (field.kind === "field" || (field.fillOnly && field.before.trim())) continue;
    updateEditorRowFieldValue(field.rowId, code, selection?.value ?? field.after, field.kind, { marker: field.marker });
  }
  return groupedBody;
}

export async function applyEditorAssistantDraft(render, itemId, operations = {}, part = null) {
  const { updateEditorRowFieldValue, persistEditorRowOnBlur } = operations;
  if (
    !itemId
    || typeof updateEditorRowFieldValue !== "function"
    || typeof persistEditorRowOnBlur !== "function"
  ) {
    return;
  }

  const context = currentAssistantContext();
  if (!context?.threadKey) {
    return;
  }

  const thread = currentEditorAssistantThread(state.editorChapter, context.threadKey);
  const item = thread.items.find((entry) => entry.id === itemId && entry.type === "draft-translation");
  const footnoteDrafts = item?.draftTranslationFootnotes ?? [];
  if (
    !item || item.applyStatus === "applying"
    || !(item.draftTranslationText || item.draftTranslationFootnote
      || item.draftTranslationImageCaption || footnoteDrafts.length)
  ) {
    return;
  }

  const chapterMatches = () => state.editorChapter?.chapterId === context.chapterId
    && state.editorChapter?.projectId === context.projectId;
  const grouped = srtGroupingEnabled(context.chapterState);
  const group = grouped ? srtGroupForRow(state.editorChapter, context.rowId) : [];
  const srtText = context.row.srtTexts?.[context.targetLanguageCode];
  const fields = assistantDraftFields(item, context.rowId, {
    code: context.targetLanguageCode,
    text: context.targetText,
    footnotes: context.targetFootnotes,
    imageCaption: context.targetImageCaption,
    srtParts: srtText?.parts,
    srtMarkers: srtText?.markers,
  }, group);
  let selection = null;
  let complete = true;
  if (part) {
    if (part.threadKey !== context.threadKey || item.draftDiffHidden) return;
    const field = fields.find((entry) => entry.rowId === part.rowId && entry.kind === part.kind && entry.marker === part.marker);
    if (!field || field.invalidGroup || !assistantDraftFieldPending(field)) return;
    selection = resolveEditorDiffPart(field, part);
    if (!selection) return;
    complete = selection.value === field.after && !fields.some((other) => other !== field && assistantDraftFieldPending(other));
  }
  state.editorChapter = applyEditorAssistantItemApplying(
    state.editorChapter,
    context.threadKey,
    itemId,
  );
  renderAssistantSidebar(render);

  try {
    if (footnoteDrafts.length && !mergeEditorFootnoteCorrections(context.targetFootnotes, footnoteDrafts).ok) {
      throw new Error("The draft's footnote markers must match the current row. Ask the Assistant for a new draft.");
    }
    const expected = item.details?.srtGroupDraft;
    if (expected && !grouped) {
      throw new Error("Switch to Group fragments to apply this sentence draft.");
    }
    if (grouped) {
      if (pendingSrtGroupEdits(state.editorChapter, { rowIds: group.map((row) => row.rowId) }).length) {
        throw new Error("Save the sentence edits before applying this draft.");
      }
      if (expected && (group.map((row) => row.rowId).join(":") !== expected.memberRowIds.join(":")
        || srtGroupSnapshot(group) !== expected.captured)) {
        throw new Error("The sentence changed since this draft was created. Generate a new draft before applying.");
      }
    }
    const groupBodyEdited = writeAssistantDraft(context, item, fields, selection, group, updateEditorRowFieldValue);
    if (groupBodyEdited) render?.({ scope: "translate-body" });
    else renderEditorRowScoped(render, context.rowId, "assistant-draft-applied");
    renderAssistantSidebar(render);

    const saved = await persistEditorRowOnBlur(render, selection?.field.rowId ?? context.rowId, {
      commitMetadata: {
        operation: "ai-assistant-apply",
        aiModel: item.details?.modelId ?? "",
      },
      waitForDurable: false,
    });
    if (!chapterMatches()) return;
    if (saved === false) {
      throw new Error("The editor could not save this draft. Try applying it again.");
    }
    if (grouped && operations.flushDirtyEditorRows
      && !(await operations.flushDirtyEditorRows(render))) throw new Error("The sentence attachments could not be saved. Your draft is preserved; retry saving.");
    if (!chapterMatches()) return;

    state.editorChapter = applyEditorAssistantItemApplied(
      state.editorChapter,
      context.threadKey,
      itemId,
      complete,
    );
    if (expected && selection) {
      // Advance the snapshot by our edit alone. Concurrent changes to another
      // cue must still invalidate this draft on the next click.
      const { field, value } = selection;
      const captured = srtGroupSnapshot(group.map((row) => row.rowId === field.rowId
        ? applyEditorRowFieldValue(row, context.targetLanguageCode, value, field.kind, { marker: field.marker })
        : row));
      state.editorChapter = updateEditorAssistantItem(state.editorChapter, context.threadKey, itemId, (draft) => ({
        ...draft, details: { ...draft.details, srtGroupDraft: { ...expected, captured } },
      }));
    }
    if (complete) {
      state.editorChapter = appendEditorAssistantItems(
        state.editorChapter,
        context.threadKey,
        [createApplyResultMessage("Draft applied to the active row.", context)],
        {
          rowId: context.rowId,
          sourceLanguageCode: context.sourceLanguageCode,
          targetLanguageCode: context.targetLanguageCode,
        },
      );
    }
    persistAssistantState();
    renderAssistantSidebar(render);
    if (complete) showNoticeBadge("Assistant draft applied.", render);
  } catch (error) {
    if (!chapterMatches()) return;
    const message = error instanceof Error ? error.message : String(error);
    state.editorChapter = applyEditorAssistantItemApplyFailed(
      state.editorChapter,
      context.threadKey,
      itemId,
      message,
    );
    persistAssistantState();
    renderAssistantSidebar(render);
  }
}

export function toggleEditorAssistantDraftDiff(render, itemId) {
  if (!itemId) {
    return;
  }

  const context = currentAssistantContext();
  if (!context?.threadKey) {
    return;
  }

  state.editorChapter = updateEditorAssistantItem(
    state.editorChapter,
    context.threadKey,
    itemId,
    (item) => ({
      ...item,
      draftDiffHidden: item.draftDiffHidden !== true,
    }),
  );
  persistAssistantState();
  renderAssistantSidebar(render);
}

// Persists the current chapter's assistant state (translation logs, threads).
// Batch flows that log many rows pass `persist: false` to
// logEditorAssistantTranslation and call this once per batch: each persist
// clones and IPCs the whole cross-chapter assistant cache (measured ~100 ms
// per call on a 9 MB cache), which per row serialized the batch apply lane.
export function persistEditorAssistantState() {
  persistAssistantState();
}

export function logEditorAssistantTranslation(payload = {}, options = {}) {
  const threadKey = buildEditorAssistantThreadKey(
    payload.rowId,
    payload.sourceLanguageCode,
    payload.targetLanguageCode,
  );
  if (!threadKey || !state.editorChapter?.chapterId) {
    return;
  }

  state.editorChapter = appendEditorAssistantItems(
    state.editorChapter,
    threadKey,
    [{
      id: createEditorAssistantItemId(),
      type: "translation-log",
      createdAt: new Date().toISOString(),
      text: payload.summary ?? "Translation applied.",
      summary: payload.summary ?? "Translation applied.",
      sourceLanguageCode: payload.sourceLanguageCode ?? null,
      targetLanguageCode: payload.targetLanguageCode ?? null,
      promptText: payload.promptText ?? "",
      details: {
        providerId: payload.providerId ?? "",
        modelId: payload.modelId ?? "",
        sourceLanguageLabel: payload.sourceLanguageLabel ?? "",
        targetLanguageLabel: payload.targetLanguageLabel ?? "",
        sourceText: payload.sourceText ?? "",
        glossarySourceText: payload.glossarySourceText ?? "",
        glossaryHints: payload.glossaryHints ?? [],
        translatedText: payload.translatedText ?? "",
        appliedText: payload.appliedText ?? "",
      },
    }],
    {
      rowId: payload.rowId,
      sourceLanguageCode: payload.sourceLanguageCode,
      targetLanguageCode: payload.targetLanguageCode,
    },
  );
  if (options.persist !== false) {
    persistAssistantState();
  }
}

export function logEditorAssistantTranslationDraft(payload = {}) {
  const threadKey = buildEditorAssistantThreadKey(
    payload.rowId,
    payload.sourceLanguageCode,
    payload.targetLanguageCode,
  );
  if (!threadKey || !state.editorChapter?.chapterId) {
    return;
  }

  state.editorChapter = appendEditorAssistantItems(
    state.editorChapter,
    threadKey,
    [{
      id: createEditorAssistantItemId(),
      type: "draft-translation",
      createdAt: new Date().toISOString(),
      text: payload.assistantText ?? "Review this draft translation, refine it in chat, or apply it to the active row.",
      summary: payload.summary ?? "Draft translation",
      sourceLanguageCode: payload.sourceLanguageCode ?? null,
      targetLanguageCode: payload.targetLanguageCode ?? null,
      promptText: payload.promptText ?? "",
      draftTranslationText: payload.draftTranslationText ?? "",
      draftTranslationFootnote: payload.draftTranslationFootnote ?? "",
      draftTranslationImageCaption: payload.draftTranslationImageCaption ?? "",
      details: {
        kind: "translate_refinement",
        ...(payload.srtGroupDraft ? { srtGroupDraft: payload.srtGroupDraft } : {}),
        providerId: payload.providerId ?? "",
        modelId: payload.modelId ?? "",
        sourceLanguageCode: payload.sourceLanguageCode ?? "",
        targetLanguageCode: payload.targetLanguageCode ?? "",
        sourceLanguageLabel: payload.sourceLanguageLabel ?? "",
        targetLanguageLabel: payload.targetLanguageLabel ?? "",
        sourceText: payload.sourceText ?? "",
        targetText: payload.targetText ?? "",
        glossarySourceText: payload.glossarySourceText ?? "",
        glossaryHints: payload.glossaryHints ?? [],
      },
    }],
    {
      rowId: payload.rowId,
      sourceLanguageCode: payload.sourceLanguageCode,
      targetLanguageCode: payload.targetLanguageCode,
    },
  );
  persistAssistantState();
}
