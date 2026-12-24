import {
  Virtualizer,
  defaultRangeExtractor,
  elementScroll,
  observeElementOffset,
  observeElementRect,
} from "@tanstack/virtual-core";
import { syncEditorRowTextareaHeights } from "./autosize.js";
import {
  captureRenderedEditorImageDebugState,
  installEditorImageDebugWindowApi,
  logEditorImageDebugDiff,
  logEditorImageLifecycleEvent,
  logEditorImageRowHeightChange,
} from "./editor-image-debug.js";
import {
  syncEditorImagePreviewFrameWithResult,
  takeEditorImagePreviewFrameSyncResult,
} from "./editor-image-preview-size.js";
import {
  EDITOR_ROW_GAP_PX,
  EDITOR_VIRTUAL_GROUP_SIZE,
  EDITOR_VIRTUALIZATION_INITIAL_VIEWPORT_PX,
  EDITOR_VIRTUALIZATION_SCROLL_REASON,
  editorVirtualGroupBounds,
  estimateEditorRowHeight,
  nextScheduledEditorRenderReason,
  resolveEditorVirtualRangeState,
} from "./editor-virtualization-shared.js";
import { createEditorVisibleGlossarySync } from "./editor-visible-glossary-sync.js";
import { buildEditorScreenViewModel } from "./editor-screen-model.js";
import { renderTranslationContentRowsRange } from "./editor-row-render.js";
import { buildEditorFieldSelector } from "./editor-utils.js";
import {
  captureVisibleTranslateRowLocation,
  pendingTranslateAnchorRowId,
  resolveTranslateRowAnchor,
  restoreTranslateRowAnchor,
} from "./scroll-state.js";
import {
  isUserScrollBasisCurrent,
  readUserScrollGeneration,
  updateSessionAnchor,
} from "./editor-scroll-session.js";
import { logEditorScrollDebug } from "./editor-scroll-debug.js";

// Give the next group time to mount and paint before it enters view.
const EDITOR_VIRTUALIZER_OVERSCAN_ROWS = 2;

function captureFocusedEditorField(root) {
  const activeElement = root.ownerDocument?.activeElement;
  if (!(activeElement instanceof HTMLTextAreaElement) || !activeElement.matches("[data-editor-row-field]")) {
    return null;
  }

  return {
    rowId: activeElement.dataset.rowId ?? "",
    languageCode: activeElement.dataset.languageCode ?? "",
    contentKind:
      activeElement.dataset.contentKind === "footnote"
        ? "footnote"
        : activeElement.dataset.contentKind === "image-caption"
          ? "image-caption"
          : "field",
    footnoteMarker:
      activeElement.dataset.contentKind === "footnote"
        ? (activeElement.dataset.footnoteMarker ?? "")
        : "",
    selectionStart: activeElement.selectionStart,
    selectionEnd: activeElement.selectionEnd,
    selectionDirection: activeElement.selectionDirection ?? "none",
  };
}

function restoreFocusedEditorField(root, snapshot) {
  if (!snapshot?.rowId || !snapshot.languageCode) {
    return;
  }

  const selector = buildEditorFieldSelector(
    snapshot.rowId,
    snapshot.languageCode,
    snapshot.contentKind,
    {
      footnoteMarker: snapshot.footnoteMarker,
    },
  );
  const nextField = root.querySelector(selector);
  if (!(nextField instanceof HTMLTextAreaElement)) {
    return;
  }

  nextField.focus({ preventScroll: true });
  if (typeof snapshot.selectionStart === "number" && typeof snapshot.selectionEnd === "number") {
    nextField.setSelectionRange(
      snapshot.selectionStart,
      snapshot.selectionEnd,
      snapshot.selectionDirection,
    );
  }
}

function normalizeEditorRowIds(rowIds) {
  if (!Array.isArray(rowIds) || rowIds.length === 0) {
    return [];
  }

  const normalizedRowIds = [];
  const seen = new Set();
  rowIds.forEach((rowId) => {
    const normalizedRowId =
      typeof rowId === "string" && rowId.trim()
        ? rowId.trim()
        : "";
    if (!normalizedRowId || seen.has(normalizedRowId)) {
      return;
    }

    seen.add(normalizedRowId);
    normalizedRowIds.push(normalizedRowId);
  });

  return normalizedRowIds;
}

