import {
  updateAiSettingsAboutModalDontShowAgain,
  updateAiActionDetailedConfiguration,
  updateAiActionModel,
  updateAiActionProvider,
  updateAiProviderSecretDraft,
} from "./ai-settings-flow.js";
import { updateTelemetryDisclosureEnabled } from "./telemetry-disclosure-flow.js";
import { updateEditorImageReuseDontShowAgain } from "./editor-image-reuse-flow.js";
import { state } from "./state.js";
import { updateEditorConflictPassage } from "./editor-conflict-resolution-flow.js";
import { conflictReviewPendingCount } from "./editor-conflict-review.js";
import {
  syncAutoSizeTextarea,
  syncEditorConflictResolutionTextareaHeight,
  syncEditorRowTextareaHeight,
} from "./autosize.js";
import { syncEditorVirtualizationRowLayout } from "./editor-virtualization.js";
import { applyEditorRowFieldInput } from "./editor-row-input.js";
import { syncActiveEditorInlineStyleButtons } from "./editor-inline-markup-flow.js";
import { syncGlossaryTermInlineStyleButtons } from "./glossary-term-inline-markup-flow.js";
import { syncQaTermInlineStyleButtons } from "./qa-term-inline-markup-flow.js";
import {
  updateProjectCreationName,
  updateProjectPermanentDeletionConfirmation,
  updateProjectRenameName,
} from "./project-flow.js";
import { updateProjectSearchQuery } from "./project-search-flow.js";
import {
  selectProjectReplaceRows,
  toggleProjectSearchReplace,
  updateProjectReplaceLanguage,
  updateProjectReplaceText,
} from "./project-search-replace-flow.js";
import {
  selectEditorExportLanguage,
  selectEditorExportPaperSize,
  toggleEditorExportFootnoteLinks,
  selectPdfFootnoteLinkMode,
  toggleEditorExportOmitCustomHtml,
  toggleEditorExportPdfGrayscaleImages,
} from "./editor-export-flow.js";
import {
  updateProjectAddTranslationLink,
  updateProjectAddTranslationPaste,
} from "./project-add-translation-flow.js";
import {
  updateProjectImportLinkUrl,
  updateProjectImportPastedText,
} from "./project-import-flow.js";
import {
  updateChapterPermanentDeletionConfirmation,
  updateChapterGlossaryLinks,
  updateChapterRenameName,
  updateChapterWorkflowStatus,
  updateProjectClearDeletedFilesConfirmation,
} from "./project-chapter-flow.js";
import {
  updateOrganizationMemberRole,
  updateTeamMemberOwnerDemotionConfirmation,
  updateTeamMemberRemovalConfirmation,
} from "./team-members-flow.js";
import {
  updateTeamPermanentDeletionConfirmation,
  updateTeamRenameName,
} from "./team-setup-flow.js";
import { updateInviteUserQuery, updateInviteUserRole } from "./invite-user-flow.js";
import {
  updateGlossaryPermanentDeletionConfirmation,
  updateGlossaryRenameName,
  updateGlossaryTermVariant,
  updateGlossaryCreationField,
  updateGlossaryTermDraftField,
  updateGlossaryTermSearchQuery,
  updateGlossaryTermVariantNote,
} from "./glossary-flow.js";
import {
  updateQaListCreationField,
  updateQaListPermanentDeletionConfirmation,
  updateQaListRenameName,
  updateQaTermDraftField,
  updateQaTermSearchQuery,
} from "./qa-list-flow.js";
import {
  MANAGE_CHAPTER_LANGUAGES_OPTION_VALUE,
  openTargetLanguageManager,
  syncEditorGlossaryHighlightRowDom,
  updateEditorConflictResolutionFinalFootnote,
  updateEditorConflictResolutionFinalImageCaption,
  updateEditorConflictResolutionFinalAttribution,
  updateEditorConflictResolutionFinalImageUrl,
  updateEditorImageUrlDraft,
  updateEditorPreviewSearchQuery,
  updateEditorInsertLinkUrlDraft,
  validateEditorLinkUrl,
  toggleEditorReplaceEnabled,
  toggleEditorReplaceRowSelected,
  updateEditorConflictResolutionFinalText,
  updateEditorFontSize,
  updateEditorCommentDraft,
  updateEditorAssistantComposerDraft,
  updateEditorPreviewLanguage,
  updateEditorAiTranslateAllLanguageSelection,
  updateEditorAiReviewAllMode,
  updateEditorClearTranslationsLanguageSelection,
  updateEditorReplaceQuery,
  updateEditorRowFilterMode,
  updateEditorRowFieldValue,
  updateEditorSearchFilterQuery,
  updateEditorSourceLanguage,
  updateEditorSrtPauseSettings,
  updateEditorTargetLanguage,
} from "./translate-flow.js";
import {
  setWordPressExportMode,
  updateWordPressConnectionField,
  updateWordPressSearchQuery,
  updateWordPressTitle,
} from "./editor-export-wordpress-flow.js";
import {
  selectTeamCopyTargetProject,
  selectTeamCopyTargetTeam,
  updateTeamCopyTitle,
} from "./editor-export-team-copy-flow.js";
import {
  selectProjectTransferGlossary,
  selectProjectTransferTeam,
  updateProjectTransferName,
} from "./project-transfer-flow.js";
import { normalizedConfirmationValue } from "./resource-entity-modal.js";
import { handleGlossaryResearchInput } from "./glossary-research-input.js";

