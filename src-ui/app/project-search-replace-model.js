import { findEditorSearchMatches } from "./editor-filters.js";
import { normalizeEditorFootnotes, serializeEditorFootnotesForLegacy } from "./editor-footnotes.js";
import { collectTextSegments, parseInlineMarkup } from "./editor-inline-markup/parser.js";

export function projectReplaceChapterKey({ projectId, chapterId }) {
  return JSON.stringify([projectId, chapterId]);
}

export function projectReplaceRowKey({ projectId, chapterId, rowId }) {
  return JSON.stringify([projectId, chapterId, rowId]);
}

function replacementExcerpt(source, languageCode, languageName, snippetSource, search, noteIndex) {
  const { visibleText } = parseInlineMarkup(source);
  const matches = findEditorSearchMatches(visibleText, search.query, languageCode, {
    caseSensitive: search.caseSensitive,
  });
  return matches.length > 0
    ? { source, visibleText, matches, languageCode, languageName, snippetSource, noteIndex }
    : null;
}

export function buildProjectReplaceRows(search, chapterSnapshots) {
  const indexedRows = new Map(search.results.map((row) => [projectReplaceRowKey(row), row]));
  return chapterSnapshots.flatMap((chapter) => {
    const names = new Map(chapter.languages?.map(({ code, name }) => [code, name]));
    return (chapter.rows ?? []).flatMap((snapshot) => {
      const row = indexedRows.get(projectReplaceRowKey({ ...chapter, rowId: snapshot.rowId }));
      if (!row) {
        return [];
      }
      const excerpts = [];
      for (const [code, source] of Object.entries(snapshot.fields ?? {})) {
        const excerpt = replacementExcerpt(source, code, names.get(code) || code, "field", search);
        if (excerpt) excerpts.push(excerpt);
      }
      for (const [code, value] of Object.entries(snapshot.footnotes ?? {})) {
        for (const [index, note] of normalizeEditorFootnotes(value).entries()) {
          const excerpt = replacementExcerpt(note.text, code, names.get(code) || code, "footnote", search, index);
          if (excerpt) excerpts.push(excerpt);
        }
      }
      return excerpts.length ? [{ ...row, snapshot, excerpts }] : [];
    });
  });
}

export function projectReplaceScopedRows(replace) {
  const rows = replace?.rows ?? [];
  const code = replace?.languageCode;
  if (!code) return rows;

  return rows.flatMap((row) => {
    const excerpts = row.excerpts.filter(({ languageCode }) => languageCode === code);
    return excerpts.length ? [{ ...row, excerpts }] : [];
  });
}

function changesForExcerpt(excerpt, replacement) {
  return excerpt.matches.filter(({ start, end }) => excerpt.visibleText.slice(start, end) !== replacement);
}

export function countProjectReplacements(rows, replacement) {
  return rows.reduce((sum, row) => sum + row.excerpts.reduce(
    (count, excerpt) => count + changesForExcerpt(excerpt, replacement).length, 0,
  ), 0);
}

// Match within visible text, then splice only text nodes in the stored value.
// Formatting tags and link destinations stay intact, including across a match.
function replaceVisibleText(source, changes, replacement) {
  const segments = collectTextSegments(parseInlineMarkup(source).nodes);
  let result = "";
  let cursor = 0;
  let index = 0;
  for (const { start, end } of changes) {
    while (segments[index]?.visibleEnd <= start) index += 1;
    let insert = replacement;
    while (segments[index]?.visibleStart < end) {
      const segment = segments[index];
      const rawStart = segment.rawStart + Math.max(0, start - segment.visibleStart);
      const rawEnd = segment.rawStart + Math.min(segment.text.length, end - segment.visibleStart);
      result += source.slice(cursor, rawStart) + insert;
      cursor = rawEnd;
      insert = "";
      if (segment.visibleEnd > end) break;
      index += 1;
    }
  }
  return result + source.slice(cursor);
}

function buildRowUpdate(row, replacement) {
  const fields = { ...row.snapshot.fields };
  const footnotes = { ...row.snapshot.footnotes };
  const changedNotes = new Map();
  const trimmedFootnotes = [];
  let matchCount = 0;
  for (const excerpt of row.excerpts) {
    const changes = changesForExcerpt(excerpt, replacement);
    if (!changes.length) continue;
    const { source, languageCode, snippetSource, noteIndex } = excerpt;
    const nextText = replaceVisibleText(source, changes, replacement);
    matchCount += changes.length;
    if (snippetSource === "footnote") {
      if (!changedNotes.has(languageCode)) {
        changedNotes.set(languageCode, normalizeEditorFootnotes(footnotes[languageCode]));
      }
      const note = changedNotes.get(languageCode)[noteIndex];
      note.text = nextText;
      if (/^ +$/.test(replacement) && nextText !== nextText.trim()) {
        trimmedFootnotes.push({
          rowId: row.rowId, language: excerpt.languageName, marker: note.marker,
          emptied: nextText.trim().length === 0,
        });
      }
    } else {
      fields[languageCode] = nextText;
    }
  }
  for (const [code, notes] of changedNotes) {
    footnotes[code] = serializeEditorFootnotesForLegacy(notes);
  }
  return {
    matchCount,
    trimmedFootnotes,
    update: {
      rowId: row.rowId,
      fields,
      footnotes,
      baseFields: row.snapshot.fields,
      baseFootnotes: row.snapshot.footnotes,
    },
  };
}

export function buildProjectReplaceReview(search) {
  const replace = search.replace;
  const chapters = new Map();
  for (const row of projectReplaceScopedRows(replace)) {
    if (!replace.selectedKeys.has(projectReplaceRowKey(row))) continue;
    const { matchCount, update, trimmedFootnotes } = buildRowUpdate(row, replace.replaceQuery);
    if (!matchCount) continue;

    const key = projectReplaceChapterKey(row);
    let chapter = chapters.get(key);
    if (!chapter) {
      const { projectId, projectTitle, chapterId, chapterTitle } = row;
      chapter = { projectId, projectTitle, chapterId, chapterTitle, updates: [], matchCount: 0, trimmedFootnotes: [] };
      chapters.set(key, chapter);
    }
    chapter.updates.push(update);
    chapter.trimmedFootnotes.push(...trimmedFootnotes);
    chapter.matchCount += matchCount;
  }
  return {
    status: "ready",
    query: search.query.trim(),
    caseSensitive: search.caseSensitive,
    replacement: replace.replaceQuery,
    languageCode: replace.languageCode,
    chapters: [...chapters.values()],
  };
}
