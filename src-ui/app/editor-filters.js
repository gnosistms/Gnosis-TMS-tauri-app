import { editorRowHasUnreadComments } from "./editor-comments.js";
import { rowHasUnresolvedEditorConflict } from "./editor-conflicts.js";
import { extractInlineMarkupVisibleText } from "./editor-inline-markup.js";
import {
  editorRowHeadingLevel,
  EDITOR_ROW_TEXT_STYLE_QUOTE,
  normalizeEditorRowTextStyle,
} from "./editor-row-text-style.js";

export const EDITOR_ROW_FILTER_MODE_SHOW_ALL = "show-all";
export const EDITOR_ROW_FILTER_MODE_DELETED = "deleted";
export const EDITOR_ROW_FILTER_MODE_REVIEWED = "reviewed";
export const EDITOR_ROW_FILTER_MODE_NOT_REVIEWED = "not-reviewed";
export const EDITOR_ROW_FILTER_MODE_PLEASE_CHECK = "please-check";
export const EDITOR_ROW_FILTER_MODE_TARGET_EMPTY = "target-empty";
export const EDITOR_ROW_FILTER_MODE_QUOTE_BLOCK = "quote-block";
export const EDITOR_ROW_FILTER_MODE_HEADING = "heading";
export const EDITOR_ROW_FILTER_MODE_HAS_IMAGE = "has-image";
export const EDITOR_ROW_FILTER_MODE_HAS_FOOTNOTE = "has-footnote";
export const EDITOR_ROW_FILTER_MODE_HAS_COMMENTS = "has-comments";
export const EDITOR_ROW_FILTER_MODE_HAS_UNREAD_COMMENTS = "has-unread-comments";
export const EDITOR_ROW_FILTER_MODE_CHANGED_AFTER_MY_EDIT = "changed-after-my-edit";
export const EDITOR_ROW_FILTER_MODE_HAS_CONFLICT = "has-conflict";
export const EDITOR_ROW_FILTER_MODE_HAS_GLOSSARY_ERROR = "has-glossary-error";
export const EDITOR_ROW_FILTER_MODE_HAS_TIMING_ERROR = "has-timing-error";

export const EDITOR_ROW_FILTER_OPTIONS = [
  { value: EDITOR_ROW_FILTER_MODE_SHOW_ALL, label: "Show all" },
  { value: EDITOR_ROW_FILTER_MODE_DELETED, label: "Deleted rows" },
  { value: EDITOR_ROW_FILTER_MODE_REVIEWED, label: "Reviewed" },
  { value: EDITOR_ROW_FILTER_MODE_NOT_REVIEWED, label: "Not reviewed" },
  { value: EDITOR_ROW_FILTER_MODE_PLEASE_CHECK, label: "Please check" },
  { value: EDITOR_ROW_FILTER_MODE_TARGET_EMPTY, label: "Target empty" },
  { value: EDITOR_ROW_FILTER_MODE_QUOTE_BLOCK, label: "Quote block" },
  { value: EDITOR_ROW_FILTER_MODE_HEADING, label: "Heading" },
  { value: EDITOR_ROW_FILTER_MODE_HAS_IMAGE, label: "Has image, audio, or video" },
  { value: EDITOR_ROW_FILTER_MODE_HAS_FOOTNOTE, label: "Has footnote" },
  { value: EDITOR_ROW_FILTER_MODE_HAS_COMMENTS, label: "Has comments" },
  { value: EDITOR_ROW_FILTER_MODE_HAS_UNREAD_COMMENTS, label: "Has unread comments" },
  { value: EDITOR_ROW_FILTER_MODE_CHANGED_AFTER_MY_EDIT, label: "Changed after my last edit" },
  { value: EDITOR_ROW_FILTER_MODE_HAS_CONFLICT, label: "Has conflict" },
  { value: EDITOR_ROW_FILTER_MODE_HAS_GLOSSARY_ERROR, label: "Has glossary error" },
  // Subtitle chapters only — hidden from the dropdown elsewhere.
  { value: EDITOR_ROW_FILTER_MODE_HAS_TIMING_ERROR, label: "Has timing error" },
];