let liveReviewSidebarRenderPending = false;

function scheduleLiveReviewSidebarRender(render) {
  if (typeof render !== "function" || liveReviewSidebarRenderPending) {
    return;
  }

  liveReviewSidebarRenderPending = true;
  const schedule =
    typeof globalThis.requestAnimationFrame === "function"
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : typeof globalThis.window?.requestAnimationFrame === "function"
        ? globalThis.window.requestAnimationFrame.bind(globalThis.window)
        : (callback) => setTimeout(callback, 0);

  schedule(() => {
    liveReviewSidebarRenderPending = false;
    render({ scope: "translate-sidebar" });
  });
}

function handleProjectCreationInput(event) {
  const input = event.target.closest("[data-project-name-input]");
  if (!input) {
    return false;
  }

  updateProjectCreationName(input.value);
  return true;
}

function handleProjectPermanentDeleteInput(event) {
  const input = event.target.closest("[data-project-permanent-delete-input]");
  if (!input) {
    return false;
  }

  updateProjectPermanentDeletionConfirmation(input.value);
  const deleteButton = document.querySelector("[data-project-permanent-delete-button]");
  if (deleteButton) {
    deleteButton.disabled =
      normalizedConfirmationValue(input.value) !== normalizedConfirmationValue(state.projectPermanentDeletion.projectName);
  }
  return true;
}

function handleProjectClearDeletedFilesInput(event) {
  const input = event.target.closest("[data-project-clear-deleted-files-input]");
  if (!input) {
    return false;
  }

  updateProjectClearDeletedFilesConfirmation(input.value);
  const deleteButton = document.querySelector("[data-project-clear-deleted-files-button]");
  if (deleteButton) {
    deleteButton.disabled =
      normalizedConfirmationValue(input.value)
      !== normalizedConfirmationValue(state.projectClearDeletedFiles.projectName);
  }
  return true;
}

function handleTeamRenameInput(event) {
  const input = event.target.closest("[data-team-rename-input]");
  if (!input) {
    return false;
  }

  updateTeamRenameName(input.value);
  return true;
}

function handleTeamPermanentDeleteInput(event) {
  const input = event.target.closest("[data-team-permanent-delete-input]");
  if (!input) {
    return false;
  }

  updateTeamPermanentDeletionConfirmation(input.value);
  const deleteButton = document.querySelector("[data-team-permanent-delete-button]");
  if (deleteButton) {
    deleteButton.disabled =
      normalizedConfirmationValue(input.value) !== normalizedConfirmationValue(state.teamPermanentDeletion.teamName);
  }
  return true;
}

function handleProjectRenameInput(event) {
  const input = event.target.closest("[data-project-rename-input]");
  if (!input) {
    return false;
  }

  updateProjectRenameName(input.value);
  return true;
}

function handleProjectSearchInput(event, render) {
  const input = event.target.closest("[data-project-search-input]");
  if (!input) {
    return false;
  }

  if (input.value !== state.projectsSearch.query) {
    updateProjectSearchQuery(render, input.value);
  }
  return true;
}

function handleProjectSearchReplaceInput(event, render) {
  const input = event.target.closest("[data-project-replace-input]");
  if (input) {
    if (event.type === "input") updateProjectReplaceText(render, input.value);
    return true;
  }
  if (event.type !== "change") return false;

  const toggle = event.target.closest("[data-project-replace-toggle]");
  if (toggle) {
    toggleProjectSearchReplace(render, toggle.checked);
    return true;
  }
  const language = event.target.closest("[data-project-replace-language]");
  if (language) {
    updateProjectReplaceLanguage(render, language.value);
    return true;
  }
  const selection = event.target.closest("[data-project-replace-select]");
  if (!selection) return false;
  selectProjectReplaceRows(render, selection.dataset.projectReplaceSelect, selection.value, selection.checked);
  return true;
}

function handleChapterRenameInput(event) {
  const input = event.target.closest("[data-chapter-rename-input]");
  if (!input) {
    return false;
  }

  updateChapterRenameName(input.value);
  return true;
}

