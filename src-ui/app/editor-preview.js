import { footnoteParagraphsHtml } from "./editor-footnote-paragraphs.js";
import { audioFootnoteText } from "./editor-audio-footnote.js";
import { editorFieldImageDisplayName, normalizeEditorFieldImage } from "./editor-images.js";
import { editorFieldMedia, editorVideoPageUrl } from "./editor-media-kind.js";
import {
  normalizeEditorFootnotes,
  parseUnescapedFootnoteMarkers,
  unescapeLiteralFootnoteMarkers,
} from "./editor-footnotes.js";
import {
  extractInlineMarkupVisibleText,
  extractInlineMarkupVisibleTextWithLinkUrls,
  renderSanitizedInlineMarkupHtml,
  renderSanitizedInlineMarkupWithRanges,
  renderSanitizedInlineMarkupWithHighlights,
  splitInlineMarkupTextBySeparators,
  splitInlineMarkupTextIntoParagraphs,
} from "./editor-inline-markup.js";
import { parseInlineMarkup } from "./editor-inline-markup/parser.js";
import {
  EDITOR_ROW_TEXT_STYLE_CENTERED,
  EDITOR_ROW_TEXT_STYLE_HEADING1,
  editorRowHeadingLevel,
  EDITOR_ROW_TEXT_STYLE_INDENTED,
  EDITOR_ROW_TEXT_STYLE_PARAGRAPH,
  EDITOR_ROW_TEXT_STYLE_QUOTE,
  isCustomHtmlRowTextStyle,
  isListRowTextStyle,
  normalizeEditorRowTextStyle,
} from "./editor-row-text-style.js";
import {
  listFormatIsOrdered,
  listItemsFromHtml,
  listItemsFromPlainText,
  listItemsWithMarkers,
  renderNestedListHtml,
} from "./editor-list.js";
import {
  customHtmlToPlainText,
  sanitizeCustomHtmlForDisplay,
} from "./editor-custom-html.js";

export const EDITOR_MODE_TRANSLATE = "translate";
export const EDITOR_MODE_PREVIEW = "preview";

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function normalizeEditorMode(value) {
  return value === EDITOR_MODE_PREVIEW
    ? EDITOR_MODE_PREVIEW
    : EDITOR_MODE_TRANSLATE;
}

export function normalizeEditorPreviewSearchState(value) {
  const query = typeof value?.query === "string" ? value.query : "";
  const activeMatchIndex = Number.parseInt(String(value?.activeMatchIndex ?? ""), 10);
  const totalMatchCount = Number.parseInt(String(value?.totalMatchCount ?? ""), 10);
  return {
    query,
    activeMatchIndex: Number.isInteger(activeMatchIndex) && activeMatchIndex >= 0 ? activeMatchIndex : 0,
    totalMatchCount: Number.isInteger(totalMatchCount) && totalMatchCount >= 0 ? totalMatchCount : 0,
  };
}

export function selectedEditorPreviewLanguageCode(chapterState) {
  const languages = Array.isArray(chapterState?.languages) ? chapterState.languages : [];
  const codes = new Set(languages.map((language) => language?.code).filter(Boolean));
  // Preview is read-only display/copy, so it intentionally allows selecting any
  // chapter language, including the source language. Do not route this through
  // normalizeLanguageSelections, which correctly rejects source == target for
  // translate-mode editing.
  const previewCode = String(chapterState?.previewLanguageCode ?? "").trim();
  if (previewCode && (codes.size === 0 || codes.has(previewCode))) {
    return previewCode;
  }

  const targetCode = String(chapterState?.selectedTargetLanguageCode ?? "").trim();
  if (targetCode && (codes.size === 0 || codes.has(targetCode))) {
    return targetCode;
  }

  const sourceCode = String(chapterState?.selectedSourceLanguageCode ?? "").trim();
  if (sourceCode && (codes.size === 0 || codes.has(sourceCode))) {
    return sourceCode;
  }

  return languages[0]?.code ?? null;
}

function previewSearchQuery(searchState) {
  return String(normalizeEditorPreviewSearchState(searchState).query ?? "").trim();
}

function previewTextValue(value) {
  return typeof value === "string" ? value : String(value ?? "");
}

// Captions and attributions follow the row rule: a blank line is a paragraph
// break, however many were typed, and a single return a line break. Centered or
// right-aligned, they have no first-line indent to mark a paragraph, so every
// renderer shows the break as one empty line (two line breaks).
function previewCaptionTextValue(value) {
  return previewTextValue(value).replace(/\r\n?/g, "\n").trim().replace(/\n(?:[ \t]*\n)+/g, "\n\n");
}

function previewImageCaptionValue(row, languageCode) {
  return previewCaptionTextValue(row?.imageCaptions?.[languageCode]);
}

function previewFieldValue(row, languageCode) {
  return previewTextValue(row?.fields?.[languageCode]);
}

function previewFootnoteValue(row, languageCode) {
  return normalizeEditorFootnotes(row?.footnotes?.[languageCode]);
}

// A subtitle cue's newlines, blank lines included, stay in the cue.
function previewRowIsSubtitleCue(row) {
  return Boolean(row?.srtTiming) || Object.keys(row?.timings ?? {}).length > 0;
}

// Each paragraph of a row (text between blank lines) becomes a block of its
// own, set exactly as a separate row of the same style would be. Custom HTML is
// opaque, a list is one block of items, and subtitle cues are not split. Empty
// paragraphs are dropped, as empty rows are.
function previewRowParagraphs(row, text, textStyle) {
  if (isCustomHtmlRowTextStyle(textStyle) || isListRowTextStyle(textStyle) || previewRowIsSubtitleCue(row)) {
    return text.trim() ? [text] : [];
  }
  return splitInlineMarkupTextIntoParagraphs(text).filter((paragraph) => paragraph.trim());
}

// A footnote belongs to the first paragraph that cites it; notes cited nowhere
// follow the row's last paragraph, as they follow the last text of a row.
function previewFootnotesByParagraph(paragraphs, footnotes) {
  if (paragraphs.length < 2) {
    return [footnotes];
  }
  const citedMarkers = paragraphs.map((paragraph) => new Set(
    parseUnescapedFootnoteMarkers(extractInlineMarkupVisibleText(paragraph)).map((marker) => marker.marker),
  ));
  const groups = paragraphs.map(() => []);
  for (const entry of footnotes) {
    const index = citedMarkers.findIndex((markers) => markers.has(entry.marker));
    groups[index >= 0 ? index : groups.length - 1].push(entry);
  }
  return groups;
}

// The block a following attribution can cite, as the last line of its text: the
// last block, footnote-only blocks aside (their notes print at the page foot), when
// it is uncited text. Headings, lists, images, custom HTML and text that ends in
// a separator cannot carry a citation, as in the PDF.
function previewCitableBlockIndex(blocks) {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (block.kind === "text" && !block.attribution && !previewTextHasVisibleContent(block.text)) {
      continue;
    }
    const style = normalizeEditorRowTextStyle(block.textStyle);
    const last = block.kind === "text" ? previewTextParts(block).at(-1) : null;
    const citable = last?.kind === "text"
      && previewTextHasVisibleContent(last.block.text)
      && !block.attribution
      && !isCustomHtmlRowTextStyle(style)
      && !isListRowTextStyle(style)
      && !editorRowHeadingLevel(style);
    return citable ? index : -1;
  }
  return -1;
}

