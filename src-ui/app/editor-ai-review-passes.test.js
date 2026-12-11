import assert from "node:assert/strict";
import test from "node:test";
import { runEditorAiReviewPasses } from "./editor-ai-review-passes.js";

const row = {
  rowId: "paragraph",
  fields: { en: "Original[2]" },
  footnotes: { en: [{ marker: 2, text: "Original note" }] },
  imageCaptions: { en: "Original caption" },
};

test("an empty first review ends the loop immediately", async () => {
  let calls = 0;
  const result = await runEditorAiReviewPasses({ rows: [row], code: "en", mode: "fluency" }, async () => {
    calls++;
    return { rows: [{ reviewed: true }] };
  });
  assert.equal(calls, 1);
  assert.deepEqual(result.rows[0], {
    rowId: "paragraph", reviewed: true, suggestedText: "", suggestedFootnotes: [], suggestedImageCaption: "",
  });
});

test("an oscillating review stops before accepting the reversal", async () => {
  const drafts = [];
  const result = await runEditorAiReviewPasses({ rows: [row], code: "en", mode: "fluency" }, async ([draft]) => {
    drafts.push(draft.fields.en);
    return { rows: [{ reviewed: false, suggestedText: drafts.length === 1 ? "Revision[2]" : "Original[2]" }] };
  });
  assert.deepEqual(drafts, ["Original[2]", "Revision[2]"]);
  assert.equal(result.rows[0].suggestedText, "Revision[2]");
  assert.equal(row.fields.en, "Original[2]");
});

test("a later invalid pass cannot publish an earlier partial draft", async () => {
  await assert.rejects(runEditorAiReviewPasses({ rows: [row], code: "en", mode: "fluency" }, async ([draft]) => ({
    rows: [draft.imageCaptions.en === "Original caption"
      ? { reviewed: false, suggestedImageCaption: "Revised caption" }
      : { reviewed: false, suggestedFootnotes: [{ marker: 7, text: "Unknown note" }] }],
  })), /footnote markers/);
  assert.equal(row.imageCaptions.en, "Original caption");
});

test("Grammar stops after three passes and retains edits from each", async () => {
  const drafts = [];
  const replies = [
    { suggestedFootnotes: [{ marker: 2, text: "Revised note" }] },
    { suggestedImageCaption: "Revised caption" },
    { suggestedText: "Revised body[2]" },
  ];
  const result = await runEditorAiReviewPasses({ rows: [row], code: "en", mode: "grammar" }, async ([draft]) => {
    drafts.push(draft);
    assert.ok(drafts.length <= replies.length);
    return { rows: [{ reviewed: false, ...replies[drafts.length - 1] }] };
  });
  assert.equal(drafts.length, 3);
  assert.deepEqual(drafts[2].footnotes.en, replies[0].suggestedFootnotes);
  assert.equal(drafts[2].imageCaptions.en, replies[1].suggestedImageCaption);
  assert.deepEqual(result.rows[0], { rowId: row.rowId, reviewed: false, ...Object.assign({}, ...replies) });
  assert.equal(row.footnotes.en[0].text, "Original note");
});

test("Fluency stops after four passes even when the model keeps editing", async () => {
  let count = 0;
  const result = await runEditorAiReviewPasses({ rows: [row], code: "en", mode: "fluency" }, async () => ({
    rows: [{ reviewed: false, suggestedText: `Revision ${++count}[2]` }],
  }));
  assert.equal(count, 4);
  assert.equal(result.rows[0].suggestedText, "Revision 4[2]");
});

for (const mode of ["meaning", "grammar"]) {
  test(`grouped ${mode} retains an emptied cue and a cleared note across confirmation`, async () => {
    const rows = [
      { rowId: "1", fields: { en: "We" } },
      { rowId: "2", fields: { en: "waited.[2]" }, footnotes: { en: [{ marker: 2, text: "Duplicate note" }] } },
    ];
    const result = await runEditorAiReviewPasses({ rows, code: "en", mode, sentenceGroup: true }, async (drafts) => {
      if (drafts[0].fields.en === "") {
        assert.equal(drafts[1].fields.en, "We waited.[2]");
        assert.equal(drafts[1].footnotes.en[0].text, "");
        return { rows: [{ reviewed: true }, { reviewed: true }] };
      }
      return { rows: [
        { reviewed: false, suggestedText: "" },
        { reviewed: false, suggestedText: "We waited.[2]", suggestedFootnotes: [{ marker: 2, text: "" }] },
      ] };
    });
    assert.equal(result.rows[0].reviewed, false);
    assert.equal(result.rows[0].suggestedText, "");
    assert.equal(result.rows[1].suggestedText, "We waited.[2]");
    assert.deepEqual(result.rows[1].suggestedFootnotes, [{ marker: 2, text: "" }]);
    assert.equal(rows[0].fields.en, "We");
    assert.equal(rows[1].footnotes.en[0].text, "Duplicate note");
  });
}
