import { syncEditorRowTextareaHeight } from "./autosize.js";
import { syncEditorImagePreviewFrameWithResult } from "./editor-image-preview-size.js";
import { registerEditorFluencyToneMenu } from "./editor-fluency-tone-menu.js";
import { syncEditorVirtualizationRowLayout } from "./editor-virtualization.js";
import { closestEventTarget } from "./event-target.js";
import { isSaveShortcut } from "./events/keyboard-shortcuts.js";
import { onCurrentWebviewDragDrop, openExternalUrl } from "./runtime.js";
import { noteUserScrollIntent } from "./editor-scroll-session.js";
import { findEditorRowById } from "./editor-utils.js";
import { state } from "./state.js";
import {
  applyEditorTimingFieldBlur,
  collapseEditorMainField,
  collapseEditorImageCaption,
  collapseEmptyEditorFootnote,
  collapseEmptyEditorImageEditor,
  moveEditorPreviewSearch,
  dismissActiveIdleEditorImageUpload,
  flushDirtyEditorRows,
  handleDroppedEditorImageFile,
  handleDroppedEditorImagePath,
  runEditorAiAssistant,
  scheduleDirtyEditorRowScan,
  setActiveEditorField,
  submitEditorImageUrl,
  syncEditorGlossaryHighlightRowDom,
  toggleEditorRowFieldMarker,
  jumpFromPreviewBlockToTranslateMode,
} from "./translate-flow.js";
import { syncActiveEditorInlineStyleButtons } from "./editor-inline-markup-flow.js";
import {
  dismissEditorImageContextMenu,
  handleEditorImageContextMenuInvocationKeydown,
  handleEditorImageContextMenuKeydown,
  openEditorImageContextMenu,
} from "./editor-image-context-menu.js";
import {
  dismissEditorListStyleMenu,
  editorListStyleMenuContains,
  handleEditorListStyleMenuKeydown,
  toggleEditorListStyleMenu,
} from "./editor-list-style-menu.js";
import { renderEditorListMarkerOverlayHtml } from "./editor-list.js";

const PREVIEW_EDITABLE_BLOCK_SELECTOR = "[data-editor-preview-document] [data-preview-block][data-row-id]";
const ROW_LIFECYCLE_BUTTON_SELECTOR = '[data-action^="soft-delete-editor-row:"], [data-action^="restore-editor-row:"]';

function previewEditableBlockFromTarget(target) {
  if (!(target instanceof Element)) {
    return null;
  }

  if (target.closest("[data-editor-preview-document] a[href]")) {
    return null;
  }

  const block = target.closest(PREVIEW_EDITABLE_BLOCK_SELECTOR);
  return block instanceof HTMLElement ? block : null;
}

function selectableCardLanguageFromPointer(event) {
  const target = event.target;
  if (!(target instanceof Element) || target.closest(
    'button, a, input, textarea, select, label, [contenteditable], [data-action], [data-stop-row-action]',
  )) {
    return null;
  }

  const card = target.closest("[data-editor-row-card] .card--translation");
  if (!(card instanceof HTMLElement)) {
    return null;
  }
  if (target.closest("[data-editor-glossary-field-stack]")) {
    return card.classList.contains("is-deleted") ? target.closest("[data-editor-language-panel]") : null;
  }

  const panels = Array.from(card.querySelectorAll("[data-editor-language-panel]"));
  // A section's top border is the visible language divider. Extend each
  // section horizontally to the card edges; give outer padding and the gap
  // before the next divider to the adjacent section, leaving no dead zones.
  let selected = panels[0] ?? null;
  for (const panel of panels) {
    if (panel.getBoundingClientRect().top > event.clientY) break;
    selected = panel;
  }
  return selected;
}

