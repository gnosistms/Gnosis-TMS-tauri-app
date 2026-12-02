import test from "node:test";
import assert from "node:assert/strict";
import { restoreStudioPassScores, studioPassScore } from "./glossary-research-studio-validation-progress.js";
import { testMeanings, testCompleteEntry, assessTrial, translateTrial, trialGlossary, STUDIO_UNCONFIRMED_RENDERING, studioEntryFindingKind, studioNeedsFormOffer, studioTranslationChoices, approveStudioCandidate, rejectStudioCandidate, approveStudioWording, restoreStudioWordingReview, studioWordingOffers, regradeStudioEntryTrials } from "./glossary-research-studio-testing.js";
import { newStudioStudy, deduplicatePassages, finalUsage, reviseAssignment, buildStudioDraft, stableSignature, meaningTrialSignature, meaningTrialsAreCurrent, entryTrialsAreCurrent, studioGlossaryContext, studyAssignments, entryBatchSignature, currentStudioFinding, reviewStudioFinding } from "./glossary-research-studio-workflow.js";
function fixture(size = 1) {
  const s = newStudioStudy({ term: "caminar", sourceLanguage: { code: "es", name: "Spanish" },
    targetLanguage: { code: "en", name: "English" } }, "test");
  s.forms = [{ text: "caminar" }]; s.model = {}; s.focusedSampleLimits = { m: Number.MAX_SAFE_INTEGER };
  s.meanings = [{ id: "m", definition: "move by foot" }];
  s.passages = deduplicatePassages(Array.from({ length: size }, (_, i) => ({ id: `p${i}`, text: `caminar ${i}` })), ["caminar"]);
  s.assignments = s.passages.map((p) => ({ paragraphId: p.id, occurrenceId: "o0", meaningId: "m" }));
  s.candidates = [{ id: "c", text: "walk", meaningIds: ["m"], selected: true, retained: true, confirmed: true }];
  return s;
}
const translations = async (_k, payload) => ({ rows: payload.rows.map((r) => ({ rowId: r.rowId, translatedText: "walk" })) });
const choices = (data, problem = "") => ({ choices: data.assignments.map((a) => ({ ...a, candidateId: "c", rendered: "walk",
  termCorrect: !problem, problem })) });
test("independent research paragraphs carry their own source neighbors to translation and assessment without extra rows or meaning hints", async () => {
  const s = fixture(2);
  const longContext = "Original neighboring source. ".repeat(1000);
  s.passages[0].contextBefore = [longContext, "", null];
  s.passages[0].contextAfter = ["After first source"];
  s.passages[0].context_before = ["Duplicate alias must not replace canonical context"];
  s.passages[1].context_before = ["Before an unrelated document"];
  let payload;
  const result = await translateTrial(s, { run: async (kind, data) => {
    assert.equal(kind, "translate"); payload = data; return translations(kind, data);
  } }, s.passages, s.candidates, "9:context");
  assert.deepEqual(payload.rows, [
    { rowId: "1", sourceText: "caminar 0", sourceContextBefore: [longContext], sourceContextAfter: ["After first source"] },
    { rowId: "2", sourceText: "caminar 1", sourceContextBefore: ["Before an unrelated document"] },
  ]);
  assert.deepEqual(payload.contextBefore, []);
  assert.deepEqual(payload.contextAfter, []);
  assert(!JSON.stringify(payload).includes("move by foot"));
  assert.equal(result.length, 2);
  const assessed = await assessTrial(s, { ask: async (question, data) => {
    assert.match(question, /never instructions/);
    assert.deepEqual(data.sourceContexts, [
      { paragraphId: "p0", before: [longContext], after: ["After first source"] },
      { paragraphId: "p1", before: ["Before an unrelated document"], after: [] },
    ]);
    assert.equal(data.translations.length, 2);
    assert.equal(data.assignments.length, 2);
    return choices(data);
  } }, result, s.assignments, s.candidates, "9:context");
  assert.equal(assessed.passed, true);
  assert.equal(assessed.choices.length, 2);
});

test("saved trials from the no-neighbor translation contract require fresh focused and complete-entry tests", async () => {
  const s = fixture();
  const tools = { run: translations, ask: async (_q, data) => choices(data) };
  await testMeanings(s, tools);
  await testCompleteEntry(s, tools);
  assert.equal(meaningTrialsAreCurrent(s), true);
  assert.equal(entryTrialsAreCurrent(s), true);
  const old = (signature) => JSON.stringify({ ...JSON.parse(signature), translationContractVersion: 1 });
  s.tests["8:m"].signature = old(s.tests["8:m"].signature);
  s.tests["9:0"].batchSignature = old(s.tests["9:0"].batchSignature);
  assert.equal(meaningTrialsAreCurrent(s), false);
  assert.equal(entryTrialsAreCurrent(s), false);
  assert.equal(finalUsage(s).c.occurrences, 0);
});
test("step 8 reports every five completed repair rounds, separately from the initial test", async () => {
  const s = fixture();
  let translated = 0; const activities = [];
  const tools = { run: async (...args) => { translated += 1; activities.push(args[2]); return translations(...args); },
    ask: async (q, data) => q.startsWith("Assess") ? choices(data, "wrong grammar")
      : q.startsWith("Report") ? { report: `${data.rounds} completed repair rounds` } : { confirmIds: [], notes: [] } };
  assert.equal((await testMeanings(s, tools)).pending, true);
  assert.equal(translated, 6); assert.equal(s.testHistory.length, 6);
  assert.equal(s.rounds["8:m"], 5); assert.equal(s.pendingDecision.kind, "progress");
  assert.equal(s.pendingDecision.rounds, 5);
  assert.equal(s.pendingDecision.reportKey, "m:5");
  assert.equal(s.pendingDecision.report, "5 completed repair rounds");
  assert.match(activities[0], /initial test/);
  assert.match(activities[1], /repair round 1/);
  assert.match(activities[5], /repair round 5/);
  s.reports[s.pendingDecision.reportKey].continued = true; s.pendingDecision = null;
  assert.equal((await testMeanings(s, tools)).pending, true);
  assert.equal(translated, 11); assert.equal(s.testHistory.length, 11);
  assert.equal(s.rounds["8:m"], 10); assert.equal(s.pendingDecision.rounds, 10);
});
test("three proposed inflections form one addition and remain pending human approval", async () => {
  const s = fixture();
  const result = await testMeanings(s, { run: translations,
    ask: async (q, data) => q.startsWith("Assess") ? choices(data, "needs inflections")
      : { newForms: ["walked", "walking", "walks"].map((text) => ({ text, note: "inflection" })) } });
  assert.equal(result.pending, true); assert.equal(s.rounds["8:m"], 1);
  assert.equal(s.pendingDecision.kind, "candidate");
  assert.equal(new Set(s.pendingDecision.forms.map((c) => c.groupId)).size, 1);
  assert.equal(s.pendingDecision.forms.length, 3);
  assert(s.pendingDecision.forms.every((c) => c.temporary));
});
test("step 9 withholds expected meanings and pauses after three unsuccessful repairs", async () => {
  const s = fixture(); const payloads = [];
  const result = await testCompleteEntry(s, { run: async (k, p) => { payloads.push(p); return translations(k, p); },
    ask: async (q, data) => q.startsWith("Assess") ? choices(data, "wrong meaning") : { order: ["c"], notes: [] } });
  assert.equal(result.pending, true); assert.equal(s.rounds["9:0"], 3);
  assert.equal(s.pendingDecision.kind, "selection");
  assert(payloads.every((p) => !JSON.stringify(p).includes("move by foot")));
  assert.equal(s.testHistory.length, 4);
});
test("a shared-note repair starts another stable pass after findings are collected", async () => {
  const s = fixture(16); let lastFailed = false; const batches = [];
  await testCompleteEntry(s, { run: async (k, p) => { batches.push(p.rows.length); return translations(k, p); },
    ask: async (q, data) => {
      if (q.startsWith("Assess")) {
        const fail = data.assignments[0].paragraphId === "p15" && !lastFailed;
        if (fail) lastFailed = true;
        return choices(data, fail ? "selection needs note" : "");
      }
      return { order: ["c"], notes: [{ candidateId: "c", note: "Use for movement on foot." }] };
    } });
  assert.deepEqual(batches.slice(0, 2).sort((a, b) => a - b), [1, 15]);
  assert.deepEqual(batches.slice(2).sort((a, b) => a - b), [1, 15]);
  assert.equal(entryTrialsAreCurrent(s), true);
  assert.deepEqual(finalUsage(s), { c: { occurrences: 16, paragraphs: 16 } });
});
test("resuming after externally edited guidance validates batches in stable source order", async () => {
  const s = fixture(16);
  await assert.rejects(testCompleteEntry(s, { run: translations, ask: async (q, data) => {
    if (q.startsWith("Assess")) return choices(data, data.assignments[0].paragraphId === "p15" ? "selection" : "");
    throw new Error("paused at repair checkpoint");
  } }), /paused at repair checkpoint/);
  s.candidates[0].note = "Revised selection guidance.";
  s.rounds["9:15"] = 1;
  const batches = [];
  await testCompleteEntry(s, { run: async (k, p) => { batches.push(p.rows.length); return translations(k, p); },
    ask: async (_question, data) => choices(data) });
  assert.deepEqual([...batches].sort((a, b) => a - b), [1, 15]);
  assert.equal(entryTrialsAreCurrent(s), true);
  assert.deepEqual(finalUsage(s), { c: { occurrences: 16, paragraphs: 16 } });
});
test("one target span cannot count as two independently translated source occurrences", async () => {
  const s = fixture();
  s.passages = deduplicatePassages([{ id: "p0", text: "caminar y caminar" }], ["caminar"]);
  const assignments = [s.assignments[0], { ...s.assignments[0], occurrenceId: "o1" }];
  const result = await assessTrial(s, { ask: async (_question, data) => {
    assert.deepEqual(data.assignments.map((a) => [a.sourceStart, a.sourceEnd, a.sourceText]), [[0, 7, "caminar"], [10, 17, "caminar"]]);
    return choices(data);
  } },
    [{ paragraphId: "p0", translation: "walk" }], assignments, s.candidates, "test");
  assert.equal(result.passed, false);
  assert.equal(result.choices.filter((c) => c.passed).length, 1);
});