function handleChapterPermanentDeleteInput(event) {
  const input = event.target.closest("[data-chapter-permanent-delete-input]");
  if (!input) {
    return false;
  }

  updateChapterPermanentDeletionConfirmation(input.value);
  const deleteButton = document.querySelector("[data-chapter-permanent-delete-button]");
  if (deleteButton) {
    deleteButton.disabled =
      normalizedConfirmationValue(input.value) !== normalizedConfirmationValue(state.chapterPermanentDeletion.chapterName);
  }
  return true;
}

function handleInviteUserInput(event, render) {
  if (event.type === "change") {
    const roleInput = event.target.closest("[data-invite-user-role-select]");
    if (roleInput) {
      updateInviteUserRole(render, roleInput.value);
      return true;
    }
  }

  const input = event.target.closest("[data-invite-user-input]");
  if (!input) {
    return false;
  }

  updateInviteUserQuery(render, input.value);
  return true;
}

function handleTeamMemberInput(event, render) {
  const ownerDemotionConfirmation = event.target.closest("[data-team-member-owner-demotion-confirmation-input]");
  if (ownerDemotionConfirmation) {
    updateTeamMemberOwnerDemotionConfirmation(render, ownerDemotionConfirmation.value);
    return true;
  }

  const removalConfirmation = event.target.closest("[data-team-member-removal-confirmation-input]");
  if (removalConfirmation) {
    updateTeamMemberRemovalConfirmation(render, removalConfirmation.value);
    return true;
  }

  if (event.type !== "change") {
    return false;
  }

  const roleSelect = event.target.closest("[data-member-role-select]");
  if (!roleSelect) {
    return false;
  }

  updateOrganizationMemberRole(render, roleSelect.dataset.memberUsername ?? "", roleSelect.value);
  return true;
}

function handleGlossaryTitleInput(event) {
  const input = event.target.closest("[data-glossary-title-input]");
  if (!input) {
    return false;
  }

  updateGlossaryCreationField("title", input.value);
  return true;
}

function handleGlossarySourceLanguageInput(event) {
  const input = event.target.closest("[data-glossary-source-language-select]");
  if (!input) {
    return false;
  }

  updateGlossaryCreationField("sourceLanguageCode", input.value);
  return true;
}

function handleGlossaryTargetLanguageInput(event) {
  const input = event.target.closest("[data-glossary-target-language-select]");
  if (!input) {
    return false;
  }

  updateGlossaryCreationField("targetLanguageCode", input.value);
  return true;
}

function handleGlossaryRenameInput(event) {
  const input = event.target.closest("[data-glossary-rename-input]");
  if (!input) {
    return false;
  }

  updateGlossaryRenameName(input.value);
  return true;
}

function handleGlossaryPermanentDeleteInput(event) {
  const input = event.target.closest("[data-glossary-permanent-delete-input]");
  if (!input) {
    return false;
  }

  updateGlossaryPermanentDeletionConfirmation(input.value);
  const deleteButton = document.querySelector("[data-glossary-permanent-delete-button]");
  if (deleteButton) {
    deleteButton.disabled =
      normalizedConfirmationValue(input.value) !== normalizedConfirmationValue(state.glossaryPermanentDeletion.glossaryName);
  }
  return true;
}

function handleGlossaryTermSearchInput(event, render) {
  const input = event.target.closest("[data-glossary-term-search-input]");
  if (!input) {
    return false;
  }

  updateGlossaryTermSearchQuery(render, input.value);
  return true;
}

function handleGlossaryTermVariantInput(event) {
  const input = event.target.closest("[data-glossary-term-variant-input]");
  if (!input) {
    return false;
  }

  const side = input.dataset.variantSide;
  const index = Number.parseInt(input.dataset.variantIndex ?? "", 10);
  if ((side !== "source" && side !== "target") || !Number.isInteger(index) || index < 0) {
    return false;
  }

  updateGlossaryTermVariant(side, index, input.value);
  syncAutoSizeTextarea(input, { minHeight: 44, maxHeight: 96 });
  syncGlossaryTermInlineStyleButtons();
  return true;
}

function handleGlossaryTermSiblingInput(event) {
  const input = event.target.closest("[data-glossary-term-sibling-input]");
  if (!input || !state.glossaryTermEditor) {
    return false;
  }

  state.glossaryTermEditor.siblingInput = input.value;
  state.glossaryTermEditor.siblingError = "";
  return true;
}

function handleGlossaryTermNotesInput(event) {
  const input = event.target.closest("[data-glossary-term-notes-input]");
  if (!input) {
    return false;
  }

  updateGlossaryTermDraftField("notesToTranslators", input.value);
  return true;
}

function handleGlossaryTermVariantNoteInput(event) {
  const input = event.target.closest("[data-glossary-term-variant-note-input]");
  if (!input) {
    return false;
  }

  const index = Number.parseInt(input.dataset.variantIndex ?? "", 10);
  if (!Number.isInteger(index) || index < 0) {
    return false;
  }

  updateGlossaryTermVariantNote(index, input.value);
  syncAutoSizeTextarea(input, { minHeight: 44, maxHeight: 132 });
  return true;
}

