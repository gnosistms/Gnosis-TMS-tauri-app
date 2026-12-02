import { currentEntryBatches, reusableEntryTrial } from "./glossary-research-studio-workflow.js";

// Scores come from the final occurrence grader, after the target wording and span checks.
export const STUDIO_UNCONFIRMED_RENDERING = "The wording used is not a confirmed translation for this meaning";
export const STUDIO_MISSING_TARGET_SPAN = "Confirmed target form is not present at a distinct target span";
export const STUDIO_UNQUOTED_RENDERING = "The quoted rendering does not identify the confirmed target form";
export const STUDIO_SPELLING_NOT_RETAINED = "The human-approved source spelling must be retained verbatim at a distinct span";
export const STUDIO_UNVERIFIED_WORDING = "The reviewer’s wording could not be located at a distinct target span";
export const STUDIO_GRADER_PROBLEMS = [STUDIO_UNCONFIRMED_RENDERING, STUDIO_MISSING_TARGET_SPAN, STUDIO_UNQUOTED_RENDERING, STUDIO_SPELLING_NOT_RETAINED, STUDIO_UNVERIFIED_WORDING];

export function studioEntryFindingKind(choice) {
  if (choice.termCorrect === false) return "meaning";
  if (choice.problem === STUDIO_UNCONFIRMED_RENDERING) return "wording";
  if (STUDIO_GRADER_PROBLEMS.includes(choice.problem)) return "span";
  return choice.termCorrect === true ? "guidance" : "meaning";
}

const emptyScore = () => ({ checked: 0, passed: 0, meaning: 0, wording: 0, span: 0, guidance: 0, ignored: 0 });

export function studioBatchScore(trial) {
  const score = emptyScore();
  for (const choice of trial.choices) {
    score.checked++;
    const kind = choice.override === "ignored" ? "ignored" : choice.passed ? "passed" : studioEntryFindingKind(choice);
    score[kind]++;
  }
  return score;
}

export function studioPassScore(pass) {
  const total = emptyScore();
  for (const batch of Object.values(pass.batches)) {
    for (const key of Object.keys(total)) total[key] += batch[key];
  }
  return total;
}

function readSignature(signature) {
  try { return JSON.parse(signature); } catch { return null; }
}

function studioPassReason(before, after) {
  if (!before) return "";
  if (before === after) return "Rechecking the same glossary entry.";
  const a = readSignature(before); const b = readSignature(after);
  if (!Array.isArray(a?.targetTerms) || !Array.isArray(b?.targetTerms)) return "The glossary entry changed.";
  const changes = [];
  const added = b.targetTerms.filter((term) => !a.targetTerms.includes(term));
  const removed = a.targetTerms.filter((term) => !b.targetTerms.includes(term));
  for (const [terms, verb] of [[added, "Added"], [removed, "Removed"]]) {
    if (terms.length) changes.push(terms.length < 3 ? `${verb} ${terms.map((term) => `“${term}”`).join(" and ")}`
      : `${verb} ${terms.length} approved translations`);
  }
  const common = a.targetTerms.filter((term) => b.targetTerms.includes(term));
  const reordered = b.targetTerms.filter((term) => a.targetTerms.includes(term));
  const notes = common.filter((term) => a.targetVariantNotes?.[a.targetTerms.indexOf(term)] !== b.targetVariantNotes?.[b.targetTerms.indexOf(term)]);
  if (notes.length) changes.push(`Revised ${notes.length} usage ${notes.length === 1 ? "note" : "notes"}`);
  if (common.some((term, i) => term !== reordered[i])) changes.push("Changed translation preference order");
  return changes.length ? `${changes.join(". ")}. Rechecking the shared entry across batches.` : "The shared glossary entry changed. Rechecking it across batches.";
}

export function startStudioPass(study, pass, previousInput, signature, expected, batchCount) {
  const validation = study.entryValidation;
  const passes = validation.passes ??= {};
  const existing = passes[pass];
  if (existing) { Object.assign(existing, { expected, batchCount }); return existing; }
  const previous = readSignature(previousInput);
  const input = readSignature(validation.input);
  let reason = studioPassReason(previous?.signature, signature);
  if (previous?.signature === signature) {
    if (input?.assignmentRevision !== previous.assignmentRevision || JSON.stringify(input?.batches) !== JSON.stringify(previous.batches)) {
      reason = "The sample or assigned meanings changed.";
    } else if (JSON.stringify(input?.rounds) !== JSON.stringify(previous.rounds)) {
      reason = "Retesting batches with unresolved findings. Passing batches can reuse their saved results.";
    }
  }
  const row = { reason: pass === 1 ? "First test of the complete glossary entry." : reason, expected, batchCount, batches: {} };
  passes[pass] = row;
  return row;
}

// Current verdicts can change when the researcher accepts a translation or regrades
// existing wording. Earlier passes keep the score recorded at their own checkpoint.
export function studioValidationPasses(study) {
  const validation = study.entryValidation;
  if (!validation?.pass) return {};
  const rows = validation.passes ?? {};
  const input = readSignature(validation.input);
  const saved = rows[validation.pass];
  const current = { ...saved, batchCount: saved?.batchCount ?? (input?.batches && Math.ceil(input.batches.length / 15)), batches: { ...saved?.batches } };
  for (const [key, trial] of Object.entries(study.tests ?? {})) {
    const index = key.slice(2);
    if (!/^9:\d+$/u.test(key) || !input?.signature || trial.signature !== input.signature || !Array.isArray(trial.choices)) continue;
    if (rows[validation.pass] && !current.batches[index]) continue;
    if (!saved && (trial.translations?.[0]?.paragraphId !== input.batches?.[Number(index)]
      || !trial.passed && trial.rounds !== (input.rounds?.[key] ?? 0))) continue;
    current.batches[index] = { ...studioBatchScore(trial), reused: current.batches[index]?.reused };
  }
  return current.batchCount ? { ...rows, [validation.pass]: current } : rows;
}