function clearCachedRowHeights(rowIds, ...caches) {
  const normalizedRowIds = normalizeEditorRowIds(rowIds);
  if (normalizedRowIds.length === 0) {
    return false;
  }

  let changed = false;
  caches.forEach((cache) => {
    if (!(cache instanceof Map)) {
      return;
    }

    normalizedRowIds.forEach((rowId) => {
      changed = cache.delete(rowId) || changed;
    });
  });

  return changed;
}

function isMountedEditorElement(value) {
  return typeof HTMLElement !== "undefined" && value instanceof HTMLElement;
}

function resolveMountedEditorRowCard(itemsContainer, rowId, source = null) {
  const sourceRowCard =
    typeof source?.closest === "function"
      ? source.closest("[data-editor-row-card]")
      : null;
  if (
    isMountedEditorElement(sourceRowCard)
    && (!rowId || (sourceRowCard.dataset.rowId ?? "") === rowId)
  ) {
    return sourceRowCard;
  }

  if (
    !isMountedEditorElement(itemsContainer)
    || typeof rowId !== "string"
    || !rowId
    || typeof CSS === "undefined"
    || typeof CSS.escape !== "function"
  ) {
    return null;
  }

  const rowCard = itemsContainer.querySelector(
    `[data-editor-row-card][data-row-id="${CSS.escape(rowId)}"]`,
  );
  return isMountedEditorElement(rowCard) ? rowCard : null;
}

function resolveMountedEditorRowCards(itemsContainer, rowIds, source = null) {
  const normalizedRowIds = normalizeEditorRowIds(rowIds);
  if (normalizedRowIds.length === 0) {
    const sourceRowCard = resolveMountedEditorRowCard(itemsContainer, "", source);
    return sourceRowCard ? [sourceRowCard] : [];
  }

  const rowCards = [];
  const seen = new Set();
  normalizedRowIds.forEach((rowId) => {
    const rowCard = resolveMountedEditorRowCard(itemsContainer, rowId, source);
    if (!isMountedEditorElement(rowCard) || seen.has(rowId)) {
      return;
    }

    seen.add(rowId);
    rowCards.push(rowCard);
  });

  return rowCards;
}

function pinnedFocusedRowId(root, scrollContainer) {
  const activeElement = root.ownerDocument?.activeElement;
  if (!(activeElement instanceof HTMLTextAreaElement) || !activeElement.matches("[data-editor-row-field]")) {
    return "";
  }

  const rowCard = activeElement.closest("[data-editor-row-card]");
  if (!(rowCard instanceof HTMLElement)) {
    return "";
  }

  const containerRect = scrollContainer.getBoundingClientRect();
  const rowRect = rowCard.getBoundingClientRect();
  const pinMargin = Math.max(scrollContainer.clientHeight, 200);
  const isNearViewport =
    rowRect.bottom > containerRect.top - pinMargin
    && rowRect.top < containerRect.bottom + pinMargin;

  return isNearViewport ? (rowCard.dataset.rowId ?? "") : "";
}

function captureEditorLayoutAnchor(root) {
  const anchor =
    resolveTranslateRowAnchor(root.ownerDocument?.activeElement ?? null)
    ?? captureVisibleTranslateRowLocation();
  if (!anchor?.rowId) {
    return anchor;
  }

  return {
    ...anchor,
    // Arbitration basis: a deliberate viewport jump (bottom-pin, scroll-to-
    // top) advances the generation, making anchors captured before the jump
    // stale so their restore cannot drag the viewport back.
    userScrollGeneration: readUserScrollGeneration(),
  };
}

function updateSpacerHeight(spacer, height) {
  if (!(spacer instanceof HTMLElement)) {
    return;
  }

  spacer.style.height = `${Math.max(0, Math.round(height))}px`;
}

function buildRowIndexById(rows) {
  const rowIndexById = new Map();
  if (!Array.isArray(rows)) {
    return rowIndexById;
  }

  rows.forEach((row, index) => {
    if (typeof row?.id === "string" && row.id) {
      rowIndexById.set(row.id, index);
      for (const member of row.srtGroup?.memberRowIds ?? []) rowIndexById.set(member, index);
    }
  });
  return rowIndexById;
}

function safeMeasuredRowHeight(rowCard) {
  if (!(rowCard instanceof HTMLElement)) {
    return 0;
  }

  const measuredHeight = Math.ceil(rowCard.getBoundingClientRect().height);
  return Number.isFinite(measuredHeight) && measuredHeight > 0
    ? measuredHeight
    : 0;
}

