import assert from "node:assert/strict";
import test from "node:test";
import { normalizeEditorFootnotes, serializeEditorFootnotesForLegacy } from "./editor-footnotes.js";
import {
  buildProjectReplaceReview,
  buildProjectReplaceRows,
  projectReplaceRowKey,
} from "./project-search-replace-model.js";
import { createProjectsSearchState } from "./state.js";

test("project replacements preserve markup, footnote markers, and other languages", () => {
  const indexRow = { projectId: "project", chapterId: "chapter", rowId: "row" };
  const fields = {
    en: 'İ <a href="https://example.com/Drukpa">Dru<em>kpa</em></a> and drukpa[1]',
    es: "Drukpa",
  };
  const footnotes = { en: serializeEditorFootnotesForLegacy([
    { marker: 1, text: "See Drukpa." },
    { marker: 2, text: "Another note." },
  ]) };
  const search = {
    ...createProjectsSearchState(),
    query: "Drukpa",
    results: [indexRow],
  };
  search.replace.rows = buildProjectReplaceRows(search, [{
    projectId: indexRow.projectId,
    chapterId: indexRow.chapterId,
    rows: [{ rowId: indexRow.rowId, fields, footnotes }],
  }]);
  search.replace.languageCode = "en";
  search.replace.selectedKeys.add(projectReplaceRowKey(indexRow));
  search.replace.replaceQuery = "Kagyu";

  const { chapters: [chapter] } = buildProjectReplaceReview(search);
  assert.equal(chapter.matchCount, 3);
  assert.deepEqual(chapter.updates[0].baseFields, fields);
  assert.deepEqual(chapter.updates[0].baseFootnotes, footnotes);
  assert.deepEqual(chapter.updates[0].fields, {
    en: 'İ <a href="https://example.com/Drukpa">Kagyu<em></em></a> and Kagyu[1]',
    es: "Drukpa",
  });
  assert.deepEqual(normalizeEditorFootnotes(chapter.updates[0].footnotes.en), [
    { marker: 1, text: "See Kagyu." },
    { marker: 2, text: "Another note." },
  ]);
});

test("space replacements identify only the footnotes that will be emptied or trimmed", async () => {
  const { renderProjectReplaceReviewModal } = await import("../screens/project-search-replace.js");
  const row = { projectId: "p", projectTitle: "Book", chapterId: "c", chapterTitle: "Chapter", rowId: "r" };
  const search = { ...createProjectsSearchState(), query: "Term", results: [row] };
  search.replace.rows = buildProjectReplaceRows(search, [{
    ...row, languages: [{ code: "en", name: "English" }],
    rows: [{ ...row, fields: { en: "Term" }, footnotes: {
      en: "[1] Term\n\n[2] Term here\n\n[3] keep Term here", es: "Term",
    } }],
  }]);
  search.replace.selectedKeys.add(projectReplaceRowKey(row));
  search.replace.languageCode = "en";
  for (const replacement of [" ", "   "]) {
    search.replace.replaceQuery = replacement;
    const review = buildProjectReplaceReview(search);
    const [chapter] = review.chapters;
    assert.equal(chapter.matchCount, 4);
    assert.deepEqual(chapter.trimmedFootnotes, [
      { rowId: "r", language: "English", marker: 1, emptied: true },
      { rowId: "r", language: "English", marker: 2, emptied: false },
    ]);
    assert.equal(chapter.updates[0].fields.en, replacement);
    assert.equal(normalizeEditorFootnotes(chapter.updates[0].footnotes.en)[0].text, "");
    const modal = renderProjectReplaceReviewModal({ review });
    assert.match(modal, /1 selected footnote will be empty/);
    assert.match(modal, /English \[1\] · Row r · Will be empty/);
    assert.match(modal, /English \[2\] · Row r · Edge spaces will be trimmed/);
  }
});
