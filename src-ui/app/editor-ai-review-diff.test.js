import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEditorAiReviewDiff,
  editorAiReviewFieldChanges,
  remainingEditorAiReviewResult,
  resolveEditorAiReviewPart,
} from "./editor-ai-review-diff.js";

const review = { requestKey: "review-1", rowId: "r1", languageCode: "en" };

function selectPart(field, index, original = field) {
  return resolveEditorAiReviewPart(review, { ...review, ...field, index }, review.rowId, [original]);
}

test("a replacement changes one phrase and preserves unrelated markup", () => {
  const before = 'Read the old wording in <a href="https://example.com">this link</a>. Keep <em>red</em>.';
  const after = 'Read a clearer note in <a href="https://example.com">this link</a>. Keep <em>cyan</em>.';
  const { fields } = editorAiReviewFieldChanges({ suggestedText: after }, { text: before });
  const [field] = fields;
  const parts = buildEditorAiReviewDiff(field);
  assert.deepEqual(parts.filter(({ changed }) => changed).map(({ before, after }) => [before, after]), [
    ["the old wording", "a clearer note"],
    ["<em>red</em>", "<em>cyan</em>"],
  ]);
  const picked = selectPart(field, parts.findIndex(({ changed }) => changed));
  assert.equal(picked.value, before.replace("the old wording", "a clearer note"));
  assert.equal(remainingEditorAiReviewResult(review, fields, picked).suggestedText, after);
});

test("a click from an older comparison cannot change the current text", () => {
  const before = "Take the red book.";
  const field = { kind: "field", marker: null, before, after: "Take the cyan book." };
  assert.ok(selectPart(field, 1));
  assert.equal(selectPart(field, 1, { ...field, before: "Take both red books." }), null);
});

test("independent edits to unspaced words have separate click targets", () => {
  const field = { kind: "field", marker: null, before: "我有一只小猫和一只小狗。", after: "我有一只黑猫和一只黄狗。" };
  const parts = buildEditorAiReviewDiff(field);
  assert.equal(parts.filter(({ changed }) => changed).length, 2);
  assert.equal(selectPart(field, parts.findIndex(({ changed }) => changed)).value, "我有一只黑猫和一只小狗。");
});

test("a footnote marker moving with text is applied as one change", () => {
  const before = "Read <em>this[2]</em> and carry on, please.";
  const after = "Read this <em>now</em> and carry on[2], thanks.";
  const field = { kind: "field", marker: null, before, after };
  const parts = buildEditorAiReviewDiff(field);
  const selected = selectPart(field, parts.findIndex(({ changed }) => changed));
  assert.equal(selected.value, "Read this <em>now</em> and carry on[2], please.");
});
