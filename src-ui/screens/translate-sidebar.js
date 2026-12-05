import {
  resolveVisibleAiTranslateActions,
} from "../app/ai-action-config.js";
import {
  buildEditorAssistantThreadKey,
  currentEditorAssistantThread,
  normalizeEditorAssistantState,
} from "../app/editor-ai-assistant-state.js";
import {
  getAiProviderActionLabel,
  getAiProviderIconUrl,
} from "../app/ai-provider-config.js";
import { resolveVisibleEditorAiTranslateAction } from "../app/editor-ai-translate-state.js";
import {
  escapeHtml,
  loadingSpinnerKeyAttribute,
  renderFlowArrowIcon,
  renderInlineStateBox,
  secondaryButton,
  textAction,
  tooltipAttributes,
} from "../lib/ui.js";
import { normalizeEditorSidebarTab } from "../app/editor-comments.js";
import { normalizeEditorFootnotes } from "../app/editor-footnotes.js";
import { capitalizeMediaWord, editorFieldMedia, editorMediaNoun } from "../app/editor-media-kind.js";
import { languageBaseCodesMatch } from "../app/editor-language-utils.js";
import { resolveEditorAiTranslateLanguages } from "../app/editor-ai-translate-target.js";
import { renderCommentsPane } from "./translate-comments-pane.js";
import { renderHistoryPane } from "./translate-history-pane.js";
import { renderHistoryContent } from "./translate-history-shared.js";
import { renderReviewPane } from "./translate-review-pane.js";

function renderSidebarTab(label, tab, activeTab, actionTab = tab) {
  const isActive = tab === activeTab;
  return `
    <button
      class="history-tabs__item${isActive ? " history-tabs__item--active" : ""}"
      type="button"
      data-action="switch-editor-sidebar-tab:${escapeHtml(actionTab)}"
      aria-pressed="${isActive ? "true" : "false"}"
    >
      ${escapeHtml(label)}
    </button>
  `;
}

function renderTranslateActionButton(buttonModel, isAnyActionRunning) {
  const disabled =
    buttonModel.isLoading
    || isAnyActionRunning
    || buttonModel.isDisabled;
  const disabledAttributes = disabled ? ' disabled aria-disabled="true"' : "";

  return `
    <button
      class="button button--secondary translate-ai-action-button${buttonModel.isLoading ? " button--loading" : ""}"
      type="button"
      data-action="run-editor-ai-translate:${escapeHtml(buttonModel.actionId)}"
      ${buttonModel.isLoading ? loadingSpinnerKeyAttribute(`run-editor-ai-translate:${buttonModel.actionId}`) : ""}
      aria-label="${escapeHtml(buttonModel.tooltip)}"
      aria-busy="${buttonModel.isLoading ? "true" : "false"}"
      ${tooltipAttributes(buttonModel.tooltip, { align: "start", side: "bottom" })}
      ${disabledAttributes}
    >
      <span class="translate-ai-action-button__icon-shell" aria-hidden="true">
        ${
          buttonModel.isLoading
            ? '<span class="translate-ai-action-button__spinner button__spinner" aria-hidden="true"></span>'
            : `
              <img
                class="translate-ai-action-button__icon"
                src="${escapeHtml(buttonModel.iconUrl)}"
                alt=""
              />
            `
        }
      </span>
      <span class="translate-ai-action-button__copy">
        <span class="translate-ai-action-button__model">${escapeHtml(buttonModel.buttonLabel)}</span>
      </span>
    </button>
  `;
}

function activeAssistantThreadHasItems(editorChapter, activeRowId, sourceLanguageCode, targetLanguageCode) {
  const threadKey = buildEditorAssistantThreadKey(activeRowId, sourceLanguageCode, targetLanguageCode);
  const thread = currentEditorAssistantThread(editorChapter, threadKey);
  return Array.isArray(thread?.items) && thread.items.length > 0;
}