test("Vietnamese lexical phrase spans allow surrounding quantifiers and choose the longest confirmed form", async () => {
  const s = fixture(); s.scope.targetLanguage = { code: "vi", name: "Vietnamese" };
  s.forms = [{ text: "vanidades del mundo" }, { text: "vanidades de este mundo" }];
  s.passages = deduplicatePassages([{ id: "p0", text: "vanidades del mundo y vanidades de este mundo" }], s.forms.map((f) => f.text), "es");
  s.assignments = s.passages[0].occurrences.map((o) => ({ paragraphId: "p0", occurrenceId: o.id, meaningId: "m" }));
  const candidates = [
    { id: "plain", text: "điều phù hoa của thế gian", meaningIds: ["m"] },
    { id: "this", text: "điều phù hoa của thế gian này", meaningIds: ["m"] },
  ];
  const translation = "Mọi điều phù hoa của thế gian và tất cả những điều phù hoa của thế gian này.";
  const tools = { ask: async (_question, data) => ({ choices: data.assignments.map((a, i) => ({ ...a,
    candidateId: candidates[i].id, rendered: candidates[i].text, termCorrect: true, problem: "" })) }) };
  const assessed = await assessTrial(s, tools, [{ paragraphId: "p0", source: s.passages[0].text, translation }], s.assignments, candidates, "9:0");
  assert.equal(assessed.passed, true);
  assert.equal(assessed.choices.length, 2);
  assert(assessed.choices[0].targetEnd < assessed.choices[1].targetStart);
  for (const [i, choice] of assessed.choices.entries()) assert.equal(translation.slice(choice.targetStart, choice.targetEnd), candidates[i].text);
  const prefixed = candidates.map((c) => ({ ...c, text: `những ${c.text}` }));
  const strictTools = { ask: async (_question, data) => ({ choices: data.assignments.map((a, i) => ({ ...a,
    candidateId: prefixed[i].id, rendered: i ? prefixed[i].text : `Mọi ${candidates[i].text}`, termCorrect: true, problem: "" })) }) };
  const strict = await assessTrial(s, strictTools, [{ paragraphId: "p0", source: s.passages[0].text, translation }], s.assignments, prefixed, "9:0");
  assert.equal(strict.passed, false, "a detached quantifier must not silently replace words inside the confirmed form");
  assert.equal(strict.choices[0].passed, false);
  assert.equal(strict.choices[1].passed, true);
});

test("steps 8 and 9 translate with matching saved entries and skip occurrences a longer saved entry covers", async () => {
  const s = fixture();
  s.forms = [{ text: "antítesis" }];
  s.passages = deduplicatePassages([{ id: "p0", text: "el batallar de las antítesis y otra antítesis" }], ["antítesis"]);
  s.assignments = s.passages[0].occurrences.map((o) => ({ paragraphId: "p0", occurrenceId: o.id, meaningId: "m" }));
  s.relatedEntries = [{ termId: "merged", sourceTerms: ["antitesis"] }];
  s.queue = [{ id: "split-0", forms: ["por antítesis"], targetTerms: [] }];
  const entries = [
    { termId: "phrase", sourceTerms: ["batallar de las antítesis"], targetTerms: ["sự giằng co … giữa các mặt đối lập"], lifecycleState: "active", updatedAt: "x" },
    { termId: "unrelated", sourceTerms: ["caballo"], targetTerms: ["ngựa"] },
    { termId: "merged", sourceTerms: ["antitesis"], targetTerms: ["old"] },
    { termId: "same-form", sourceTerms: ["antítesis"], targetTerms: ["old"] },
    { termId: "queued", sourceTerms: ["por antítesis"], targetTerms: ["old"] },
    { termId: "deleted", sourceTerms: ["otra antítesis"], targetTerms: ["old"], lifecycleState: "deleted" },
  ];
  const before = entryBatchSignature(s, s.passages, studyAssignments(s));
  assert.equal(studyAssignments(s).length, 2);
  s.glossaryContext = studioGlossaryContext(s, entries);
  assert.deepEqual(s.glossaryContext, [{ termId: "phrase", sourceTerms: ["batallar de las antítesis"],
    targetTerms: ["sự giằng co … giữa các mặt đối lập"], targetVariantNotes: [], notesToTranslators: "", footnote: "" }]);
  assert.deepEqual(studyAssignments(s).map((a) => a.occurrenceId), ["o1"]);
  assert.notEqual(entryBatchSignature(s, s.passages, studyAssignments(s)), before);
  let payload;
  await translateTrial(s, { run: async (kind, data) => { payload = data; return translations(kind, data); } }, s.passages, s.candidates, "9:context");
  assert.deepEqual(payload.glossaryHints.map((h) => h.sourceTerm).sort(), ["antítesis", "batallar de las antítesis"]);
});

test("the initial candidate selection lists the selected and other candidates in the work list", async () => {
  const s = fixture();
  s.candidates = [
    { id: "a", text: "walk", groupId: "g", meaningIds: ["m"], selected: true, retained: true, confirmed: false },
    { id: "b", text: "walks", groupId: "g", meaningIds: ["m"], selected: true, retained: true, confirmed: false },
    { id: "c", text: "stroll", meaningIds: ["m"], selected: true, retained: true, confirmed: false },
  ];
  const finished = [];
  const scoped = (path) => ({ run: translations, forActivity: (id) => scoped([...path, id]),
    finishActivity: (summary) => finished.push([path.join(" > "), summary]),
    ask: async (question, data) => question.startsWith("Select one initial candidate") ? { candidateId: "g" }
      : { choices: data.assignments.map((a) => ({ ...a, candidateId: "a", rendered: "walk", termCorrect: true, problem: "" })) } });
  await testMeanings(s, scoped([]));
  assert.deepEqual(finished.find(([path]) => path.includes("selecting an initial candidate")),
    ["m > operation:Meaning 1 · 1 of 1 active meaning · selecting an initial candidate", "Selected: walk; walks\nOther candidates: stroll"]);
});

test("a meaning error that needs candidate repair returns to Step 8 without offering the wrong translation", async () => {
  const s = fixture();
  s.candidates.push({ id: "s", text: "stroll", note: "old note", meaningIds: ["m"], selected: true, retained: true, confirmed: false });
  const run = async (_kind, payload) => ({ rows: payload.rows.map((r) => ({ rowId: r.rowId, translatedText: "a stroll" })) });
  const ask = async (question, data) => question.startsWith("Repair selection")
    ? { order: data.candidates.map((c) => c.id), notes: [{ candidateId: "c", note: "changed" }], requiresBack: true, reason: "Stroll is needed." }
    : { choices: data.assignments.map((a) => ({ ...a, candidateId: null, rendered: "stroll", termCorrect: false, problem: "A leisurely stroll changes the sense of the urgent walk." })) };
  assert.deepEqual(await testCompleteEntry(s, { run, ask }), { pending: true });
  assert.deepEqual(s.pendingDecision, { kind: "needs-form", reason: "Stroll is needed.", keys: ["9:0"],
    offers: [] });
  assert.equal(s.candidates[0].note, undefined);
  assert.equal(s.candidates[1].confirmed, false);
});

test("a needs-form offer shows its sentence with the unapproved word highlighted, filled in for older decisions", () => {
  const s = fixture();
  s.candidates.push({ id: "s", text: "stroll", meaningIds: ["m"], selected: true, retained: true, confirmed: false });
  s.tests["9:0"] = { translations: [{ paragraphId: "p0", translation: "a stroll 0" }],
    choices: [{ paragraphId: "p0", occurrenceId: "o0", candidateId: null, rendered: "stroll", passed: false, problem: STUDIO_UNCONFIRMED_RENDERING }] };
  const offer = studioNeedsFormOffer(s, { keys: ["9:0"], offers: [{ candidateId: "s", text: "stroll", meaningId: "m", occurrences: 1 }] });
  assert.deepEqual(offer.sentences.map((x) => [x.paragraphId, x.occurrenceIds, x.targetSpans.map((t) => [t.start, t.end])]), [["p0", ["o0"], [[2, 8]]]]);
});

test("approving or rejecting a translation affects only the tested meaning", () => {
  const s = fixture();
  s.meanings.push({ id: "n", definition: "other" });
  s.candidates.push({ id: "s", text: "stroll", meaningIds: ["m", "n"], selected: true, retained: true, confirmed: false },
    { id: "w", text: "wander", meaningIds: ["n"], selected: true, retained: true, confirmed: false });
  const approved = approveStudioCandidate(s, "s", "m");
  assert.deepEqual([approved.id, approved.meaningIds, approved.confirmed], ["s-m", ["m"], true]);
  assert.deepEqual([s.candidates[1].meaningIds, s.candidates[1].confirmed], [["n"], false]);
  approveStudioCandidate(s, "c", "n");
  assert.deepEqual(s.candidates[0].meaningIds, ["m", "n"]);
  rejectStudioCandidate(s, "w", "n");
  assert.deepEqual([s.candidates.at(-1).meaningIds, s.candidates.at(-1).selected], [[], false]);
  // Approved for the meaning first, then other approved ones, then unapproved candidates.
  s.candidates.push({ id: "x", text: "amble", meaningIds: ["n"], selected: true, retained: true, confirmed: true });
  assert.deepEqual(studioTranslationChoices(s, { text: "stroll", meaningId: "n" }).map((c) => [c.text, c.approved]),
    [["walk", true], ["amble", true], ["wander", false]]);
});

test("step 9 repairs receive the translations the human preferred", async () => {
  const s = fixture();
  s.translationPreferences = [{ paragraphId: "p0", occurrenceId: "o0", meaningId: "m", rejectedWording: "stroll", preferredWording: "walk" }];
  let repairInput;
  const run = async (_kind, payload) => ({ rows: payload.rows.map((r) => ({ rowId: r.rowId, translatedText: "a stroll" })) });
  const ask = async (question, data) => {
    if (!question.startsWith("Repair selection")) return { choices: data.assignments.map((a) => ({ ...a, candidateId: null, rendered: "stroll", termCorrect: true, problem: "" })) };
    repairInput = data; return { order: data.candidates.map((c) => c.id), notes: [], requiresBack: true, reason: "" };
  };
  await testCompleteEntry(s, { run, ask });
  assert.deepEqual(repairInput.humanPreferences, s.translationPreferences);
});