function handleGlossaryTermFootnoteInput(event) {
  const input = event.target.closest("[data-glossary-term-footnote-input]");
  if (!input) {
    return false;
  }

  updateGlossaryTermDraftField("footnote", input.value);
  return true;
}

function handleQaListTitleInput(event) {
  const input = event.target.closest("[data-qa-list-title-input]");
  if (!input) {
    return false;
  }

  updateQaListCreationField("title", input.value);
  return true;
}

function handleQaListLanguageInput(event) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-qa-list-language-select]");
  if (!input) {
    return false;
  }

  updateQaListCreationField("languageCode", input.value);
  return true;
}

function handleQaListRenameInput(event) {
  const input = event.target.closest("[data-qa-list-rename-input]");
  if (!input) {
    return false;
  }

  updateQaListRenameName(input.value);
  return true;
}

function handleQaListPermanentDeleteInput(event) {
  const input = event.target.closest("[data-qa-list-permanent-delete-input]");
  if (!input) {
    return false;
  }

  updateQaListPermanentDeletionConfirmation(input.value);
  const deleteButton = document.querySelector("[data-qa-list-permanent-delete-button]");
  if (deleteButton) {
    deleteButton.disabled =
      normalizedConfirmationValue(input.value) !== normalizedConfirmationValue(state.qaListPermanentDeletion.qaListName);
  }
  return true;
}

function handleQaTermSearchInput(event, render) {
  const input = event.target.closest("[data-qa-term-search-input]");
  if (!input) {
    return false;
  }

  updateQaTermSearchQuery(render, input.value);
  return true;
}

function handleQaTermTextInput(event) {
  const input = event.target.closest("[data-qa-term-text-input]");
  if (!input) {
    return false;
  }

  updateQaTermDraftField("text", input.value);
  syncAutoSizeTextarea(input, { minHeight: 44, maxHeight: 132 });
  syncQaTermInlineStyleButtons();
  return true;
}

function handleQaTermNotesInput(event) {
  const input = event.target.closest("[data-qa-term-notes-input]");
  if (!input) {
    return false;
  }

  updateQaTermDraftField("notes", input.value);
  syncAutoSizeTextarea(input, { minHeight: 44, maxHeight: 132 });
  return true;
}

function handleQaTermCaseSensitiveInput(event) {
  if (event.type !== "change") {
    return false;
  }
  const input = event.target.closest("[data-qa-term-case-sensitive-input]");
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return false;
  }
  updateQaTermDraftField("isCaseSensitive", input.checked);
  return true;
}

function handleQaTermRegularExpressionInput(event) {
  if (event.type !== "change") {
    return false;
  }
  const input = event.target.closest("[data-qa-term-regular-expression-input]");
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return false;
  }
  updateQaTermDraftField("isRegularExpression", input.checked);
  return true;
}

function handleEditorSrtPauseInput(event, render) {
  if (event.type !== "change") return false;
  const toggle = event.target.closest("[data-editor-srt-pause-toggle]");
  const threshold = event.target.closest("[data-editor-srt-pause-threshold]");
  if (toggle instanceof HTMLInputElement) {
    void updateEditorSrtPauseSettings(render, { enabled: toggle.checked });
    return true;
  }
  if (threshold instanceof HTMLSelectElement) {
    void updateEditorSrtPauseSettings(render, { thresholdMs: Number(threshold.value) });
    return true;
  }
  return false;
}

function handleEditorSourceLanguageInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-source-language-select]");
  if (!input) {
    return false;
  }

  if (input.value === MANAGE_CHAPTER_LANGUAGES_OPTION_VALUE) {
    if (openTargetLanguageManager(render)) {
      render();
    }
    return true;
  }

  updateEditorSourceLanguage(render, input.value);
  return true;
}

function handleEditorTargetLanguageInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-target-language-select]");
  if (!input) {
    return false;
  }

  if (input.value === MANAGE_CHAPTER_LANGUAGES_OPTION_VALUE) {
    if (openTargetLanguageManager(render)) {
      render();
    }
    return true;
  }

  updateEditorTargetLanguage(render, input.value);
  return true;
}

function handleEditorPreviewLanguageInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-preview-language-select]");
  if (!input) {
    return false;
  }

  updateEditorPreviewLanguage(render, input.value);
  return true;
}

function handleEditorFontSizeInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-font-size-select]");
  if (!input) {
    return false;
  }

  updateEditorFontSize(input.value);
  render();
  return true;
}

function handleEditorFilterSelectInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-filter-select]");
  if (!input) {
    return false;
  }

  updateEditorRowFilterMode(render, input.value);
  return true;
}

function handleEditorSearchInput(event, render) {
  const input = event.target.closest("[data-editor-search-input]");
  if (!input) {
    return false;
  }

  updateEditorSearchFilterQuery(render, input.value);
  return true;
}

