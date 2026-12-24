import test from "node:test";
import assert from "node:assert/strict";

import {
  EDITOR_ROW_GAP_PX,
  buildEditorRowHeights,
  calculateEditorVirtualWindow,
  editorVirtualGroupBounds,
  estimateEditorRowHeight,
} from "./editor-virtualization-shared.js";

test("editor groups include both edges, a valid pin and a partial last group", () => {
  assert.deepEqual(editorVirtualGroupBounds(4, 9, 20), { startIndex: 3, endIndex: 9 });
  assert.deepEqual(editorVirtualGroupBounds(4, 10, 20, 2), { startIndex: 0, endIndex: 12 });
  assert.deepEqual(editorVirtualGroupBounds(4, 9, 20, 18), { startIndex: 3, endIndex: 20 });
  assert.deepEqual(editorVirtualGroupBounds(-2, 4, 20, 20), { startIndex: 0, endIndex: 6 });
  assert.deepEqual(editorVirtualGroupBounds(16, 22, 20), { startIndex: 15, endIndex: 20 });
});

test("the initial editor window includes the same whole groups in its spacer math", () => {
  const heights = Array(29).fill(276);
  const range = calculateEditorVirtualWindow(heights, 1900, 600);
  assert.deepEqual(range, {
    startIndex: 3,
    endIndex: 12,
    topSpacerHeight: 3 * 300,
    bottomSpacerHeight: 17 * 300,
  });
});

test("estimateEditorRowHeight uses a compact fixed height for deleted groups", () => {
  assert.equal(estimateEditorRowHeight({ kind: "deleted-group" }), 44);
  assert.equal(estimateEditorRowHeight({ kind: "deleted-group-end" }), 44);
});

test("estimateEditorRowHeight accounts for expanded and collapsed language panels", () => {
  const row = {
    sections: [
      { code: "es" },
      { code: "vi" },
      { code: "en" },
    ],
  };

  const fullyExpanded = estimateEditorRowHeight(row, new Set(), 20);
  const mostlyCollapsed = estimateEditorRowHeight(row, new Set(["vi", "en"]), 20);

  assert.equal(fullyExpanded > mostlyCollapsed, true);
});

test("buildEditorRowHeights prefers measured cache entries over estimated heights", () => {
  const rows = [
    { id: "row-1", sections: [{ code: "es" }] },
    { id: "row-2", sections: [{ code: "es" }] },
  ];
  const cache = new Map([["row-2", 321]]);

  const heights = buildEditorRowHeights(rows, cache, new Set(), 20);

  assert.equal(heights[0], estimateEditorRowHeight(rows[0], new Set(), 20));
  assert.equal(heights[1], 321);
});

test("calculateEditorVirtualWindow returns the visible range and spacer heights", () => {
  const windowState = calculateEditorVirtualWindow([100, 100, 100, 100], 130, 150);

  assert.deepEqual(windowState, {
    startIndex: 0,
    endIndex: 4,
    topSpacerHeight: 0,
    bottomSpacerHeight: 0,
  });
});

test("calculateEditorVirtualWindow keeps a pinned row rendered even when it is outside the viewport", () => {
  const heights = [120, 120, 120, 120, 120, 120];
  const scrollTop = heights[0] + heights[1] + heights[2] + 3 * EDITOR_ROW_GAP_PX;
  const windowState = calculateEditorVirtualWindow(heights, scrollTop, 150, 0);

  assert.equal(windowState.startIndex, 0);
  assert.equal(windowState.endIndex > 0, true);
});

test("calculateEditorVirtualWindow handles empty row lists", () => {
  assert.deepEqual(calculateEditorVirtualWindow([], 0, 0), {
    startIndex: 0,
    endIndex: 0,
    topSpacerHeight: 0,
    bottomSpacerHeight: 0,
  });
});