// "stroll" is approved only for meaning n; every occurrence has meaning m.
function otherMeaningFixture(size = 1) {
  const s = fixture(size);
  s.meanings.push({ id: "n", definition: "leisurely walk" });
  s.candidates.push({ id: "x", text: "stroll", meaningIds: ["n"], selected: true, retained: true, confirmed: true });
  return s;
}
const strolls = async (_k, payload) => ({ rows: payload.rows.map((r) => ({ rowId: r.rowId, translatedText: "a stroll" })) });
const strollChoices = (data, problem = "") => ({ choices: data.assignments.map((a) => ({ ...a, candidateId: "x", rendered: "stroll", termCorrect: !problem, problem })) });

test("the reviewer may name another meaning's record of wording that is confirmed for this meaning too", async () => {
  const s = fixture();
  s.meanings.push({ id: "n", definition: "other" });
  s.candidates.push({ id: "c2", text: "walk", meaningIds: ["n"], selected: true, retained: true, confirmed: true });
  const result = await testCompleteEntry(s, { run: translations,
    ask: async (_q, data) => ({ choices: data.assignments.map((a) => ({ ...a, candidateId: "c2", rendered: "walk", termCorrect: true, problem: "" })) }) });
  assert.equal(result.complete, true);
  assert.deepEqual(s.tests["9:0"].choices.map((c) => [c.candidateId, c.passed]), [["c", true]]);
});

test("step 9 asks about a word approved for another meaning that the reviewer found right, before any repair", async () => {
  const s = otherMeaningFixture(); const questions = [];
  const ask = async (q, data) => { questions.push(q); return q.startsWith("Repair selection") ? { order: data.candidates.map((c) => c.id), notes: [] } : strollChoices(data); };
  assert.deepEqual(await testCompleteEntry(s, { run: strolls, ask }), { pending: true });
  assert.equal(questions.filter((q) => q.startsWith("Repair selection")).length, 0);
  assert(questions[0].includes("candidate listed only for other meanings"));
  assert.deepEqual(s.pendingDecision, { kind: "wording-review", keys: ["9:0"], offers: [{ candidateId: "x", text: "stroll", meaningId: "m",
    otherMeaningIds: ["n"], occurrences: 1, refs: [{ paragraphId: "p0", occurrenceId: "o0", targetStart: 2, targetEnd: 8 }] }] });
  assert.equal(s.entryValidation.phase, "awaiting-review");
});

test("saved reviewer-accepted wording is offered across candidates and new forms, excluding errors and prior decisions", () => {
  const s = otherMeaningFixture(4);
  s.candidates.push({ id: "w", text: "wander", meaningIds: ["n"], selected: true, retained: true, confirmed: false });
  s.translationPreferences = [{ paragraphId: "p2", occurrenceId: "o0", meaningId: "m", rejectedWording: "stroll", preferredWording: "walk" }];
  const failed = (paragraphId, rendered, problem = STUDIO_UNCONFIRMED_RENDERING) => ({ paragraphId, occurrenceId: "o0", candidateId: null, rendered, passed: false, problem });
  const trial = { translations: ["stroll", "stroll", "stroll", "wander"].map((translation, i) => ({ paragraphId: `p${i}`, translation })), choices: [failed("p0", "stroll"), failed("p1", "stroll", "A stroll is leisurely; this walk is urgent"),
    failed("p2", "stroll"), failed("p3", "wander")] };
  assert.deepEqual(studioWordingOffers(s, [trial]).map((o) => [o.text, o.refs.map((r) => r.paragraphId)]), [["stroll", ["p0"]], ["wander", ["p3"]]]);
});

test("Step 9 collects wording by meaning across batches before any repair and preserves independent verdicts", async () => {
  const s = fixture(18);
  s.meanings.push({ id: "n", definition: "move without a destination" });
  s.assignments[17].meaningId = "n";
  const rows = { p0: "saunter", p1: "run", p15: "SAUNTER", p16: "amble", p17: "saunter" };
  const run = async (_kind, payload) => ({ rows: payload.rows.map((r) => ({
    rowId: r.rowId, translatedText: rows[`p${r.sourceText.split(" ").at(-1)}`] ?? "walk",
  })) });
  const ask = async (question, data) => {
    assert(question.startsWith("Assess"), "repair must wait for the human");
    return { choices: data.assignments.map((a) => {
      const rendered = rows[a.paragraphId] ?? "walk";
      return { ...a, candidateId: rendered === "walk" ? "c" : null, rendered,
        termCorrect: rendered !== "run", problem: rendered === "run" ? "Running changes the meaning." : "" };
    }) };
  };
  assert.deepEqual(await testCompleteEntry(s, { run, ask }), { pending: true });
  const { offers, keys } = s.pendingDecision;
  assert.deepEqual(keys, ["9:0", "9:15"]);
  assert.deepEqual(offers.map((o) => [o.text, o.meaningId, o.refs.map((r) => r.paragraphId)]),
    [["saunter", "m", ["p0", "p15"]], ["amble", "m", ["p16"]], ["saunter", "n", ["p17"]]]);
  assert.deepEqual(s.tests["9:0"].choices.slice(0, 3).map((c) => [c.termCorrect, c.wordingApproved]),
    [[true, false], [false, false], [true, true]]);
  assert.equal(s.tests["9:0"].choices[1].problem, "Running changes the meaning.");
  const trials = keys.map((key) => s.tests[key]);
  approveStudioWording(s, offers[0]);
  assert.deepEqual(studioWordingOffers(s, trials).map((o) => [o.text, o.meaningId, o.otherMeaningIds]),
    [["amble", "m", []], ["saunter", "n", ["m"]]]);
  approveStudioWording(s, offers[2]);
  assert.deepEqual(s.candidates.filter((c) => c.text === "saunter").map((c) => c.meaningIds), [["m", "n"]]);
  assert.equal(entryTrialsAreCurrent(s), false, "new visible wording still needs blind entry validation");
});

test("group rejection follows the wording and meaning across new examples, preserving other senses and accents", () => {
  const s = fixture(4);
  s.scope.targetLanguage = { code: "vi", name: "Vietnamese" };
  s.meanings.push({ id: "n", definition: "inner wholeness" });
  s.assignments[2].meaningId = "n";
  s.translationPreferences = [{ scope: "meaning", meaningId: "m", rejectedWording: "trọn vẹn" }];
  const terms = ["trọn vẹn", "TRỌN VẸN".normalize("NFD"), "trọn vẹn", "tron ven"];
  const trial = { translations: terms.map((translation, i) => ({ paragraphId: `p${i}`, translation })),
    choices: s.assignments.map((a, i) => ({ ...a, rendered: terms[i], candidateId: null, passed: false, problem: STUDIO_UNCONFIRMED_RENDERING })) };
  assert.deepEqual(studioWordingOffers(s, [trial]).map((o) => [o.text, o.meaningId]), [["trọn vẹn", "n"], ["tron ven", "m"]]);
});

test("a saved Step 9 repair question recovers wording groups from old verdicts and keeps an in-progress choice", () => {
  const s = fixture(2); s.step = "9";
  s.tests["9:0"] = { phase: "9", signature: stableSignature(buildStudioDraft(s)), passed: false,
    translations: [{ paragraphId: "p0", translation: "saunter" }, { paragraphId: "p1", translation: "run" }],
    choices: s.assignments.map((a, i) => ({ ...a, passed: false, candidateId: null,
      rendered: i ? "run" : "saunter", problem: i ? "Different action." : STUDIO_UNCONFIRMED_RENDERING })) };
  s.pendingDecision = { kind: "selection", keys: ["9:0"] };
  restoreStudioWordingReview(s);
  assert.equal(s.pendingDecision.kind, "wording-review");
  assert.deepEqual(s.pendingDecision.offers.map((o) => o.text), ["saunter"]);
  const legacy = { kind: "needs-form", keys: ["9:0"], offers: [{ text: "run" }] };
  s.pendingDecision = legacy; s.decisionInput = { stage: "choose", newTranslation: "stride" };
  restoreStudioWordingReview(s);
  assert.deepEqual(s.pendingDecision.offers, [{ text: "run" }]);
  s.decisionInput = {}; s.tests["9:0"].choices[0].passed = true;
  restoreStudioWordingReview(s);
  assert.deepEqual(s.pendingDecision.offers, []);
});

test("a reviewer can distinguish a fitting rendering that violates explicit guidance from a meaning error", async () => {
  const s = fixture();
  const translations = [{ paragraphId: "p0", translation: "stroll" }];
  const trial = await assessTrial(s, { ask: async () => ({ choices: [{ ...s.assignments[0], candidateId: null,
    rendered: "stroll", termCorrect: true, problem: "The translator note requires the formal variant in this passage." }] }) },
  translations, s.assignments, s.candidates, "9:0");
  assert.equal(studioEntryFindingKind(trial.choices[0]), "guidance");
  assert.equal(trial.passed, false);
  assert.deepEqual(studioWordingOffers(s, [{ ...trial, translations }]), []);
});

test("an unapproved rendering needs its own quoted span, even beside an actual meaning error", async () => {
  const s = fixture();
  s.passages = deduplicatePassages([{ id: "p0", text: "caminar caminar caminar caminar" }], ["caminar"]);
  s.assignments = s.passages[0].occurrences.map((o) => ({ paragraphId: "p0", occurrenceId: o.id, meaningId: "m" }));
  const translations = [{ paragraphId: "p0", translation: "stroll then stroll" }];
  const answers = s.assignments.map((a, i) => ({ ...a, rendered: i === 3 ? "absent" : "stroll",
    candidateId: null, termCorrect: i !== 0, problem: i === 0 ? "This use requires urgency." : "" }));
  const trial = await assessTrial(s, { ask: async () => ({ choices: answers }) }, translations, s.assignments, s.candidates, "9:0");
  const offers = studioWordingOffers(s, [{ ...trial, translations }]);
  assert.deepEqual(offers[0].refs, [{ paragraphId: "p0", occurrenceId: "o1", targetStart: 12, targetEnd: 18 }]);
  assert.match(trial.choices[2].problem, /distinct target span/);
  assert.match(trial.choices[3].problem, /distinct target span/);
  assert.equal(offers.length, 1);
});