function patchRowGroup(group, model, startIndex, endIndex, refresh) {
  const { contentRows, collapsedLanguageCodes, editorReplace, editorChapter } = model;
  const activeField = group.ownerDocument.activeElement;
  const focusedRow = activeField instanceof HTMLTextAreaElement
    && activeField.matches("[data-editor-row-field]")
    ? activeField.closest("[data-editor-row-card]")
    : null;

  // Row patches own content changes. Keep overlapping cards connected during
  // scrolling so previews stay loaded and textareas keep their undo history.
  // Read the live children each time since a patch may have replaced a card.
  const inserted = [];
  const insertRange = (start, end, before) => {
    if (start >= end) return;
    const template = group.ownerDocument.createElement("template");
    template.innerHTML = renderTranslationContentRowsRange(
      contentRows, collapsedLanguageCodes, start, end, editorReplace, editorChapter,
    );
    const cards = [...template.content.children];
    inserted.push(...cards);
    if (before) {
      before.before(...cards);
    } else {
      group.append(...cards);
    }
  };

  let cursor = startIndex;
  for (const card of [...group.children]) {
    const index = Number(card.dataset.rowIndex);
    if (
      !Number.isInteger(index) || index < cursor || index >= endIndex
      || contentRows[index]?.id !== card.dataset.rowId
      || (refresh && card !== focusedRow)
    ) {
      card.remove();
      continue;
    }
    insertRange(cursor, index, card);
    cursor = index + 1;
  }
  insertRange(cursor, endIndex, null);
  return inserted;
}

function renderWindowRange(itemsContainer, model, { startIndex, endIndex }, refresh) {
  // Keep overlapping layers in place. A row patch or a refresh can change
  // their contents, so reconcile against the live cards inside each group.
  for (const group of [...itemsContainer.children]) {
    const start = Number(group.dataset.editorGroupStart);
    if (start < startIndex || start >= endIndex) group.remove();
  }

  const inserted = [];
  let next = itemsContainer.firstElementChild;
  for (let start = startIndex; start < endIndex; start += EDITOR_VIRTUAL_GROUP_SIZE) {
    const end = Math.min(start + EDITOR_VIRTUAL_GROUP_SIZE, endIndex);
    if (next && Number(next.dataset.editorGroupStart) === start) {
      inserted.push(...patchRowGroup(next, model, start, end, refresh));
      next = next.nextElementSibling;
    } else {
      const group = itemsContainer.ownerDocument.createElement("div");
      group.className = "translate-virtual-list__group";
      group.dataset.editorGroupStart = String(start);
      inserted.push(...patchRowGroup(group, model, start, end, refresh));
      itemsContainer.insertBefore(group, next);
    }
  }
  return inserted;
}