// A quote row is one quote, though each of its paragraphs is a block of its own:
// a block continues the quote before it when both are paragraphs of one quote
// row and the earlier one carries no citation.
export function previewBlockContinuesQuote(blocks, index) {
  const quote = (block) => block?.kind === "text"
    && normalizeEditorRowTextStyle(block.textStyle) === EDITOR_ROW_TEXT_STYLE_QUOTE;
  const block = blocks?.[index];
  const previous = index > 0 ? blocks[index - 1] : null;
  return quote(block)
    && quote(previous)
    && Boolean(block.rowId)
    && block.rowId === previous.rowId
    && !previous.attribution?.trim();
}

export function buildEditorPreviewDocument(rows, languageCode) {
  if (!languageCode) {
    return [];
  }

  const blocks = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.lifecycleState === "deleted") {
      continue;
    }

    const text = previewFieldValue(row, languageCode);
    const footnotes = previewFootnoteValue(row, languageCode);
    const image = normalizeEditorFieldImage(row?.images?.[languageCode]);
    const caption = previewImageCaptionValue(row, languageCode);
    const textStyle = normalizeEditorRowTextStyle(row?.textStyle);
    const attribution = textStyle === "quote" ? previewCaptionTextValue(row?.attributions?.[languageCode]) : "";
    const paragraphs = previewRowParagraphs(row, text, textStyle);
    const paragraphFootnotes = previewFootnotesByParagraph(paragraphs, footnotes);

    paragraphs.forEach((paragraph, index) => {
      blocks.push({
        kind: "text",
        rowId: row.rowId ?? "",
        languageCode,
        textStyle,
        text: paragraph,
        ...(attribution.trim() && index === paragraphs.length - 1 ? { attribution } : {}),
        footnotes: paragraphFootnotes[index],
      });
    });

    // A quote with only an attribution attributes body text: it adds no empty
    // quote, and cites the block before it. With nothing to cite, or with notes
    // of its own to keep beside it, the attribution stands alone.
    const citedIndex = paragraphs.length === 0 && attribution.trim() && footnotes.length === 0
      ? previewCitableBlockIndex(blocks)
      : -1;
    if (citedIndex >= 0) {
      blocks[citedIndex] = { ...blocks[citedIndex], attribution, attributionRowId: row.rowId ?? "" };
    } else if (paragraphs.length === 0 && attribution.trim()) {
      blocks.push({
        kind: "text",
        rowId: row.rowId ?? "",
        languageCode,
        textStyle,
        text,
        attribution,
        footnotes,
      });
    }

    if (!text.trim() && !attribution.trim() && footnotes.length > 0) {
      blocks.push({
        kind: "text",
        rowId: row.rowId ?? "",
        languageCode,
        textStyle,
        text: "",
        footnotes,
      });
    }

    if (image) {
      blocks.push({
        kind: "image",
        rowId: row.rowId ?? "",
        languageCode,
        image,
        caption,
      });
    }
  }
  return blocks;
}

function countMatchesInText(text, searchQuery) {
  const normalizedQuery = String(searchQuery ?? "").trim().toLocaleLowerCase();
  if (!normalizedQuery) {
    return 0;
  }

  const haystack = extractInlineMarkupVisibleText(previewTextValue(text)).toLocaleLowerCase();
  if (!haystack) {
    return 0;
  }

  let total = 0;
  let fromIndex = 0;
  while (fromIndex <= haystack.length - normalizedQuery.length) {
    const nextIndex = haystack.indexOf(normalizedQuery, fromIndex);
    if (nextIndex < 0) {
      break;
    }

    total += 1;
    fromIndex = nextIndex + normalizedQuery.length;
  }

  return total;
}

function countPreviewSearchMatchesForBlock(block, searchQuery) {
  if (!block || !searchQuery) {
    return 0;
  }

  if (block.kind === "image") {
    return countMatchesInText(block.caption, searchQuery);
  }

  const footnoteMatches = normalizeEditorFootnotes(block.footnotes)
    .reduce((total, entry) => total + countMatchesInText(entry.text, searchQuery), 0);
  return countMatchesInText(block.text, searchQuery) + countMatchesInText(block.attribution, searchQuery) + footnoteMatches;
}

export function countEditorPreviewSearchMatches(blocks, searchQuery) {
  const normalizedQuery = String(searchQuery ?? "").trim();
  if (!normalizedQuery) {
    return 0;
  }

  return (Array.isArray(blocks) ? blocks : [])
    .reduce((total, block) => total + countPreviewSearchMatchesForBlock(block, normalizedQuery), 0);
}

export function normalizeEditorPreviewSearchForDocument(blocks, searchState) {
  const normalizedState = normalizeEditorPreviewSearchState(searchState);
  const query = previewSearchQuery(normalizedState);
  if (!query) {
    return {
      query: "",
      activeMatchIndex: 0,
      totalMatchCount: 0,
    };
  }

  const totalMatchCount = countEditorPreviewSearchMatches(blocks, query);
  return {
    query,
    activeMatchIndex:
      totalMatchCount > 0
        ? Math.min(normalizedState.activeMatchIndex, totalMatchCount - 1)
        : 0,
    totalMatchCount,
  };
}

export function stepEditorPreviewSearchState(blocks, searchState, direction = "next") {
  const normalizedState = normalizeEditorPreviewSearchForDocument(blocks, searchState);
  if (normalizedState.totalMatchCount <= 0) {
    return normalizedState;
  }

  const delta = direction === "previous" ? -1 : 1;
  return {
    ...normalizedState,
    activeMatchIndex:
      (normalizedState.activeMatchIndex + delta + normalizedState.totalMatchCount)
      % normalizedState.totalMatchCount,
  };
}

function renderPreviewPlainText(text) {
  return renderSanitizedInlineMarkupHtml(previewTextValue(text)).replaceAll("\n", "<br>");
}

function renderPreviewHighlightedText(text, searchState, matchCounter, languageCode = "", preserveParagraphs = false) {
  const normalizedState = normalizeEditorPreviewSearchState(searchState);
  const query = previewSearchQuery(normalizedState);
  if (!query) {
    return preserveParagraphs
      ? renderSanitizedInlineMarkupHtml(previewTextValue(text))
      : renderPreviewPlainText(text);
  }

  const baseMatchIndex = matchCounter.current;
  const result = renderSanitizedInlineMarkupWithHighlights(
    previewTextValue(text),
    query,
    languageCode,
    {
      activeMatchIndex: normalizedState.activeMatchIndex,
      markRenderer(segmentHtml, range) {
        const matchIndex = baseMatchIndex + range.index;
        const isActive = matchIndex === normalizedState.activeMatchIndex;
        return `<mark class="translate-preview__search-match${isActive ? " is-active" : ""}" data-preview-search-match data-preview-search-match-index="${escapeHtml(String(matchIndex))}">${segmentHtml}</mark>`;
      },
    },
  );
  matchCounter.current = baseMatchIndex + result.totalMatchCount;

  return result.html;
}

function previewTextHasVisibleContent(text) {
  return extractInlineMarkupVisibleText(
    unescapeLiteralFootnoteMarkers(previewTextValue(text)),
  ).trim().length > 0;
}

function previewTextParts(block) {
  return splitInlineMarkupTextBySeparators(previewTextValue(block?.text))
    .map((part) => part.kind === "separator"
      ? { kind: "separator" }
      : {
        kind: "text",
        block: {
          ...block,
          text: part.text,
        },
      });
}

function footnoteAppendPartIndex(parts, footnotes) {
  let lastTextIndex = -1;
  let lastVisibleTextIndex = -1;
  parts.forEach((part, index) => {
    if (part.kind !== "text") {
      return;
    }
    lastTextIndex = index;
    if (previewTextHasVisibleContent(part.block?.text)) {
      lastVisibleTextIndex = index;
    }
  });

  if (lastVisibleTextIndex >= 0) {
    return lastVisibleTextIndex;
  }
  return normalizeEditorFootnotes(footnotes).length > 0 ? lastTextIndex : -1;
}