// Dropdown options for one chapter: the timing-error filter only exists for
// chapters imported from a subtitle file.
export function editorRowFilterOptionsForChapter({ timingErrorFilterAvailable = false } = {}) {
  return EDITOR_ROW_FILTER_OPTIONS.filter(
    (option) =>
      option.value !== EDITOR_ROW_FILTER_MODE_HAS_TIMING_ERROR || timingErrorFilterAvailable,
  );
}

const EDITOR_ROW_FILTER_OPTION_VALUES = new Set(
  EDITOR_ROW_FILTER_OPTIONS.map((option) => option.value),
);

function normalizeSearchCase(value, languageCode = "") {
  const text = String(value ?? "");
  if (!text) {
    return "";
  }

  try {
    return text.toLocaleLowerCase(languageCode || undefined);
  } catch {
    return text.toLowerCase();
  }
}

// Locale lowercasing can expand or contract a grapheme. Only use boundaries that
// map back to whole text, so a match cannot replace the wrong stored characters.
function foldedSearchOffsets(text, languageCode) {
  const graphemes = typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment)
    : Array.from(text);
  const offsets = [0];
  let sourceOffset = 0;
  let foldedOffset = 0;
  for (const grapheme of graphemes) {
    const length = normalizeSearchCase(grapheme, languageCode).length;
    if (length === grapheme.length) {
      for (let index = 1; index < length; index += 1) {
        offsets[foldedOffset + index] = sourceOffset + index;
      }
    }
    sourceOffset += grapheme.length;
    foldedOffset += length;
    offsets[foldedOffset] = sourceOffset;
  }
  return offsets;
}

function resolveLanguageCode(language) {
  return typeof language?.code === "string" && language.code.trim()
    ? language.code.trim()
    : "";
}

function normalizeEditorSearchContentKind(value) {
  if (value === "footnote") {
    return "footnote";
  }
  if (value === "image-caption") {
    return "image-caption";
  }
  return "field";
}

function normalizeCollapsedLanguageCodes(collapsedLanguageCodes) {
  return collapsedLanguageCodes instanceof Set
    ? new Set([...collapsedLanguageCodes].filter(Boolean))
    : new Set();
}

export function normalizeEditorChapterFilterState(filters) {
  return {
    searchQuery: typeof filters?.searchQuery === "string" ? filters.searchQuery : "",
    caseSensitive: filters?.caseSensitive === true,
    rowFilterMode:
      typeof filters?.rowFilterMode === "string" && EDITOR_ROW_FILTER_OPTION_VALUES.has(filters.rowFilterMode)
        ? filters.rowFilterMode
        : EDITOR_ROW_FILTER_MODE_SHOW_ALL,
  };
}

export function editorChapterFiltersAreActive(filters) {
  const normalizedFilters = normalizeEditorChapterFilterState(filters);
  return (
    normalizedFilters.searchQuery.trim().length > 0
    || normalizedFilters.rowFilterMode !== EDITOR_ROW_FILTER_MODE_SHOW_ALL
  );
}

export function labelForEditorRowFilterMode(mode) {
  return EDITOR_ROW_FILTER_OPTIONS.find((option) => option.value === mode)?.label ?? "Show all";
}

export function buildEditorSearchResultKey(rowId, languageCode, start, end, contentKind = "field") {
  if (!rowId || !languageCode || !Number.isInteger(start) || !Number.isInteger(end)) {
    return "";
  }

  return `${rowId}:${languageCode}:${normalizeEditorSearchContentKind(contentKind)}:${start}:${end}`;
}