export function activeElementKeepsEditorControlOpen(
  rowId,
  languageCode,
  doc = document,
  chapterState = state.editorChapter,
) {
  if (!rowId || !languageCode) {
    return false;
  }

  const activeElement = doc?.activeElement;
  if (!activeElement || typeof activeElement.closest !== "function") {
    return false;
  }

  const cluster = activeElement.closest("[data-editor-language-cluster]");
  if (
    cluster?.dataset?.rowId === rowId
    && cluster?.dataset?.languageCode === languageCode
  ) {
    return true;
  }

  if (chapterState?.pendingH1RowId === rowId && activeElement.closest('[data-modal-dialog="editor-multiple-h1"]')) {
    return true;
  }

  const insertLinkInput = activeElement.closest("[data-editor-insert-link-url-input]");
  const insertLinkModal = chapterState?.insertLinkModal;
  return Boolean(
    insertLinkInput
    && insertLinkModal?.isOpen === true
    && insertLinkModal.mode === "url"
    && insertLinkModal.rowId === rowId
    && insertLinkModal.languageCode === languageCode,
  );
}

function droppedEditorImageFile(dataTransfer) {
  const directFile = dataTransfer?.files?.[0];
  if (directFile) {
    return directFile;
  }

  if (!dataTransfer?.items) {
    return null;
  }

  for (const item of Array.from(dataTransfer.items)) {
    if (item?.kind !== "file" || typeof item.getAsFile !== "function") {
      continue;
    }

    const file = item.getAsFile();
    if (file) {
      return file;
    }
  }

  return null;
}

function refocusEditorRowFieldAfterRender(rowId, languageCode) {
  if (!rowId || !languageCode) {
    return;
  }

  const focusField = () => {
    const nextField = document.querySelector(
      `[data-editor-row-field][data-row-id="${CSS.escape(rowId)}"][data-language-code="${CSS.escape(languageCode)}"]`,
    );
    if (nextField instanceof HTMLTextAreaElement) {
      nextField.focus({ preventScroll: true });
      return true;
    }
    return false;
  };

  // Row patches render synchronously, so the replacement field usually exists
  // already. Focusing it now (not next frame) matters: a focusout collapse
  // check queued by the patch would otherwise run first, see focus on body,
  // and close the editor this refocus targets.
  if (focusField()) {
    return;
  }

  requestAnimationFrame(() => {
    focusField();
  });
}

function activeEditorControlRowId() {
  const control = activeEditorControl();
  return control instanceof HTMLElement ? (control.dataset.rowId ?? "") : "";
}

function activeEditorControl() {
  const activeElement = document.activeElement;
  if (!(activeElement instanceof Element)) {
    return null;
  }

  const control = activeElement.closest(
    "[data-editor-row-field], [data-editor-image-url-input], [data-editor-image-upload-dropzone]",
  );
  return control instanceof HTMLElement ? control : null;
}

function textOffsetFromDomPoint(container, node, offset) {
  if (!(container instanceof HTMLElement) || !(node instanceof Node) || !container.contains(node)) {
    return null;
  }

  const range = document.createRange();
  range.selectNodeContents(container);
  try {
    range.setEnd(node, offset);
  } catch {
    return null;
  }

  return Math.max(0, Math.min(container.textContent?.length ?? 0, range.toString().length));
}

function displayFieldOffsetFromPoint(displayField, clientX, clientY) {
  const displayText = displayField?.querySelector?.("[data-editor-display-text]");
  if (!(displayField instanceof HTMLElement) || !(displayText instanceof HTMLElement)) {
    return null;
  }

  if (typeof document.caretPositionFromPoint === "function") {
    const caretPosition = document.caretPositionFromPoint(clientX, clientY);
    const nextOffset = textOffsetFromDomPoint(
      displayText,
      caretPosition?.offsetNode ?? null,
      caretPosition?.offset ?? 0,
    );
    if (Number.isInteger(nextOffset)) {
      return nextOffset;
    }
  }

  if (typeof document.caretRangeFromPoint === "function") {
    const caretRange = document.caretRangeFromPoint(clientX, clientY);
    const nextOffset = textOffsetFromDomPoint(
      displayText,
      caretRange?.startContainer ?? null,
      caretRange?.startOffset ?? 0,
    );
    if (Number.isInteger(nextOffset)) {
      return nextOffset;
    }
  }

  return displayText.textContent?.length ?? 0;
}

const SCROLL_INTENT_KEYS = new Set([
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
  " ",
]);