function previewTextTagForStyle(textStyle) {
  const level = editorRowHeadingLevel(textStyle);
  if (level) return `h${level}`;
  return normalizeEditorRowTextStyle(textStyle) === EDITOR_ROW_TEXT_STYLE_QUOTE ? "blockquote" : "p";
}

function previewTextVariantForStyle(textStyle) {
  const level = editorRowHeadingLevel(textStyle);
  if (level) return `heading${level}`;
  switch (normalizeEditorRowTextStyle(textStyle)) {
    case EDITOR_ROW_TEXT_STYLE_QUOTE:
      return "quote";
    case EDITOR_ROW_TEXT_STYLE_INDENTED:
      return "indented";
    case EDITOR_ROW_TEXT_STYLE_CENTERED:
      return "centered";
    default:
      return "paragraph";
  }
}

function stableFootnoteId(block, noteNumber) {
  const rowPart = String(block?.rowId ?? "row")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    || "row";
  return `${rowPart}-${noteNumber}`;
}

function fallbackWordPressFootnoteUuid(block, noteNumber) {
  const chapter = block?.bookItemId ? `${block.bookItemId}:` : "";
  const source = `${chapter}${String(block?.rowId ?? "row")}:${String(block?.languageCode ?? "")}:${noteNumber}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, "0");
  return `${hex}-${hex.slice(0, 4)}-4${hex.slice(1, 4)}-8${hex.slice(4, 7)}-${hex}${String(noteNumber).padStart(4, "0")}`;
}

function createWordPressFootnoteId(block, noteNumber) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return fallbackWordPressFootnoteUuid(block, noteNumber);
}

function buildPreviewSearchRanges(visibleText, searchState, matchCounter, languageCode = "") {
  const normalizedState = normalizeEditorPreviewSearchState(searchState);
  const query = previewSearchQuery(normalizedState);
  if (!query) {
    return [];
  }

  const sourceText = String(visibleText ?? "");
  const normalizeSearchCase = (value) => {
    const text = String(value ?? "");
    if (!text) {
      return "";
    }

    try {
      return text.toLocaleLowerCase(languageCode || undefined);
    } catch {
      return text.toLowerCase();
    }
  };
  const haystack = normalizeSearchCase(sourceText);
  const needle = normalizeSearchCase(query);
  const ranges = [];
  let fromIndex = 0;
  while (needle && fromIndex <= haystack.length - needle.length) {
    const start = haystack.indexOf(needle, fromIndex);
    if (start < 0) {
      break;
    }

    const matchIndex = matchCounter.current;
    matchCounter.current += 1;
    ranges.push({
      start,
      end: start + needle.length,
      priority: 10,
      markRenderer(segmentHtml) {
        const isActive = matchIndex === normalizedState.activeMatchIndex;
        return `<mark class="translate-preview__search-match${isActive ? " is-active" : ""}" data-preview-search-match data-preview-search-match-index="${escapeHtml(String(matchIndex))}">${segmentHtml}</mark>`;
      },
    });
    fromIndex = start + needle.length;
  }

  return ranges;
}

function collectEscapedLiteralFootnoteMarkerRanges(visibleText) {
  const source = String(visibleText ?? "");
  const ranges = [];
  let sourceIndex = 0;
  let displayIndex = 0;

  while (sourceIndex < source.length) {
    const escapedMatch = /^\\\[(\d+)\\?\]/.exec(source.slice(sourceIndex));
    if (escapedMatch) {
      const markerTextLength = escapedMatch[1].length + 2;
      ranges.push({
        start: displayIndex,
        end: displayIndex + markerTextLength,
      });
      displayIndex += markerTextLength;
      sourceIndex += escapedMatch[0].length;
      continue;
    }

    displayIndex += 1;
    sourceIndex += 1;
  }

  return ranges;
}

function isInsideAnyRange(range, ranges) {
  return ranges.some((candidate) => range.start >= candidate.start && range.end <= candidate.end);
}

function renderTextWithWordPressFootnoteRefs(block, footnoteState, options = {}) {
  const text = previewTextValue(block?.text);
  const footnotes = normalizeEditorFootnotes(block?.footnotes);
  const parsed = parseInlineMarkup(text);
  const renderText = unescapeLiteralFootnoteMarkers(text);
  const renderParsed = parseInlineMarkup(renderText);
  const visibleText = renderParsed.visibleText;
  const escapedLiteralMarkerRanges = collectEscapedLiteralFootnoteMarkerRanges(parsed.visibleText);
  const ranges = options.serialize
    ? []
    : buildPreviewSearchRanges(
      visibleText,
      options.searchState,
      options.matchCounter ?? { current: 0 },
      block?.languageCode ?? "",
    );

  // List items are lines, so a list keeps its returns for listItemsFromHtml.
  const lineBreaks = (html) => options.keepNewlines ? html : html.replaceAll("\n", "<br>");
  if (footnotes.length === 0) {
    return options.serialize
      ? lineBreaks(renderSanitizedInlineMarkupHtml(renderText))
      : lineBreaks(renderSanitizedInlineMarkupWithRanges(renderText, ranges));
  }

  const footnoteByMarker = new Map(footnotes.map((entry) => [entry.marker, entry]));
  const usedMarkers = options.usedMarkers instanceof Set ? options.usedMarkers : new Set();
  const markers = parseUnescapedFootnoteMarkers(visibleText)
    .filter((marker) => !isInsideAnyRange(
      { start: marker.index, end: marker.endIndex },
      escapedLiteralMarkerRanges,
    ));
  const appendedRefs = [];
  // Adjacent markers separate with a superscript comma (the footmisc/AMA
  // convention), so [1][2] reads as notes 1 and 2 rather than note 12. The
  // comma is real markup, not CSS — exported HTML and WordPress render under
  // other stylesheets.
  const markerSeparatorHtml = options.serialize
    ? `<sup class="fn-sep" aria-hidden="true">,</sup>`
    : `<sup class="translate-preview__footnote-sep" aria-hidden="true">,</sup>`;
  let previousInlineMarkerEnd = -1;
  let textEndsWithFootnoteMarker = false;

  const appendReference = (entry) => {
    usedMarkers.add(entry.marker);
    // HTML can cite the same note repeatedly, including across an explicit
    // separator. Keep this map local to the source row: markers restart per row.
    const existingItem = options.htmlFootnotes?.get(entry.marker);
    const number = footnoteState.items.length + 1;
    const id = existingItem?.id ?? (options.serialize
      ? createWordPressFootnoteId(block, number)
      : stableFootnoteId(block, number));
    const item = existingItem ?? {
      id,
      number,
      rowId: block?.rowId ?? "",
      languageCode: block?.languageCode ?? "",
      text: entry.text,
    };
    if (!existingItem) {
      footnoteState.items.push(item);
    }
    if (options.htmlFootnotes) {
      options.htmlFootnotes.set(entry.marker, item);
      item.references ??= [];
      const referenceId = `${id}-link${item.references.length ? `-${item.references.length + 1}` : ""}`;
      item.references.push(referenceId);
      return `<sup class="fn"><a id="${escapeHtml(referenceId)}" href="#${escapeHtml(id)}" role="doc-noteref" aria-label="Footnote ${item.number}">${item.number}</a></sup>`;
    }
    return options.serialize
      ? `<sup data-fn="${escapeHtml(id)}" class="fn"><a id="${escapeHtml(id)}-link" href="#${escapeHtml(id)}">${number}</a></sup>`
      : `<sup class="translate-preview__footnote-ref fn" data-fn="${escapeHtml(entry.text)}"><a href="#fn-${escapeHtml(id)}" id="fnref-${escapeHtml(id)}" aria-describedby="footnote-label">${number}</a></sup>`;
  };

  for (const marker of markers) {
    const entry = footnoteByMarker.get(marker.marker);
    if (entry && (options.htmlFootnotes || !usedMarkers.has(marker.marker))) {
      const separator = marker.index === previousInlineMarkerEnd ? markerSeparatorHtml : "";
      const referenceHtml = `${separator}${appendReference(entry)}`;
      ranges.push({
        start: marker.index,
        end: marker.endIndex,
        priority: 5,
        // The renderer replaces the whole "[n]" marker text with one reference,
        // so the serializer must not invoke it once per sub-segment.
        replacesText: true,
        markRenderer() {
          return referenceHtml;
        },
      });
      previousInlineMarkerEnd = marker.endIndex;
      textEndsWithFootnoteMarker = marker.endIndex === visibleText.length;
    }
  }

  if (options.appendRemaining !== false) {
    for (const entry of [...footnotes].sort((left, right) => left.marker - right.marker)) {
      if (usedMarkers.has(entry.marker)) {
        continue;
      }
      appendedRefs.push(appendReference(entry));
    }
  }

  const html = lineBreaks(renderSanitizedInlineMarkupWithRanges(renderText, ranges));
  // Auto-generated markers stick to the preceding text with no space. An
  // appended reference is just another adjacent marker: it takes the same
  // superscript-comma separator when it follows an inline marker, and appended
  // references separate from each other the same way.
  const appendedJoiner = appendedRefs.length > 0 && textEndsWithFootnoteMarker
    ? markerSeparatorHtml
    : "";
  return `${html}${appendedJoiner}${appendedRefs.join(markerSeparatorHtml)}`;
}

function renderPreviewSeparatorBlock(block, options = {}) {
  const extra = options.blockClassName?.(block, "separator") || "";
  return `<hr class="translate-preview__separator${extra ? ` ${escapeHtml(extra)}` : ""}" data-preview-block="separator" data-row-id="${escapeHtml(block?.rowId ?? "")}" lang="${escapeHtml(block?.languageCode ?? "")}" data-tooltip="Double-click to edit." aria-hidden="true">`;
}

function renderWordPressFootnotesList(footnoteState, renderSegment, options = {}) {
  if (!Array.isArray(footnoteState?.items) || footnoteState.items.length === 0) {
    return "";
  }

  const items = footnoteState.items.map((item) => {
    const backLink = options.serialize
      ? `<a href="#fnref-${escapeHtml(item.id)}" aria-label="Jump to footnote reference ${escapeHtml(item.number)}">&#8617;</a>`
      : `<a class="translate-preview__footnote-backlink" href="#fnref-${escapeHtml(item.id)}" aria-label="Jump to footnote reference ${escapeHtml(item.number)}">&#8617;</a>`;
    const text = footnoteParagraphsHtml(`${renderSegment(item.text, item.languageCode)} ${backLink}`, "p");
    const body = options.footnoteTextClass ? `<div class="${escapeHtml(options.footnoteTextClass)}">${text}</div>` : text;
    return `<li id="fn-${escapeHtml(item.id)}" data-preview-block="footnote" data-row-id="${escapeHtml(item.rowId)}" lang="${escapeHtml(item.languageCode)}" data-tooltip="Double-click to edit.">${body}</li>`;
  }).join("");

  return `<ol class="wp-block-footnotes">${items}</ol>`;
}