export function findEditorSearchMatches(text, query, languageCode = "", options = {}) {
  const sourceText = String(text ?? "");
  const normalizedQuery = String(query ?? "").trim();
  const caseSensitive = options?.caseSensitive === true;
  if (!sourceText || !normalizedQuery) {
    return [];
  }

  const haystack = caseSensitive ? sourceText : normalizeSearchCase(sourceText, languageCode);
  const needle = caseSensitive ? normalizedQuery : normalizeSearchCase(normalizedQuery, languageCode);
  if (!needle) {
    return [];
  }

  const matches = [];
  const offsets = haystack.length !== sourceText.length
    ? foldedSearchOffsets(sourceText, languageCode)
    : null;
  if (offsets && offsets.length !== haystack.length + 1) {
    return matches;
  }
  let fromIndex = 0;
  while (fromIndex <= haystack.length - needle.length) {
    const start = haystack.indexOf(needle, fromIndex);
    if (start < 0) {
      break;
    }

    const end = start + needle.length;
    const sourceStart = offsets ? offsets[start] : start;
    const sourceEnd = offsets ? offsets[end] : end;
    if (sourceStart !== undefined && sourceEnd !== undefined && sourceStart < sourceEnd) {
      matches.push({ start: sourceStart, end: sourceEnd });
    }
    fromIndex = end;
  }

  return matches;
}

function buildVisibleLanguageCodeSet(languages, collapsedLanguageCodes) {
  const collapsedCodes = normalizeCollapsedLanguageCodes(collapsedLanguageCodes);
  return new Set(
    (Array.isArray(languages) ? languages : [])
      .map((language) => resolveLanguageCode(language))
      .filter((code) => code && !collapsedCodes.has(code)),
  );
}

function findRowSection(row, languageCode) {
  if (!languageCode) {
    return null;
  }

  return (Array.isArray(row?.sections) ? row.sections : []).find((section) => resolveLanguageCode(section) === languageCode) ?? null;
}

function rowHasUnresolvedTextConflict(row, targetLanguageCode) {
  const targetSection = findRowSection(row, targetLanguageCode);
  if (
    targetSection?.hasConflict === true
    || targetSection?.hasTextConflict === true
    || targetSection?.textConflict?.isUnresolved === true
    || targetSection?.textConflict?.status === "unresolved"
    || targetSection?.textConflictState === "unresolved"
    || targetSection?.textConflictState === "conflict"
  ) {
    return true;
  }

  return (
    rowHasUnresolvedEditorConflict(row)
    || row?.hasConflict === true
    || row?.hasTextConflict === true
    || row?.textConflict?.isUnresolved === true
    || row?.textConflict?.status === "unresolved"
    || row?.textConflictState === "unresolved"
    || row?.textConflictState === "conflict"
    || row?.translationConflictState === "unresolved"
    || row?.translationConflictState === "conflict"
  );
}