function handlePreviewSearchInput(event, render) {
  if (event.type !== "input") {
    return false;
  }

  const input = event.target.closest("[data-preview-search-input]");
  if (!input) {
    return false;
  }

  updateEditorPreviewSearchQuery(render, input.value);
  return true;
}

function handleEditorReplaceToggleInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-replace-toggle]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  toggleEditorReplaceEnabled(render, input.checked, input);
  return true;
}

function handleEditorExportFootnoteLinksToggleInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const select = event.target.closest("[data-editor-export-pdf-footnote-links]");
  if (select instanceof HTMLSelectElement) {
    selectPdfFootnoteLinkMode(render, select.value);
    return true;
  }
  const input = event.target.closest("[data-editor-export-footnote-links-toggle]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  toggleEditorExportFootnoteLinks(render, input.checked);
  return true;
}

function handleEditorExportOmitCustomHtmlToggleInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-export-omit-custom-html-toggle]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  toggleEditorExportOmitCustomHtml(render, input.checked);
  return true;
}

function handleEditorExportPdfGrayscaleImagesInput(event) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-export-pdf-grayscale-images]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  toggleEditorExportPdfGrayscaleImages(input.checked);
  return true;
}

function handleEditorReplaceInput(event, render) {
  const input = event.target.closest("[data-editor-replace-input]");
  if (!input) {
    return false;
  }

  updateEditorReplaceQuery(render, input.value);
  return true;
}

function handleEditorReplaceRowSelectionInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-replace-row-select]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  toggleEditorReplaceRowSelected(render, input.dataset.rowId, input.checked, input);
  return true;
}

function handleEditorRowFieldInput(event, render) {
  if (event.type !== "input") {
    return false;
  }

  const input = event.target.closest("[data-editor-row-field]");
  if (!input) {
    return false;
  }

  applyEditorRowFieldInput({
    input,
    render,
    updateEditorRowFieldValueForContentKind: updateEditorRowFieldValue,
    syncEditorRowTextareaHeight,
    syncEditorVirtualizationRowLayout,
    syncEditorGlossaryHighlightRowDom,
  });
  if (
    state.editorChapter?.sidebarTab === "review"
    && state.editorChapter?.activeRowId === (input.dataset.rowId ?? "")
    && state.editorChapter?.activeLanguageCode === (input.dataset.languageCode ?? "")
  ) {
    scheduleLiveReviewSidebarRender(render);
  }
  syncActiveEditorInlineStyleButtons();
  return true;
}

function handleEditorCommentDraftInput(event, render) {
  const input = event.target.closest("[data-editor-comment-draft]");
  if (!input) {
    return false;
  }

  updateEditorCommentDraft(input.value);
  syncAutoSizeTextarea(input, { minHeight: 88, maxHeight: 220 });
  render?.({ scope: "translate-sidebar" });
  return true;
}

function handleEditorAssistantDraftInput(event) {
  // Replacing the focused composer on send can fire change with its old value.
  // The draft already tracks input events; a blur commit must not restore it.
  if (event.type !== "input") {
    return false;
  }

  const input = event.target.closest("[data-editor-assistant-draft]");
  if (!input) {
    return false;
  }

  const transcript = input.closest(".assistant-pane")?.querySelector(".assistant-transcript");
  const previousTranscriptHeight = transcript?.clientHeight;
  const wasAtBottom = transcript
    && transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop <= 1;

  updateEditorAssistantComposerDraft(input.value);
  syncAutoSizeTextarea(input, { minHeight: 71, maxHeight: 213, measureOffscreen: true });
  // Follow an actual resize before paint, without moving readers of older
  // messages or scheduling a scroll on every keystroke once the height is capped.
  if (wasAtBottom && transcript.clientHeight !== previousTranscriptHeight) {
    transcript.scrollTop = transcript.scrollHeight;
  }
  return true;
}

function handleEditorAiTranslateAllLanguageInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-ai-translate-all-language]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  updateEditorAiTranslateAllLanguageSelection(render, input.value, input.checked);
  return true;
}

function handleEditorAiReviewAllModeInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-ai-review-all-mode]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  updateEditorAiReviewAllMode(render, input.value);
  return true;
}

function handleEditorClearTranslationsLanguageInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-clear-translations-language]");
  if (!(input instanceof HTMLInputElement)) {
    return false;
  }

  updateEditorClearTranslationsLanguageSelection(render, input.value, input.checked);
  return true;
}

function handleEditorImageUrlInput(event) {
  const input = event.target.closest("[data-editor-image-url-input]");
  if (!input) {
    return false;
  }

  updateEditorImageUrlDraft(input.value);
  return true;
}