export function renderEditorPreviewDocumentHtml(blocks, options = {}) {
  const searchState = normalizeEditorPreviewSearchForDocument(blocks, options.searchState);
  const resolveImageSrc =
    typeof options.resolveImageSrc === "function"
      ? options.resolveImageSrc
      : (() => "");
  // The translate screen passes renderEditorMediaTile. It is injected so this
  // module stays free of UI imports: Node-side browser specs import it directly.
  // Without one, audio and video render nothing; renderers that cannot play
  // media apply applyMediaLinkPolicy first.
  const renderMediaTile =
    typeof options.renderMediaTile === "function"
      ? options.renderMediaTile
      : null;
  const matchCounter = { current: 0 };
  const footnoteState = { items: [] };
  // One entry per input block (empty when it renders nothing), so callers can
  // split the body while footnotes keep one numbering.
  const blockList = Array.isArray(blocks) ? blocks : [];
  const blocksHtml = blockList
    .map((block, blockIndex) => {
      if (block?.kind === "image") {
        options.blockClassName?.(block, "image");
        const imageSrc = resolveImageSrc(block.image);
        if (!imageSrc) {
          return "";
        }

        const caption = String(block.caption ?? "").trim();
        const captionHtml = caption
          ? `<figcaption class="translate-preview__image-caption" data-preview-block="image-caption" data-row-id="${escapeHtml(block.rowId ?? "")}" lang="${escapeHtml(block.languageCode ?? "")}" data-tooltip="Double-click to edit.">${renderPreviewHighlightedText(block.caption, searchState, matchCounter, block.languageCode)}</figcaption>`
          : "";
        // Audio and video show the row's tile, which opens the same player.
        const media = editorFieldMedia(block.image);
        if (media.kind !== "image" && !renderMediaTile) {
          return "";
        }
        const contentHtml = media.kind === "image"
          ? `<img class="translate-preview__image" src="${escapeHtml(imageSrc)}" alt="" loading="eager" />`
          : renderMediaTile({
            rowId: block.rowId,
            languageCode: block.languageCode,
            image: block.image,
            media,
            mediaSrc: imageSrc,
            contextMenu: false,
          });
        return `<figure class="translate-preview__image-block" data-preview-block="image" data-row-id="${escapeHtml(block.rowId ?? "")}" lang="${escapeHtml(block.languageCode ?? "")}" data-tooltip="Double-click to edit.">${contentHtml}${captionHtml}</figure>`;
      }

      if (block?.kind !== "text") {
        return "";
      }

      if (isCustomHtmlRowTextStyle(block.textStyle)) {
        const customHtml = sanitizeCustomHtmlForDisplay(block.text);
        if (!customHtml.trim()) {
          return "";
        }
        return `<div class="translate-preview__block translate-preview__block--custom-html" data-preview-block="custom-html" data-row-id="${escapeHtml(block.rowId ?? "")}" lang="${escapeHtml(block.languageCode ?? "")}" data-tooltip="Double-click to edit.">${customHtml}</div>`;
      }

      if (isListRowTextStyle(block.textStyle)) {
        const items = listItemsFromHtml(renderTextWithWordPressFootnoteRefs(block, footnoteState, {
          searchState,
          matchCounter,
          usedMarkers: new Set(),
          keepNewlines: true,
        }));
        const extra = options.blockClassName?.(block, "list") || "";
        return renderNestedListHtml(items, block.textStyle, {
          renderList(format, itemsHtml, level) {
            const tagName = listFormatIsOrdered(format) ? "ol" : "ul";
            const blockAttributes = level === 0
              ? ` class="translate-preview__block translate-preview__block--list${extra ? ` ${escapeHtml(extra)}` : ""}" data-preview-block="list" data-row-id="${escapeHtml(block.rowId ?? "")}" lang="${escapeHtml(block.languageCode ?? "")}" data-tooltip="Double-click to edit."`
              : "";
            return `<${tagName}${blockAttributes} style="list-style-type:${format}">${itemsHtml}</${tagName}>`;
          },
        });
      }

      const tagName = previewTextTagForStyle(block.textStyle);
      const variant = previewTextVariantForStyle(block.textStyle);
      const parts = previewTextParts(block);
      const usedMarkers = new Set();
      const appendPartIndex = footnoteAppendPartIndex(parts, block.footnotes);
      const continuesQuote = previewBlockContinuesQuote(blockList, blockIndex);
      return parts
        .map((part, index) => {
          if (part.kind === "separator") {
            return renderPreviewSeparatorBlock(block, options);
          }

          const textHtml = renderTextWithWordPressFootnoteRefs(
            part.block,
            footnoteState,
            {
              searchState,
              matchCounter,
              usedMarkers,
              appendRemaining: index === appendPartIndex,
            },
          );
          const cited = Boolean(block.attribution?.trim()) && index === parts.length - 1;
          if (!textHtml.trim() && !cited) return "";
          // A citation of another row's text keeps its own row, for editing.
          const citation = (notesHtml = "") => `<cite class="translate-preview__attribution" data-preview-block="attribution" data-row-id="${escapeHtml(block.attributionRowId ?? block.rowId ?? "")}" lang="${escapeHtml(block.languageCode ?? "")}" data-tooltip="Double-click to edit.">${renderPreviewHighlightedText(block.attribution, searchState, matchCounter, block.languageCode)}${notesHtml}</cite>`;
          // An attribution with no text attributes body text: it stands alone at
          // the body margin, with no empty block above it.
          if (cited && !previewTextHasVisibleContent(part.block.text)) {
            options.blockClassName?.(part.block, "attribution");
            return citation(textHtml);
          }
          const attributionHtml = cited ? citation() : "";
          const extra = [
            continuesQuote && index === 0 ? "translate-preview__block--quote-continued" : "",
            options.blockClassName?.(part.block, variant) || "",
          ].filter(Boolean).join(" ");
          return `<${tagName} class="translate-preview__block translate-preview__block--${variant}${extra ? ` ${escapeHtml(extra)}` : ""}" data-preview-block="${escapeHtml(variant)}" data-row-id="${escapeHtml(block.rowId ?? "")}" lang="${escapeHtml(block.languageCode ?? "")}" data-tooltip="Double-click to edit.">${textHtml}${options.attributionOutside ? "" : attributionHtml}</${tagName}>${options.attributionOutside ? attributionHtml : ""}`;
        })
        .filter(Boolean)
        .join("");
    });
  const html = blocksHtml.join("");
  const footnotesHtml = renderWordPressFootnotesList(
    footnoteState,
    (text, languageCode) => renderPreviewHighlightedText(text, searchState, matchCounter, languageCode, true),
    { footnoteTextClass: options.footnoteTextClass },
  );

  return {
    html: `${html}${footnotesHtml}`,
    bodyHtml: html, blocksHtml, footnotesHtml,
    searchState,
  };
}