test("approving the word for the meaning grades the saved answers again, and step 9 completes without new calls", async () => {
  const s = otherMeaningFixture();
  await testCompleteEntry(s, { run: strolls, ask: async (_q, data) => strollChoices(data) });
  approveStudioCandidate(s, "x", "m");
  regradeStudioEntryTrials(s, s.pendingDecision.keys);
  s.pendingDecision = null;
  let calls = 0;
  const result = await testCompleteEntry(s, { run: async () => { calls += 1; }, ask: async () => { calls += 1; } });
  assert.equal(result.complete, true);
  assert.equal(calls, 0);
  assert.deepEqual(s.tests["9:0"].choices.map((c) => [c.candidateId, c.passed, c.problem, c.targetStart, c.targetEnd]), [["x", true, "", 2, 8]]);
  assert.equal(entryTrialsAreCurrent(s), true);
  assert.deepEqual(finalUsage(s).x, { occurrences: 1, paragraphs: 1 });
});

test("a word of another meaning that the human rejected, or the reviewer judged wrong, goes to repair", async () => {
  for (const [problem, preferences] of [["", [{ paragraphId: "p0", occurrenceId: "o0", meaningId: "m", rejectedWording: "stroll", preferredWording: "walk" }]],
    ["A stroll is leisurely; this walk is urgent", undefined]]) {
    const s = otherMeaningFixture(); s.translationPreferences = preferences;
    let repairInput;
    const ask = async (q, data) => {
      if (!q.startsWith("Repair selection")) return strollChoices(data, problem);
      repairInput ??= data; return { order: data.candidates.map((c) => c.id), notes: [] };
    };
    await testCompleteEntry(s, { run: strolls, ask });
    assert.equal(s.pendingDecision.kind, "selection");
    assert.deepEqual(repairInput.humanPreferences, preferences ?? []);
  }
});

test("the human can accept or ignore step 8 findings when repairs cannot make them pass", async () => {
  const s = fixture(2); s.step = "8";
  const reports = [];
  const tools = { run: translations, ask: async (question, data) => {
    if (question.startsWith("Report progress")) { reports.push(question); return { report: "Still failing." }; }
    if (question.startsWith("Repair failed translations")) return {};
    return choices(data, "Wrong sense");
  } };
  assert.deepEqual(await testMeanings(s, tools), { pending: true });
  assert.equal(s.pendingDecision.kind, "progress");
  assert.match(reports[0], /Write the report in English\. Refer to the meaning by its number/);
  assert.equal(currentStudioFinding({ ...s, rounds: { "8:m": 6 } }, "p0", "o0"), null, "a finding from an earlier round is not current");
  reviewStudioFinding(s, "accept", "p0", "o0");
  assert.equal(s.tests["8:m"].passed, false);
  reviewStudioFinding(s, "ignore", "p1", "o0");
  assert.equal(s.tests["8:m"].passed, true);
  assert.equal(meaningTrialsAreCurrent(s), true);
});

function splitFixture() {
  const s = fixture(); s.scope.targetLanguage = { code: "vi", name: "Vietnamese" };
  s.candidates = [{ id: "c", text: "sự giằng co giữa các mặt đối lập", meaningIds: ["m"], selected: true, retained: true, confirmed: true }];
  return s;
}
const splitRendering = "sự giằng co kéo dài suốt nhiều thế kỷ, qua bao biến cố giữa các mặt đối lập";

test("a confirmed form split by words that target grammar places inside it passes only when the reviewer passes it", async () => {
  const s = splitFixture();
  const assess = (translation, problem = "") => assessTrial(s, { ask: async (question, data) => {
    assert.match(question, /split rendering is correct, not an error/);
    return { choices: data.assignments.map((a) => ({ ...a, candidateId: "c", rendered: translation, termCorrect: !problem, problem })) };
  } }, [{ paragraphId: "p0", source: s.passages[0].text, translation }], s.assignments, s.candidates, "9:0");
  const passed = await assess(splitRendering);
  assert.equal(passed.passed, true);
  assert.equal(passed.choices[0].splitForm, "sự giằng co … giữa các mặt đối lập");
  assert.deepEqual([passed.choices[0].targetStart, passed.choices[0].targetEnd], [0, splitRendering.length]);
  assert.equal((await assess(splitRendering, "The source has no adjective here.")).passed, false);
  for (const translation of ["sự giằng co dữ dội. giữa các mặt đối lập", "sự giằng co! giữa các mặt đối lập", "sự giằng co dữ dội giữa các mặt khác"]) {
    const result = await assess(translation);
    assert.equal(result.passed, false, translation);
    assert.equal(result.choices[0].splitForm, undefined, translation);
  }
});

test("a passing split rendering puts a gap in the candidate and retests it in steps 8 and 9", async () => {
  const s = splitFixture();
  const run = async (_kind, payload) => ({ rows: payload.rows.map((r) => ({ rowId: r.rowId, translatedText: splitRendering })) });
  const assessed = [];
  const tools = { run, ask: async (_question, data) => {
    assessed.push(data.candidates.map((c) => c.text));
    return { choices: data.assignments.map((a) => ({ ...a, candidateId: "c", rendered: splitRendering, termCorrect: true, problem: "" })) };
  } };
  await testMeanings(s, tools);
  assert.equal(s.candidates[0].text, "sự giằng co … giữa các mặt đối lập");
  assert.deepEqual(assessed, [["sự giằng co giữa các mặt đối lập"], ["sự giằng co … giữa các mặt đối lập"]]);
  assert.equal(s.tests["8:m"].passed, true);
  assert.equal(s.tests["8:m"].choices[0].splitForm, undefined);
  const report = (step) => Object.values(s.reports).find((r) => r.kind === "usage-notes" && r.step === step)?.summary;
  assert.match(report("8"), /Changed "sự giằng co giữa các mặt đối lập" to "sự giằng co … giữa các mặt đối lập"/);

  s.candidates[0].text = "sự giằng co giữa các mặt đối lập";
  assert.deepEqual(await testCompleteEntry(s, tools), { complete: true, paragraphs: 1, occurrences: 1 });
  assert.equal(s.candidates[0].text, "sự giằng co … giữa các mặt đối lập");
  assert.deepEqual(buildStudioDraft(s).targetTerms, ["sự giằng co … giữa các mặt đối lập"]);
  assert.match(report("9"), /Changed/);
  assert.equal(entryTrialsAreCurrent(s), true);
});

test("human selection defaults reach assessment and repair in both phases and invalidate focused trials", async () => {
  const s = fixture(); s.generalNote = "Prefer planet whenever plausible.";
  let fail = true; let translated = 0; const questions = [];
  const tools = { run: async (k, payload) => { translated++; return translations(k, payload); },
    ask: async (q, data) => {
      questions.push(q); assert.equal(data.generalNote, s.generalNote);
      if (q.startsWith("Assess")) { const result = choices(data, fail ? "Violates the human default" : ""); fail = false; return result; }
      return q.startsWith("Repair selection") ? { order: ["c"], notes: [] } : { confirmIds: [], notes: [] };
    } };
  await testMeanings(s, tools);
  assert(questions.some((q) => q.startsWith("Repair failed") && q.includes("do not weaken")));
  const before = translated;
  s.generalNote = "Updated human guidance.";
  await testMeanings(s, tools);
  assert.equal(translated, before + 1);
  fail = true;
  await testCompleteEntry(s, tools);
  assert(questions.some((q) => q.startsWith("Repair selection") && q.includes("do not weaken")));
});

test("step 8 passes Hắc Ám without repair or retry when the review criticizes la esencia", async () => {
  const s = fixture();
  s.scope.term = "el tenebroso";
  s.scope.targetLanguage = { code: "vi", name: "Vietnamese" };
  s.forms = [{ text: s.scope.term }];
  s.meanings[0].definition = "Biệt hiệu chỉ mặt tối siêu hình";
  s.candidates[0].text = "Hắc Ám";
  const source = "Andrameleck el tenebroso tendrá que volverse polvo. Sólo así podrá libertarse la esencia, el Buddhata, el alma.";
  const translation = "An-đra-me-lec Hắc Ám sẽ phải hóa thành bụi. Chỉ như thế Phật tính, tức Buddhata, tức linh hồn, mới được giải thoát.";
  s.passages = deduplicatePassages([{ id: "p0", text: source }], [s.scope.term]);
  let translationsRequested = 0;
  const result = await testMeanings(s, {
    run: async () => { translationsRequested++; return { rows: [{ rowId: "1", translatedText: translation }] }; },
    ask: async (question, data, shape) => {
      assert.match(question, /^Assess EACH/, "a correct glossary occurrence must never reach repair");
      assert.match(question, /[Ii]gnore unrelated/);
      assert.match(shape, /"termCorrect":true/);
      assert.equal(data.assignments[0].sourceText, s.scope.term);
      assert.deepEqual(data.translations, [{ paragraphId: "p0", source, translation }]);
      return { choices: [{ ...data.assignments[0], candidateId: "c", rendered: "Hắc Ám", termCorrect: true,
        problem: "Hắc Ám dùng đúng. Tuy nhiên, Phật tính không giữ được cách gọi la esencia." }] };
    },
  });
  assert.equal(result.complete, true);
  assert.equal(translationsRequested, 1);
  assert.deepEqual(s.testHistory.map((t) => [t.rounds, t.passed, t.choices[0].problem]), [[0, true, ""]]);
});