function rowMatchesFilterMode(
  row,
  rowFilterMode,
  targetLanguageCode,
  seenRevisions,
  rowHasGlossaryError,
  changedAfterMyEditRowIds,
) {
  if (rowFilterMode === EDITOR_ROW_FILTER_MODE_SHOW_ALL) {
    return true;
  }

  const targetSection = findRowSection(row, targetLanguageCode);
  switch (rowFilterMode) {
    case EDITOR_ROW_FILTER_MODE_DELETED:
      return row.lifecycleState === "deleted";
    case EDITOR_ROW_FILTER_MODE_REVIEWED:
      return targetSection?.reviewed === true;
    case EDITOR_ROW_FILTER_MODE_NOT_REVIEWED:
      return Boolean(targetSection) && targetSection.reviewed !== true;
    case EDITOR_ROW_FILTER_MODE_PLEASE_CHECK:
      return targetSection?.pleaseCheck === true;
    case EDITOR_ROW_FILTER_MODE_TARGET_EMPTY:
      return Boolean(targetSection) && (targetSection.srtParts ?? [targetSection.text ?? ""])
        .every((text) => extractInlineMarkupVisibleText(text).trim().length === 0);
    case EDITOR_ROW_FILTER_MODE_QUOTE_BLOCK:
      return normalizeEditorRowTextStyle(row.textStyle) === EDITOR_ROW_TEXT_STYLE_QUOTE;
    case EDITOR_ROW_FILTER_MODE_HEADING:
      return editorRowHeadingLevel(row.textStyle) > 0;
    case EDITOR_ROW_FILTER_MODE_HAS_IMAGE:
      return Boolean(targetSection?.image);
    case EDITOR_ROW_FILTER_MODE_HAS_FOOTNOTE:
      return Boolean(targetSection) && extractInlineMarkupVisibleText(targetSection.footnote ?? "").trim().length > 0;
    case EDITOR_ROW_FILTER_MODE_HAS_COMMENTS:
      return Number.parseInt(String(row?.commentCount ?? ""), 10) > 0;
    case EDITOR_ROW_FILTER_MODE_HAS_UNREAD_COMMENTS:
      return editorRowHasUnreadComments(row, seenRevisions);
    case EDITOR_ROW_FILTER_MODE_CHANGED_AFTER_MY_EDIT:
      return (row.srtGroup?.memberRowIds ?? [row.id]).some((id) => changedAfterMyEditRowIds.has(id));
    case EDITOR_ROW_FILTER_MODE_HAS_CONFLICT:
      return rowHasUnresolvedTextConflict(row, targetLanguageCode);
    case EDITOR_ROW_FILTER_MODE_HAS_GLOSSARY_ERROR:
      return rowHasGlossaryError(row);
    case EDITOR_ROW_FILTER_MODE_HAS_TIMING_ERROR:
      // Any language with a timing error matches; the marks themselves are
      // computed by the screen model into the row's sections.
      return (Array.isArray(row?.sections) ? row.sections : []).some(
        (section) => section?.timingStartError === true || section?.timingEndError === true,
      );
    default:
      return true;
  }
}

function buildRowSearchMatches(row, searchQuery, visibleLanguageCodes, caseSensitive = false) {
  const sections = Array.isArray(row?.sections) ? row.sections : [];
  const matchesByLanguage = new Map();
  const results = [];

  for (const section of sections) {
    const languageCode = resolveLanguageCode(section);
    if (!languageCode || !visibleLanguageCodes.has(languageCode)) {
      continue;
    }

    const contentSections = [
      {
        contentKind: "field",
        text: String(section?.searchText ?? section?.text ?? ""),
        visibleText: extractInlineMarkupVisibleText(section?.searchText ?? section?.text ?? ""),
      },
    ];
    const footnote = String(section?.footnote ?? "");
    const searchFootnote = String(section?.searchFootnote ?? footnote);
    if (section?.hasVisibleFootnote === true || searchFootnote.trim().length > 0) {
      contentSections.push({
        contentKind: "footnote",
        text: searchFootnote,
        visibleText: extractInlineMarkupVisibleText(searchFootnote),
      });
    }
    const imageCaption = String(section?.imageCaption ?? "");
    const searchImageCaption = String(section?.searchImageCaption ?? imageCaption);
    // A caption whose image was removed is not shown, so it must not match either.
    if (
      section?.image
      && (section?.hasVisibleImageCaption === true || searchImageCaption.trim().length > 0)
    ) {
      contentSections.push({
        contentKind: "image-caption",
        text: searchImageCaption,
        visibleText: extractInlineMarkupVisibleText(searchImageCaption),
      });
    }

    for (const contentSection of contentSections) {
      const contentKind = normalizeEditorSearchContentKind(contentSection.contentKind);
      const visibleMatches = findEditorSearchMatches(contentSection.visibleText, searchQuery, languageCode, {
        caseSensitive,
      });
      if (visibleMatches.length === 0) {
        continue;
      }

      const normalizedMatches = visibleMatches.map((match) => ({
        key: buildEditorSearchResultKey(row.id, languageCode, match.start, match.end, contentKind),
        rowId: row.id,
        languageCode,
        contentKind,
        start: match.start,
        end: match.end,
        text: contentSection.visibleText.slice(match.start, match.end),
      }));
      matchesByLanguage.set(`${languageCode}:${contentKind}`, normalizedMatches);
      results.push(...normalizedMatches);
    }
  }

  return {
    matched: matchesByLanguage.size > 0,
    matchesByLanguage,
    results,
  };
}