function serializePreviewText(text) {
  return renderSanitizedInlineMarkupHtml(unescapeLiteralFootnoteMarkers(text)).replaceAll("\n", "<br>");
}

// Escapes as WordPress's serializeAttributes does, so a "--" or "<" in a URL
// cannot end the block comment early.
function serializeWordPressBlockAttributes(attributes) {
  return JSON.stringify(attributes)
    .replaceAll("--", "\\u002d\\u002d")
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
}

function wrapSerializedWordPressBlock(blockName, html, attributes = null) {
  const serializedAttributes = attributes ? ` ${serializeWordPressBlockAttributes(attributes)}` : "";
  return [
    `<!-- wp:${blockName}${serializedAttributes} -->`,
    html,
    `<!-- /wp:${blockName} -->`,
  ].join("\n");
}

function serializePreviewImageHtml(block) {
  const exportSrc =
    block?.image?.kind === "url"
      ? block.image.url ?? ""
      : block?.image?.path ?? "";
  if (!exportSrc) {
    return "";
  }

  const media = editorFieldMedia(block.image);
  if (media.kind !== "image") {
    return serializePreviewMediaHtml(block, media, exportSrc);
  }

  const caption = String(block.caption ?? "").trim();
  const figureHtml = [
    '<figure class="wp-block-image aligncenter">',
    `<img src="${escapeHtml(exportSrc)}" alt=""/>`,
    caption
      ? `<figcaption class="wp-element-caption">${serializePreviewText(block.caption)}</figcaption>`
      : "",
    "</figure>",
  ].join("");
  return wrapSerializedWordPressBlock("image", figureHtml, { align: "center" });
}

// Each branch is the markup the matching core block's `save` produces: an
// audio or video block for a file, an embed block for YouTube, Vimeo and
// VideoPress. Uploaded audio keeps its repo path; the WordPress export uploads
// it to the media library, as it does uploaded images.
function serializePreviewMediaHtml(block, media, exportSrc) {
  const captionHtml = String(block.caption ?? "").trim()
    ? `<figcaption class="wp-element-caption">${serializePreviewText(block.caption)}</figcaption>`
    : "";
  if (media.kind === "audio") {
    return wrapSerializedWordPressBlock(
      "audio",
      `<figure class="wp-block-audio"><audio controls src="${escapeHtml(exportSrc)}"></audio>${captionHtml}</figure>`,
    );
  }
  if (media.provider === "file") {
    return wrapSerializedWordPressBlock(
      "video",
      `<figure class="wp-block-video"><video controls src="${escapeHtml(exportSrc)}"></video>${captionHtml}</figure>`,
    );
  }

  const url = editorVideoPageUrl(media);
  const className = "wp-embed-aspect-16-9 wp-has-aspect-ratio";
  return wrapSerializedWordPressBlock(
    "embed",
    `<figure class="wp-block-embed is-type-video is-provider-${media.provider} wp-block-embed-${media.provider} ${className}"><div class="wp-block-embed__wrapper">\n${escapeHtml(url)}\n</div>${captionHtml}</figure>`,
    { url, type: "video", providerNameSlug: media.provider, responsive: true, className },
  );
}

function serializePreviewTextBlockHtml(block, footnoteState, options = {}) {
  const textHtml = typeof options.preRenderedTextHtml === "string"
    ? options.preRenderedTextHtml
    : renderTextWithWordPressFootnoteRefs(
      block,
      footnoteState,
      {
        ...options,
        serialize: true,
      },
    );
  // Each branch mirrors the exact markup the matching core block's `save`
  // generates (verified by editor-preview-wordpress-validation.test.js), so
  // the Gutenberg editor accepts the post without rewriting or recovery.
  const normalizedStyle = normalizeEditorRowTextStyle(block?.textStyle);
  const sourceLevel = editorRowHeadingLevel(normalizedStyle);
  if (sourceLevel) {
    const level = options.wordPressHeadingLevel?.(sourceLevel) ?? sourceLevel;
    let attributes = level === 2 ? undefined : { level };
    let style = "";
    if (options.localFormatting && sourceLevel >= 2 && !block.bookSubtitle) {
      const fontSize = sourceLevel === 2 ? "2em" : "1.5em";
      const margin = sourceLevel === 2 ? "0.67em" : "0.83em";
      attributes = {
        ...attributes,
        style: { spacing: { margin: { top: margin, bottom: margin } }, typography: { fontSize } },
      };
      style = ` style="margin-top:${margin};margin-bottom:${margin};font-size:${fontSize}"`;
    }
    return {
      blockName: "heading",
      attributes,
      html: `<h${level} class="wp-block-heading"${style}>${textHtml}</h${level}>`,
    };
  }
  if (normalizedStyle === EDITOR_ROW_TEXT_STYLE_INDENTED) {
    return {
      blockName: "paragraph",
      attributes: { style: { spacing: { padding: { left: "2em" } } } },
      html: `<p style="padding-left:2em">${textHtml}</p>`,
    };
  }
  if (normalizedStyle === EDITOR_ROW_TEXT_STYLE_CENTERED) {
    return {
      blockName: "paragraph",
      attributes: { style: { typography: { textAlign: "center" } } },
      html: `<p class="has-text-align-center">${textHtml}</p>`,
    };
  }

  return {
    blockName: "paragraph",
    html: `<p>${textHtml}</p>`,
  };
}