function renderTranslateTools(editorChapter, rows, languages, sourceCode, targetCode, actionConfig, offlineMode = false, readOnly = false) {
  const activeRow = rows.find((row) => (row.id === editorChapter?.activeRowId || row.srtGroup?.memberRowIds.includes(editorChapter?.activeRowId))) ?? null;
  const translateLanguages = resolveEditorAiTranslateLanguages(editorChapter);
  const sourceLanguage =
    translateLanguages.sourceLanguage
    ?? languages.find((language) => language.code === sourceCode)
    ?? null;
  const toolbarTargetLanguage =
    translateLanguages.toolbarTargetLanguage
    ?? languages.find((language) => language.code === targetCode)
    ?? null;
  const targetLanguage = translateLanguages.targetLanguage ?? toolbarTargetLanguage;
  const sourceSection =
    activeRow?.sections?.find((section) => section.code === sourceLanguage?.code) ?? null;
  const targetSection =
    activeRow?.sections?.find((section) => section.code === targetLanguage?.code) ?? null;

  if (!activeRow || readOnly) {
    return "";
  }

  if (!sourceLanguage || !targetLanguage || !sourceSection || !targetSection) {
    return `
      <div class="history-empty">
        <p>Select both the source and target language before translating.</p>
      </div>
    `;
  }

  const sourceHasTranslatableContent =
    sourceSection.text.trim().length > 0
    || String(sourceSection.footnote ?? "").trim().length > 0
    || String(sourceSection.imageCaption ?? "").trim().length > 0;

  const translateActions = resolveVisibleAiTranslateActions(actionConfig);
  const visibleActions = translateActions.map((translateAction) =>
    resolveVisibleEditorAiTranslateAction(
      editorChapter,
      translateAction.actionId,
      activeRow.id,
      sourceLanguage.code,
      targetLanguage.code,
      sourceSection.text,
    ));
  const isAnyActionRunning = visibleActions.some((action) => action.isLoading);
  if (
    activeAssistantThreadHasItems(editorChapter, activeRow.id, sourceLanguage.code, targetLanguage.code)
    && !isAnyActionRunning
  ) {
    return "";
  }

  const currentTargetText =
    typeof targetSection.text === "string" ? targetSection.text : String(targetSection.text ?? "");
  if (currentTargetText.trim().length > 0 && targetSection.isAiTranslating !== true) {
    return "";
  }

  const canTranslate =
    offlineMode !== true
    && sourceLanguage.code !== targetLanguage.code
    && !languageBaseCodesMatch(sourceLanguage, targetLanguage)
    && sourceHasTranslatableContent;
  const disabledMessage =
    offlineMode === true
      ? "AI actions are unavailable offline."
      : sourceLanguage.code === targetLanguage.code || languageBaseCodesMatch(sourceLanguage, targetLanguage)
      ? "Choose a language other than the source language before translating."
      : !sourceHasTranslatableContent
        ? `Warning: the selected row has no text in ${sourceLanguage.name ?? sourceLanguage.code}.`
        : "";
  const alternateTargetMarkup =
    translateLanguages.usesAlternateTarget
      ? `
        <p class="translate-ai-tools__language-flow">
          <span>${escapeHtml(sourceLanguage.name ?? sourceLanguage.code)}</span>
          ${renderFlowArrowIcon("translate-ai-tools__language-arrow")}
          <span>${escapeHtml(targetLanguage.name ?? targetLanguage.code)}</span>
        </p>
      `
      : "";
  const buttonModels = translateActions.map((translateAction, index) => {
    const selection = translateAction.selection;
    const providerId = selection.providerId;
    const modelId = typeof selection.modelId === "string" ? selection.modelId.trim() : "";
    const visibleAction = visibleActions[index];
    const visibleModelLabel = modelId || "Select a model in AI Settings";
    const providerLabel = getAiProviderActionLabel(providerId);
    return {
      actionId: translateAction.actionId,
      iconUrl: getAiProviderIconUrl(providerId),
      isLoading: visibleAction.isLoading,
      isDisabled: !canTranslate || !modelId,
      buttonLabel: `Translate with ${providerLabel}`,
      modelLabel: visibleModelLabel,
      tooltip: offlineMode === true
        ? "AI actions are unavailable offline."
        : `Translate ${sourceLanguage.name ?? sourceLanguage.code} to ${targetLanguage.name ?? targetLanguage.code} using ${visibleModelLabel}`,
      showError: visibleAction.showError,
      error: visibleAction.error,
    };
  });
  const buttonsMarkup = buttonModels
    .map((buttonModel) => renderTranslateActionButton(buttonModel, isAnyActionRunning))
    .join("");
  const errorMarkup = buttonModels
    .filter((buttonModel) => buttonModel.showError)
    .map((buttonModel) =>
      renderInlineStateBox({
        tone: "error",
        message: `${buttonModel.modelLabel}: ${buttonModel.error}`,
      }))
    .join("");

  return `
    <div class="translate-ai-tools">
      ${alternateTargetMarkup}
      <div class="translate-ai-tools__actions${translateActions.length === 1 ? " translate-ai-tools__actions--single" : ""}">
        ${buttonsMarkup}
      </div>
      ${
        disabledMessage
          ? renderInlineStateBox({
            message: disabledMessage,
          })
          : ""
      }
      ${errorMarkup}
    </div>
  `;
}