export function buildEditorFilterResult({
  rows,
  languages,
  collapsedLanguageCodes,
  filters,
  targetLanguageCode = "",
  commentSeenRevisions = {},
  rowHasGlossaryError = () => false,
  // Snapshot taken when the "Changed after my last edit" filter was turned on.
  changedAfterMyEditRowIds = new Set(),
}) {
  const normalizedFilters = normalizeEditorChapterFilterState(filters);
  const visibleLanguageCodes = buildVisibleLanguageCodeSet(languages, collapsedLanguageCodes);
  const rowList = Array.isArray(rows) ? rows : [];
  const conflictRowCount = rowList.filter((row) =>
    row
    && row.kind !== "deleted-group"
    && row.lifecycleState !== "deleted"
    && rowHasUnresolvedTextConflict(row, targetLanguageCode)
  ).length;
  const isConflictLocked = conflictRowCount > 0;
  const effectiveFilters = isConflictLocked
    ? {
      ...normalizedFilters,
      rowFilterMode: EDITOR_ROW_FILTER_MODE_HAS_CONFLICT,
    }
    : normalizedFilters;
  const hasSearchFilter = effectiveFilters.searchQuery.trim().length > 0;
  const hasRowFilter = effectiveFilters.rowFilterMode !== EDITOR_ROW_FILTER_MODE_SHOW_ALL;
  const hasActiveFilters = hasSearchFilter || hasRowFilter;

  if (!hasActiveFilters) {
    return {
      filters: effectiveFilters,
      hasActiveFilters,
      isConflictLocked,
      conflictRowCount,
      filteredRows: rowList,
      visibleLanguageCodes,
      searchResults: [],
      searchMatchesByRowId: new Map(),
      matchingRowCount: rowList.filter((row) => row?.lifecycleState !== "deleted").length,
    };
  }

  const filteredRows = [];
  const searchResults = [];
  const searchMatchesByRowId = new Map();

  for (const row of rowList) {
    if (!row || row.kind === "deleted-group") {
      continue;
    }
    if (row.lifecycleState === "deleted" && effectiveFilters.rowFilterMode !== EDITOR_ROW_FILTER_MODE_DELETED) {
      continue;
    }

    if (!rowMatchesFilterMode(
      row,
      effectiveFilters.rowFilterMode,
      targetLanguageCode,
      commentSeenRevisions,
      rowHasGlossaryError,
      changedAfterMyEditRowIds,
    )) {
      continue;
    }

    if (!hasSearchFilter) {
      filteredRows.push(row);
      continue;
    }

    const searchMatches = buildRowSearchMatches(
      row,
      effectiveFilters.searchQuery,
      visibleLanguageCodes,
      effectiveFilters.caseSensitive,
    );
    if (!searchMatches.matched) {
      continue;
    }

    filteredRows.push(row);
    searchResults.push(...searchMatches.results);
    if (searchMatches.matchesByLanguage.size > 0) {
      searchMatchesByRowId.set(row.id, searchMatches.matchesByLanguage);
    }
  }

  return {
    filters: effectiveFilters,
    hasActiveFilters,
    isConflictLocked,
    conflictRowCount,
    filteredRows,
    visibleLanguageCodes,
    searchResults,
    searchMatchesByRowId,
    matchingRowCount: filteredRows.length,
  };
}