// A quote row is one quote: each of its paragraphs is a core paragraph block
// inside one quote block, and its citation closes the quote. Inner blocks are
// joined by a blank line, as Gutenberg serializes them.
function serializePreviewQuoteBlock(quote) {
  return wrapSerializedWordPressBlock(
    "quote",
    `<blockquote class="wp-block-quote">${quote.paragraphs.join("\n\n")}${quote.citation}</blockquote>`,
  );
}

// Consecutive paragraphs of one quote row join one quote. A citation, a
// separator or any other block between them ends it.
function joinPreviewQuoteParagraphs(entries) {
  const joined = [];
  for (const entry of entries) {
    const previous = joined.at(-1)?.quote;
    if (entry.quote && previous && !previous.citation && entry.quote.rowId && entry.quote.rowId === previous.rowId) {
      joined[joined.length - 1] = {
        quote: {
          ...previous,
          paragraphs: [...previous.paragraphs, ...entry.quote.paragraphs],
          citation: entry.quote.citation,
        },
      };
    } else {
      joined.push(entry);
    }
  }
  return joined;
}

function serializePreviewCitation(attribution, options = {}) {
  return `<cite${options.localFormatting ? ' style="display:block;font-size:90%;text-align:right;font-style:normal"' : ""}>${serializePreviewText(attribution)}</cite>`;
}

// The citation of text that is not a quote, or of none: a paragraph of its own,
// right-aligned at the body margin.
function serializePreviewCitationParagraph(attribution, notesHtml, options = {}) {
  return wrapSerializedWordPressBlock(
    "paragraph",
    `<p class="has-text-align-right">${serializePreviewCitation(attribution, options)}${notesHtml}</p>`,
    { style: { typography: { textAlign: "right" } } },
  );
}

function serializePreviewTextBlock(block, footnoteState, options = {}) {
  const serializedBlock = serializePreviewTextBlockHtml(block, footnoteState, options);
  return wrapSerializedWordPressBlock(
    serializedBlock.blockName,
    serializedBlock.html,
    serializedBlock.attributes,
  );
}

// Core list blocks, nested the way the list and list-item blocks save them.
// WordPress sets only ordered lists' style; copied HTML also styles bullets.
function serializePreviewListBlock(block, footnoteState, options = {}) {
  const textHtml = renderTextWithWordPressFootnoteRefs(block, footnoteState, {
    serialize: true,
    htmlFootnotes: options.htmlFootnotes ? new Map() : undefined,
    usedMarkers: new Set(),
    keepNewlines: true,
  });
  return renderNestedListHtml(listItemsFromHtml(textHtml), block.textStyle, {
    renderList(format, itemsHtml) {
      const ordered = listFormatIsOrdered(format);
      const styled = ordered ? format !== "decimal" : options.localFormatting === true;
      const tagName = ordered ? "ol" : "ul";
      return wrapSerializedWordPressBlock(
        "list",
        `<${tagName} class="wp-block-list"${styled ? ` style="list-style-type:${format}"` : ""}>${itemsHtml}</${tagName}>`,
        ordered ? { ordered: true, ...(format !== "decimal" ? { type: format } : {}) } : null,
      );
    },
    renderItem(itemHtml, childListHtml) {
      return wrapSerializedWordPressBlock("list-item", `<li>${itemHtml}${childListHtml}</li>`);
    },
  });
}

// A block's serialized parts: block markup strings, and `{ quote }` entries for
// quote paragraphs, which joinPreviewQuoteParagraphs gathers into one quote.
function serializePreviewTextBlockParts(block, footnoteState, options = {}) {
  if (isListRowTextStyle(block.textStyle)) {
    return [serializePreviewListBlock(block, footnoteState, options)];
  }
  const parts = previewTextParts(block);
  const usedMarkers = new Set();
  const htmlFootnotes = options.htmlFootnotes ? new Map() : undefined;
  const appendPartIndex = footnoteAppendPartIndex(parts, block.footnotes);
  const quote = normalizeEditorRowTextStyle(block.textStyle) === EDITOR_ROW_TEXT_STYLE_QUOTE;
  return parts.flatMap((part, index) => {
    if (part.kind === "separator") {
      return [WORDPRESS_SEPARATOR_BLOCK];
    }
    const attribution = block.attribution?.trim() && index === parts.length - 1 ? block.attribution : "";
    if (!previewTextHasVisibleContent(part.block?.text) && index !== appendPartIndex && !attribution) {
      return [];
    }
    const textHtml = renderTextWithWordPressFootnoteRefs(part.block, footnoteState, {
      serialize: true,
      htmlFootnotes,
      usedMarkers,
      appendRemaining: index === appendPartIndex,
    });
    if (!textHtml.trim() && !attribution) return [];
    if (attribution && !previewTextHasVisibleContent(part.block?.text)) {
      return [serializePreviewCitationParagraph(attribution, textHtml, options)];
    }
    if (quote) {
      return [{
        quote: {
          rowId: block.rowId ?? "",
          paragraphs: [wrapSerializedWordPressBlock("paragraph", `<p>${textHtml}</p>`)],
          citation: attribution ? serializePreviewCitation(attribution, options) : "",
        },
      }];
    }
    const textBlock = serializePreviewTextBlock(part.block, footnoteState, {
      preRenderedTextHtml: textHtml,
      localFormatting: options.localFormatting,
      wordPressHeadingLevel: options.wordPressHeadingLevel,
    });
    return attribution
      ? [textBlock, serializePreviewCitationParagraph(attribution, "", options)]
      : [textBlock];
  });
}

// Keep hand-authored markup byte-for-byte except for heading tag names. Quoted
// attributes, comments and raw-text elements can themselves contain "<h1>".
function wordPressCustomHtmlHeadings(html, headingLevel) {
  if (!headingLevel || !/<\/?h[1-6](?=[\s/>])/i.test(html)) return html;
  const tags = /<!--[\s\S]*?(?:--!?>|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?](?:[^"'>]|"[^"]*"|'[^']*')*>|<(\/?)([a-z][^\t\n\f\r /><]*)(?=[\t\n\f\r />])(?:[^"'>]|"[^"]*"|'[^']*')*>/gi;
  const rawTextElements = /^(?:script|style|textarea|title|iframe|noembed|noframes|noscript|xmp)$/i;
  let result = "";
  let copied = 0;
  for (let match; (match = tags.exec(html));) {
    const [, closing, name] = match;
    if (!name) continue;
    if (!closing && rawTextElements.test(name)) {
      const end = new RegExp(`</${name}(?=[\\s/>])[^>]*>`, "ig");
      end.lastIndex = tags.lastIndex;
      if (!end.exec(html)) break;
      tags.lastIndex = end.lastIndex;
    } else if (!closing && name.toLowerCase() === "plaintext") {
      break;
    } else if (/^h[1-6]$/i.test(name)) {
      const digit = match.index + closing.length + 2;
      result += html.slice(copied, digit) + headingLevel(Number(name[1]));
      copied = digit + 1;
    }
  }
  return result + html.slice(copied);
}

