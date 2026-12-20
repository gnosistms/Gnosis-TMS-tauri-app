import assert from "node:assert/strict";
import test from "node:test";
import { applyEditorRegressionFixture } from "../app/editor-regression-fixture.js";
import { state } from "../app/state.js";
import { renderTranslateEditorBody, renderTranslateSidebar } from "./translate.js";

test("sidebar updates match the full editor without preparing the hidden preview", (t) => {
  const previous = { ...state };
  t.after(() => Object.assign(state, previous));
  applyEditorRegressionFixture(state, { rowCount: 3, chapterStatus: "ready" });

  for (const sidebarTab of ["review", "history", "comments", "assistant"]) {
    const editorChapter = { ...state.editorChapter, sidebarTab };
    const view = { ...state, editorChapter };
    const body = renderTranslateEditorBody(view);
    Object.defineProperty(editorChapter, "previewLanguageCode", {
      get() { assert.fail("A sidebar refresh should not prepare the preview"); },
    });
    const sidebar = renderTranslateSidebar(view);
    assert.match(sidebar, /class="translate-sidebar /);
    assert.ok(body.includes(sidebar), sidebarTab);

    editorChapter.mode = "preview";
    assert.equal(renderTranslateSidebar(view), "");
  }
});
