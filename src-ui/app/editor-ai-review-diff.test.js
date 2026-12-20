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

for (const tag of ["em", "strong", "u"]) {
  test(`a click inside <${tag}> changes only the selected phrase in a long footnote`, () => {
    const gap = "They read each page and compared it with the earlier edition. ".repeat(8);
    const before = `Intro. <${tag}>The red book. ${gap}A small bird. ${gap}Until evening.</${tag}> The final page.`;
    const after = before.replace("red", "blue").replace("small", "large").replace("evening", "sunset").replace("final", "last");
    const field = { kind: "footnote", marker: 7, before, after };
    const parts = buildEditorAiReviewDiff(field);
    assert.deepEqual(parts.filter((part) => part.changed).map((part) => part.after), ["blue", "large", "sunset", "last"]);
    const picked = selectPart(field, parts.findIndex((part) => part.after === "large"));
    assert.equal(picked.value, before.replace("small", "large"));
    assert.deepEqual(remainingEditorAiReviewResult(review, [field], picked).suggestedFootnotes, [{ marker: 7, text: after }]);
  });
}

test("partial edits preserve nested and adjacent formatting, links and ruby", () => {
  const before = '<em>Read <strong>the old book and the small note</strong></em><u>in the morning</u>. See <a href="https://example.com">a red book</a> and <ruby>漢<rt>kan</rt></ruby>';
  const after = before.replace("old", "new").replace("small", "large").replace("morning", "evening")
    .replace("red", "blue").replace("kan", "han");
  const field = { kind: "field", marker: null, before, after };
  const parts = buildEditorAiReviewDiff(field);
  assert.equal(parts.map((part) => part.before).join(""), before);
  assert.equal(parts.map((part) => part.after).join(""), after);
  assert.equal(selectPart(field, parts.findIndex((part) => part.after === "new")).value, before.replace("old", "new"));
  assert.ok(parts.some((part) => part.after === '<a href="https://example.com">a blue book</a>'));
  assert.ok(parts.some((part) => part.after === "<ruby>漢<rt>han</rt></ruby>"));
});

test("changes of formatting and markers crossing tag boundaries stay intact", () => {
  for (const [before, after] of [
    ["<em>old red book</em>", "<strong>new blue book</strong>"],
    ["<u>red[1] book</u>", "<u>blue book</u>[1]"],
  ]) {
    const field = { kind: "field", marker: null, before, after };
    const parts = buildEditorAiReviewDiff(field);
    assert.equal(parts.filter((part) => part.changed).length, 1);
    assert.equal(selectPart(field, parts.findIndex((part) => part.changed)).value, after);
  }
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