function renderAssistantGlossaryHints(glossaryHints) {
  const hints = (Array.isArray(glossaryHints) ? glossaryHints : [])
    .filter((hint) => typeof hint?.sourceTerm === "string" && hint.sourceTerm.trim())
    .map((hint) => {
      const variants = (Array.isArray(hint.targetVariants) ? hint.targetVariants : [])
        .map((value) => {
          if (value && typeof value === "object") {
            return [value.text, value.note].map((part) => String(part ?? "").trim()).filter(Boolean).join(" - ");
          }
          return String(value ?? "").trim();
        })
        .filter(Boolean)
        .join(", ");
      const notes = (Array.isArray(hint.globalNotes) ? hint.globalNotes : hint.notes ?? [])
        .map((value) => String(value ?? "").trim())
        .filter(Boolean)
        .join(" | ");
      return `
        <li>
          <strong>${escapeHtml(hint.sourceTerm)}</strong>
          ${variants ? ` -> ${escapeHtml(variants)}` : ""}
          ${notes ? `<div>${escapeHtml(notes)}</div>` : ""}
        </li>
      `;
    })
    .join("");

  if (!hints) {
    return "";
  }

  return `
    <div class="assistant-item__section">
      <p class="assistant-item__section-label">Glossary</p>
      <ul class="assistant-item__list">
        ${hints}
      </ul>
    </div>
  `;
}

function renderAssistantContextRows(rows) {
  const rowMarkup = (Array.isArray(rows) ? rows : [])
    .map((row) => `
      <li>
        <strong>${escapeHtml(row?.rowId ?? "")}</strong>
        <div>${escapeHtml(row?.sourceText ?? "") || "(empty)"}</div>
        ${typeof row?.targetText === "string" && row.targetText.trim()
          ? `<div class="assistant-item__secondary">${escapeHtml(row.targetText)}</div>`
          : ""}
      </li>
    `)
    .join("");

  if (!rowMarkup) {
    return "";
  }

  return `
    <div class="assistant-item__section">
      <p class="assistant-item__section-label">Context</p>
      <ul class="assistant-item__list">
        ${rowMarkup}
      </ul>
    </div>
  `;
}

function renderAssistantConcordanceHits(hits) {
  const hitMarkup = (Array.isArray(hits) ? hits : [])
    .map((hit) => `
      <li>
        <strong>${escapeHtml(hit?.rowId ?? "")}</strong>
        <div>${escapeHtml(hit?.sourceSnippet ?? "")}</div>
        ${
          typeof hit?.targetSnippet === "string" && hit.targetSnippet.trim()
            ? `<div class="assistant-item__secondary">${escapeHtml(hit.targetSnippet)}</div>`
            : ""
        }
      </li>
    `)
    .join("");

  if (!hitMarkup) {
    return "";
  }

  return `
    <div class="assistant-item__section">
      <p class="assistant-item__section-label">Document Usage</p>
      <ul class="assistant-item__list">
        ${hitMarkup}
      </ul>
    </div>
  `;
}