function serializeEditorPreviewBlocks(blocks, options = {}) {
  const footnoteState = { items: [] };
  const entries = (Array.isArray(blocks) ? blocks : [])
    .flatMap((block) => {
      if (block?.kind === "image") {
        return [serializePreviewImageHtml(block)];
      }

      if (block?.kind === "text" && isCustomHtmlRowTextStyle(block.textStyle)) {
        const rawHtml = wordPressCustomHtmlHeadings(String(block.text ?? "").trim(), options.wordPressHeadingLevel);
        return [rawHtml ? `<!-- wp:html -->\n${rawHtml}\n<!-- /wp:html -->` : ""];
      }

      return serializePreviewTextBlockParts(block, footnoteState, options);
    })
    .filter(Boolean);
  const bodyHtml = joinPreviewQuoteParagraphs(entries)
    .map((entry) => (entry.quote ? serializePreviewQuoteBlock(entry.quote) : entry))
    .join("\n\n");
  let footnotesHtml = "";
  if (options.htmlFootnotes) {
    footnotesHtml = serializeHtmlFootnotes(footnoteState, options.footnoteHeadingLevel);
  } else if (footnoteState.items.length > 0) {
    footnotesHtml = "<!-- wp:footnotes /-->";
  }
  return { bodyHtml, footnotesHtml, footnoteState };
}

function previewBookItems(blocks) {
  const items = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const last = items.at(-1);
    if (last && last[0]?.bookItemId === block?.bookItemId) {
      last.push(block);
    } else {
      items.push([block]);
    }
  }
  return items;
}

function serializeLinkedBookItems(blocks, options) {
  return previewBookItems(blocks).flatMap((item) => {
    const { bodyHtml, footnotesHtml } = serializeEditorPreviewBlocks(item, {
      ...options, htmlFootnotes: true,
    });
    return [bodyHtml, footnotesHtml];
  }).filter(Boolean).join("\n\n");
}

export function serializeEditorPreviewHtml(blocks) {
  return ["<meta charset='utf-8'>", serializeLinkedBookItems(blocks, { localFormatting: true })]
    .filter(Boolean).join("\n\n");
}

function serializeHtmlFootnotes(footnoteState, headingLevel = 2) {
  if (footnoteState.items.length === 0) {
    return "";
  }
  const headingId = `${footnoteState.items[0].id}-heading`;
  const items = footnoteState.items.map((item) => {
    const multipleReferences = item.references.length > 1;
    const backlinks = item.references.map((referenceId, index) => {
      const label = multipleReferences
        ? `Back to reference ${index + 1} for footnote ${item.number}`
        : `Back to footnote reference ${item.number}`;
      const arrow = multipleReferences ? `&#8617;<sup>${index + 1}</sup>` : "&#8617;";
      return `<a href="#${escapeHtml(referenceId)}" role="doc-backlink" aria-label="${label}">${arrow}</a>`;
    }).join(" ");
    return `<li id="${escapeHtml(item.id)}" tabindex="-1">${footnoteParagraphsHtml(`${renderSanitizedInlineMarkupHtml(unescapeLiteralFootnoteMarkers(item.text))} ${backlinks}`, "p")}</li>`;
  }).join("\n");
  // A linked list carries its own numbering through clipboard paste and lets
  // each chapter in a WordPress post have its own sequence.
  return [
    "<!-- wp:html -->",
    `<section class="footnotes" role="doc-endnotes" aria-labelledby="${escapeHtml(headingId)}">`,
    `<h${headingLevel} id="${escapeHtml(headingId)}">Footnotes</h${headingLevel}>`,
    `<ol>\n${items}\n</ol>`,
    "</section>",
    "<!-- /wp:html -->",
  ].join("\n");
}

function isHeading1Block(block) {
  return block?.kind === "text"
    && normalizeEditorRowTextStyle(block.textStyle) === EDITOR_ROW_TEXT_STYLE_HEADING1;
}

// A leading H1 becomes the WordPress post title instead of an in-article
// heading. Blocks with footnotes are not eligible — stripping them would
// orphan the footnote content.
function wordPressLeadingTitleBlock(blocks) {
  const first = (Array.isArray(blocks) ? blocks : [])[0];
  if (!isHeading1Block(first) || normalizeEditorFootnotes(first.footnotes).length > 0) {
    return null;
  }

  const title = extractInlineMarkupVisibleText(
    unescapeLiteralFootnoteMarkers(previewTextValue(first.text)),
  ).trim();
  return title ? { block: first, title } : null;
}

export function extractWordPressLeadingHeadingTitle(blocks) {
  return wordPressLeadingTitleBlock(blocks)?.title ?? null;
}

// Core separator block used when the user inserts explicit `<hr>` markup.
const WORDPRESS_SEPARATOR_BLOCK = [
  "<!-- wp:separator -->",
  '<hr class="wp-block-separator has-alpha-channel-opacity"/>',
  "<!-- /wp:separator -->",
].join("\n");

// WordPress post payload uses native WordPress citation markup, plus the bodies
// that the core footnotes block stores in the `footnotes` post meta (ids match the
// `data-fn` refs already present in the markup). A leading H1 is promoted to
// `title` and removed from the content.
export function serializeEditorPreviewWordPress(blocks, { wholeBook = false } = {}) {
  const allBlocks = Array.isArray(blocks) ? blocks : [];
  const titleEntry = wordPressLeadingTitleBlock(allBlocks);
  const bodyBlocks = titleEntry ? allBlocks.slice(1) : allBlocks;
  if (wholeBook) {
    return {
      content: serializeLinkedBookItems(bodyBlocks, {
        wordPressHeadingLevel: (level) => Math.min(6, level + 1),
        footnoteHeadingLevel: 3,
      }),
      footnotes: [],
      title: titleEntry?.title ?? null,
    };
  }
  const { bodyHtml, footnotesHtml, footnoteState } = serializeEditorPreviewBlocks(bodyBlocks, {
    wordPressHeadingLevel: (level) => Math.max(2, level),
  });

  return {
    content: [bodyHtml, footnotesHtml]
      .filter(Boolean)
      .join("\n\n"),
    footnotes: footnoteState.items.map((item) => ({
      id: item.id,
      content: footnoteParagraphsHtml(renderSanitizedInlineMarkupHtml(unescapeLiteralFootnoteMarkers(item.text)), "p"),
    })),
    title: titleEntry?.title ?? null,
  };
}

function plainTextWithFootnoteRefs(block, footnoteItems, options = {}) {
  const text = previewTextValue(block?.text);
  const footnotes = normalizeEditorFootnotes(block?.footnotes);
  const parsed = parseInlineMarkup(text);
  const visibleText = parseInlineMarkup(unescapeLiteralFootnoteMarkers(text)).visibleText;
  if (footnotes.length === 0) {
    return visibleText;
  }

  const escapedLiteralMarkerRanges = collectEscapedLiteralFootnoteMarkerRanges(parsed.visibleText);
  const footnoteByMarker = new Map(footnotes.map((entry) => [entry.marker, entry]));
  const usedMarkers = options.usedMarkers instanceof Set ? options.usedMarkers : new Set();
  const markers = parseUnescapedFootnoteMarkers(visibleText)
    .filter((marker) => !isInsideAnyRange(
      { start: marker.index, end: marker.endIndex },
      escapedLiteralMarkerRanges,
    ));
  const appendedRefs = [];

  const showLinkUrls = options.showFootnoteLinkUrls === true;
  const appendReference = (entry) => {
    usedMarkers.add(entry.marker);
    const number = footnoteItems.length + 1;
    const footnoteText = showLinkUrls
      ? extractInlineMarkupVisibleTextWithLinkUrls(previewTextValue(entry.text))
      : extractInlineMarkupVisibleText(previewTextValue(entry.text));
    // A blank line separates the note's paragraphs; a run of them counts once.
    footnoteItems.push({
      number,
      text: footnoteText.trim().replace(/\n(?:[ \t]*\n)+/g, "\n\n"),
    });
    return `[${number}]`;
  };

  let result = "";
  let cursor = 0;
  for (const marker of markers) {
    const entry = footnoteByMarker.get(marker.marker);
    if (entry && (options.htmlFootnotes || !usedMarkers.has(marker.marker))) {
      result += visibleText.slice(cursor, marker.index) + appendReference(entry);
      cursor = marker.endIndex;
    }
  }
  result += visibleText.slice(cursor);

  if (options.appendRemaining !== false) {
    for (const entry of [...footnotes].sort((left, right) => left.marker - right.marker)) {
      if (!usedMarkers.has(entry.marker)) {
        appendedRefs.push(appendReference(entry));
      }
    }
  }

  const separator = result && appendedRefs.length > 0 && !/\s$/.test(result) ? " " : "";
  return `${result}${separator}${appendedRefs.join(" ")}`;
}

