# Keep editor drafts out of background commits

## PR 475 review follow-up

1. Reproduce saving a grouped subtitle while its first cue's footnote write
   is pending. Keep the sentence save independent of that earlier row write.
2. Reproduce a fast failure during a held glossary or QA header click. Let
   the navigation guard handle the save once and keep manual retry available.
3. Run the new regressions in WebKit and Chromium, then check the related
   editor flows, unit tests, production build and unused-code report.

The three new cases failed in both browsers before the fixes and passed
afterward. Saving the footnote and editing two cues now produces one row
write followed by one sentence batch. Holding the glossary or QA button
keeps the textarea focused until the click, so a quick failure leaves the
draft available for retry after a single write attempt.

## WebKit glossary navigation follow-up

1. Reproduce the unsaved translation when double-clicking a source term on
   the same row. Compare the focus events and write requests in WebKit and
   Chromium.
2. Route direct glossary and QA navigation from the editor through the
   existing leave guard. Ensure a delayed save happens once, keep failed
   drafts recoverable, and preserve the term shortcut and return behavior.
3. Check the navigation, refresh, and draft tests in both browser engines.
   Run unit and workflow tests, build the frontend and check unused exports.

The first click on a highlighted source term replaces the open translation
textarea. Chromium emitted focusout for the removed field. WebKit did not,
so the glossary opened with the new translation still dirty and the saved
text unchanged. The direct glossary and QA shortcuts now use the same save
guard as Projects. The editor waits for an existing text save on that row.
If a navigation save fails, the draft stays in the editor. A deferred blur
from the original click cannot resubmit it, and Cmd/Ctrl+S can retry.

All 52 selected Playwright cases passed across WebKit and Chromium. With
mocked writes, both the term shortcut and glossary header submitted exactly
one request on a slow save and on an immediate failure. All 3,645 frontend
tests and 26 workflow tests passed. The production build passed and the
unused-code report was unchanged.

## Problem

The periodic editor sync flushes every dirty row through the normal Git save
path, including a focused textarea. Manual refresh also flushes drafts first.
Either can create history without a deliberate row save.

## Plan

1. Remove draft flushing from editor background sync. Keep its existing wait
   behavior while local drafts or pending writes prevent a safe sync.
2. Make manual refresh wait only for already requested editor operations, without
   submitting drafts. Preserve textarea focus when clicking Refresh.
3. Keep drafts in existing in-memory editor state across same-file reloads,
   including failed reloads; refuse a reload that would discard a dirty row or
   remove the language containing draft text.
   No Git commit or new durable storage is needed for an in-process refresh.
4. Add regression coverage for focused timer sync, delayed explicit saves,
   refresh waiting, draft-preserving reloads and reload failures. Run relevant
   tests, the unit suite and unused-export audit.

## Scope

Preserve existing deliberate blur/Shift+Enter and leave-editor save behavior.
This fixes editor sync and in-app refresh; it does not add crash recovery or
change application restart behavior.

## Navigation follow-up

1. Trace Projects, the glossary header and glossary-term double-click navigation.
2. Exercise each with a focused unsaved row in browser tests and verify that
   leaving submits the text. Fix any navigation path that loses the draft.
3. Recheck History/background-sync and refresh protections alongside navigation.

The initial Chrome run passed all ten targeted navigation, draft, sync and
refresh tests. At that point glossary shortcuts relied on the deferred blur
scan, which missed a save in WebKit as described above.

## Validation

Completed:

- App unit suite: 2,154 passed.
- Workflow suite: 23 passed with local-server permission (sandboxed run cannot
  start the dev-launcher test servers).
- Browser regressions: 12 passed using installed Chrome, including History with
  a focused draft, delayed deliberate saves, refresh under macOS/Windows UI
  settings, failed-refresh retry, and existing sync/focus/scroll regressions.
  These are browser platform settings, not a native Windows run.
- ESLint on changed app files and `git diff --check`: passed.
- Unused-code audit: compared against an isolated HEAD snapshot; same existing
  three unused files, five unresolved imports and one unused export. No new
  findings from this change.

The default Playwright browser binary was missing locally; validation used a
temporary config outside the repository to select installed Chrome.

## Review follow-up

1. Guard every blocking sync reload against live drafts before opening a modal,
   including imported conflicts received after the user starts typing. Retain
   deferred/failed reload requests in the editor sync session so they can retry.
2. Return an explicit success boolean from chapter loading and both public
   wrappers. Preserve the usable draft UI on failure without reporting success.
3. Make refresh respect deferred sync reloads and stop/report failure when its
   local reload fails. Verify deferred conflict handling, retry with an unchanged
   remote head, failure reporting and normal successful reloads.

Follow-up validation completed:

- App unit suite: 2,160 passed; workflow suite: 23 passed (local-server permission
  required for the workflow suite).
- Five targeted browser regressions passed, covering the new sync/refresh race,
  failed-refresh feedback and existing blocking/conflict reloads. The final
  failed-refresh assertion was rerun successfully after removing a test-only
  unresolved import.
- Unit regressions verify that deferred and failed reloads retry even when the
  next sync reports an unchanged head, and that successful reloads clear the
  pending request. The successful assistant-sidebar return path is covered too.
- Changed-file ESLint and `git diff --check` passed. The unused-code audit has
  the same existing findings recorded above, with no new findings.
