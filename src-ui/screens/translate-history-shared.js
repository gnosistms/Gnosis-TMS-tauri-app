import { editorRowTextStyleLabel, normalizeEditorRowTextStyle } from "../app/editor-row-text-style.js";
import { rowTextParagraphsHtml } from "../app/editor-footnote-paragraphs.js";
import { renderTranslationMarkerIcon } from "../app/editor-row-render.js";
import { editorFieldImageMetadataText } from "../app/editor-images.js";
import { historyEntryContentEqual } from "../app/editor-history.js";
import { capitalizeMediaWord, editorFieldMediaThing } from "../app/editor-media-kind.js";
import {
  extractInlineMarkupHistoryText,
  renderSanitizedInlineMarkupHistoryHtml,
} from "../app/editor-inline-markup.js";
import { buildEditorAiReviewDiff } from "../app/editor-ai-review-diff.js";
import { escapeHtml, tooltipAttributes } from "../lib/ui.js";
import {
  diff_match_patch,
  DIFF_DELETE,
  DIFF_INSERT,
} from "../lib/vendor/diff-match-patch.js";

const historyDiffEngine = new diff_match_patch();

export function formatHistoryTimestamp(value) {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

// diff_match_patch operates on UTF-16 code units, so an edit to an astral
// character (emoji, flags, rare CJK) diffs the surrogate pair at code-unit
// granularity — the shared high surrogate is kept EQUAL and only the low
// surrogates change, leaving lone surrogates that render as U+FFFD. Encode each
// distinct code point as a single BMP sentinel, diff those, then decode back so
// every code point is treated as one atomic unit. Returns null (caller falls
// back to the raw diff) only if the inputs hold more distinct code points than
// there are BMP sentinels — not reachable for row-sized history text.
function diffByCodePoint(previousText, currentText) {
  const codePointToSentinel = new Map();
  const sentinelToCodePoint = new Map();
  let nextCode = 0;

  const encode = (text) => {
    let encoded = "";
    for (const codePoint of text) {
      let sentinel = codePointToSentinel.get(codePoint);
      if (sentinel === undefined) {
        // Skip the surrogate range so sentinels are themselves lone-surrogate-free.
        if (nextCode === 0xd800) {
          nextCode = 0xe000;
        }
        if (nextCode > 0xffff) {
          return null;
        }
        sentinel = String.fromCharCode(nextCode);
        nextCode += 1;
        codePointToSentinel.set(codePoint, sentinel);
        sentinelToCodePoint.set(sentinel, codePoint);
      }
      encoded += sentinel;
    }
    return encoded;
  };

  const encodedPrevious = encode(previousText);
  const encodedCurrent = encodedPrevious === null ? null : encode(currentText);
  if (encodedPrevious === null || encodedCurrent === null) {
    return null;
  }

  const diffs = historyDiffEngine.diff_main(encodedPrevious, encodedCurrent, false);
  historyDiffEngine.diff_cleanupSemantic(diffs);
  historyDiffEngine.diff_cleanupSemanticLossless(diffs);

  return diffs.map((diff) => {
    let decoded = "";
    for (const sentinel of diff?.[1] ?? "") {
      decoded += sentinelToCodePoint.get(sentinel) ?? "";
    }
    return [diff?.[0], decoded];
  });
}

function rawHistoryDiffSegments(previousText, currentText) {
  const diffs = historyDiffEngine.diff_main(previousText, currentText, false);
  historyDiffEngine.diff_cleanupSemantic(diffs);
  historyDiffEngine.diff_cleanupSemanticLossless(diffs);
  return diffs;
}

export function buildHistoryDiffSegments(previousText, currentText) {
  const previous = String(previousText ?? "");
  const current = String(currentText ?? "");
  const diffs = diffByCodePoint(previous, current) ?? rawHistoryDiffSegments(previous, current);

  return diffs
    .filter((diff) => Boolean(diff?.[1]))
    .map((diff) => {
      const operation = diff?.[0];
      const text = diff?.[1] ?? "";
      return {
        type:
          operation === DIFF_INSERT
            ? "insert"
            : operation === DIFF_DELETE
              ? "delete"
              : "equal",
        text,
      };
    });
}

// With options.paragraphs, blank lines split row text into paragraphs as in the
// editor row. A removed break is no longer in the text to lay out, so it shows
// as a struck pilcrow.
function renderHistoryDiffText(previousText, currentText, options = {}) {
  const paragraphs = options.paragraphs === true;
  if (previousText === undefined || previousText === null) {
    const html = renderSanitizedInlineMarkupHistoryHtml(String(currentText ?? ""));
    return paragraphs ? rowTextParagraphsHtml(html) : html;
  }

  const html = buildHistoryDiffSegments(
    extractInlineMarkupHistoryText(previousText),
    extractInlineMarkupHistoryText(currentText),
  )
    .map((segment) => {
      if (segment.type === "equal") {
        return escapeHtml(segment.text);
      }

      const text = paragraphs && segment.type === "delete"
        ? segment.text.replace(/\n(?:\s*\n)*/g, "¶")
        : segment.text;
      return `<span class="history-diff__${segment.type}">${escapeHtml(text)}</span>`;
    })
    .join("");
  return paragraphs ? rowTextParagraphsHtml(html) : html;
}

function historyTextHasVisibleContent(value) {
  return String(value ?? "").trim().length > 0;
}

export function renderHistoryContent(entry, previousEntry, options = {}) {
  return renderHistoryDiffText(previousEntry?.plainText, entry?.plainText, options);
}

const applyChangeTooltip = tooltipAttributes("Click to apply this part of the changes.");

export function renderApplicableDiff(snapshot, action, paragraphs = false) {
  const html = buildEditorAiReviewDiff(snapshot).map((part, index) => {
    if (part.formatBoundary) return "";
    const before = extractInlineMarkupHistoryText(part.before);
    const after = extractInlineMarkupHistoryText(part.after);
    if (!part.changed) return escapeHtml(after);
    // Keep a spacing-only edit visible and clickable.
    const visibleSpacing = (text) => text.replace(/\r\n|[\n\r]/g, "¶").replace(/\t/g, "⇥").replace(/[^¶⇥]/g, "␣");
    const spacingOnly = !before.trim() && !after.trim();
    const content = before === after
      ? `<span class="history-diff__format">${escapeHtml(after || "¶")}</span>`
      : renderHistoryContent(
        { plainText: spacingOnly ? visibleSpacing(after) : part.after },
        { plainText: spacingOnly ? visibleSpacing(before) : part.before },
      );
    return `<button type="button" class="history-diff__apply" data-action="${escapeHtml(action)}" data-ai-review-diff-part="${index}" aria-description="Apply this change"${applyChangeTooltip}>${content}</button>`;
  }).join("");
  return `<span data-ai-review-diff="${escapeHtml(JSON.stringify(snapshot))}">${paragraphs ? rowTextParagraphsHtml(html) : html}</span>`;
}

export function renderHistoryEntryContent(entry, previousEntry, languageCode, options = {}) {
  if (historyEntryContentEqual(entry, previousEntry)) return '<p class="history-item__unchanged">Text unchanged.</p>';

  const currentImageText = editorFieldImageMetadataText(entry?.image);
  const previousImageText = editorFieldImageMetadataText(previousEntry?.image);
  const hasVisibleImage =
    historyTextHasVisibleContent(currentImageText)
    || historyTextHasVisibleContent(previousImageText);
  // "Image:", "Audio file:" or "Video:"; "Media:" when the change swapped kinds.
  const currentImageThing = entry?.image ? editorFieldMediaThing(entry.image) : "";
  const previousImageThing = previousEntry?.image ? editorFieldMediaThing(previousEntry.image) : "";
  const imagePrefixLabel = currentImageThing && previousImageThing && currentImageThing !== previousImageThing
    ? "Media:"
    : `${capitalizeMediaWord(currentImageThing || previousImageThing || "image")}:`;
  const historyBlocks = [
    {
      currentText: entry?.plainText,
      previousText: previousEntry?.plainText,
      className: "history-item__content",
      alwaysRender: true,
      mainText: true,
    },
    {
      currentText: entry?.footnote,
      previousText: previousEntry?.footnote,
      className: "history-item__content history-item__content--footnote",
      alwaysRender: false,
    },
    {
      currentText: currentImageText,
      previousText: previousImageText,
      className: "history-item__content history-item__content--image",
      alwaysRender: false,
      render(prefixLabel, diffText, className, currentLanguageCode) {
        return `<p class="${className}" lang="${escapeHtml(currentLanguageCode ?? "")}"><span class="history-item__image-label">${escapeHtml(prefixLabel)}</span><span class="history-item__image-value">${diffText}</span></p>`;
      },
      prefixLabel: imagePrefixLabel,
    },
    {
      currentText: entry?.imageCaption,
      previousText: previousEntry?.imageCaption,
      className: "history-item__content history-item__content--footnote",
      alwaysRender: false,
      requiresVisibleImage: true,
    },
    {
      currentText: entry?.attribution,
      previousText: previousEntry?.attribution,
      className: "history-item__content history-item__content--footnote",
      alwaysRender: false,
    },
  ];

  return `
    <div class="history-item__content-stack">
      ${historyBlocks
        .filter((block) =>
          (options.includeMainText !== false || !block.mainText)
          &&
          (
            block.alwaysRender
            || historyTextHasVisibleContent(block.currentText)
            || historyTextHasVisibleContent(block.previousText)
          )
          && (block.requiresVisibleImage !== true || hasVisibleImage)
        )
        .map((block) => {
          const diffText = renderHistoryDiffText(block.previousText, block.currentText, {
            paragraphs: block.mainText === true && options.paragraphs === true,
          });
          if (typeof block.render === "function") {
            return block.render(block.prefixLabel ?? "", diffText, block.className, languageCode);
          }

          return `<p class="${block.className}" lang="${escapeHtml(languageCode ?? "")}">${diffText}</p>`;
        })
        .join("")}
    </div>
  `;
}

function buildHistoryMarkerNoteActions(entry, previousEntry) {
  if (!entry || !previousEntry) {
    return [];
  }

  const actions = [];
  if ((previousEntry.reviewed === true) !== (entry.reviewed === true)) {
    actions.push({
      kind: "reviewed",
      enabled: entry.reviewed === true,
    });
  }
  if ((previousEntry.pleaseCheck === true) !== (entry.pleaseCheck === true)) {
    actions.push({
      kind: "please-check",
      enabled: entry.pleaseCheck === true,
    });
  }

  return actions;
}

function renderHistoryMarkerNoteAction(action) {
  const title =
    action.kind === "reviewed"
      ? action.enabled
        ? "Marked reviewed"
        : "Removed reviewed"
      : action.enabled
        ? 'Marked "Please check"'
        : 'Removed "Please check"';
  const icon = `
    <span
      class="history-item__marker-note-icon history-item__marker-note-icon--${action.kind}${action.enabled ? "" : " history-item__marker-note-icon--removed"}"
      aria-hidden="true"
    >
      ${renderTranslationMarkerIcon(action.kind)}
    </span>
  `;

  return `<span class="history-item__marker-note" title="${escapeHtml(title)}">${icon}</span>`;
}

function buildHistoryMarkerNoteActionsFromStatusNote(statusNote) {
  switch (String(statusNote ?? "").trim()) {
    case "Marked reviewed":
      return [{ kind: "reviewed", enabled: true }];
    case "Marked unreviewed":
    case "Removed reviewed":
      return [{ kind: "reviewed", enabled: false }];
    case 'Marked "Please check"':
      return [{ kind: "please-check", enabled: true }];
    case 'Removed "Please check"':
      return [{ kind: "please-check", enabled: false }];
    default:
      return [];
  }
}

function buildHistoryStyleChange(entry, previousEntry) {
  if (!entry || !previousEntry) {
    return null;
  }

  const previousTextStyle = normalizeEditorRowTextStyle(previousEntry?.textStyle);
  const nextTextStyle = normalizeEditorRowTextStyle(entry?.textStyle);
  if (previousTextStyle === nextTextStyle) {
    return null;
  }

  return {
    previousLabel: editorRowTextStyleLabel(previousTextStyle),
    nextLabel: editorRowTextStyleLabel(nextTextStyle),
  };
}

function renderHistoryStyleNote(styleChange) {
  if (!styleChange) {
    return "";
  }

  return `
    <span class="history-item__style-note">
      <span class="history-item__style-note-label">Style change</span>
      <span class="history-diff__delete">${escapeHtml(styleChange.previousLabel)}</span>
      <span class="history-item__style-note-separator" aria-hidden="true">→</span>
      <span class="history-diff__insert">${escapeHtml(styleChange.nextLabel)}</span>
    </span>
  `;
}

export function renderHistoryNote(entry, previousEntry, options = {}) {
  const includeMarkers = options.includeMarkers !== false;
  const includeStyle = options.includeStyle !== false;
  const includeStatusNote = options.includeStatusNote !== false;
  const markerActions = includeMarkers
    ? (
      Array.isArray(entry?.markerNoteActions) && entry.markerNoteActions.length > 0
        ? entry.markerNoteActions
        : buildHistoryMarkerNoteActions(entry, previousEntry)
    )
    : [];
  const styleChange = includeStyle ? buildHistoryStyleChange(entry, previousEntry) : null;

  if (markerActions.length > 0 || styleChange) {
    return `
      <p class="history-item__note history-item__note--markers">
        ${markerActions.map((action) => renderHistoryMarkerNoteAction(action)).join("")}
        ${renderHistoryStyleNote(styleChange)}
      </p>
    `;
  }

  const fallbackMarkerActions = includeMarkers
    ? buildHistoryMarkerNoteActionsFromStatusNote(entry?.statusNote)
    : [];
  if (fallbackMarkerActions.length > 0) {
    return `
      <p class="history-item__note history-item__note--markers">
        ${fallbackMarkerActions.map((action) => renderHistoryMarkerNoteAction(action)).join("")}
      </p>
    `;
  }

  const statusNote = includeStatusNote && entry?.statusNote
    ? `<p class="history-item__note">${escapeHtml(entry.statusNote)}</p>`
    : "";
  return statusNote;
}