function renderAssistantPromptDetails(item) {
  const details = item?.details && typeof item.details === "object" ? item.details : {};
  const itemType = typeof item?.type === "string" ? item.type : "";
  const sourceText = typeof details.sourceText === "string" ? details.sourceText.trim() : "";
  const targetText = typeof details.targetText === "string" ? details.targetText.trim() : "";
  const promptText = typeof item?.promptText === "string" ? item.promptText.trim() : "";
  const providerId = typeof details.providerId === "string" ? details.providerId.trim() : "";
  const modelId = typeof details.modelId === "string" ? details.modelId.trim() : "";
  const documentDigest = typeof details.documentDigest === "string" ? details.documentDigest.trim() : "";
  const translatedText = typeof details.translatedText === "string" ? details.translatedText.trim() : "";
  const appliedText = typeof details.appliedText === "string" ? details.appliedText.trim() : "";
  const glossarySourceText = typeof details.glossarySourceText === "string" ? details.glossarySourceText.trim() : "";
  const rawModelResponse = typeof details.rawModelResponse === "string" ? details.rawModelResponse.trim() : "";
  const isAssistantTurnDetails =
    details.kind === "chat" || details.kind === "translate_refinement";
  const isTranslationLog = itemType === "translation-log";
  const showContextBreakdown = !isAssistantTurnDetails && !isTranslationLog;
  const showGlossarySourceText =
    showContextBreakdown
    && glossarySourceText
    && glossarySourceText !== sourceText;
  const hasAnyDetails =
    (showContextBreakdown && sourceText)
    || (showContextBreakdown && targetText)
    || promptText
    || providerId
    || modelId
    || (showContextBreakdown && documentDigest)
    || (!isTranslationLog && translatedText)
    || (!isTranslationLog && rawModelResponse)
    || (!isTranslationLog && appliedText)
    || showGlossarySourceText
    || (showContextBreakdown && Array.isArray(details.rowWindow) && details.rowWindow.length > 0)
    || (showContextBreakdown && Array.isArray(details.glossaryHints) && details.glossaryHints.length > 0)
    || (showContextBreakdown && Array.isArray(details.concordanceHits) && details.concordanceHits.length > 0);

  if (!hasAnyDetails) {
    return "";
  }

  return `
    <details class="assistant-item__details">
      <summary>Details</summary>
      <div class="assistant-item__details-body">
        ${
          providerId || modelId
            ? `
              <p class="assistant-item__meta">
                ${escapeHtml([providerId, modelId].filter(Boolean).join(" / "))}
              </p>
            `
            : ""
        }
        ${
          showContextBreakdown && sourceText
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Source</p>
                <pre class="assistant-item__pre">${escapeHtml(sourceText)}</pre>
              </div>
            `
            : ""
        }
        ${
          showContextBreakdown && targetText
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Current Target</p>
                <pre class="assistant-item__pre">${escapeHtml(targetText)}</pre>
              </div>
            `
            : ""
        }
        ${
          showGlossarySourceText
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Glossary Source</p>
                <pre class="assistant-item__pre">${escapeHtml(glossarySourceText)}</pre>
              </div>
            `
            : ""
        }
        ${showContextBreakdown && documentDigest
          ? `
            <div class="assistant-item__section">
              <p class="assistant-item__section-label">Document Digest</p>
              <pre class="assistant-item__pre">${escapeHtml(documentDigest)}</pre>
            </div>
          `
          : ""}
        ${showContextBreakdown ? renderAssistantContextRows(details.rowWindow) : ""}
        ${showContextBreakdown ? renderAssistantGlossaryHints(details.glossaryHints) : ""}
        ${showContextBreakdown ? renderAssistantConcordanceHits(details.concordanceHits) : ""}
        ${
          isTranslationLog && promptText
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Prompt</p>
                <pre class="assistant-item__pre">${escapeHtml(promptText)}</pre>
              </div>
            `
            : ""
        }
        ${
          !isTranslationLog && translatedText
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Model Output</p>
                <pre class="assistant-item__pre">${escapeHtml(translatedText)}</pre>
              </div>
            `
            : ""
        }
        ${
          !isTranslationLog && rawModelResponse
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Raw Model Output</p>
                <pre class="assistant-item__pre">${escapeHtml(rawModelResponse)}</pre>
              </div>
            `
            : ""
        }
        ${
          !isTranslationLog && appliedText
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Applied Text</p>
                <pre class="assistant-item__pre">${escapeHtml(appliedText)}</pre>
              </div>
            `
            : ""
        }
        ${
          !isTranslationLog && promptText
            ? `
              <div class="assistant-item__section">
                <p class="assistant-item__section-label">Prompt</p>
                <pre class="assistant-item__pre">${escapeHtml(promptText)}</pre>
              </div>
            `
            : ""
        }
      </div>
    </details>
  `;
}

function renderAssistantDraftSection(label, value, currentText = "") {
  const text = typeof value === "string" ? value : "";
  if (!text.trim()) {
    return "";
  }
  const content = currentText.trim()
    ? renderHistoryContent({ plainText: text }, { plainText: currentText })
    : escapeHtml(text);
  const draft = `<pre class="assistant-item__draft">${content}</pre>`;
  return label ? `
    <div class="assistant-item__draft-section">
      <p class="assistant-item__meta">${escapeHtml(label)}</p>
      ${draft}
    </div>
  ` : draft;
}

function assistantDraftSections(item, targetSection, captionLabel) {
  const footnoteDrafts = item.draftTranslationFootnotes ?? [];
  const currentFootnotes = footnoteDrafts.length
    ? normalizeEditorFootnotes(targetSection?.footnotes ?? targetSection?.footnote)
    : [];
  return [
    { label: "", text: item.draftTranslationText, currentText: targetSection?.text ?? "" },
    { label: "Footnote", text: item.draftTranslationFootnote, currentText: targetSection?.footnote ?? "", fillOnly: true },
    ...footnoteDrafts.map(({ marker, text }) => ({
      label: `Footnote [${marker}]`,
      text,
      currentText: currentFootnotes.find((entry) => entry.marker === marker)?.text ?? "",
    })),
    {
      label: captionLabel,
      text: item.draftTranslationImageCaption,
      currentText: targetSection?.imageCaption ?? "",
      fillOnly: item.details.replaceExistingCaption !== true,
    },
  ].filter(({ text }) => text.trim());
}

function renderAssistantAppliedTranslationText(item) {
  const details = item?.details ?? {};
  const appliedText = typeof details.appliedText === "string" ? details.appliedText.trim() : "";
  if (appliedText) {
    return appliedText;
  }

  const translatedText =
    typeof details.translatedText === "string" ? details.translatedText.trim() : "";
  if (translatedText) {
    return translatedText;
  }

  return typeof item?.text === "string" ? item.text.trim() : "";
}

function normalizeAssistantDraftComparisonText(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n");
}

function renderAssistantTranscriptItem(item, targetSection, captionLabel, readOnly) {
  const itemType = item?.type ?? "assistant-message";
  const text = typeof item?.text === "string" ? item.text.trim() : "";

  if (itemType === "tool-event") {
    return `
      <article class="assistant-item assistant-item--tool">
        <p class="assistant-item__tool-text">${escapeHtml(text)}</p>
      </article>
    `;
  }

  if (itemType === "draft-translation") {
    const sections = assistantDraftSections(item, targetSection, captionLabel);
    const canToggleDiff = sections.some(({ currentText, fillOnly }) => !fillOnly && currentText.trim());
    const isDiffHidden = item.draftDiffHidden === true;
    const isApplying = item.applyStatus === "applying";
    const isAppliedToCurrentText =
      item.applyStatus === "applied" && sections.every(({ text, currentText, fillOnly }) =>
        fillOnly ? Boolean(currentText.trim())
          : normalizeAssistantDraftComparisonText(text) === normalizeAssistantDraftComparisonText(currentText));
    const diffToggleLabel = isDiffHidden ? "Show diff" : "Hide diff";
    const diffToggleTooltip = isDiffHidden
      ? "Show markings that indicate the differences between this draft and the translation on the left."
      : "Hide the markings that indicate the differences between this draft and the translation on the left.";
    const applyLabel =
      isApplying
        ? "Applying..."
        : isAppliedToCurrentText
          ? "Applied"
          : "Apply";
    const isDisabled = readOnly || isApplying || isAppliedToCurrentText;
    return `
      <article class="assistant-item assistant-item--assistant">
        <p class="assistant-item__label">Draft Translation</p>
        ${text ? `<p class="assistant-item__text">${escapeHtml(text)}</p>` : ""}
        ${sections.map(({ label, text, currentText, fillOnly }) =>
          renderAssistantDraftSection(label, text, isDiffHidden || fillOnly ? "" : currentText)).join("")}
        ${
          item.applyError
            ? renderInlineStateBox({
              tone: "error",
              message: item.applyError,
            })
            : ""
        }
        <div class="assistant-item__actions">
          <div class="assistant-item__actions-left">
            ${
              canToggleDiff
                ? textAction(diffToggleLabel, `toggle-editor-assistant-draft-diff:${item.id}`, {
                  tooltip: diffToggleTooltip,
                  tooltipOptions: { align: "start" },
                })
                : ""
            }
          </div>
          <div class="assistant-item__actions-right">
            ${secondaryButton(applyLabel, `apply-editor-assistant-draft:${item.id}`, {
              compact: true,
              disabled: isDisabled,
              className: "button--replace-toolbar",
            })}
          </div>
        </div>
        ${renderAssistantPromptDetails(item)}
      </article>
    `;
  }

  if (itemType === "translation-log") {
    const appliedTranslationText = renderAssistantAppliedTranslationText(item);
    return `
      <article class="assistant-item assistant-item--assistant">
        <p class="assistant-item__label">Translate</p>
        ${
          appliedTranslationText
            ? `<pre class="assistant-item__draft">${escapeHtml(appliedTranslationText)}</pre>`
            : ""
        }
        ${renderAssistantDraftSection("Footnote", item?.details?.translatedFootnote)}
        ${renderAssistantDraftSection(captionLabel, item?.details?.translatedImageCaption)}
        ${renderAssistantPromptDetails(item)}
      </article>
    `;
  }

  if (itemType === "assistant-error") {
    return `
      <article class="assistant-item assistant-item--assistant">
        <div class="message-box message-box--error assistant-item__error-box">
          <p class="message-box__text">${escapeHtml(text)}</p>
          ${renderAssistantPromptDetails(item)}
        </div>
      </article>
    `;
  }

  const itemClass =
    itemType === "user-message"
      ? "assistant-item assistant-item--user"
      : itemType === "apply-result"
        ? "assistant-item assistant-item--system"
        : "assistant-item assistant-item--assistant";
  const label =
    itemType === "user-message"
      ? "You"
      : itemType === "apply-result"
        ? "Applied"
        : "AI Assistant";

  return `
    <article class="${itemClass}">
      <p class="assistant-item__label">${escapeHtml(label)}</p>
      <p class="assistant-item__text">${escapeHtml(text)}</p>
      ${itemType === "assistant-message" ? renderAssistantPromptDetails(item) : ""}
    </article>
  `;
}

function assistantTranscriptStatusText(assistant, threadKey) {
  if (assistant?.activeThreadKey !== threadKey) {
    return "";
  }

  if (assistant.status === "sending") {
    return "Sending...";
  }

  if (assistant.status === "thinking") {
    return "Thinking...";
  }

  return "";
}

function renderAssistantTranscript(editorChapter, rows, languages, sourceCode, targetCode, readOnly) {
  const activeRow = rows.find((row) => (row.id === editorChapter?.activeRowId || row.srtGroup?.memberRowIds.includes(editorChapter?.activeRowId))) ?? null;
  const translateLanguages = resolveEditorAiTranslateLanguages(editorChapter);
  const sourceLanguage =
    translateLanguages.sourceLanguage
    ?? languages.find((language) => language.code === sourceCode)
    ?? null;
  const targetLanguage =
    translateLanguages.targetLanguage
    ?? translateLanguages.toolbarTargetLanguage
    ?? languages.find((language) => language.code === targetCode)
    ?? null;
  const targetSection =
    activeRow?.sections?.find((section) => section.code === targetLanguage?.code) ?? null;
  // "Image caption", "Audio caption" or "Video caption", for the row's media.
  const rowImage = targetSection?.image
    ?? activeRow?.sections?.find((section) => section.code === sourceLanguage?.code)?.image
    ?? null;
  const captionLabel = `${capitalizeMediaWord(editorMediaNoun(rowImage ? editorFieldMedia(rowImage) : null))} caption`;
  const threadKey = buildEditorAssistantThreadKey(
    activeRow?.id ?? null,
    sourceLanguage?.code ?? null,
    targetLanguage?.code ?? null,
  );
  const thread = currentEditorAssistantThread(editorChapter, threadKey);
  const assistant = normalizeEditorAssistantState(editorChapter?.assistant);
  const items = Array.isArray(thread?.items) ? thread.items : [];
  const statusText = assistantTranscriptStatusText(assistant, threadKey);

  if (!activeRow || !sourceLanguage || !targetLanguage) {
    return `
      <div class="assistant-empty">
        <p>Click on a translation on the left side to use the AI Assistant.</p>
      </div>
    `;
  }

  if (items.length === 0 && !statusText) {
    return "";
  }

  return `
    <div class="assistant-transcript">
      ${assistant.error && items.length === 0
        ? renderInlineStateBox({
          tone: "error",
          message: assistant.error,
        })
        : ""}
      ${items.map((item) => renderAssistantTranscriptItem(item, targetSection, captionLabel, readOnly)).join("")}
      ${statusText ? `<p class="assistant-transcript__status">${escapeHtml(statusText)}</p>` : ""}
    </div>
  `;
}

function renderAssistantComposer(editorChapter, rows, languages, targetCode, offlineMode = false) {
  const activeRow = rows.find((row) => (row.id === editorChapter?.activeRowId || row.srtGroup?.memberRowIds.includes(editorChapter?.activeRowId))) ?? null;
  const translateLanguages = resolveEditorAiTranslateLanguages(editorChapter);
  const targetLanguage =
    translateLanguages.targetLanguage
    ?? translateLanguages.toolbarTargetLanguage
    ?? languages.find((language) => language.code === targetCode)
    ?? null;
  const assistant = normalizeEditorAssistantState(editorChapter?.assistant);
  const isDisabled = offlineMode === true || !activeRow || !targetLanguage;

  return `
    <div class="assistant-composer">
      <div class="assistant-composer__field-shell">
        <textarea
          class="assistant-composer__field"
          data-editor-assistant-draft
          placeholder="Ask AI Assistant about this translation..."
          ${isDisabled ? "disabled" : ""}
        >${escapeHtml(assistant.composerDraft)}</textarea>
      </div>
      <p class="translation-row-text-style-actions__hint assistant-composer__hint">Return to send, Shift + Return for new line</p>
    </div>
  `;
}

function renderAssistantPane(editorChapter, rows, languages, sourceCode, targetCode, actionConfig, offlineMode = false, readOnly = false) {
  if (!rows.some((row) => (row.id === editorChapter?.activeRowId || row.srtGroup?.memberRowIds.includes(editorChapter?.activeRowId)))) {
    return `
      <div class="history-empty">
        <p>Select a translation to use the AI Assistant.</p>
      </div>
    `;
  }

  return `
    <div class="assistant-pane">
      ${renderTranslateTools(editorChapter, rows, languages, sourceCode, targetCode, actionConfig, offlineMode, readOnly)}
      ${renderAssistantTranscript(editorChapter, rows, languages, sourceCode, targetCode, readOnly)}
      ${readOnly ? "" : renderAssistantComposer(editorChapter, rows, languages, targetCode, offlineMode)}
    </div>
  `;
}

export function renderTranslateSidebar(
  editorChapter,
  rows,
  languages,
  sourceCode,
  targetCode,
  actionConfig,
  session,
  offlineMode = false,
  writeActionsAvailable = true,
) {
  const requestedTab = normalizeEditorSidebarTab(editorChapter?.sidebarTab);
  const activeRow = rows.find((row) => row.id === editorChapter?.activeRowId || row.srtGroup?.memberRowIds.includes(editorChapter?.activeRowId));
  const readOnly = !writeActionsAvailable || activeRow?.canEdit === false;
  const activeTab = !writeActionsAvailable && (requestedTab === "assistant" || requestedTab === "review")
    ? "history"
    : requestedTab;
  const body = activeTab === "assistant"
    ? renderAssistantPane(editorChapter, rows, languages, sourceCode, targetCode, actionConfig, offlineMode, readOnly)
    : activeTab === "comments"
    ? renderCommentsPane(editorChapter, rows, session, { readOnly })
    : activeTab === "review"
      ? renderReviewPane(editorChapter, rows, languages, offlineMode, readOnly)
      : renderHistoryPane(editorChapter, rows, languages);

  return `
    <aside class="translate-sidebar card card--history${activeTab === "assistant" && activeRow ? " translate-sidebar--assistant" : ""}">
      <div class="card__body">
        <button type="button" class="editor-row-connection" data-editor-row-connection
          data-action="show-connected-editor-row" hidden>
          <span class="editor-row-connection__arrow" data-editor-row-connection-arrow aria-hidden="true"></span>
          <span class="editor-row-connection__text" data-editor-row-connection-text></span>
          <span class="editor-row-connection__action">Show row</span>
        </button>
        <div class="history-tabs">
          ${writeActionsAvailable ? renderSidebarTab("AI Assistant", "assistant", activeTab, "translate") : ""}
          ${writeActionsAvailable ? renderSidebarTab("Review", "review", activeTab) : ""}
          ${renderSidebarTab("History", "history", activeTab)}
          ${renderSidebarTab("Comments", "comments", activeTab)}
        </div>
        ${body}
      </div>
    </aside>
  `;
}