// Block-list transform for serializers that can't carry raw HTML (Vellum):
// drop custom-HTML rows when omitting, otherwise flatten them to plain paragraphs.
export function applyCustomHtmlPlainTextPolicy(blocks, omitCustomHtml = false) {
  return (Array.isArray(blocks) ? blocks : []).flatMap((block) => {
    if (block?.kind !== "text" || !isCustomHtmlRowTextStyle(block.textStyle)) {
      return [block];
    }
    if (omitCustomHtml) {
      return [];
    }
    const text = customHtmlToPlainText(block.text);
    return text
      ? [{ ...block, textStyle: EDITOR_ROW_TEXT_STYLE_PARAGRAPH, text, footnotes: [] }]
      : [];
  });
}

// A centered "Audio:" or "Video:" line whose link text is the address itself,
// so it still reads on paper, then the caption. Uploaded media has no public
// address, so its file name stands in for the link.
function mediaLinkLines(block, media) {
  const { image, caption, ...rest } = block;
  const target = image.kind === "url"
    ? `<a href="${escapeHtml(image.url ?? "")}">${String(image.url ?? "").replace(/[<>]/g, "")}</a>`
    : editorFieldImageDisplayName(image).replace(/[<>]/g, "");
  const line = {
    ...rest,
    kind: "text",
    textStyle: EDITOR_ROW_TEXT_STYLE_CENTERED,
    text: `<strong>${media.kind === "audio" ? "Audio" : "Video"}:</strong> ${target}`,
    footnotes: [],
  };
  return String(caption ?? "").trim() ? [line, { ...line, text: caption }] : [line];
}

// The row's last block of visible text, which carries the row's audio
// footnote, or -1. Custom HTML is skipped: it is flattened or dropped later.
function audioFootnoteAnchorIndex(blocks, rowId) {
  if (!rowId) {
    return -1;
  }
  for (let index = blocks.length - 1; index >= 0 && blocks[index]?.rowId === rowId; index -= 1) {
    const block = blocks[index];
    if (
      block.kind === "text"
      && !isCustomHtmlRowTextStyle(block.textStyle)
      && previewTextHasVisibleContent(block.text)
    ) {
      return index;
    }
  }
  return -1;
}

// The audio note follows the row's own notes under a marker the anchor's text
// never cites, so it is set at the end of the paragraph.
function withAudioFootnote(blocks, anchorIndex, text) {
  const anchor = blocks[anchorIndex];
  let marker = 1;
  for (let index = anchorIndex; index >= 0 && blocks[index]?.rowId === anchor.rowId; index -= 1) {
    for (const entry of normalizeEditorFootnotes(blocks[index].footnotes)) {
      marker = Math.max(marker, entry.marker + 1);
    }
  }
  const cited = new Set(
    parseUnescapedFootnoteMarkers(extractInlineMarkupVisibleText(previewTextValue(anchor.text)))
      .map((entry) => entry.marker),
  );
  while (cited.has(marker)) {
    marker += 1;
  }
  return {
    ...anchor,
    footnotes: [...normalizeEditorFootnotes(anchor.footnotes), { marker, text }],
  };
}

// Block-list transform for formats that cannot play audio or video (plain
// text, Vellum, the book preview), as the Rust exports do for DOCX and PDF.
// Audio becomes a footnote on the row's text ("caption: address", the address
// a link when `links`); a row without text keeps the "Audio:" line, and video
// always gets a "Video:" line.
export function applyMediaLinkPolicy(blocks, { links = true } = {}) {
  const result = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const media = block?.kind === "image" ? editorFieldMedia(block.image) : null;
    if (!media || media.kind === "image") {
      result.push(block);
      continue;
    }
    const anchorIndex = media.kind === "audio" ? audioFootnoteAnchorIndex(result, block.rowId) : -1;
    if (anchorIndex >= 0) {
      result[anchorIndex] = withAudioFootnote(
        result,
        anchorIndex,
        audioFootnoteText(block.image, block.caption, { links }),
      );
      continue;
    }
    result.push(...mediaLinkLines(block, media));
  }
  return result;
}

function serializePlainTextBookItem(blocks, options) {
  const showFootnoteLinkUrls = options.showFootnoteLinkUrls === true;
  const omitCustomHtml = options.omitCustomHtml === true;
  const footnoteItems = [];
  const sections = applyMediaLinkPolicy(blocks, { links: false })
    .flatMap((block) => {
      if (block?.kind === "image") {
        // Caption links print their URL under the same option as footnote links.
        const caption = previewTextValue(block.caption);
        return (showFootnoteLinkUrls
          ? extractInlineMarkupVisibleTextWithLinkUrls(caption)
          : extractInlineMarkupVisibleText(caption)).trim();
      }
      if (block?.kind !== "text") {
        return "";
      }
      // Plain text can't carry HTML: drop custom-HTML rows when the export omits
      // them, otherwise fall back to their text content.
      if (isCustomHtmlRowTextStyle(block.textStyle)) {
        return omitCustomHtml ? "" : customHtmlToPlainText(block.text);
      }
      // Plain text has no lists: each item on its own line, indented four
      // spaces a level, after its marker.
      if (isListRowTextStyle(block.textStyle)) {
        const text = plainTextWithFootnoteRefs(block, footnoteItems, { showFootnoteLinkUrls });
        return listItemsWithMarkers(listItemsFromPlainText(text), block.textStyle)
          .map((item) => `${"    ".repeat(item.level)}${item.marker} ${item.text}`)
          .join("\n");
      }
      const parts = previewTextParts(block);
      const usedMarkers = new Set();
      const appendPartIndex = footnoteAppendPartIndex(parts, block.footnotes);
      return parts.map((part, index) => {
        if (part.kind === "separator") {
          return "---";
        }
        return plainTextWithFootnoteRefs(part.block, footnoteItems, {
          usedMarkers,
          appendRemaining: index === appendPartIndex,
          showFootnoteLinkUrls,
        }).trim();
      }).concat(block.attribution ? [extractInlineMarkupVisibleText(block.attribution)] : []);
    })
    .filter(Boolean);

  if (footnoteItems.length > 0) {
    sections.push(footnoteItems.map((entry) => `[${entry.number}] ${entry.text}`).join("\n"));
  }

  return sections.join("\n\n");
}

export function serializeEditorPreviewPlainText(blocks, options = {}) {
  return previewBookItems(blocks)
    .map((item) => serializePlainTextBookItem(item, options))
    .filter(Boolean)
    .join("\n\n");
}