// User scroll intent must come from input events: `scroll` events fire for
// programmatic scrollTop writes too, so listening to them would let the app
// treat its own restores as user scrolling. Listeners are delegated (checked
// via closest) because the scroll container is destroyed and recreated on
// every translate-body render.
function registerTranslateScrollIntentEvents(app) {
  const withinTranslateScroll = (target) =>
    target instanceof Element && target.closest(".translate-main-scroll") !== null;

  app.addEventListener("wheel", (event) => {
    if (withinTranslateScroll(event.target)) {
      noteUserScrollIntent("wheel");
    }
  }, { passive: true, capture: true });

  app.addEventListener("touchmove", (event) => {
    if (withinTranslateScroll(event.target)) {
      noteUserScrollIntent("touch");
    }
  }, { passive: true, capture: true });

  // A pointerdown whose target IS the scroll container (not a child) hits the
  // scrollbar gutter — the start of a scrollbar drag.
  app.addEventListener("pointerdown", (event) => {
    if (
      event.target instanceof HTMLElement
      && event.target.classList.contains("translate-main-scroll")
    ) {
      noteUserScrollIntent("scrollbar");
    }
  }, { passive: true, capture: true });

  app.addEventListener("keydown", (event) => {
    if (!SCROLL_INTENT_KEYS.has(event.key)) {
      return;
    }

    // Keys typed into editor fields edit text; they only scroll when focus is
    // on the scroll container or a non-editing element inside it.
    const target = event.target;
    if (
      target instanceof HTMLTextAreaElement
      || target instanceof HTMLInputElement
      || target instanceof HTMLSelectElement
    ) {
      return;
    }

    if (withinTranslateScroll(target)) {
      noteUserScrollIntent("key");
    }
  }, { passive: true, capture: true });
}

// The list field's marker overlay follows its text and the line holding the caret.
function syncEditorListMarkerOverlay(field) {
  if (!(field instanceof HTMLTextAreaElement)) {
    return;
  }
  const stack = field.closest("[data-editor-glossary-field-stack]");
  const markers = stack?.querySelector("[data-editor-list-markers]");
  if (!(markers instanceof HTMLElement)) {
    return;
  }
  const caretLine = field.selectionStart === field.selectionEnd && document.activeElement === field
    ? field.value.slice(0, field.selectionStart).split("\n").length - 1
    : -1;
  const html = renderEditorListMarkerOverlayHtml(field.value, stack.dataset.rowTextStyle, caretLine);
  if (markers.innerHTML !== html) {
    markers.innerHTML = html;
  }
}

