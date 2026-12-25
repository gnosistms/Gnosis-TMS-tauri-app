import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SHA = /^[0-9a-f]{40}$/;

// GitHub indexes PR runs by branch head and can drop their pull_requests
// links after merge. The commit's merged PR and the workflow's own run-name
// identify the PR and the temporary merge commit actually checked out.
export function passingPrRun({ push, workflow, tree, api }) {
  if (push.ref !== "refs/heads/main" || push.forced || push.created || push.deleted) return null;
  if (!SHA.test(push.after) || !SHA.test(push.before) || !SHA.test(tree)) return null;

  const pulls = api(`commits/${push.after}/pulls`);
  // A direct push of a branch tip can also close its PR.
  const pr = pulls.find((p) =>
    p.merged_at && p.merge_commit_sha === push.after &&
    p.base.ref === "main" && p.base.sha === push.before &&
    SHA.test(p.head.sha) && p.head.sha !== push.after
  );
  if (!pr) return null;

  // Never search past a newer failed, incomplete or draft run for a green one.
  const { workflow_runs: runs } = api(
    `actions/workflows/${workflow}/runs?event=pull_request&head_sha=${pr.head.sha}&per_page=1`,
  );
  const [run] = runs;
  if (run?.status !== "completed" || run.conclusion !== "success") return null;
  if (run.event !== "pull_request" || run.head_sha !== pr.head.sha ||
      run.path !== `.github/workflows/${workflow}`) return null;

  const match = /^PR #(\d+) \[([0-9a-f]{40})\]/.exec(run.display_title);
  if (!match || Number(match[1]) !== pr.number) return null;
  const tested = api(`git/commits/${match[2]}`);
  if (tested.parents.length !== 2 || tested.parents[0].sha !== push.before ||
      tested.parents[1].sha !== pr.head.sha || tested.tree.sha !== tree) return null;

  return run;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, WORKFLOW } = process.env;
  try {
    const run = passingPrRun({
      push: JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8")),
      workflow: WORKFLOW,
      tree: execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim(),
      api: (path) => JSON.parse(execFileSync("gh", ["api", `repos/${GITHUB_REPOSITORY}/${path}`], {
        encoding: "utf8",
        timeout: 20_000,
      })),
    });
    if (run) {
      const summary = `Reusing [the passing PR run](${run.html_url}) for the identical Git tree.`;
      console.log(summary);
      if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, summary + "\n");
      appendFileSync(GITHUB_OUTPUT, "reuse=true\n");
    } else {
      console.log("No matching passing PR run. Running checks.");
    }
  } catch (error) {
    console.warn(`::warning::Could not verify prior PR checks. Running checks. ${error.message}`);
  }
}