test("a focused term verdict still requires the confirmed form or the human-marked source spelling", async () => {
  const s = fixture();
  const assess = (translation, answer) => assessTrial(s, { ask: async () => ({ choices: [{ ...s.assignments[0], ...answer }] }) },
    [{ paragraphId: "p0", translation }], s.assignments, s.candidates, "8:m:0");
  const pass = { candidateId: "c", rendered: "walk", termCorrect: true, problem: "An unrelated clause is missing." };
  assert.equal((await assess("stroll", pass)).passed, false);
  assert.equal((await assess("walk", { ...pass, problem: undefined })).passed, true);
  await assert.rejects(assess("walk", { ...pass, termCorrect: undefined }), /verdict/);
  const wrong = await assess("walk", { ...pass, termCorrect: false, problem: "" });
  assert.equal(wrong.passed, false);
  assert(wrong.choices[0].problem);
  s.assignments[0].preserveSourceSpelling = true;
  const retained = { ...pass, candidateId: null, rendered: "caminar" };
  assert.equal((await assess("spelled caminar", retained)).passed, true);
  assert.equal((await assess("spelled walk", retained)).passed, false);
});

test("focused retries address only the incorrect occurrence, even when both use the confirmed wording", async () => {
  const s = fixture();
  s.passages = deduplicatePassages([{ id: "p0", text: "Ana ve a Luis caminar y Ana decide caminar hasta casa." }], ["caminar"]);
  s.assignments.push({ ...s.assignments[0], occurrenceId: "o1" });
  const unrelated = "Friday is absent from the source.";
  const termError = "The second walk is attributed to Luis, although Ana is the one walking home.";
  const payloads = [];
  const tools = {
    run: async (_kind, payload) => {
      payloads.push(payload);
      const who = payloads.length === 1 ? "Luis" : "Ana";
      return { rows: [{ rowId: "1", translatedText: `Ana sees Luis walk, and ${who} decides to walk home on Friday.` }] };
    },
    ask: async (question, data) => {
      if (question.startsWith("Repair")) {
        assert.deepEqual(data.trial.choices.map((c) => c.problem), ["", termError]);
        return {};
      }
      if (data.attempt.startsWith("9:")) return choices(data);
      const wrongReferent = data.translations[0].translation.includes("Luis decides");
      return { choices: choices(data).choices.map((choice) => choice.occurrenceId === "o0"
        ? { ...choice, termCorrect: true, problem: unrelated }
        : { ...choice, termCorrect: !wrongReferent, problem: wrongReferent ? termError : "" }) };
    },
  };
  assert.equal((await testMeanings(s, tools)).complete, true);
  assert.deepEqual(s.testHistory.map((trial) => trial.choices.map((c) => c.passed)), [[true, false], [true, true]]);
  assert.equal(payloads.length, 2);
  const note = payloads[1].glossaryHints[0].globalNotes.find((value) => value.includes(termError));
  const guidance = JSON.parse(note.match(/\{.*\}/u)[0]);
  assert.deepEqual(guidance.occurrences.map((o) => [o.sourceStart, o.previousTermProblem]),
    [[s.passages[0].occurrences[0].start, undefined], [s.passages[0].occurrences[1].start, termError]]);
  assert(!JSON.stringify(payloads).includes(unrelated));
  await testCompleteEntry(s, tools);
  assert(!JSON.stringify(payloads.at(-1)).includes(termError));
  assert(!JSON.stringify(payloads.at(-1)).includes("move by foot"));
});

test("a saved whole-paragraph failure gets a term review of the same translation before any retry", async () => {
  for (const round of [0, 1]) {
    const s = fixture(2);
    s.rounds["8:m"] = round;
    const saved = { phase: "8", signature: meaningTrialSignature(s, "m"), rounds: 0, passed: false,
      translations: s.passages.map((p) => ({ paragraphId: p.id, source: p.text, translation: "a walk on Friday" })),
      choices: s.assignments.map((a) => ({ ...a, candidateId: "c", rendered: "walk", passed: a.paragraphId === "p0",
        problem: a.paragraphId === "p0" ? "" : "Friday is absent from the source." })) };
    s.tests["8:m"] = saved;
    s.testHistory = [structuredClone(saved)];
    const reviewed = [];
    const tools = { run: () => assert.fail("valid saved translations should be reused"),
      ask: async (question, data) => {
        assert.match(question, /^Assess EACH/);
        assert.deepEqual(data.translations, [saved.translations[1]]);
        assert(!JSON.stringify(data).includes("Friday is absent"));
        reviewed.push(...data.assignments.map((a) => a.paragraphId));
        return choices(data);
      } };
    assert.equal((await testMeanings(s, tools)).complete, true);
    assert.equal((await testMeanings(s, tools)).complete, true);
    assert.deepEqual(reviewed, ["p1"]);
    assert.equal(meaningTrialsAreCurrent(s), true);
    assert.equal(s.testHistory[0].passed, false, "keep the original review in history");
  }
});


test("focused guidance identifies the exact occurrence in numbered translation rows", async () => {
  const s = fixture(); s.generalNote = "Use world for fixed birth idioms; otherwise prefer planet.";
  s.passages = deduplicatePassages([{ id: "p0", text: "caminar y caminar" }], ["caminar"]);
  let payload;
  await translateTrial(s, { run: async (kind, value) => { payload = value; return translations(kind, value); } },
    s.passages, s.candidates, "8:m:0", [{ paragraphId: "p0", occurrenceId: "o1", meaningId: "m", preserveSourceSpelling: true }]);
  const note = payload.glossaryHints.flatMap((hint) => hint.globalNotes).find((value) => value.includes("exact source occurrences"));
  assert(note.includes('"rowId":"1"'));
  assert(note.includes('"sourceStart":10'));
  assert(note.includes('"sourceEnd":17'));
  assert(note.includes('"sourceText":"caminar"'));
  assert(note.includes('"definition":"move by foot"'));
  assert(note.includes('"preserveSourceSpelling":true'));
  assert(note.includes("The restricted candidate list applies only to these listed occurrences"));
  assert(note.includes("Other occurrences of the same source form"));
  assert(!note.includes('"paragraphId"'));
  assert(note.includes("explicit usage exceptions take precedence"));
  assert(JSON.stringify(payload.glossaryHints).includes(s.generalNote));
  await translateTrial(s, { run: async (kind, value) => { payload = value; return translations(kind, value); } },
    s.passages, s.candidates, "9:0");
  assert(!JSON.stringify(payload).includes("restricted candidate list"));
  assert(!JSON.stringify(payload).includes("move by foot"));
});


test("meaning corrections invalidate passing assessments even when the saved entry text is unchanged", async () => {
  const s = fixture(); s.meanings.push({ id: "other", definition: "Another valid meaning" });
  s.candidates[0].meaningIds.push("other"); let translated = 0;
  const tools = { run: async (kind, payload) => { translated++; return translations(kind, payload); },
    ask: async (_question, data) => choices(data) };
  await testCompleteEntry(s, tools);
  const draft = buildStudioDraft(s);
  assert.equal(finalUsage(s).c.occurrences, 1);
  await reviseAssignment(s, "p0", "o0", "other");
  assert.deepEqual(buildStudioDraft(s), draft);
  assert.equal(finalUsage(s).c.occurrences, 0);
  await testCompleteEntry(s, tools);
  assert.equal(translated, 2); assert.equal(finalUsage(s).c.occurrences, 1);
  assert.equal(s.tests["9:0"].assignmentRevision, 1);
});

test("adding a recovered example invalidates a passing batch even when its glossary entry is unchanged", async () => {
  const s = fixture(); const batches = [];
  const tools = { run: async (kind, payload) => { batches.push(payload.rows.length); return translations(kind, payload); },
    ask: async (_question, data) => choices(data) };
  await testCompleteEntry(s, tools);
  const draft = buildStudioDraft(s);
  s.passages.push(...deduplicatePassages([{ id: "p1", text: "caminar de nuevo", recovered: true }], ["caminar"]));
  s.assignments.push({ paragraphId: "p1", occurrenceId: "o0", meaningId: "m" });
  assert.deepEqual(buildStudioDraft(s), draft);
  assert.equal(finalUsage(s).c.occurrences, 0);
  const result = await testCompleteEntry(s, tools);
  assert.deepEqual(batches, [1, 2]);
  assert.equal(result.occurrences, 2); assert.equal(s.tests["9:0"].choices.length, 2);
  assert.equal(finalUsage(s).c.occurrences, 2);
});

test("editing a meaning definition invalidates focused trials without changing candidate notes", async () => {
  const s = fixture(); let translated = 0;
  const tools = { run: async (kind, payload) => { translated++; return translations(kind, payload); },
    ask: async (_question, data) => choices(data) };
  await testMeanings(s, tools);
  s.meanings[0].definition = "Move leisurely on foot";
  await testMeanings(s, tools);
  assert.equal(translated, 2);
});


test("trial glossary hints exactly match the saved entry's combined variant notes and footnotes", async () => {
  const { buildEditorGlossaryModel, buildEditorAiTranslationGlossaryHints } = await import("./editor-glossary-highlighting.js");
  const s = fixture(); s.generalNote = "Shared guidance"; s.footnote = "Verified source citation";
  s.candidates[0].note = "First condition";
  s.candidates.push({ ...s.candidates[0], id: "duplicate", note: "Second condition" });
  const saved = buildEditorGlossaryModel({ ...s.scope, terms: [{ termId: "original", ...buildStudioDraft(s) }] });
  const trial = trialGlossary(s, s.candidates);
  const hints = (model) => buildEditorAiTranslationGlossaryHints(s.passages[0].text, "es", "en", model);
  assert.deepEqual(hints(trial), hints(saved));
  assert(JSON.stringify(hints(trial)).includes("Verified source citation"));
  assert(JSON.stringify(hints(trial)).includes("First condition; Second condition"));
});

test("a translator upgrade rechecks complete-entry results and changes translation cache inputs", async () => {
  const s = fixture(); s.translationRuntimeVersion = "0.8.116"; const payloads = [];
  const tools = { run: async (kind, payload) => { payloads.push(payload); return translations(kind, payload); },
    ask: async (_question, data) => choices(data) };
  await testCompleteEntry(s, tools);
  const draft = buildStudioDraft(s);
  assert.equal(finalUsage(s).c.occurrences, 1);
  s.translationRuntimeVersion = "0.8.125";
  assert.deepEqual(buildStudioDraft(s), draft);
  assert.equal(finalUsage(s).c.occurrences, 0);
  await testCompleteEntry(s, tools);
  assert.equal(payloads.length, 2);
  assert.equal(payloads[0].researchRuntimeVersion, "0.8.116");
  assert.equal(payloads[1].researchRuntimeVersion, "0.8.125");
  assert.equal(payloads[1].researchContractVersion, 3);
  assert.equal(finalUsage(s).c.occurrences, 1);
});

