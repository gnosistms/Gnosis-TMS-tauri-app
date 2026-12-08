import {
  buildEditorFieldSelector,
  normalizeEditorContentKind,
} from "./editor-utils.js";

const SUPPORTED_FOCUSED_INPUT_SELECTORS = [
  "[data-team-rename-input]",
  "[data-project-rename-input]",
  "[data-project-transfer-name-input]",
  "[data-project-transfer-team-select]",
  "[data-project-transfer-glossary-select]",
  "[data-chapter-rename-input]",
  "[data-project-name-input]",
  "[data-invite-user-input]",
  "[data-team-permanent-delete-input]",
  "[data-project-permanent-delete-input]",
  "[data-project-clear-deleted-files-input]",
  "[data-glossary-title-input]",
  "[data-glossary-source-language-select]",
  "[data-glossary-target-language-select]",
  "[data-glossary-rename-input]",
  "[data-glossary-permanent-delete-input]",
  "[data-glossary-term-search-input]",
  "[data-glossary-term-notes-input]",
  "[data-glossary-term-sibling-input]",
  "[data-glossary-term-footnote-input]",
  "[data-editor-export-language-select]",
  "[data-editor-export-paper-size-select]",
  "[data-editor-export-pdf-grayscale-images]",
  "[data-editor-export-pdf-footnote-links]",
  "[data-team-copy-team-select]",
  "[data-team-copy-project-select]",
  "[data-team-copy-title-input]",
  "[data-project-import-link-input]",
  "[data-project-import-paste-textarea]",
  "[data-project-search-input]",
  "[data-project-replace-toggle]",
  "[data-project-replace-input]",
  "[data-project-replace-language]",
  "[data-editor-search-input]",
  "[data-preview-search-input]",
  "[data-editor-replace-input]",
  "[data-editor-insert-link-url-input]",
  "[data-editor-comment-draft]",
  "[data-editor-assistant-draft]",
  "[data-ai-key-input]",
  "[data-ai-settings-detailed-toggle]",
  "[data-ai-settings-provider-select]",
  "[data-ai-settings-model-select]",
  "[data-wordpress-title-input]",
  "[data-wordpress-search-input]",
  "[data-wordpress-site-url-input]",
  "[data-wordpress-username-input]",
  "[data-wordpress-password-input]",
];

function focusSnapshotSelector(activeElement) {
  if (activeElement instanceof HTMLTextAreaElement && activeElement.matches("[data-editor-row-field]")) {
    return buildEditorFieldSelector(
      activeElement.dataset.rowId ?? "",
      activeElement.dataset.languageCode ?? "",
      normalizeEditorContentKind(activeElement.dataset.contentKind),
      {
        footnoteMarker: activeElement.dataset.footnoteMarker,
      },
    );
  }

  if (activeElement instanceof HTMLInputElement && activeElement.matches("[data-editor-replace-row-select]")) {
    return `[data-editor-replace-row-select][data-row-id="${activeElement.dataset.rowId}"]`;
  }

  if (activeElement instanceof HTMLInputElement && activeElement.matches("[data-project-replace-select]")) {
    return `[data-project-replace-select="${activeElement.dataset.projectReplaceSelect}"][value="${CSS.escape(activeElement.value)}"]`;
  }

  if (activeElement instanceof HTMLSelectElement && activeElement.matches("[data-chapter-glossary-select]")) {
    return `[data-chapter-glossary-select][data-chapter-id="${activeElement.dataset.chapterId}"]`;
  }

  if (activeElement instanceof HTMLSelectElement && activeElement.matches("[data-chapter-status-select]")) {
    return `[data-chapter-status-select][data-chapter-id="${activeElement.dataset.chapterId}"]`;
  }

  // Glossary term editor variant fields are repeated per variant, so a bare
  // attribute selector would restore focus to the first row. Qualify by
  // side/index so focus returns to the field the user was actually editing
  // when a background render rebuilds the modal.
  if (activeElement instanceof HTMLTextAreaElement && activeElement.matches("[data-glossary-term-variant-input]")) {
    return `[data-glossary-term-variant-input][data-variant-side="${activeElement.dataset.variantSide}"][data-variant-index="${activeElement.dataset.variantIndex}"]`;
  }

  if (activeElement instanceof HTMLTextAreaElement && activeElement.matches("[data-glossary-term-variant-note-input]")) {
    return `[data-glossary-term-variant-note-input][data-variant-index="${activeElement.dataset.variantIndex}"]`;
  }

  // Glossary Research fields: qualified by field name / index so a render
  // returns focus (and the caret) to the field being edited.
  if (activeElement.matches("[data-research-field]")) {
    return `[data-research-field="${activeElement.dataset.researchField}"]`;
  }
  if (activeElement.matches("[data-research-variant-input]")) {
    return `[data-research-variant-input][data-variant-index="${activeElement.dataset.variantIndex}"]`;
  }
  if (activeElement.matches("[data-research-proposal]")) {
    return `[data-research-proposal="${activeElement.dataset.researchProposal}"]`;
  }
  if (activeElement.matches("[data-research-entry]")) {
    return `[data-research-entry="${activeElement.dataset.researchEntry}"]`;
  }
  if (activeElement.matches("[data-editor-glossary-entry-field]")) {
    return `[data-editor-glossary-entry-field="${activeElement.dataset.editorGlossaryEntryField}"]`;
  }

  return SUPPORTED_FOCUSED_INPUT_SELECTORS.find((candidate) => activeElement.matches(candidate)) ?? null;
}

