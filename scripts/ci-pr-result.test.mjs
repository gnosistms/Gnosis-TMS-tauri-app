import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { passingPrRun } from "./ci-pr-result.mjs";

const base = "a".repeat(40);
const head = "b".repeat(40);
const temporaryMerge = "c".repeat(40);
const finalMerge = "d".repeat(40);
const tree = "e".repeat(40);

function fixture(workflow = "browser-tests.yml") {
  const push = { ref: "refs/heads/main", before: base, after: finalMerge };
  const pr = {
    number: 480,
    merged_at: "2026-12-24T22:10:34Z",
    merge_commit_sha: finalMerge,
    base: { ref: "main", sha: base },
    head: { sha: head },
  };
  const run = {
    path: `.github/workflows/${workflow}`,
    event: "pull_request",
    head_sha: head,
    status: "completed",
    conclusion: "success",
    display_title: `PR #480 [${temporaryMerge}] Release`,
  };
  const tested = { tree: { sha: tree }, parents: [{ sha: base }, { sha: head }] };
  const pulls = [pr];
  const runs = [run];
  const api = (path) => {
    switch (path) {
      case `commits/${finalMerge}/pulls`: return pulls;
      case `actions/workflows/${workflow}/runs?event=pull_request&head_sha=${head}&per_page=1`:
        return { workflow_runs: runs };
      case `git/commits/${temporaryMerge}`: return tested;
      default: assert.fail(`Unexpected lookup: ${path}`);
    }
  };
  return { input: { push, workflow, tree, api }, pr, pulls, run, runs, tested };
}

for (const workflow of ["browser-tests.yml", "quality-check.yml"]) {
  test(`${workflow} identifies the checked-out merge independently of the PR title`, () => {
    const yaml = readFileSync(new URL(`../.github/workflows/${workflow}`, import.meta.url), "utf8");
    assert.ok(yaml.includes("format('PR #{0} [{1}] {2}', github.event.number,"));
    assert.ok(yaml.includes("github.event.pull_request.draft && 'draft' || github.sha"));
    assert.ok(yaml.includes(`workflow: ${workflow}`));
    const { input, run } = fixture(workflow);
    assert.equal(passingPrRun(input), run);
  });
}

test("direct pushes and unrelated, open or outdated PRs still run checks", () => {
  const { input, pr, pulls } = fixture();
  for (const change of [
    { merged_at: null }, { merge_commit_sha: head }, { head: { sha: finalMerge } },
    { base: { ref: "other", sha: base } }, { base: { ref: "main", sha: head } },
  ]) {
    pulls[0] = { ...pr, ...change };
    assert.equal(passingPrRun(input), null);
  }
  pulls.length = 0;
  assert.equal(passingPrRun(input), null);
});

test("a changed merge result or a different pair of parents cannot reuse checks", () => {
  const { input, tested } = fixture();
  assert.equal(passingPrRun({ ...input, tree: "f".repeat(40) }), null);
  tested.parents[0].sha = finalMerge;
  assert.equal(passingPrRun(input), null);
  tested.parents = [{ sha: base }, { sha: finalMerge }];
  assert.equal(passingPrRun(input), null);
});

test("forced pushes and other refs do not consult prior PR runs", () => {
  const { input } = fixture();
  input.api = () => assert.fail("unexpected API request");
  for (const change of [{ forced: true }, { created: true }, { deleted: true }, { ref: "refs/heads/dev" }]) {
    assert.equal(passingPrRun({ ...input, push: { ...input.push, ...change } }), null);
  }
});

test("missing evidence or an unsuccessful latest run leaves all checks enabled", () => {
  const { input, runs, run } = fixture();
  for (const change of [
    { conclusion: "failure" }, { conclusion: "cancelled" }, { conclusion: "skipped" },
    { status: "in_progress" }, { event: "push" }, { head_sha: base },
    { path: ".github/workflows/quality-check.yml" }, { display_title: "Older run" },
    { display_title: `PR #481 [${temporaryMerge}] Release` },
    { display_title: `PR #480 [draft] ${run.display_title}` },
  ]) {
    runs[0] = { ...run, ...change };
    assert.equal(passingPrRun(input), null);
  }
  runs.length = 0;
  assert.equal(passingPrRun(input), null);
});