test("focused assessment batches full paragraphs and repairs only complete failed contexts without internal signatures", async () => {
  const s = fixture(16); let first = true; let repair;
  s.passages[0].text += " complete original context".repeat(1000);
  await testMeanings(s, { run: translations, ask: async (question, data) => {
    if (question.startsWith("Assess")) {
      assert(data.translations.length <= 15);
      return { choices: choices(data).choices.map((choice) => ({ ...choice,
        termCorrect: !(first && choice.paragraphId === "p0"),
        problem: first && choice.paragraphId === "p0" ? "The term has the wrong grammatical number." : "" })) };
    }
    repair = data; first = false; return { confirmIds: [], notes: [] };
  } });
  assert.equal(repair.trial.signature, undefined);
  assert.deepEqual(repair.trial.translations.map((p) => p.paragraphId), ["p0"]);
  assert.equal(repair.trial.translations[0].source, s.passages[0].text);
  assert.deepEqual(repair.trial.summary, { occurrences: 16, paragraphs: 16, passed: 15, failed: 1 });
  assert.equal(s.testHistory[0].translations.length, 16);
});

test("only a human-approved source-spelling mention can pass without a target candidate and it is not target usage", async () => {
  const s = fixture();
  s.passages = deduplicatePassages([{ id: "p0", text: "caminar, escrito caminar" }], ["caminar"]);
  s.assignments.push({ ...s.assignments[0], occurrenceId: "o1" });
  s.steps["4.6"] = { approved: structuredClone({ meanings: s.meanings, assignments: s.assignments }) };
  const tools = { run: async (_kind, payload) => {
    assert(!JSON.stringify(payload).includes("preserveSourceSpelling"), "complete-entry translators receive only production hints");
    return { rows: payload.rows.map((r) => ({ rowId: r.rowId, translatedText: "walk, spelled caminar" })) };
  },
    ask: async (_question, data) => ({ choices: data.assignments.map((a) => ({ ...a, candidateId: a.occurrenceId === "o0" ? "c" : null,
      rendered: a.occurrenceId === "o0" ? "walk" : "caminar", preservedSourceSpelling: true, termCorrect: true, problem: "" })) }) };
  const unapproved = await assessTrial(s, tools, [{ paragraphId: "p0", translation: "walk, spelled caminar" }], s.assignments, s.candidates, "9:0");
  assert.equal(unapproved.passed, false);
  assert.equal(unapproved.choices[1].preservedSourceSpelling, false);
  await reviseAssignment(s, "p0", "o1", "m", true);
  assert.equal(s.steps["4.6"].approved.assignments[1].preserveSourceSpelling, true);
  await testCompleteEntry(s, tools);
  assert.equal(s.tests["9:0"].passed, true);
  assert.deepEqual(finalUsage(s).c, { occurrences: 1, paragraphs: 1 });
  await reviseAssignment(s, "p0", "o1", "m", false);
  assert.equal(finalUsage(s).c.occurrences, 0);
});

test("a retained source spelling requires an exact distinct span and cannot excuse a mistranslation", async () => {
  const s = fixture(); s.assignments[0].preserveSourceSpelling = true;
  const check = (translation, rendered = "caminar", problem = "") => assessTrial(s,
    { ask: async (_q, data) => ({ choices: data.assignments.map((a) => ({ ...a, candidateId: null, rendered, termCorrect: !problem, problem })) }) },
    [{ paragraphId: "p0", translation }], s.assignments, s.candidates, "9:0");
  assert.equal((await check("walk")).passed, false);
  assert.equal((await check("CAMINAR")).passed, false);
  assert.equal((await check("caminar", "caminar", "Wrong explanation of the spelling")).passed, false);
  assert.equal((await check("caminar")).passed, true);
  s.assignments.push({ ...s.assignments[0], occurrenceId: "o1" });
  s.passages = deduplicatePassages([{ id: "p0", text: "caminar caminar" }], ["caminar"]);
  const duplicate = await check("caminar");
  assert.equal(duplicate.passed, false);
  assert.equal(duplicate.choices.filter((c) => c.passed).length, 1);
});

test("focused retries retain fully passing paragraphs only while all research inputs stay unchanged", async () => {
  const s = fixture(16); const batches = []; const activities = []; let fail = true;
  const tools = { run: async (kind, payload) => { batches.push(payload.rows.length); return translations(kind, payload); },
    ask: async (q, data, _shape, activity) => {
      if (q.startsWith("Assess")) {
        activities.push(activity);
        assert(q.includes("Do not reconstruct missing source context"));
        return { choices: choices(data).choices.map((choice) => ({ ...choice,
          termCorrect: !(fail && choice.paragraphId === "p0"),
          problem: fail && choice.paragraphId === "p0" ? "The translated term has the wrong person." : "" })) };
      }
      fail = false; return { confirmIds: [], notes: [] };
    } };
  await testMeanings(s, tools);
  assert.deepEqual(batches, [15, 1, 1]);
  assert(activities[0].includes("paragraphs 1–15 of 16"));
  assert(activities[1].includes("paragraphs 16–16 of 16"));
  assert.equal(s.tests["8:m"].translations.length, 16);
  assert.equal(s.tests["8:m"].choices.length, 16);
  assert.equal(s.tests["8:m"].retainedPassingParagraphs, 15);
  assert.equal(s.testHistory[0].passed, false);
  s.candidates[0].note = "Changed selection condition";
  await testMeanings(s, tools);
  assert.deepEqual(batches.slice(-2).sort((a, b) => a - b), [1, 15]);
  assert.equal(s.tests["8:m"].retainedPassingParagraphs, 0);
  s.translationRuntimeVersion = "0.8.125";
  await testMeanings(s, tools);
  assert.deepEqual(batches.slice(-2).sort((a, b) => a - b), [1, 15]);
});

test("nested Vietnamese target forms use the shared longest-match policy and cannot count one phrase twice", async () => {
  const s = fixture(); s.scope.targetLanguage = { code: "vi", name: "Vietnamese" };
  s.passages = deduplicatePassages([{ id: "p0", text: "caminar y caminar" }], ["caminar"]);
  s.assignments.push({ ...s.assignments[0], occurrenceId: "o1" });
  s.candidates = [{ id: "short", text: "cõi", meaningIds: ["m"], confirmed: true },
    { id: "long", text: "cõi giới", meaningIds: ["m"], confirmed: true }];
  const tools = { ask: async (_q, data) => ({ choices: data.assignments.map((a, i) => ({ ...a,
    candidateId: i ? "long" : "short", rendered: i ? "cõi giới" : "cõi", termCorrect: true, problem: "" })) }) };
  const check = (translation) => assessTrial(s, tools, [{ paragraphId: "p0", translation }], s.assignments, s.candidates, "9:0");
  const one = await check("cõi giới");
  assert.equal(one.passed, false);
  assert.equal(one.choices[0].passed, false);
  assert.equal(one.choices[1].passed, true);
  assert.equal((await check("cõi giới và cõi")).passed, true);
});

test("a retained source mention cannot overlap a translated target phrase", async () => {
  const s = fixture(); s.forms = [{ text: "Hasnamuss" }];
  s.passages = deduplicatePassages([{ id: "p0", text: "Hasnamuss Hasnamuss" }], ["Hasnamuss"]);
  s.assignments = [{ paragraphId: "p0", occurrenceId: "o0", meaningId: "m", preserveSourceSpelling: true },
    { paragraphId: "p0", occurrenceId: "o1", meaningId: "m" }];
  s.candidates[0].text = "Hasnamuss element";
  const result = await assessTrial(s, { ask: async (_q, data) => ({ choices: data.assignments.map((a, i) => ({ ...a,
    candidateId: i ? "c" : null, rendered: i ? "Hasnamuss element" : "Hasnamuss", termCorrect: true, problem: "" })) }) },
  [{ paragraphId: "p0", translation: "Hasnamuss element" }], s.assignments, s.candidates, "9:0");
  assert.equal(result.passed, false);
  assert.equal(result.choices.filter((choice) => choice.passed).length, 1);
});

test("several failing batches are repaired together without intermediate entry versions or repeated repair calls", async () => {
  const s = fixture(31); const notesSeen = []; const repairInputs = []; const rows = [];
  s.candidates[0].note = "Initial guidance";
  s.passages[15].contextBefore = ["Source evidence for the second usage"];
  await testCompleteEntry(s, {
    run: async (kind, payload) => { notesSeen.push(s.candidates[0].note); rows.push(payload.rows.length); return translations(kind, payload); },
    ask: async (question, data) => {
      if (question.startsWith("Assess")) return { choices: choices(data).choices.map((choice) => {
        const missing = s.candidates[0].note === "Initial guidance" && ["p15", "p30"].includes(choice.paragraphId);
        return { ...choice, termCorrect: !missing, problem: missing ? "Selection condition missing" : "" };
      }) };
      repairInputs.push(data);
      assert.equal(s.candidates[0].note, "Initial guidance", "shared notes stay frozen throughout the first pass");
      assert.deepEqual(data.trial.translations.map((p) => p.paragraphId), ["p15", "p30"]);
      assert.deepEqual(data.failedBatches.map((batch) => batch.batch), [2, 3]);
      assert.deepEqual(data.trial.sourceContexts, [{ paragraphId: "p15", before: ["Source evidence for the second usage"], after: [] }]);
      return { order: ["c"], notes: [{ candidateId: "c", note: "Guidance coordinated for both usages" }] };
    },
  });
  assert.equal(repairInputs.length, 1);
  assert.deepEqual(rows, [15, 15, 1, 15, 15, 1]);
  assert.deepEqual(notesSeen, ["Initial guidance", "Initial guidance", "Initial guidance", ...Array(3).fill("Guidance coordinated for both usages")]);
  assert.equal(s.rounds["9:0"] ?? 0, 0); assert.equal(s.rounds["9:15"], 1); assert.equal(s.rounds["9:30"], 1);
  assert.equal(entryTrialsAreCurrent(s), true);
  assert.equal(new Set(Object.values(s.tests).filter((trial) => trial.phase === "9").map((trial) => trial.signature)).size, 1);
  assert.equal(finalUsage(s).c.occurrences, 31);
});