export function registerTranslateEditorDomEvents(app, render) {
  registerEditorFluencyToneMenu(app, render);
  app.addEventListener("contextmenu", (event) => {
    const image = closestEventTarget(event.target, "[data-editor-image-context-menu-target]");
    if (!(image instanceof HTMLElement)) {
      dismissEditorImageContextMenu(app);
      return;
    }
    if (openEditorImageContextMenu(app, event, image)) {
      event.preventDefault();
    }
  });

  app.addEventListener("pointerdown", (event) => {
    if (!editorListStyleMenuContains(event.target)) {
      dismissEditorListStyleMenu(app);
    }
    if (closestEventTarget(event.target, "[data-editor-image-context-menu-popover]")) {
      return;
    }
    dismissEditorImageContextMenu(app);
  });

  window.addEventListener("blur", () => {
    dismissEditorImageContextMenu(app);
    dismissEditorListStyleMenu(app);
  });
  window.addEventListener("resize", () => {
    dismissEditorImageContextMenu(app);
    dismissEditorListStyleMenu(app);
  });
  // The menu is fixed to the viewport, so it cannot follow its button.
  app.addEventListener("scroll", () => dismissEditorListStyleMenu(app), { passive: true, capture: true });

  let pendingImageUrlCloseRequest = null;

  registerTranslateScrollIntentEvents(app);

  void onCurrentWebviewDragDrop((event) => {
    if (event?.payload?.type !== "drop") {
      return;
    }

    const droppedPaths = Array.isArray(event?.payload?.paths)
      ? event.payload.paths
      : [];
    const droppedPath = droppedPaths.find((value) => typeof value === "string" && value.trim());
    if (!droppedPath) {
      return;
    }

    void handleDroppedEditorImagePath(render, droppedPath);
  });

  app.addEventListener("focusin", (event) => {
    const input = closestEventTarget(event.target, "[data-editor-row-field]");
    if (!(input instanceof HTMLTextAreaElement)) {
      return;
    }

    if (input.dataset.contentKind === "attribution") {
      input.closest(".translation-language-panel__attribution")?.setAttribute("data-editor-attribution-editing", "");
    }
    const rowId = input.dataset.rowId ?? "";
    const languageCode = input.dataset.languageCode ?? "";
    void setActiveEditorField(render, rowId, languageCode, { input });
    syncEditorRowTextareaHeight(input);
    syncActiveEditorInlineStyleButtons();
    requestAnimationFrame(() => syncEditorVirtualizationRowLayout(input));
    requestAnimationFrame(() => {
      const activeElement = document.activeElement;
      if (
        !(activeElement instanceof HTMLTextAreaElement)
        || !activeElement.matches("[data-editor-row-field]")
        || activeElement.dataset.rowId !== rowId
        || activeElement.dataset.languageCode !== languageCode
      ) {
        return;
      }

      void flushDirtyEditorRows(render, { excludeRowId: rowId });
    });
  });

  app.addEventListener("mousedown", (event) => {
    // Refresh preserves the draft. Glossary and QA save it on click. A blur
    // on mousedown could submit a write that fails before that same click.
    if (
      closestEventTarget(event.target, '[data-action="refresh-page"], [data-action="open-editor-glossary"], [data-action="open-editor-qa"]')
      && document.activeElement instanceof HTMLTextAreaElement
      && document.activeElement.matches("[data-editor-row-field]")
    ) {
      event.preventDefault();
      return;
    }

    // Keep closed-note marker presses from blurring and remounting the row
    // before mouseup can dispatch their click action.
    const button = closestEventTarget(
      event.target,
      "[data-editor-row-text-style-button], [data-editor-list-style-button], [data-editor-list-style-option], [data-editor-inline-style-button], [data-editor-separator-button], [data-editor-link-button], [data-editor-footnote-button], [data-editor-footnote-display], [data-editor-image-button], [data-editor-image-caption-button], [data-editor-image-upload-dropzone], [data-editor-image-upload-close-button], [data-editor-image-url-close-button], [data-editor-image-url-status-button], [data-editor-language-image-remove-button], [data-editor-row-connection], [data-action^=\"switch-editor-sidebar-tab:\"], [data-action^=\"restore-editor-history:\"], [data-action^=\"run-editor-ai-translate:\"], [data-action^=\"apply-editor-assistant-draft:\"], [data-action^=\"review-editor-text-now:\"], [data-action=\"review-editor-text-now\"], [data-action=\"apply-editor-ai-review\"], [data-preview-search-nav-button]",
    );
    if (!button && !closestEventTarget(event.target, '[data-ai-review-diff-part], [data-action="toggle-editor-ai-review-diff"], [data-fluency-split]')) {
      return;
    }

    event.preventDefault();
  });

  app.addEventListener("pointerdown", (event) => {
    if (!(event instanceof PointerEvent) || event.button !== 0) {
      return;
    }

    // Blurring an open field can replace its row between pointerdown and click.
    // Move focus when the click arrives so both the row action and blur-save run.
    if (closestEventTarget(event.target, ROW_LIFECYCLE_BUTTON_SELECTOR) && activeEditorControl()) {
      event.preventDefault();
      return;
    }

    const externalLink = closestEventTarget(event.target, "a[href]");
    if (
      externalLink instanceof HTMLAnchorElement
      && /^https?:\/\//i.test(externalLink.getAttribute("href") ?? "")
    ) {
      event.preventDefault();
      return;
    }

    const cardLanguage = selectableCardLanguageFromPointer(event);
    if (cardLanguage) {
      const rowId = cardLanguage.dataset.rowId ?? "";
      const languageCode = cardLanguage.dataset.languageCode ?? "";
      dismissActiveIdleEditorImageUpload(render);
      // Keep normal blur behavior so an existing draft is saved/collapsed.
      // Selection itself must never open an editing control.
      void setActiveEditorField(render, rowId, languageCode);
      return;
    }

    const displayField = closestEventTarget(event.target, "[data-editor-display-field]");
    if (displayField instanceof HTMLButtonElement) {
      const rowId = displayField.dataset.rowId ?? "";
      const languageCode = displayField.dataset.languageCode ?? "";
      const previouslyFocusedControl = activeEditorControl();
      const previouslyFocusedRowId = previouslyFocusedControl?.dataset?.rowId ?? "";
      if (previouslyFocusedRowId && previouslyFocusedRowId !== rowId) {
        scheduleDirtyEditorRowScan(render, previouslyFocusedRowId);
      }
      const pendingSelectionOffset = displayFieldOffsetFromPoint(displayField, event.clientX, event.clientY);
      if (
        previouslyFocusedControl instanceof HTMLTextAreaElement
        && previouslyFocusedControl.dataset.contentKind === "footnote"
        && previouslyFocusedRowId === rowId
        && previouslyFocusedControl.dataset.languageCode === languageCode
      ) {
        collapseEmptyEditorFootnote(render, rowId, languageCode);
      }
      event.preventDefault();
      void setActiveEditorField(render, rowId, languageCode, {
        openEditor: true,
        pendingSelectionOffset,
        target: displayField,
      });
      return;
    }

    const editorControl = closestEventTarget(
      event.target,
      "[data-editor-row-text-style-button], [data-editor-inline-style-button], [data-editor-separator-button], [data-editor-link-button], [data-editor-footnote-button], [data-editor-footnote-display], [data-editor-image-button], [data-editor-image-caption-button], [data-editor-image-upload-close-button], [data-editor-image-url-close-button], [data-editor-image-url-status-button], [data-editor-language-image-remove-button], [data-editor-row-connection], [data-action^=\"switch-editor-sidebar-tab:\"], [data-fluency-split]",
    );
    const imageOpenButton = closestEventTarget(
      event.target,
      '[data-action="open-editor-image-url"], [data-action="open-editor-image-upload"]',
    );
    const uploadDropzone = closestEventTarget(event.target, "[data-editor-image-upload-dropzone]");
    const uploadCloseButton = closestEventTarget(event.target, "[data-editor-image-upload-close-button]");
    const imageUrlCloseButton = closestEventTarget(event.target, "[data-editor-image-url-close-button]");
    const previewSearchNavButton = closestEventTarget(event.target, "[data-preview-search-nav-button]");
    const aiTranslateButton = closestEventTarget(event.target, '[data-action^="run-editor-ai-translate:"]');
    const nextTextarea = closestEventTarget(event.target, "[data-editor-row-field]");
    const dismissedUploadEditor =
      !(editorControl instanceof HTMLElement)
      && !(uploadDropzone instanceof HTMLButtonElement)
      && !(uploadCloseButton instanceof HTMLButtonElement)
      && !(aiTranslateButton instanceof HTMLButtonElement)
      && !(previewSearchNavButton instanceof HTMLButtonElement)
      && dismissActiveIdleEditorImageUpload(render);
    if (dismissedUploadEditor && nextTextarea instanceof HTMLTextAreaElement) {
      refocusEditorRowFieldAfterRender(
        nextTextarea.dataset.rowId ?? "",
        nextTextarea.dataset.languageCode ?? "",
      );
      // The dismissal patch replaced the pressed textarea, so the browser's
      // default focus action would land on the detached node's container and
      // blur the field just refocused above.
      event.preventDefault();
    }
    if (uploadDropzone instanceof HTMLButtonElement) {
      event.preventDefault();
      return;
    }

    if (uploadCloseButton instanceof HTMLButtonElement) {
      event.preventDefault();
      return;
    }

    if (imageUrlCloseButton instanceof HTMLButtonElement) {
      pendingImageUrlCloseRequest = {
        rowId: imageUrlCloseButton.dataset.rowId ?? "",
        languageCode: imageUrlCloseButton.dataset.languageCode ?? "",
      };
      event.preventDefault();
      return;
    }

    if (previewSearchNavButton instanceof HTMLButtonElement) {
      event.preventDefault();
      return;
    }

    if (aiTranslateButton instanceof HTMLButtonElement) {
      event.preventDefault();
      return;
    }

    if (imageOpenButton instanceof HTMLButtonElement) {
      event.preventDefault();
      return;
    }

    const button = closestEventTarget(
      event.target,
      '[data-action="toggle-editor-reviewed"], [data-action="toggle-editor-please-check"]',
    );
    if (!(button instanceof HTMLButtonElement)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const rowId = button.dataset.rowId ?? "";
    const languageCode = button.dataset.languageCode ?? "";
    const kind = button.dataset.action === "toggle-editor-reviewed" ? "reviewed" : "please-check";
    void toggleEditorRowFieldMarker(render, rowId, languageCode, kind);
  });

  app.addEventListener("click", (event) => {
    const lifecycleButton = closestEventTarget(event.target, ROW_LIFECYCLE_BUTTON_SELECTOR);
    if (lifecycleButton && activeEditorControl()) {
      lifecycleButton.focus({ preventScroll: true });
    }
    if (closestEventTarget(event.target, ".editor-image-context-menu__item")) {
      dismissEditorImageContextMenu(app);
    }
    if (closestEventTarget(event.target, "[data-editor-list-style-option]")) {
      dismissEditorListStyleMenu(app);
    }
    const listStyleButton = closestEventTarget(event.target, "[data-editor-list-style-button]");
    if (listStyleButton instanceof HTMLButtonElement) {
      // A keyboard press reports no click count; it moves focus into the menu.
      toggleEditorListStyleMenu(app, listStyleButton, { focusMenu: event.detail === 0 });
      return;
    }
    const externalLink = closestEventTarget(event.target, "a[href]");
    if (
      externalLink instanceof HTMLAnchorElement
      && /^https?:\/\//i.test(externalLink.getAttribute("href") ?? "")
    ) {
      event.preventDefault();
      event.stopPropagation();
      openExternalUrl(externalLink.getAttribute("href") ?? "");
      return;
    }

    const displayField = closestEventTarget(event.target, "[data-editor-display-field]");
    if (displayField instanceof HTMLButtonElement) {
      const rowId = displayField.dataset.rowId ?? "";
      const languageCode = displayField.dataset.languageCode ?? "";
      if (
        state.editorChapter?.mainFieldEditor?.rowId === rowId
        && state.editorChapter?.mainFieldEditor?.languageCode === languageCode
      ) {
        return;
      }

      event.preventDefault();
      void setActiveEditorField(render, rowId, languageCode, {
        openEditor: true,
        pendingSelectionOffset: displayField.textContent?.length ?? 0,
        target: displayField,
      });
      return;
    }

    const button = closestEventTarget(
      event.target,
      '[data-action="toggle-editor-reviewed"], [data-action="toggle-editor-please-check"]',
    );
    if (!button) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
  });

  app.addEventListener("dblclick", (event) => {
    const previewBlock = previewEditableBlockFromTarget(event.target);
    if (!previewBlock) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    jumpFromPreviewBlockToTranslateMode(render, previewBlock);
  });

  app.addEventListener("focusout", (event) => {
    const timingInput = closestEventTarget(event.target, "[data-editor-timing-field]");
    if (timingInput instanceof HTMLInputElement) {
      // Deferred like the other blur handlers so focus has settled; validation
      // and persistence live in editor-timing-flow.js.
      requestAnimationFrame(() => {
        if (document.activeElement === timingInput) {
          return;
        }
        applyEditorTimingFieldBlur(render, timingInput);
      });
      return;
    }

    const target = closestEventTarget(
      event.target,
      "[data-editor-row-field], [data-editor-image-url-input], [data-editor-image-upload-dropzone]",
    );
    const textarea = target?.closest?.("[data-editor-row-field]");
    const imageUrlInput = target?.closest?.("[data-editor-image-url-input]");
    const imageUploadDropzone = target?.closest?.("[data-editor-image-upload-dropzone]");
    const control = textarea ?? imageUrlInput ?? imageUploadDropzone;
    if (!(control instanceof HTMLElement)) {
      return;
    }

    const rowId = control.dataset.rowId ?? "";
    const languageCode = control.dataset.languageCode ?? "";
    const contentKind = textarea?.dataset.contentKind ?? "";
    // A save shortcut also blurs the field. Capture the row before any
    // navigation click can start a separate save during the deferred blur.
    const rowAtBlur = textarea ? findEditorRowById(rowId, state.editorChapter) : null;
    if (
      imageUrlInput instanceof HTMLInputElement
      && pendingImageUrlCloseRequest?.rowId === rowId
      && pendingImageUrlCloseRequest?.languageCode === languageCode
    ) {
      pendingImageUrlCloseRequest = null;
      return;
    }
    if (textarea instanceof HTMLTextAreaElement) {
      requestAnimationFrame(() => {
        // Window deactivation can retain the active element. Keep the editing
        // state until focus actually moves, rather than relying on :focus-within
        // being repainted consistently as the native window is reactivated.
        if (contentKind === "attribution" && document.activeElement !== textarea) {
          textarea.closest(".translation-language-panel__attribution")?.removeAttribute("data-editor-attribution-editing");
        }
        syncEditorRowTextareaHeight(textarea);
        syncEditorVirtualizationRowLayout(textarea);
        syncActiveEditorInlineStyleButtons();
      });
    }
    if (imageUrlInput instanceof HTMLInputElement) {
      requestAnimationFrame(() => {
        if (document.activeElement === imageUrlInput) {
          return;
        }

        void submitEditorImageUrl(render, rowId, languageCode);
      });
      return;
    }
    if (textarea instanceof HTMLTextAreaElement && contentKind === "image-caption") {
      requestAnimationFrame(() => {
        if (document.activeElement === textarea) {
          return;
        }

        if (activeElementKeepsEditorControlOpen(rowId, languageCode)) {
          return;
        }

        collapseEditorImageCaption(render, rowId, languageCode);
        scheduleDirtyEditorRowScan(render, rowId, { quoteLanguageCode: languageCode, rowAtBlur });
      });
      return;
    }
    requestAnimationFrame(() => {
      if (imageUploadDropzone instanceof HTMLElement && !document.hasFocus()) {
        return;
      }

      if (activeElementKeepsEditorControlOpen(rowId, languageCode)) {
        return;
      }

      collapseEditorMainField(render, rowId, languageCode);
      collapseEmptyEditorFootnote(render, rowId, languageCode);
      collapseEmptyEditorImageEditor(render, rowId, languageCode);
      void submitEditorImageUrl(render, rowId, languageCode);
      if (textarea instanceof HTMLTextAreaElement) {
        scheduleDirtyEditorRowScan(render, rowId, { quoteLanguageCode: languageCode, rowAtBlur });
      }
    });
  });

  app.addEventListener("keydown", (event) => {
    if (handleEditorListStyleMenuKeydown(app, event)) {
      return;
    }
    if (handleEditorImageContextMenuInvocationKeydown(app, event)) {
      return;
    }
    if (handleEditorImageContextMenuKeydown(app, event)) {
      return;
    }
    if (event.key === "Escape") {
      dismissEditorImageContextMenu(app, { restoreFocus: true });
    }
    if (
      event.defaultPrevented
      || event.repeat
      || event.isComposing
    ) {
      return;
    }

    const timingField = closestEventTarget(event.target, "[data-editor-timing-field]");
    if (timingField instanceof HTMLInputElement) {
      if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        timingField.blur();
      }
      return;
    }

    const previewSearchInput = closestEventTarget(event.target, "[data-preview-search-input]");
    if (previewSearchInput instanceof HTMLInputElement) {
      const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
      if (
        key === "enter"
        && !event.metaKey
        && !event.ctrlKey
        && !event.altKey
      ) {
        event.preventDefault();
        moveEditorPreviewSearch(render, event.shiftKey ? "previous" : "next");
      }
      return;
    }

    // Return sends; Shift+Return keeps the native newline.
    const assistantDraftInput = closestEventTarget(event.target, "[data-editor-assistant-draft]");
    if (assistantDraftInput instanceof HTMLTextAreaElement) {
      const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
      if (
        key === "enter"
        && !event.shiftKey
        && !event.metaKey
        && !event.ctrlKey
        && !event.altKey
      ) {
        event.preventDefault();
        void runEditorAiAssistant(render);
      }
      return;
    }

    const input = closestEventTarget(event.target, "[data-editor-image-url-input]");
    if (!(input instanceof HTMLInputElement) || !isSaveShortcut(event)) {
      return;
    }

    event.preventDefault();
    void submitEditorImageUrl(render, input.dataset.rowId ?? "", input.dataset.languageCode ?? "");
  });

  app.addEventListener("dragover", (event) => {
    const dropzone = closestEventTarget(event.target, "[data-editor-image-upload-dropzone]");
    if (!(dropzone instanceof HTMLElement)) {
      return;
    }

    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  });

  app.addEventListener("drop", (event) => {
    const dropzone = closestEventTarget(event.target, "[data-editor-image-upload-dropzone]");
    if (!(dropzone instanceof HTMLElement)) {
      return;
    }

    event.preventDefault();
    const file = droppedEditorImageFile(event.dataTransfer);
    if (!file) {
      return;
    }

    void handleDroppedEditorImageFile(
      render,
      dropzone.dataset.rowId ?? "",
      dropzone.dataset.languageCode ?? "",
      file,
    );
  });

  app.addEventListener("load", (event) => {
    const image = closestEventTarget(event.target, "[data-editor-language-image-preview-img]");
    if (!(image instanceof HTMLImageElement)) {
      return;
    }

    syncEditorImagePreviewFrameWithResult(image);
  }, true);

  app.addEventListener("beforeinput", (event) => {
    const input = closestEventTarget(event.target, "[data-editor-row-field]");
    if (!(input instanceof HTMLTextAreaElement)) {
      return;
    }

    const row = state.editorChapter?.rows?.find?.((candidate) => candidate?.rowId === input.dataset.rowId) ?? null;
    if (!row || (row.freshness !== "stale" && row.remotelyDeleted !== true)) {
      return;
    }

    event.preventDefault();
    void setActiveEditorField(render, input.dataset.rowId ?? "", input.dataset.languageCode ?? "", {
      input,
      suppressNotice: true,
    });
  }, true);

  app.addEventListener("compositionstart", (event) => {
    const input = closestEventTarget(event.target, "[data-editor-row-field]");
    if (input instanceof HTMLTextAreaElement) input.dataset.editorComposing = "true";
  });

  for (const type of ["compositionend", "focusout"]) {
    app.addEventListener(type, (event) => {
      const input = closestEventTarget(event.target, "[data-editor-row-field]");
      if (!(input instanceof HTMLTextAreaElement) || input.dataset.editorComposing !== "true") return;
      delete input.dataset.editorComposing;
      queueMicrotask(() => {
        if (!input.isConnected || input.dataset.editorComposing === "true") return;
        syncEditorRowTextareaHeight(input);
        syncEditorGlossaryHighlightRowDom(input.dataset.rowId);
        syncEditorVirtualizationRowLayout(input);
      });
    });
  }

  app.addEventListener("input", (event) => {
    syncEditorListMarkerOverlay(closestEventTarget(event.target, "[data-editor-row-field][data-text-is-list]"));
    const input = closestEventTarget(event.target, "[data-editor-srt-recovery]");
    if (input instanceof HTMLTextAreaElement) updateSrtGroupDraft(input.dataset.rowId, input.dataset.languageCode, input.value);
  });

  document.addEventListener("selectionchange", () => {
    syncActiveEditorInlineStyleButtons(document);
    if (document.activeElement?.matches?.("[data-editor-row-field][data-text-is-list]")) {
      syncEditorListMarkerOverlay(document.activeElement);
    }
  });
}
import { updateSrtGroupDraft } from "./editor-srt-group-edit-flow.js";
