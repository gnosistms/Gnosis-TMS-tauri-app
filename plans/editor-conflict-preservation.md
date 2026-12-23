# Preserve competing editor changes through sync and restart

## Goal

Every competing edit must stay recoverable until an explicit decision. A
successful retry or a restart must never hide an unresolved choice. Keep the
existing editor, repository queue, write permissions and project sync model.

## Sequence

1. Protect divergent Git history before replay. Reconcile conflicted paths
   against their original common ancestor, final local version and server
   version so later commits cannot erase an earlier conflict. Preserve
   independent edits and keep a local backup for recovery.
2. Make the conflict journal durable. Stage and atomically replace it, handle
   interrupted work on retry and refuse to report success after a failed
   write. Hold the repository lock through save and conflict bookkeeping.
3. Keep review decisions scoped to the chosen language. Retain every other
   unresolved value across saves, offline use and restarts. Block ordinary
   writes from silently clearing pending review.
4. Surface deletion versus editing, conflicting media URLs, subtitle timings
   and row formatting changes. Align the native and editor three-way rules
   with text, footnotes, captions and attribution. Give users an explicit
   choice for destructive outcomes and preserve unsupported changes safely.
5. Give Sentry stable categories and allowlisted field names for failures
   without exposing translation text or creating events for ordinary review.
6. Exercise the scenarios below in temporary Git repositories and editor
   tests. Run native, frontend, workflow and formatting checks. Record
   results and any platform limitations here.

## Regression scenarios

- Multiple local commits edit different languages of the same row, and a
  later edit revises the same language again. Compare against both final tips.
- Two languages conflict. Resolve one, reopen, then resolve the other.
- Fail journal persistence, retry, and simulate an interruption. Verify the
  original local commit and pending choices remain available.
- Edit versus deletion in either direction, including soft deletion.
- Competing URL changes and URL removal, including an image-only conflict.
- Competing subtitle overrides, removal and formatting, including changes
  during an editor save. Retain untouched languages and independent edits.
- Legacy rows with empty attribution, unknown fields, safe diagnostic
  categories, and ordinary disjoint changes that require no review.

No live project edits, publication, release or Sentry status changes.

## Implementation

Divergent project histories now merge in a disposable worktree based on
the verified GitHub commit. The local branch advances only after journal
preparation. The merge has both tips as parents, and a local Git ref under
`refs/gnosis/pre-merge/` retains the original tip. Fast-forward sync still
uses the existing path. A pending review pauses publication for the project.
This changes the shape of divergent history and temporarily requires space
for another checkout.

A prepared journal activates when the merge is present in the local history.
Row decisions validate both revisions under the repository lock. Recovery
checks the committed row before applying an interrupted decision. A partial
save keeps the other languages available after restart, including drafts
from a live editor conflict. Ordinary saves, bulk operations and direct
media and history edits cannot acknowledge a pending review.

The editor offers explicit choices for media URLs, complete subtitle
intervals, row style and deletion. The deletion decision comes last when
several languages need review. Choosing deletion keeps the edited text in
the recoverable deleted row. Competing uploaded binaries and unsupported
metadata remain blocked with the original checkout intact. Only allowlisted
diagnostic categories go into the new Sentry reports.

## Verification

- Isolated Git tests exercise multiple commits on one row, both deletion
  directions, legacy recovery, independent edits, unsupported fields, journal
  failure, retry and interruption on either side of a resolution commit.
- The native library suite passed 1,204 tests with 17 ignored. The frontend
  suite passed 3,658 tests, the workflow suite passed 26, and the focused
  Chromium conflict suite passed seven. The native and workflow tests that
  start mock servers required access to local ports.
- The browser regression saves a translation while leaving a timing conflict
  open, then checks that the last save resumes sync. Additional editor tests
  cover URL removal, formatting, deletion, stale saves and Sentry redaction.
- Formatting and whitespace checks passed. The unused-code audit retains
  the baseline of 348 files, 31 exports and one configuration hint.

Tests ran on macOS with temporary repositories and mocked browser data.
Windows and the affected translator's checkout were unavailable. The
historical attribution reproduction is documented in
[the incident notes](editor-row-attribution-conflict.md). A release and
retry on that device are still needed for production confirmation.