export function captureFocusedInputState(doc = document) {
  const activeElement = doc?.activeElement;
  if (
    !(activeElement instanceof HTMLInputElement)
    && !(activeElement instanceof HTMLSelectElement)
    && !(activeElement instanceof HTMLTextAreaElement)
  ) {
    return null;
  }

  const selector = focusSnapshotSelector(activeElement);
  if (!selector) {
    return null;
  }

  const isEditorRowField =
    activeElement instanceof HTMLTextAreaElement
    && activeElement.matches("[data-editor-row-field]");
  const contentKind = isEditorRowField
    ? normalizeEditorContentKind(activeElement.dataset.contentKind)
    : "field";

  return {
    kind: isEditorRowField ? "editor-row-field" : "generic",
    selector,
    rowId: isEditorRowField ? (activeElement.dataset.rowId ?? "") : "",
    languageCode: isEditorRowField ? (activeElement.dataset.languageCode ?? "") : "",
    contentKind,
    ...(
      isEditorRowField && contentKind === "footnote"
        ? { footnoteMarker: activeElement.dataset.footnoteMarker ?? "" }
        : {}
    ),
    selectionStart:
      activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement
        ? activeElement.selectionStart
        : null,
    selectionEnd:
      activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement
        ? activeElement.selectionEnd
        : null,
    selectionDirection:
      activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement
        ? activeElement.selectionDirection
        : null,
  };
}

export function restoreFocusedInputState(focusSnapshot, doc = document) {
  if (!focusSnapshot) {
    return false;
  }

  const nextInput = doc?.querySelector?.(focusSnapshot.selector);
  if (
    (!(nextInput instanceof HTMLInputElement)
      && !(nextInput instanceof HTMLSelectElement)
      && !(nextInput instanceof HTMLTextAreaElement))
    || nextInput.disabled
  ) {
    return false;
  }

  nextInput.focus({ preventScroll: true });

  if (
    (nextInput instanceof HTMLInputElement || nextInput instanceof HTMLTextAreaElement)
    && typeof focusSnapshot.selectionStart === "number"
    && typeof focusSnapshot.selectionEnd === "number"
  ) {
    nextInput.setSelectionRange(
      focusSnapshot.selectionStart,
      focusSnapshot.selectionEnd,
      focusSnapshot.selectionDirection ?? "none",
    );
  }

  return true;
}

export function shouldRestoreFocusedInputStateForScope(focusSnapshot, scope = "full") {
  if (!focusSnapshot) {
    return false;
  }

  if (focusSnapshot.kind !== "editor-row-field") {
    return true;
  }

  return scope === "translate-body" || scope === "full";
}
