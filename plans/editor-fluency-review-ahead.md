# Fluency review ahead

## Second PR 473 follow-up

1. Reproduce skipped and overlapping review clicks while provider checks are delayed. Reserve a matching background request at click time, stop skipped work before another pass, and validate the full input before using a result. Cover both ordinary rows and grouped subtitles.
2. Remove the special save-time redraw suppression. Keep the shared sidebar rendering path and check that quick successive diff clicks still work.
3. Release completed editor payloads and separate waiting for idle from reading a diagnostic snapshot. Check that pending writes, cancellation and error reporting still work.
4. Run the focused and full test suites, the production build and the unused-code audit. Verify the browser scenarios with mocked provider calls, then push the tested changes to the PR branch and check Windows and Linux.

1. Keep the existing provider checks, review passes and validation for explicit clicks.
   Share the model work for single rows and grouped subtitle sentences with a
   short-lived, in-memory lookahead limited to the next displayed row. A grouped
   subtitle sentence counts as one row. Never chain from a background result.
2. Start background work only after a successful Fluency click. Reuse matching
   in-flight or finished work once, discard obsolete work and allow foreground
   misses to start immediately. Keep speculative results out of editor state,
   storage, progress indicators and error notices.
3. Test the bound, visibility, request reuse, failures and stale inputs with
   controlled providers. Run the relevant editor regressions and unit suites.

## PR 473 follow-up

1. Distinguish reviews that failed before a click from failures during an
   explicit review. Surface the latter through the usual error handling and
   release the prepared result without starting a second review.
2. Stop unclaimed background passes as soon as Grammar or Full review starts.
   Keep reviews already taken over by a Fluency click running.
3. Reproduce both cases with delayed providers, verify the fixes for single
   rows and grouped subtitles, and run the test suites before pushing.

## Behavior

The current review finishes first. One temporary TanStack query prepares the
next row in display order. An empty or unsafe next row ends the lookahead.
The Fluency tooltip mentions that this can send the next row to the provider.
Stopping early can spend one unused review, including its confirmation passes.
An already submitted provider call may overlap a click elsewhere. The clicked
review starts immediately and the abandoned review stops before another pass.

## Timing

In a 500-row WebKit fixture, each review made two simulated 500 ms requests.
The first diff appeared 1,047 ms after the click. With a pause to accept an
edit and let each next review finish, the following four diffs appeared in
11, 26, 21 and 21 ms. The provider received ten requests for the five rows
and no duplicate calls. These measurements cover UI and request overlap with
a mock provider. Live latency depends on the model and the time spent editing.

## Verification

The production build, 3,622 frontend tests, 26 workflow tests and 154 selected
browser tests across WebKit and Chromium passed. Browser coverage included
filtered rows, in-flight reuse, one-time consumption and grouped subtitles.
The unused-code audit reported the same 348 files and 31 exports outside the
changes. No live provider calls were made.

For the PR 473 follow-up, the production build, 3,628 frontend tests, 26
workflow tests and 36 selected browser tests passed. With a delayed mock
provider, a fourth-pass failure after a click stopped at four calls and showed
the error. Switching to Grammar or Full review stopped the skipped row before
its next pass. Both cases also passed on grouped subtitles in WebKit and
Chromium.