function handleEditorInsertLinkUrlInput(event) {
  const input = event.target.closest("[data-editor-insert-link-url-input]");
  if (!input) {
    return false;
  }

  updateEditorInsertLinkUrlDraft(input.value, input.dataset.editorInsertLinkUrlInput);
  const isValid = Boolean(validateEditorLinkUrl(input.value));
  const dialog = input.closest("[data-modal-dialog]");
  const submitButton = dialog.querySelector("[data-modal-default]");
  if (submitButton instanceof HTMLButtonElement) {
    submitButton.disabled = !isValid;
    submitButton.classList.toggle("is-disabled", !isValid);
    if (isValid) {
      submitButton.removeAttribute("aria-disabled");
    } else {
      submitButton.setAttribute("aria-disabled", "true");
    }
  }
  const errorText = dialog.querySelector("[data-editor-insert-link-url-error]");
  if (errorText instanceof HTMLElement) {
    errorText.hidden = !(input.value.trim().length > 0 && !isValid);
  }
  return true;
}

function handleEditorConflictResolutionInput(event) {
  const passageInput = event.target.closest("[data-editor-conflict-passage-input]");
  if (passageInput) {
    // Drafts already track input. A blur/change must not resize or replay them.
    if (event.type !== "input") return true;
    updateEditorConflictPassage(passageInput.dataset.editorConflictPassageInput, passageInput.value);
    syncEditorConflictResolutionTextareaHeight(passageInput);
    const modal = state.editorChapter?.conflictResolutionModal;
    const pending = conflictReviewPendingCount(modal);
    const card = passageInput.closest(".modal-card--editor-conflict");
    const save = card?.querySelector('[data-action="save-editor-conflict-resolution"]');
    if (save instanceof HTMLButtonElement) {
      save.disabled = pending > 0;
      if (pending) save.setAttribute("aria-disabled", "true");
      else save.removeAttribute("aria-disabled");
    }
    const feedback = card?.querySelector("[data-editor-conflict-pending]");
    if (feedback) feedback.textContent = pending ? `${pending} ${pending === 1 ? "passage needs" : "passages need"} a choice` : "Ready to save";
    const passage = passageInput.closest("[data-editor-conflict-passage]");
    const status = passage?.querySelector("[data-editor-conflict-result-status]");
    if (status) status.textContent = "Manually edited";
    passage?.querySelectorAll('[aria-pressed="true"]').forEach((button) => button.setAttribute("aria-pressed", "false"));
    return true;
  }
  const imageInput = event.target.closest("[data-editor-conflict-final-image-input]");
  if (imageInput) {
    updateEditorConflictResolutionFinalImageUrl(imageInput.value);
    syncEditorConflictResolutionTextareaHeight(imageInput);
    return true;
  }

  const imageCaptionInput = event.target.closest("[data-editor-conflict-final-image-caption-input]");
  if (imageCaptionInput) {
    updateEditorConflictResolutionFinalImageCaption(imageCaptionInput.value);
    syncEditorConflictResolutionTextareaHeight(imageCaptionInput);
    return true;
  }

  const attributionInput = event.target.closest("[data-editor-conflict-final-attribution-input]");
  if (attributionInput) {
    updateEditorConflictResolutionFinalAttribution(attributionInput.value);
    syncEditorConflictResolutionTextareaHeight(attributionInput);
    return true;
  }

  const footnoteInput = event.target.closest("[data-editor-conflict-final-footnote-input]");
  if (footnoteInput) {
    updateEditorConflictResolutionFinalFootnote(footnoteInput.value);
    syncEditorConflictResolutionTextareaHeight(footnoteInput);
    return true;
  }

  const input = event.target.closest("[data-editor-conflict-final-input]");
  if (!input) {
    return false;
  }

  updateEditorConflictResolutionFinalText(input.value);
  syncEditorConflictResolutionTextareaHeight(input);
  return true;
}

function handleChapterGlossarySelectInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-chapter-glossary-select]");
  if (!input) {
    return false;
  }

  void updateChapterGlossaryLinks(
    render,
    input.dataset.chapterId,
    input.value,
  );
  return true;
}

function handleChapterStatusSelectInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-chapter-status-select]");
  if (!input) {
    return false;
  }

  void updateChapterWorkflowStatus(
    render,
    input.dataset.chapterId,
    input.value,
  );
  return true;
}

function handleEditorExportLanguageInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-export-language-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }

  selectEditorExportLanguage(render, input.value);
  return true;
}

function handleEditorExportPaperSizeInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-editor-export-paper-size-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }

  selectEditorExportPaperSize(render, input.value);
  return true;
}

function syncProjectAddTranslationPasteControls(input) {
  const root = input.closest?.(".modal-backdrop") ?? globalThis.document;
  const continueButton = root?.querySelector?.('[data-action="submit-project-add-translation-paste"]');
  if (continueButton) {
    const disabled = !String(input.value ?? "").trim();
    continueButton.disabled = disabled;
    continueButton.classList?.toggle?.("is-disabled", disabled);
    if (disabled) {
      continueButton.setAttribute?.("disabled", "");
      continueButton.setAttribute?.("aria-disabled", "true");
      continueButton.setAttribute?.("data-offline-blocked", "true");
    } else {
      continueButton.removeAttribute?.("disabled");
      continueButton.removeAttribute?.("aria-disabled");
      continueButton.removeAttribute?.("data-offline-blocked");
    }
  }

  root
    ?.querySelector?.(".project-import-modal__error-badge")
    ?.remove?.();
}

