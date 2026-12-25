# Reuse passing PR checks on main

1. Benchmark the same Chromium suite with one and two Playwright workers.
2. Keep full checks on ready PRs. Reuse a successful result for each
   workflow independently only when the pushed merge matches the tested
   PR content. Run checks on direct pushes, changed results and any
   uncertainty. Preserve the secret scan of the actual pushed commits.
3. Retry a failed Playwright test once on CI and give the Windows job
   45 minutes. Keep the Linux and individual test timeouts, release build
   and packaged crash checks unchanged.
4. Test the reuse decisions and workflow wiring, validate the workflows,
   and record the benchmark and any limits on verification.
5. Use two workers on Windows CI and one on Linux CI. Keep the local
   Playwright default at one worker.

## Results

[GitHub Actions comparison](https://github.com/gnosistms/Gnosis-TMS-tauri-app/actions/runs/51705845090)
used the same commit in all four jobs. Times include setup and exclude
queueing. The local benchmark used the same Chromium suite with retries
disabled for both runs.

| Environment | One worker | Two workers | Time saved |
| --- | ---: | ---: | ---: |
| Windows Actions | 31m 36s | 17m 59s | 43% |
| Ubuntu 24.04 Actions | 23m 13s | 21m 39s | 7% |
| Local macOS | 11m 04s | 6m 36s | 40% |

All six runs passed 517 tests and skipped the optional scroll probe. The
one-worker Ubuntu job retried a glossary link test once and it passed.
Windows test execution alone fell from 27m 25s to 15m 11s. On Ubuntu the
median test took 2.4s with one worker and 4.6s with two. These are single
comparisons on separate hosted runners.

All 3,708 Node and workflow tests passed. `actionlint` passed. A replay
using PR #480 metadata and its recorded checkout SHA matched both workflow
results when given the new run names. Old names, an unavailable API and
a changed tree all kept checks enabled. Verification of reuse on an actual
push to main awaits the first merge with the new workflow names.