export function createEditorVirtualListController({
  root,
  appState,
  scrollContainer,
  itemsContainer,
  topSpacer,
  bottomSpacer,
  rowHeightCache,
  initialModel,
  onLayout = () => {},
}) {
  if (
    !(root instanceof HTMLElement)
    || !(scrollContainer instanceof HTMLElement)
    || !(itemsContainer instanceof HTMLElement)
    || !(topSpacer instanceof HTMLElement)
    || !(bottomSpacer instanceof HTMLElement)
    || !(rowHeightCache instanceof Map)
  ) {
    return null;
  }

  let currentRangeKey = "";
  // Editor updates replace the chapter snapshot. Collection changes can
  // independently change permissions or the linked glossary. Plain scrolling
  // needs neither a new chapter projection nor a new index of every row.
  const modelInputs = () => [
    appState.editorChapter, appState.editorChapter?.rows, appState.selectedChapterId, appState.selectedTeamId,
    appState.teams, appState.projects, appState.deletedProjects, appState.glossaries,
  ];
  let currentInputs = modelInputs();
  let currentModel = initialModel ?? buildEditorScreenViewModel(appState);
  let currentRowIndexById = buildRowIndexById(currentModel.contentRows);
  let pinnedRowIndex = -1;
  let animationFrameId = 0;
  let scheduledRenderReason = "";
  let scheduledRenderAnchorSnapshot = null;
  let suppressNextScrollRender = false;
  let scrollAnchorNeedsRender = false;
  let renderedImageDebugEntries = [];
  let isRendering = false;
  let needsPostMeasureRender = false;
  // Exactly one scroll-compensation mechanism may act on a resize. During
  // scroll-driven measurement, including late previews above the viewport,
  // virtual-core handles the difference between old and measured heights.
  // During mutation/layout renders, anchor restoration owns compensation —
  // letting both act shifts the viewport twice and anchors then pin the
  // shifted position as truth (the historic image-delete jump).
  let allowResizeScrollAdjustment = true;
  let glossarySync = {
    schedule() {},
    restoreMounted() {},
    destroy() {},
  };

  const visibleImageDebugSnapshot = () => ({
    rangeKey: currentRangeKey,
    scrollTop: scrollContainer.scrollTop,
    visibleImages: captureRenderedEditorImageDebugState(itemsContainer, rowHeightCache),
  });
  const uninstallImageDebugWindowApi = installEditorImageDebugWindowApi(visibleImageDebugSnapshot);

  const estimateRowSize = (index) => {
    const row = currentModel.contentRows[index] ?? null;
    if (!row) {
      return estimateEditorRowHeight(null, currentModel.collapsedLanguageCodes, currentModel.editorFontSizePx);
    }

    return rowHeightCache.get(row.id)
      ?? estimateEditorRowHeight(row, currentModel.collapsedLanguageCodes, currentModel.editorFontSizePx);
  };

  const getRowKey = (index) => currentModel.contentRows[index]?.srtGroup?.key ?? currentModel.contentRows[index]?.id ?? index;

  const extractRange = (range) => {
    // TanStack's end index is inclusive. The renderer uses half-open ranges.
    const { startIndex, endIndex } = editorVirtualGroupBounds(
      range.startIndex - range.overscan,
      range.endIndex + 1 + range.overscan,
      range.count,
      pinnedRowIndex,
    );
    return defaultRangeExtractor({ ...range, startIndex, endIndex: endIndex - 1, overscan: 0 });
  };

  // Controls, banners, and document padding precede the list in this same
  // scroller. Virtual Core measures item starts in scroll-content coordinates;
  // the DOM spacers below remain local to the list itself.
  const readListScrollMargin = () => Math.max(0,
    topSpacer.getBoundingClientRect().top
      - scrollContainer.getBoundingClientRect().top - scrollContainer.clientTop
      + scrollContainer.scrollTop);

  const buildVirtualizerOptions = () => ({
    count: Array.isArray(currentModel.contentRows) ? currentModel.contentRows.length : 0,
    getScrollElement: () => scrollContainer,
    estimateSize: estimateRowSize,
    getItemKey: getRowKey,
    gap: EDITOR_ROW_GAP_PX,
    scrollMargin: readListScrollMargin(),
    overscan: EDITOR_VIRTUALIZER_OVERSCAN_ROWS,
    rangeExtractor: extractRange,
    initialRect: {
      width: scrollContainer.clientWidth || 0,
      height: scrollContainer.clientHeight || EDITOR_VIRTUALIZATION_INITIAL_VIEWPORT_PX,
    },
    initialOffset: () => scrollContainer.scrollTop,
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    useAnimationFrameWithResizeObserver: true,
    onChange: (_instance, sync) => {
      if (isRendering) {
        needsPostMeasureRender = true;
        return;
      }

      if (sync) {
        scheduleRender(EDITOR_VIRTUALIZATION_SCROLL_REASON);
        glossarySync.schedule();
        return;
      }

      scheduleRender("virtualizer-change");
    },
  });

  const virtualizer = new Virtualizer(buildVirtualizerOptions());
  // Instance field, not an option: gates virtual-core's built-in scroll
  // compensation on resizeItem to scroll-driven measurement only (see
  // allowResizeScrollAdjustment above).
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
    allowResizeScrollAdjustment
    && item.start < instance.getScrollOffset() + instance.scrollAdjustments;
  const cleanupVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();

  const restoreAnchorSnapshot = (anchorSnapshot, reason) => {
    if (!anchorSnapshot?.rowId) {
      return false;
    }

    if (!isUserScrollBasisCurrent(anchorSnapshot.userScrollGeneration)) {
      logEditorScrollDebug("virtualization-anchor-restore-refused", {
        engine: "tanstack",
        reason,
        rowAnchorId: anchorSnapshot.rowId ?? "",
        basisGeneration: anchorSnapshot.userScrollGeneration ?? null,
        scrollTop: scrollContainer.scrollTop,
      });
      return false;
    }

    const restored = restoreTranslateRowAnchor(anchorSnapshot);
    if (restored) {
      suppressNextScrollRender = true;
    }
    logEditorScrollDebug("virtualization-anchor-restored", {
      engine: "tanstack",
      reason,
      rowAnchorId: anchorSnapshot.rowId ?? "",
      scrollTop: scrollContainer.scrollTop,
      rangeKey: currentRangeKey,
    });
    return restored;
  };

  const syncRenderedImageDebugEntries = (reason) => {
    const nextEntries = captureRenderedEditorImageDebugState(itemsContainer, rowHeightCache);
    logEditorImageDebugDiff(renderedImageDebugEntries, nextEntries, {
      reason,
      rangeKey: currentRangeKey,
      scrollTop: scrollContainer.scrollTop,
    });
    renderedImageDebugEntries = nextEntries;
  };

  const updateVirtualizerModel = (refresh = false, layoutAnchor = null) => {
    const inputs = modelInputs();
    if (refresh || inputs.some((input, index) => input !== currentInputs[index])) {
      const previousRows = currentModel.contentRows;
      currentModel = buildEditorScreenViewModel(appState);
      currentInputs = inputs;
      for (const row of currentModel.contentRows) {
        const previous = previousRows[currentRowIndexById.get(row.id)];
        if (previous?.srtGroup?.key !== row.srtGroup?.key) rowHeightCache.delete(row.id);
      }
      currentRowIndexById = buildRowIndexById(currentModel.contentRows);
    }
    const activeRowId =
      layoutAnchor?.rowId
      || pendingTranslateAnchorRowId()
      || pinnedFocusedRowId(root, scrollContainer)
      || "";
    pinnedRowIndex = activeRowId
      ? currentRowIndexById.get(activeRowId) ?? -1
      : -1;
    virtualizer.setOptions(buildVirtualizerOptions());
    virtualizer._willUpdate();
  };

  const measureRowCardHeight = (rowCard) => {
    if (!(rowCard instanceof HTMLElement)) {
      return false;
    }

    const rowId = rowCard.dataset.rowId ?? "";
    if (!rowId) {
      return false;
    }

    const rowIndex = currentRowIndexById.get(rowId);
    if (!Number.isInteger(rowIndex)) {
      return false;
    }

    const nextHeight = safeMeasuredRowHeight(rowCard);
    if (!nextHeight) {
      return false;
    }

    const currentHeight = rowHeightCache.get(rowId);
    if (currentHeight === nextHeight) {
      return false;
    }

    logEditorImageRowHeightChange(rowCard, currentHeight, nextHeight, rowHeightCache, {
      engine: "tanstack",
    });
    rowHeightCache.set(rowId, nextHeight);
    virtualizer.resizeItem(rowIndex, nextHeight);
    return true;
  };

  const measureRowCards = (rowCards) => {
    let changed = false;
    rowCards.forEach((rowCard) => {
      if (measureRowCardHeight(rowCard)) {
        changed = true;
      }
    });
    return changed;
  };

  const updateRowEstimate = (rowId) => {
    const rowIndex = currentRowIndexById.get(rowId);
    if (!Number.isInteger(rowIndex)) {
      return false;
    }

    const row = currentModel.contentRows[rowIndex] ?? null;
    if (!row) {
      return false;
    }

    const estimatedSize = estimateEditorRowHeight(
      row,
      currentModel.collapsedLanguageCodes,
      currentModel.editorFontSizePx,
    );
    virtualizer.resizeItem(rowIndex, estimatedSize);
    return true;
  };

  const readRangeState = () =>
    resolveEditorVirtualRangeState(
      virtualizer.getVirtualItems(),
      virtualizer.getTotalSize(),
      virtualizer.options.scrollMargin,
    );

  const applyRangeState = (rangeState) => {
    updateSpacerHeight(topSpacer, rangeState.topSpacerHeight);
    updateSpacerHeight(bottomSpacer, rangeState.bottomSpacerHeight);
  };

  const renderRange = (rangeState, reason, refresh = false) => {
    const focusSnapshot = captureFocusedEditorField(root);
    const inserted = renderWindowRange(itemsContainer, currentModel, rangeState, refresh);
    // The first window includes cards from the initial screen HTML. Refreshes
    // can change wrapping even on a retained (focused) card.
    const measureAll = refresh || reason === "initial-render";
    if (measureAll) {
      syncEditorRowTextareaHeights(itemsContainer);
    } else {
      inserted.forEach((card) => syncEditorRowTextareaHeights(card));
    }
    restoreFocusedEditorField(root, focusSnapshot);
    // Static rows already render their glossary and search marks. Only open
    // fields have separate highlight layers to populate after mounting.
    if (itemsContainer.querySelector("[data-editor-search-highlight]")) {
      glossarySync.restoreMounted(itemsContainer, currentModel.editorChapter);
    }
    syncRenderedImageDebugEntries(reason);
    // Overlapping rows keep their measurements. Row patches and image
    // loads have their own invalidation paths. Exclude deleted-group dividers.
    return measureAll
      ? itemsContainer.querySelectorAll("[data-editor-row-card]")
      : inserted.filter((card) => card.hasAttribute("data-editor-row-card"));
  };

  const withResizeScrollAdjustment = (enabled, callback) => {
    const previous = allowResizeScrollAdjustment;
    allowResizeScrollAdjustment = enabled;
    try {
      return callback();
    } finally {
      allowResizeScrollAdjustment = previous;
    }
  };

  const renderWindow = (force = false, options = {}) => {
    const anchorSnapshot = options?.anchorSnapshot?.rowId
      ? options.anchorSnapshot
      : null;
    const reason =
      typeof options?.reason === "string" && options.reason.trim()
        ? options.reason.trim()
        : "render";
    // A wheel event can overtake an image-load frame. Check before selecting
    // rows, not just before restoring scroll. A stale pin would mount every
    // card between the old anchor and the viewport. Layout pins belong only
    // to this render, never in the pending slot used across body renders.
    const isScrollDrivenRender = reason === EDITOR_VIRTUALIZATION_SCROLL_REASON
      || (anchorSnapshot !== null && !isUserScrollBasisCurrent(anchorSnapshot.userScrollGeneration));
    updateVirtualizerModel(force, isScrollDrivenRender ? null : anchorSnapshot);
    isRendering = true;
    needsPostMeasureRender = false;

    try {
      const rangeState = readRangeState();
      applyRangeState(rangeState);

      if (!force && rangeState.rangeKey === currentRangeKey) {
        if (anchorSnapshot && reason !== EDITOR_VIRTUALIZATION_SCROLL_REASON) {
          restoreAnchorSnapshot(anchorSnapshot, reason);
        }
        return;
      }

      currentRangeKey = rangeState.rangeKey;
      const cards = renderRange(rangeState, reason, force);
      const heightsChanged = withResizeScrollAdjustment(
        isScrollDrivenRender,
        () => measureRowCards(cards),
      );
      const measuredRangeState = readRangeState();
      applyRangeState(measuredRangeState);

      if (heightsChanged) {
        logEditorScrollDebug("virtualization-visible-height-change", {
          engine: "tanstack",
          reason,
          rangeKey: currentRangeKey,
          measuredRangeKey: measuredRangeState.rangeKey,
          scrollTop: scrollContainer.scrollTop,
        });
      }

      if (measuredRangeState.rangeKey !== currentRangeKey) {
        currentRangeKey = measuredRangeState.rangeKey;
        const addedCards = renderRange(measuredRangeState, `${reason}:measured-range-adjusted`);
        withResizeScrollAdjustment(
          isScrollDrivenRender,
          () => measureRowCards(addedCards),
        );
        applyRangeState(readRangeState());
      }

      if (anchorSnapshot && reason !== EDITOR_VIRTUALIZATION_SCROLL_REASON) {
        restoreAnchorSnapshot(anchorSnapshot, reason);
      }
    } finally {
      isRendering = false;
      onLayout();
      // A large jump can run the scroll handler before its rows are mounted.
      if (scrollAnchorNeedsRender) {
        recordScrollAnchor();
      }
    }

    if (needsPostMeasureRender) {
      needsPostMeasureRender = false;
      scheduleRender("post-measure");
    }
  };

  glossarySync = createEditorVisibleGlossarySync(root, scrollContainer, appState, {
    afterVisibleSync() {
      logEditorScrollDebug("glossary-visible-sync-layout-skipped", {
        engine: "tanstack",
        scrollTop: scrollContainer.scrollTop,
        rangeKey: currentRangeKey,
      });
    },
  });

  function scheduleRender(reason = "render", options = {}) {
    const nextReason = nextScheduledEditorRenderReason(scheduledRenderReason, reason);
    if (options?.anchorSnapshot?.rowId) {
      scheduledRenderAnchorSnapshot = options.anchorSnapshot;
    }
    logEditorScrollDebug("virtualization-render-scheduled", {
      engine: "tanstack",
      requestedReason: reason,
      scheduledReason: nextReason,
      animationFramePending: animationFrameId !== 0,
      rowAnchorId: scheduledRenderAnchorSnapshot?.rowId ?? "",
      scrollTop: scrollContainer.scrollTop,
      rangeKey: currentRangeKey,
    });
    scheduledRenderReason = nextReason;
    if (animationFrameId) {
      return;
    }

    animationFrameId = window.requestAnimationFrame(() => {
      const nextFrameReason = scheduledRenderReason || "render";
      const nextFrameAnchorSnapshot = scheduledRenderAnchorSnapshot?.rowId
        ? scheduledRenderAnchorSnapshot
        : null;
      scheduledRenderReason = "";
      scheduledRenderAnchorSnapshot = null;
      animationFrameId = 0;
      logEditorScrollDebug("virtualization-render-frame", {
        engine: "tanstack",
        reason: nextFrameReason,
        rowAnchorId: nextFrameAnchorSnapshot?.rowId ?? "",
        scrollTop: scrollContainer.scrollTop,
        rangeKey: currentRangeKey,
      });
      renderWindow(false, {
        reason: nextFrameReason,
        anchorSnapshot: nextFrameAnchorSnapshot,
      });
    });
  }

  const getRowBounds = (rowId) => {
    const index = currentRowIndexById.get(rowId);
    if (!Number.isInteger(index)) return null;
    // getTotalSize refreshes measurements; measurementsCache is a public
    // Virtual Core field. Keep that dependency inside this controller.
    virtualizer.getTotalSize();
    const item = virtualizer.measurementsCache[index];
    return item ? { start: item.start, end: item.end } : null;
  };

  const notifyRowHeightMayHaveChanged = (rowId, source = null, options = {}) => {
    updateVirtualizerModel();
    const normalizedRowId =
      typeof rowId === "string" && rowId.trim()
        ? rowId.trim()
        : "";
    const rowCard = resolveMountedEditorRowCard(itemsContainer, normalizedRowId, source);
    const resolvedRowId = rowCard?.dataset?.rowId ?? normalizedRowId;
    if (!resolvedRowId) {
      return false;
    }

    // The image handler already resized the DOM, so a new layout anchor
    // would record the shifted text. Use the pre-load virtual bounds for
    // overscan and let resizeItem compensate once, including on shrink.
    const reason =
      typeof options?.reason === "string" && options.reason.trim()
        ? options.reason.trim()
        : "row-layout";
    if (isMountedEditorElement(rowCard) && (reason === "image-load" || reason === "image-error")) {
      const bounds = getRowBounds(resolvedRowId);
      if (bounds && bounds.end <= scrollContainer.scrollTop) {
        return withResizeScrollAdjustment(true, () => measureRowCardHeight(rowCard));
      }
    }

    const changed = withResizeScrollAdjustment(false, () => {
      // A loaded preview often matches the placeholder height. Let measurement
      // compare against the last height before scheduling an anchored render.
      if (isMountedEditorElement(rowCard)) return measureRowCardHeight(rowCard);
      rowHeightCache.delete(resolvedRowId);
      return updateRowEstimate(resolvedRowId);
    });
    if (!changed) {
      return false;
    }

    scheduleRender(reason, {
      anchorSnapshot: captureEditorLayoutAnchor(root),
    });
    return true;
  };

  const notifyRowsChanged = (rowIds, options = {}) => {
    updateVirtualizerModel();
    const normalizedRowIds = normalizeEditorRowIds((Array.isArray(rowIds) ? rowIds : []).map((id) => currentModel.contentRows[currentRowIndexById.get(id)]?.id ?? id));
    if (normalizedRowIds.length === 0) {
      return false;
    }

    clearCachedRowHeights(normalizedRowIds, rowHeightCache);
    let changed = false;
    const mountedRowCards = resolveMountedEditorRowCards(
      itemsContainer,
      normalizedRowIds,
      options?.source ?? null,
    );
    const mountedRowIds = new Set();
    mountedRowCards.forEach((rowCard) => {
      const mountedRowId = rowCard.dataset.rowId ?? "";
      if (mountedRowId) {
        mountedRowIds.add(mountedRowId);
      }
    });

    withResizeScrollAdjustment(false, () => {
      changed = measureRowCards(mountedRowCards) || changed;
      normalizedRowIds.forEach((nextRowId) => {
        if (!mountedRowIds.has(nextRowId) && updateRowEstimate(nextRowId)) {
          changed = true;
        }
      });
    });

    if (!changed) {
      return false;
    }

    const reason =
      typeof options?.reason === "string" && options.reason.trim()
        ? options.reason.trim()
        : "row-change";
    scheduleRender(reason, {
      anchorSnapshot: captureEditorLayoutAnchor(root),
    });
    return true;
  };

  const refreshLayout = (anchorSnapshot = null) => {
    if (animationFrameId) {
      window.cancelAnimationFrame(animationFrameId);
      animationFrameId = 0;
    }

    scheduledRenderReason = "";
    scheduledRenderAnchorSnapshot = null;
    currentRangeKey = "";
    virtualizer.measure();
    renderWindow(true, {
      anchorSnapshot:
        anchorSnapshot?.rowId
          ? anchorSnapshot
          : captureEditorLayoutAnchor(root),
      reason: "refresh-layout",
    });
  };

  const handleResize = () => {
    refreshLayout(captureEditorLayoutAnchor(root));
    glossarySync.schedule();
  };

  function recordScrollAnchor() {
    const anchor = captureVisibleTranslateRowLocation(virtualizer.range?.startIndex);
    scrollAnchorNeedsRender = !anchor;
    updateSessionAnchor(anchor, currentModel.editorChapter?.chapterId ?? "");
  }

  const handleScroll = () => {
    logEditorScrollDebug("virtualization-scroll-event", {
      engine: "tanstack",
      scrollTop: scrollContainer.scrollTop,
      rangeKey: currentRangeKey,
      suppressNextScrollRender,
      pendingAnchorRowId: pendingTranslateAnchorRowId(),
    });
    recordScrollAnchor();
    if (suppressNextScrollRender) {
      suppressNextScrollRender = false;
      glossarySync.schedule();
      return;
    }

    glossarySync.schedule();
  };

  const handleImageLoad = (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches("[data-editor-language-image-preview-img]")) {
      return;
    }

    const syncResult =
      takeEditorImagePreviewFrameSyncResult(image)
      ?? syncEditorImagePreviewFrameWithResult(image);
    logEditorImageLifecycleEvent("editor-image-load", image, rowHeightCache, {
      engine: "tanstack",
      rangeKey: currentRangeKey,
      scrollTop: scrollContainer.scrollTop,
      imagePreviewSizeChanged: syncResult.sizeChanged === true,
    });
    if (syncResult.sizeChanged !== true) {
      return;
    }

    notifyRowHeightMayHaveChanged("", image, {
      reason: "image-load",
    });
  };

  const handleImageError = (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches("[data-editor-language-image-preview-img]")) {
      return;
    }

    logEditorImageLifecycleEvent("editor-image-error", image, rowHeightCache, {
      engine: "tanstack",
      rangeKey: currentRangeKey,
      scrollTop: scrollContainer.scrollTop,
    });
    notifyRowHeightMayHaveChanged("", image, {
      reason: "image-error",
    });
  };

  scrollContainer.addEventListener("scroll", handleScroll, { passive: true });
  root.addEventListener("load", handleImageLoad, true);
  root.addEventListener("error", handleImageError, true);
  window.addEventListener("resize", handleResize);

  renderWindow(false, { reason: "initial-render" });
  glossarySync.schedule();

  return {
    getRowBounds,
    renderRevealedRow() {
      renderWindow(false, { reason: EDITOR_VIRTUALIZATION_SCROLL_REASON });
    },
    notifyRowsChanged,
    notifyRowHeightMayHaveChanged,
    refreshLayout,
    destroy() {
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
      }
      scheduledRenderReason = "";
      scheduledRenderAnchorSnapshot = null;
      renderedImageDebugEntries = [];
      uninstallImageDebugWindowApi();
      glossarySync.destroy();
      cleanupVirtualizer?.();
      scrollContainer.removeEventListener("scroll", handleScroll);
      root.removeEventListener("load", handleImageLoad, true);
      root.removeEventListener("error", handleImageError, true);
      window.removeEventListener("resize", handleResize);
    },
  };
}