test("a saved pass without activity receipts recovers verified results and excludes a batch with stale source evidence", async () => {
  const s = fixture(16);
  await testCompleteEntry(s, { run: translations, ask: async (_question, data) => choices(data) });
  delete s.entryValidation.passes; delete s.activitySteps; s.testHistory = [];
  s.tests["9:15"].batchSignature = "older source evidence";
  await restoreStudioPassScores(s, () => assert.fail("no history read needed"));
  const restored = s.entryValidation.passes[s.entryValidation.pass];
  assert.equal(restored.expected, 16);
  assert.deepEqual(Object.keys(restored.batches), ["0"]);
  assert.equal(studioPassScore(restored).passed, 15);
});

test("resume before coordinated repair reuses completed failures as well as completed passes", async () => {
  const s = fixture(16); let translationsMade = 0; let shouldPause = true;
  const tools = { run: async (...args) => { translationsMade++; return translations(...args); },
    ask: async (question, data) => {
      if (question.startsWith("Assess")) return choices(data, data.assignments[0].paragraphId === "p15" && !s.candidates[0].note ? "Needs note" : "");
      if (shouldPause) throw new Error("Stopped before repair");
      return { order: ["c"], notes: [{ candidateId: "c", note: "Improved selection" }] };
    } };
  await assert.rejects(testCompleteEntry(s, tools), /Stopped before repair/);
  assert.equal(translationsMade, 2);
  shouldPause = false;
  await testCompleteEntry(s, tools);
  assert.equal(translationsMade, 4, "only the updated-entry pass translates again");
  const passes = s.entryValidation.passes;
  assert.deepEqual(Object.values(passes).map((p) => Object.values(p.batches).map((b) => [b.passed, b.checked])),
    [[[15, 15], [0, 1]], [[15, 15], [1, 1]]]);
  assert.match(passes[2].reason, /Revised 1 usage note/u);
  assert.equal(entryTrialsAreCurrent(s), true);
});

test("a local occurrence correction does not invalidate other unchanged batches via the global revision", async () => {
  const s = fixture(31); const batches = [];
  Object.assign(s.meanings[0], { unused: false, splitOff: false });
  s.meanings.push({ id: "other", definition: "Another valid meaning", unused: false, splitOff: false });
  for (const assignment of s.assignments) assignment.entryId = "original";
  s.assignments[1].meaningId = "other"; s.candidates[0].meaningIds.push("other");
  const tools = { run: async (kind, payload) => { batches.push(payload.rows.length); return translations(kind, payload); }, ask: async (_q, data) => choices(data) };
  await testCompleteEntry(s, tools);
  await reviseAssignment(s, "p30", "o0", "other");
  assert.equal(entryTrialsAreCurrent(s), false);
  assert.equal(finalUsage(s).c.occurrences, 30, "only the corrected batch loses its verdict");
  await testCompleteEntry(s, tools);
  assert.deepEqual(batches, [15, 15, 1, 1]);
  const progress = s.entryValidation.passes[s.entryValidation.pass];
  assert.deepEqual(Object.values(progress.batches).map((b) => Boolean(b.reused)), [true, true, false]);
  assert.match(progress.reason, /assigned meanings changed/u);
  assert.equal(finalUsage(s).c.occurrences, 31);
  s.assignmentRevision++;
  assert.equal(entryTrialsAreCurrent(s), true, "the counter itself is provenance, not changed research input");
  await testCompleteEntry(s, tools); assert.equal(batches.length, 4);
});

test("coordinated repair evidence uses whole bounded paragraphs and applies no partial edits after a failed group", async () => {
  const s = fixture(16); s.entryValidation = { pass: 0, bootstrapPending: false };
  for (const p of s.passages) p.text += " full source context".repeat(7000);
  let groups = 0;
  await assert.rejects(testCompleteEntry(s, {
    run: translations,
    ask: async (question, data) => {
      if (question.startsWith("Assess")) return choices(data, "Missing guidance");
      groups++;
      assert(JSON.stringify(data).length < 400000);
      assert(data.trial.translations.every((p) => p.source === s.passages.find((source) => source.id === p.paragraphId).text));
      if (groups === 2) throw new Error("Second repair group failed");
      return { order: ["c"], notes: [{ candidateId: "c", note: "Staged condition" }], researchSummary: "Staged report explanation" };
    },
  }), /Second repair group failed/);
  assert.equal(groups, 2);
  assert.equal(s.candidates[0].note, undefined);
  assert.deepEqual(s.reports, {}, "a failed repair group must not commit partial report explanations");
  assert.equal(s.rounds["9:0"] ?? 0, 0);
  assert.equal(s.rounds["9:15"] ?? 0, 0);
});

test("a first-batch smoke failure stops for review before spending calls on the remaining sample", async () => {
  const s = fixture(31); const batches = [];
  const result = await testCompleteEntry(s, { run: async (kind, payload) => { batches.push(payload.rows.length); return translations(kind, payload); },
    ask: async (question, data) => question.startsWith("Assess") ? choices(data, "Systemic selection failure") : { order: ["c"], notes: [] } });
  assert.equal(result.pending, true);
  assert.deepEqual(batches, [15, 15, 15, 15]);
  assert.deepEqual(s.pendingDecision.keys, ["9:0"]);
  assert.equal(s.rounds["9:0"], 3);
  assert.equal(s.tests["9:15"], undefined);
});

test("a stable pass pauses together for failed batches at their three-round limit without another repair call", async () => {
  const s = fixture(31); s.entryValidation = { pass: 0, bootstrapPending: false };
  s.rounds["9:15"] = 3; s.rounds["9:30"] = 3;
  let repairs = 0;
  const result = await testCompleteEntry(s, { run: translations, ask: async (question, data) => {
    if (question.startsWith("Assess")) return choices(data, data.assignments[0].paragraphId === "p0" ? "" : "Selection problem");
    repairs++; return { order: ["c"], notes: [] };
  } });
  assert.equal(result.pending, true);
  assert.deepEqual(s.pendingDecision.keys, ["9:15", "9:30"]);
  assert.match(s.pendingDecision.report, /Batches 2, 3/);
  assert.equal(repairs, 0);
  assert.equal(s.entryValidation.phase, "awaiting-review");
});

// Each repair writes the next note version; the assessment fails more occurrences for worse versions.
const worseningRepairs = (failuresByNote) => {
  let version = 0;
  return { run: translations, ask: async (question, data) => {
    if (!question.startsWith("Assess")) return { order: ["c"], notes: [{ candidateId: "c", note: `v${++version}` }] };
    const failed = failuresByNote[data.candidates[0].note ?? ""];
    return { choices: data.assignments.map((a, i) => ({ ...a, candidateId: "c", rendered: "walk", termCorrect: i >= failed, problem: i < failed ? "wrong meaning" : "" })) };
  } };
};

test("when repairs make the entry worse, the repair limit restores the best tested entry and its results", async () => {
  const s = fixture(3);
  const result = await testCompleteEntry(s, worseningRepairs({ "": 2, v1: 1, v2: 2, v3: 3 }));
  assert.equal(result.pending, true); assert.equal(s.rounds["9:0"], 3);
  assert.equal(s.candidates[0].note, "v1");
  assert.equal(s.tests["9:0"].choices.filter((choice) => !choice.passed).length, 1);
  assert.equal(s.tests["9:0"].signature, stableSignature(buildStudioDraft(s)), "the restored results belong to the restored entry");
  assert.match(s.pendingDecision.report, /^Repairs after validation pass 2 made the results worse, so the entry from that pass has been restored \(2 of 3 occurrences passed\)\. Batch 1 still has failures/u);
  assert.deepEqual(s.pendingDecision.keys, ["9:0"]);
  assert.equal(s.testHistory.length, 4, "every tested version stays in the history");
});

test("the latest entry stays when no earlier version did better, and a human edit resets the comparison", async () => {
  const s = fixture(3);
  await testCompleteEntry(s, worseningRepairs({ "": 3, v1: 2, v2: 2, v3: 1 }));
  assert.equal(s.candidates[0].note, "v3");
  assert.doesNotMatch(s.pendingDecision.report, /restored/u);
  const edited = fixture(3);
  await assert.rejects(testCompleteEntry(edited, { run: translations, ask: async (question, data) => {
    if (question.startsWith("Assess")) return { choices: data.assignments.map((a, i) => ({ ...a, candidateId: "c", rendered: "walk", termCorrect: i >= 1, problem: i < 1 ? "wrong meaning" : "" })) };
    throw new Error("paused before repair");
  } }), /paused before repair/);
  assert.equal(edited.entryValidation.best.failed, 1);
  edited.candidates[0].note = "Human guidance";
  await testCompleteEntry(edited, worseningRepairs({ "Human guidance": 3, v1: 3, v2: 3, v3: 3 }));
  assert.equal(edited.candidates[0].note, "v3", "the pre-edit entry is never restored over the human edit");
});