function handleProjectAddTranslationInput(event, render) {
  const input = event.target.closest("[data-project-add-translation-textarea]");
  if (!input) {
    return false;
  }

  updateProjectAddTranslationPaste(render, input.value);
  syncProjectAddTranslationPasteControls(input);
  return true;
}

function handleProjectAddTranslationLinkInput(event, render) {
  const input = event.target.closest("[data-project-add-translation-link-input]");
  if (!input) {
    return false;
  }
  updateProjectAddTranslationLink(render, input.value);
  return true;
}

export function handlePasteEvent(event, render) {
  const input = event.target.closest("[data-project-add-translation-textarea]");
  if (!input) {
    return false;
  }

  const schedule =
    typeof globalThis.requestAnimationFrame === "function"
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : typeof globalThis.window?.requestAnimationFrame === "function"
        ? globalThis.window.requestAnimationFrame.bind(globalThis.window)
        : (callback) => setTimeout(callback, 0);

  schedule(() => {
    handleProjectAddTranslationInput({ target: input }, render);
  });
  return true;
}

function handleProjectImportLinkInput(event, render) {
  const input = event.target.closest("[data-project-import-link-input]");
  if (!input) {
    return false;
  }

  updateProjectImportLinkUrl(render, input.value);
  return true;
}

function handleProjectImportPastedTextInput(event, render) {
  const input = event.target.closest("[data-project-import-paste-textarea]");
  if (!input) {
    return false;
  }

  updateProjectImportPastedText(render, input.value);
  return true;
}

function handleAiKeyInput(event, render) {
  const input = event.target.closest("[data-ai-key-input]");
  if (!input) {
    return false;
  }

  const wasSaved = state.aiSettings.apiKeyIsSaved;
  const hadDraft = Boolean(state.aiSettings.apiKey?.trim());
  updateAiProviderSecretDraft(input.value);
  if (wasSaved || hadDraft !== Boolean(state.aiSettings.apiKey.trim())) {
    render?.();
  }
  return true;
}

function handleAiDetailedConfigurationInput(event, render) {
  const input = event.target.closest("[data-ai-settings-detailed-toggle]");
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return false;
  }

  updateAiActionDetailedConfiguration(render, input.checked);
  return true;
}

function handleAiSettingsAboutModalInput(event) {
  const input = event.target.closest("[data-ai-settings-about-dismiss-toggle]");
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return false;
  }

  updateAiSettingsAboutModalDontShowAgain(input.checked);
  return true;
}

function handleEditorImageReuseModalInput(event) {
  const input = event.target.closest("[data-editor-image-reuse-dont-show-again]");
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return false;
  }

  updateEditorImageReuseDontShowAgain(input.checked);
  return true;
}

function handleTelemetryDisclosureInput(event) {
  const input = event.target.closest("[data-telemetry-disclosure-enabled-toggle]");
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") {
    return false;
  }

  updateTelemetryDisclosureEnabled(input.checked);
  return true;
}

function handleAiActionProviderInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-ai-settings-provider-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }

  updateAiActionProvider(render, input.dataset.aiSettingsScope ?? "", input.value);
  return true;
}

function handleAiActionModelInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-ai-settings-model-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }

  void updateAiActionModel(render, input.dataset.aiSettingsScope ?? "", input.value);
  return true;
}

function handleWordPressTitleInput(event) {
  const input = event.target.closest("[data-wordpress-title-input]");
  if (!input) {
    return false;
  }

  updateWordPressTitle(input.value);
  return true;
}

function handleWordPressSearchInput(event) {
  const input = event.target.closest("[data-wordpress-search-input]");
  if (!input) {
    return false;
  }

  updateWordPressSearchQuery(input.value);
  return true;
}

function handleWordPressModeInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-wordpress-mode-input]");
  if (!input) {
    return false;
  }

  setWordPressExportMode(render, input.value);
  return true;
}

function handleWordPressConnectionInput(event) {
  const fields = [
    ["[data-wordpress-site-url-input]", "siteUrl"],
    ["[data-wordpress-username-input]", "username"],
    ["[data-wordpress-password-input]", "password"],
    ["[data-wordpress-insecure-input]", "allowInsecure"],
  ];
  for (const [selector, field] of fields) {
    const input = event.target.closest(selector);
    if (input) {
      updateWordPressConnectionField(field, field === "allowInsecure" ? input.checked : input.value);
      return true;
    }
  }
  return false;
}

