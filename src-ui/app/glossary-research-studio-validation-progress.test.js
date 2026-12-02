import test from "node:test";
import assert from "node:assert/strict";
import { restoreStudioPassScores, startStudioPass, studioBatchScore, studioPassScore,
  studioValidationPasses, STUDIO_UNCONFIRMED_RENDERING, STUDIO_UNVERIFIED_WORDING } from "./glossary-research-studio-validation-progress.js";

const draft = (words) => JSON.stringify({ targetTerms: words, targetVariantNotes: words.map(() => "") });
const input = (signature, rounds = {}) => JSON.stringify({ signature, rounds, batches: ["p"], assignmentRevision: 0 });
const trial = (signature, choices, text = "whole") => ({ phase: "9", signature, rounds: 1, choices,
  translations: [{ paragraphId: "p", translation: text }] });

test("pass totals count graded occurrences, including separate wording, span, guidance and human decisions", () => {
  const score = studioBatchScore({ choices: [
    { passed: true }, { passed: true, override: "accepted" }, { passed: true, override: "ignored" },
    { passed: false, termCorrect: false, problem: "Wrong sense" },
    { passed: false, problem: STUDIO_UNCONFIRMED_RENDERING },
    { passed: false, termCorrect: true, problem: STUDIO_UNVERIFIED_WORDING },
    { passed: false, termCorrect: true, problem: "Breaks the selection rule" },
  ] });
  assert.deepEqual(score, { checked: 7, passed: 2, meaning: 1, wording: 1, span: 1, guidance: 1, ignored: 1 });
  assert.deepEqual(studioPassScore({ batches: { 0: score, 15: { ...score, reused: true } } }),
    { checked: 14, passed: 4, meaning: 2, wording: 2, span: 2, guidance: 2, ignored: 2 });
});

test("partial passes count only reviewed batches and apply later human decisions to the current pass", () => {
  const before = draft(["whole"]); const after = draft(["whole", "entire"]);
  const s = { entryValidation: { pass: 2, input: input(after) }, tests: {
    "9:0": trial(after, [{ passed: true }]), "9:15": trial(before, [{ passed: true }]),
  } };
  const row = startStudioPass(s, 2, input(before), after, 2, 2);
  assert.match(row.reason, /Added “entire”/u);
  assert.equal(studioPassScore(studioValidationPasses(s)[2]).checked, 0);
  row.batches[0] = studioBatchScore(s.tests["9:0"]);
  assert.equal(studioPassScore(studioValidationPasses(s)[2]).checked, 1);
  s.tests["9:0"].choices[0].override = "ignored";
  assert.equal(studioValidationPasses(s)[2].batches[0].ignored, 1);
  assert.equal(row.batches[0].ignored, 0, "reading the display leaves the graded receipt intact");
});

test("legacy activity joins each pass to its own verdict even for identical translated text in the same repair round", async () => {
  const before = draft(["whole"]); const after = draft(["whole", "entire"]);
  const op = (n, phase) => ({ label: `Entry validation pass ${n} · ${phase} paragraphs 1–1 of 1`, status: "complete",
    result: phase === "translating" ? "1 paragraphs translated.\n\nwhole" : "2 occurrences reviewed; 0 findings to review." });
  const s = { entryValidation: { pass: 3, input: input(after) }, tests: {},
    activitySteps: { "9": { items: [{ id: "batch-0", children: [{ id: "round-1", children: [
      { id: "translate", children: [op(1, "translating"), op(2, "translating"), { ...op(3, "translating"), result: "1 paragraphs translated.\n\nunknown" }] },
      { id: "assess", children: [op(1, "reviewing"), op(2, "reviewing")] },
    ] }] }] } }, testHistory: ["first", "second"] };
  const evidence = { first: trial(before, [{ passed: true }, { passed: false, problem: STUDIO_UNCONFIRMED_RENDERING }]),
    second: trial(after, [{ passed: true }, { passed: true }]) };
  let reads = 0;
  const load = (key) => { reads++; return evidence[key]; };
  await restoreStudioPassScores(s, load);
  const rows = studioValidationPasses(s);
  assert.deepEqual(Object.values(rows).map((p) => [studioPassScore(p).passed, studioPassScore(p).checked]), [[1, 2], [2, 2], [0, 0]]);
  assert.equal(rows[1].batches[0].wording, 1);
  assert.match(rows[2].reason, /Added “entire”/u);
  await restoreStudioPassScores(s, load);
  assert.equal(reads, 2, "a reopened history with saved scores needs no evidence reads");
  delete s.entryValidation.passes;
  await restoreStudioPassScores(s, (key) => {
    if (key === "second") throw new Error("Saved review unavailable");
    return load(key);
  });
  assert(Object.values(s.entryValidation.passes).every((p) => !Object.keys(p.batches).length),
    "one surviving review of identical wording cannot be attributed to either pass");
});