// Earlier activity trees identify the pass on each operation but keep only the latest
// verdict on the parent. Match a completed translation to its graded, immutable trial.
export const studioOperationPass = (label) => Number(/^Entry validation pass (\d+) ·/u.exec(label ?? "")?.[1]) || null;

async function restoreActivityScores(study, readEvidence) {
  const validation = study.entryValidation;
  if (!validation || !study.testHistory?.length) return;
  const receipts = new Map();
  const passes = {};
  let missing = false;
  let remaining = 0;
  for (const batch of study.activitySteps?.["9"]?.items ?? []) {
    if (!/^batch-\d+$/u.test(batch.id)) continue;
    const index = Number(batch.id.slice(6));
    for (const round of batch.children ?? []) {
      const translation = round.children?.find((child) => child.id === "translate");
      const assessments = round.children?.find((child) => child.id === "assess")?.children ?? [];
      for (const op of translation?.children ?? []) {
        const pass = studioOperationPass(op.label);
        if (!pass) continue;
        const size = /paragraphs \d+–\d+ of (\d+)$/u.exec(op.label)?.[1];
        passes[pass] ??= { batchCount: size ? Math.ceil(Number(size) / 15) : null, batches: {} };
        if (op.status !== "complete" || !op.result || !assessments.some((a) => studioOperationPass(a.label) === pass && a.status === "complete")) continue;
        if (!validation.passes?.[pass]?.batches[index]) missing = true;
        const key = `${round.id}\n${op.result}`;
        if (!receipts.has(key)) receipts.set(key, new Map());
        const batches = receipts.get(key);
        if (!batches.has(index)) batches.set(index, { passes: [], trials: [] });
        batches.get(index).passes.push(pass);
        remaining++;
      }
    }
  }
  if (!missing) return;
  const signatures = new Map();
  const input = readSignature(validation.input);
  // Walk newest first so archived comparison runs cannot displace the current activity.
  for (let end = study.testHistory.length; end > 0 && remaining > 0; end -= 6) {
    const trials = await Promise.allSettled(study.testHistory.slice(Math.max(0, end - 6), end).reverse().map(async (ref) => readEvidence(ref)));
    for (const result of trials) {
      if (result.status === "rejected") continue;
      const trial = result.value;
      if (trial?.phase !== "9" || !Array.isArray(trial.choices) || !trial.translations?.length) continue;
      const texts = trial.translations.map((row) => String(row.translation ?? "").trim());
      const key = `round-${trial.rounds}\n${texts.length} paragraphs translated.\n\n${texts.join("\n\n")}`;
      const batches = receipts.get(key);
      if (!batches) continue;
      // Two batches may have identical target texts. Use the saved source paragraph IDs.
      const group = batches.size === 1 ? batches.values().next().value : batches.get(input?.batches?.indexOf(trial.translations[0].paragraphId));
      if (!group || group.trials.length === group.passes.length) continue;
      group.trials.push({ signature: trial.signature, score: studioBatchScore(trial) });
      remaining--;
    }
  }
  for (const batches of receipts.values()) for (const [index, group] of batches) {
    // If several passes produced identical text, a missing review makes their individual verdicts ambiguous.
    if (group.trials.length !== group.passes.length) continue;
    group.passes.sort((a, b) => b - a).forEach((pass, i) => {
      passes[pass].batches[index] = group.trials[i].score;
      signatures.set(pass, group.trials[i].signature);
    });
  }
  if (input?.signature) signatures.set(validation.pass, input.signature);
  if (input?.batches?.length) passes[validation.pass] ??= { batchCount: Math.ceil(input.batches.length / 15), batches: {} };
  for (const [pass, row] of Object.entries(passes)) {
    const previous = signatures.get(Number(pass) - 1); const current = signatures.get(Number(pass));
    row.reason = Number(pass) === 1 ? "First test of the complete glossary entry." : previous && current ? studioPassReason(previous, current) : "";
  }
  for (const [number, saved] of Object.entries(validation.passes ?? {})) {
    passes[number] = { ...passes[number], ...saved, batches: { ...passes[number]?.batches, ...saved.batches } };
  }
  validation.passes = passes;
}

export async function restoreStudioPassScores(study, readEvidence) {
  const validation = study.entryValidation;
  if (!validation?.pass) return;
  await restoreActivityScores(study, readEvidence);
  const input = readSignature(validation.input);
  const pass = validation.pass;
  if (!input?.signature || !Array.isArray(study.passages) || !input.batches?.length || validation.passes?.[pass]?.expected != null) return;
  // Older checkpoints may contain graded trials without an activity operation for
  // that pass. Use the validator's own draft, sample and retry checks before counting one.
  const batches = currentEntryBatches(study);
  const passes = validation.passes ??= {};
  const row = passes[pass] ??= { batchCount: Math.ceil(input.batches.length / 15), batches: {} };
  row.expected = batches.reduce((sum, batch) => sum + batch.assignments.length, 0);
  for (const batch of batches) {
    const index = Number(batch.key.slice(2));
    if (row.batches[index] || (validation.bootstrapPending && index !== 0)) continue;
    const trial = study.tests?.[batch.key];
    if (reusableEntryTrial(trial, input.signature, batch.signature, batch.assignments.length, input.rounds?.[batch.key] ?? 0)) {
      row.batches[index] = studioBatchScore(trial);
    }
  }
}