function handleTeamCopyTitleInput(event) {
  const input = event.target.closest("[data-team-copy-title-input]");
  if (!input) {
    return false;
  }

  updateTeamCopyTitle(input.value);
  return true;
}

function handleTeamCopyTeamInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-team-copy-team-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }

  selectTeamCopyTargetTeam(render, input.value);
  return true;
}

function handleTeamCopyProjectInput(event, render) {
  if (event.type !== "change") {
    return false;
  }

  const input = event.target.closest("[data-team-copy-project-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }

  selectTeamCopyTargetProject(render, input.value);
  return true;
}

function handleProjectTransferNameInput(event, render) {
  const input = event.target.closest("[data-project-transfer-name-input]");
  if (!input) {
    return false;
  }
  updateProjectTransferName(input.value, render);
  return true;
}

function handleProjectTransferTeamInput(event, render) {
  if (event.type !== "change") {
    return false;
  }
  const input = event.target.closest("[data-project-transfer-team-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }
  selectProjectTransferTeam(render, input.value);
  return true;
}

function handleProjectTransferGlossaryInput(event, render) {
  if (event.type !== "change") {
    return false;
  }
  const input = event.target.closest("[data-project-transfer-glossary-select]");
  if (!(input instanceof HTMLSelectElement)) {
    return false;
  }
  selectProjectTransferGlossary(render, input.value);
  return true;
}

const inputHandlers = [
  handleProjectCreationInput,
  handleProjectPermanentDeleteInput,
  handleProjectClearDeletedFilesInput,
  handleTeamRenameInput,
  handleTeamPermanentDeleteInput,
  handleProjectRenameInput,
  handleProjectSearchInput,
  handleProjectSearchReplaceInput,
  handleChapterRenameInput,
  handleChapterPermanentDeleteInput,
  handleInviteUserInput,
  handleTeamMemberInput,
  handleGlossaryTitleInput,
  handleGlossarySourceLanguageInput,
  handleGlossaryTargetLanguageInput,
  handleGlossaryRenameInput,
  handleGlossaryPermanentDeleteInput,
  handleGlossaryTermSearchInput,
  handleGlossaryTermVariantInput,
  handleGlossaryTermVariantNoteInput,
  handleGlossaryTermNotesInput,
  handleGlossaryTermSiblingInput,
  handleGlossaryTermFootnoteInput,
  handleGlossaryResearchInput,
  handleQaListTitleInput,
  handleQaListLanguageInput,
  handleQaListRenameInput,
  handleQaListPermanentDeleteInput,
  handleQaTermSearchInput,
  handleQaTermTextInput,
  handleQaTermNotesInput,
  handleQaTermCaseSensitiveInput,
  handleQaTermRegularExpressionInput,
  handleEditorSrtPauseInput,
  handleEditorSourceLanguageInput,
  handleEditorTargetLanguageInput,
  handleEditorPreviewLanguageInput,
  handleEditorFontSizeInput,
  handleEditorFilterSelectInput,
  handleEditorSearchInput,
  handlePreviewSearchInput,
  handleEditorReplaceToggleInput,
  handleEditorExportFootnoteLinksToggleInput,
  handleEditorExportOmitCustomHtmlToggleInput,
  handleEditorExportPdfGrayscaleImagesInput,
  handleEditorReplaceInput,
  handleEditorReplaceRowSelectionInput,
  handleEditorRowFieldInput,
  handleEditorCommentDraftInput,
  handleEditorAssistantDraftInput,
  handleEditorAiTranslateAllLanguageInput,
  handleEditorAiReviewAllModeInput,
  handleEditorClearTranslationsLanguageInput,
  handleEditorImageUrlInput,
  handleEditorInsertLinkUrlInput,
  handleEditorConflictResolutionInput,
  handleChapterStatusSelectInput,
  handleChapterGlossarySelectInput,
  handleEditorExportLanguageInput,
  handleEditorExportPaperSizeInput,
  handleProjectImportLinkInput,
  handleProjectImportPastedTextInput,
  handleProjectAddTranslationLinkInput,
  handleProjectAddTranslationInput,
  handleAiKeyInput,
  handleAiDetailedConfigurationInput,
  handleAiSettingsAboutModalInput,
  handleEditorImageReuseModalInput,
  handleTelemetryDisclosureInput,
  handleAiActionProviderInput,
  handleAiActionModelInput,
  handleWordPressTitleInput,
  handleWordPressSearchInput,
  handleWordPressModeInput,
  handleWordPressConnectionInput,
  handleTeamCopyTitleInput,
  handleTeamCopyTeamInput,
  handleTeamCopyProjectInput,
  handleProjectTransferNameInput,
  handleProjectTransferTeamInput,
  handleProjectTransferGlossaryInput,
];

export function handleInputEvent(event, render) {
  for (const handler of inputHandlers) {
    if (handler(event, render)) {
      break;
    }
  }
}
