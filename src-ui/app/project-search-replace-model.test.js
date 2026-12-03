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