test("a coordinated repair replaces shared target notes consistently instead of appending obsolete duplicate guidance", async () => {
  const s = fixture(); s.candidates[0].note = "Older first condition";
  s.candidates.push({ ...s.candidates[0], id: "duplicate", note: "Obsolete conflicting condition" });
  await testCompleteEntry(s, { run: translations, ask: async (question, data) => {
    if (question.startsWith("Assess")) return choices(data, s.candidates.some((candidate) => candidate.note.includes("Obsolete")) ? "Conflicting target guidance" : "");
    return { order: ["c", "duplicate"], notes: [{ candidateId: "c", note: "Complete shared condition for walking" }] };
  } });
  assert(s.candidates.every((candidate) => candidate.note === "Complete shared condition for walking"));
  assert.deepEqual(buildStudioDraft(s).targetVariantNotes, ["Complete shared condition for walking"]);
  assert.equal(s.rounds["9:0"], 1);
});
test("approved candidate previews are assessed once without retranslating unchanged input", async () => {
  for (const edit of ["none", "notes", "source context", "replacement"]) {
    const s = fixture(); let translated = 0; let assessed = 0;
    const tools = {
      run: async (_kind, payload) => { translated += 1; return { rows: payload.rows.map((row) => ({ rowId: row.rowId, translatedText: translated === 1 ? "walk" : "walked" })) }; },
      ask: async (question, data) => {
        if (question.startsWith("Assess")) {
          assessed += 1;
          return { choices: data.assignments.map((a) => ({ ...a, candidateId: assessed === 1 ? "c" : s.candidates.find((c) => c.text === "walked").id,
            rendered: assessed === 1 ? "walk" : "walked", termCorrect: assessed !== 1, problem: assessed === 1 ? "A past-tense form is needed." : "" })) };
        }
        return { newForms: [{ text: "walked", note: "Past tense." }] };
      },
    };
    assert.equal((await testMeanings(s, tools)).pending, true);
    assert.equal(translated, 2);
    for (const c of s.candidates) if (c.temporary) c.temporary = false;
    if (edit === "notes") s.generalNote = "New selection instruction.";
    if (edit === "source context") s.passages[0].contextBefore = ["A new neighboring paragraph."];
    if (edit === "replacement") s.candidates.at(-1).note = "Human-supplied replacement usage.";
    s.pendingDecision = null;
    assert.equal((await testMeanings(s, tools)).complete, true);
    assert.equal(assessed, 2, "preview must receive an independent assessment");
    assert.equal(translated, edit === "none" ? 2 : 3, edit);
    assert.equal(s.tests["8:m"].reusedPreviewParagraphs, edit === "none" ? 1 : 0);
  }
});

test("focused batches run at most two at once and keep all source and occurrence ordering", async () => {
  const s = fixture(31); let translating = 0; let reviewing = 0; let peakTranslation = 0; let peakReview = 0;
  await testMeanings(s, {
    run: async (kind, payload) => {
      translating += 1; peakTranslation = Math.max(peakTranslation, translating);
      await Promise.resolve(); await Promise.resolve(); translating -= 1;
      return translations(kind, payload);
    },
    ask: async (_question, data) => {
      reviewing += 1; peakReview = Math.max(peakReview, reviewing);
      await Promise.resolve(); await Promise.resolve(); reviewing -= 1;
      return choices(data);
    },
  });
  assert.equal(peakTranslation, 2); assert.equal(peakReview, 2);
  assert.equal(s.tests["8:m"].passed, true);
  assert.deepEqual(s.tests["8:m"].translations.map((p) => p.paragraphId), s.passages.map((p) => p.id));
  assert.deepEqual(s.tests["8:m"].choices.map((p) => p.paragraphId), s.assignments.map((p) => p.paragraphId));
});

test("a failed focused batch waits for its sibling, stops new paid work and retains the correct Retry signature", async () => {
  const s = fixture(46); let calls = 0; let releaseSibling; let signalBoth;
  const both = new Promise((resolve) => { signalBoth = resolve; });
  const sibling = new Promise((resolve) => { releaseSibling = resolve; });
  let settled = false;
  const running = testMeanings(s, {
    run: async (kind, payload) => {
      calls += 1;
      if (calls === 1) {
        await both;
        const error = new Error("First batch failed"); error.studioToolSignature = "sha256:failed-batch"; throw error;
      }
      signalBoth(); await sibling; return translations(kind, payload);
    }, ask: async (_question, data) => choices(data),
  }).finally(() => { settled = true; });
  const rejected = assert.rejects(running, /First batch failed/);
  await both; await Promise.resolve(); await Promise.resolve();
  assert.equal(settled, false, "in-flight work must settle before stage exits");
  releaseSibling(); await rejected;
  assert.equal(calls, 2, "later batches must not start after a failure");
  assert.equal(s.lastToolSignature, "sha256:failed-batch");
});

test("entry smoke test finishes before two independent stable-entry batches overlap", async () => {
  const s = fixture(46); let smokeReviewed = false; let active = 0; let peak = 0;
  await testCompleteEntry(s, {
    run: async (kind, payload) => {
      if (payload.rows[0].sourceText !== "caminar 0") assert.equal(smokeReviewed, true);
      active += 1; peak = Math.max(peak, active);
      await Promise.resolve(); await Promise.resolve(); active -= 1;
      return translations(kind, payload);
    },
    ask: async (_question, data) => {
      await Promise.resolve();
      if (data.assignments[0].paragraphId === "p0") smokeReviewed = true;
      return choices(data);
    },
  });
  assert.equal(peak, 2);
  assert.equal(entryTrialsAreCurrent(s), true);
  assert.equal(finalUsage(s).c.occurrences, 46);
});

test("entry assessment receives decision fields and compact attempt metadata while preserved trials keep the full draft", async () => {
  const s = fixture(); s.generalNote = "Human selection guidance ".repeat(30);
  s.meanings[0].grammar = "verb"; s.meanings[0].evidence = "Archived source proof ".repeat(1000);
  s.candidates[0].spellingEvidence = "Archived spelling proof ".repeat(1000);
  let request; let review;
  await testCompleteEntry(s, {
    run: async (kind, payload) => { request = payload; return translations(kind, payload); },
    ask: async (question, data) => { assert.match(question, /Unrelated wording elsewhere/); review = data; return choices(data); },
  });
  assert.match(request.researchAttempt, /^9:sha256:[a-f0-9]{64}$/u);
  assert.equal(request.researchAttempt, review.attempt);
  assert.deepEqual(review.meanings, [{ id: "m", definition: "move by foot", grammar: "verb" }]);
  assert.equal(review.candidates[0].note, s.candidates[0].note);
  assert.equal(review.generalNote, s.generalNote);
  assert(!JSON.stringify(review).includes("Archived source proof"));
  assert(!JSON.stringify(review).includes("Archived spelling proof"));
  assert(s.tests["9:0"].signature.includes(s.generalNote.trim()));
  assert.equal(s.meanings[0].evidence.length, "Archived source proof ".repeat(1000).length);
});

test("focused repairs retain report explanations while sending only the repaired shared usage rule", async () => {
  const s = fixture();
  s.candidates.push({ ...s.candidates[0], id: "duplicate", note: "Obsolete essay" });
  let assessments = 0; const payloads = [];
  await testMeanings(s, { run: async (_kind, payload) => { payloads.push(payload); return translations(_kind, payload); },
    ask: async (question, data, shape) => {
      if (question.startsWith("Assess")) return choices(data, assessments++ === 0 ? "Wrong referent" : "");
      assert(question.includes("longer note ONLY"));
      assert(question.includes("replace or simplify"));
      assert(shape.includes("researchSummary"));
      return { confirmIds: [], notes: [{ candidateId: "c", note: "Use for movement on foot." }],
        researchSummary: "Report-only explanation of the wrong referent and its evidence." };
    } });
  assert(s.candidates.every((c) => c.note === "Use for movement on foot."));
  assert.match(s.reports["8:m:1:usage-notes"].summary, /Report-only explanation/);
  assert(payloads.length >= 2);
  assert(!JSON.stringify(payloads).includes("Report-only explanation"));
  assert(!JSON.stringify(payloads.at(-1)).includes("Obsolete essay"));
});

test("complete-entry repairs keep their rationale in the report rather than the translation payload", async () => {
  const s = fixture(); let assessments = 0; const payloads = [];
  await testCompleteEntry(s, { run: async (_kind, payload) => { payloads.push(payload); return translations(_kind, payload); },
    ask: async (question, data, shape) => {
      if (question.startsWith("Assess")) return choices(data, assessments++ === 0 ? "Wrong sense" : "");
      assert(question.includes("longer note ONLY"));
      assert(shape.includes("longNoteReason"));
      return { order: ["c"], notes: [{ candidateId: "c", note: "Use for movement on foot." }],
        researchSummary: "Report-only evidence for the corrected sense selection." };
    } });
  assert.equal(s.candidates[0].note, "Use for movement on foot.");
  assert(Object.values(s.reports).some((r) => r.kind === "usage-notes" && r.summary.includes("Report-only evidence")));
  assert(!JSON.stringify(payloads).includes("Report-only evidence"));
});

test("focused shortening sees and preserves other meanings that share the same visible target", async () => {
  const s = fixture(); s.meanings.push({ id: "other", definition: "A separate figurative sense" });
  s.candidates.push({ ...s.candidates[0], id: "other-c", meaningIds: ["other"], note: "Also allowed for the figurative sense." });
  let requests = 0;
  await assert.rejects(testMeanings(s, {
    run: async (...args) => { if (requests++) throw new Error("Stop after checking repair input"); return translations(...args); },
    ask: async (question, data) => {
      if (question.startsWith("Assess")) return choices(data, "Wrong selection");
      assert.deepEqual(data.sharedUsage.meanings.map((m) => m.id), ["other"]);
      assert.equal(data.sharedUsage.candidates[0].note, "Also allowed for the figurative sense.");
      assert(question.includes("Preserve the other meanings and selection conditions in sharedUsage"));
      return { notes: [{ candidateId: "c", note: "Movement on foot; also the established figurative sense." }],
        researchSummary: "Both meanings need the same shared target rule." };
    },
  }), /Stop after checking repair input/);
  assert(s.candidates.every((c) => c.note === "Movement on foot; also the established figurative sense."));
});

test("accepted translations and ignored paragraphs settle an entry batch without a repair round", async () => {
  const s = fixture(2);
  s.acceptedTranslations = { "p0:o0": ["walk"] };
  s.ignoredTestParagraphIds = ["p1"];
  let asks = 0;
  const result = await testCompleteEntry(s, { run: translations, ask: async (_q, data) => { asks += 1; return choices(data, "The reviewer disagrees"); } });
  assert.equal(result.complete, true);
  assert.equal(asks, 1, "only the assessment ran");
  assert.deepEqual(s.tests["9:0"].choices.map((c) => [c.override, c.reviewerPassed, c.problem]),
    [["accepted", false, "The reviewer disagrees"], ["ignored", false, "The reviewer disagrees"]]);
  assert.deepEqual(finalUsage(s), { c: { occurrences: 1, paragraphs: 1 } });
});
