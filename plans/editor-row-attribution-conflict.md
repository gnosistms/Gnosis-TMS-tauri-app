# Editor row sync failure in JAVASCRIPT-51

Sentry shows repeated rebase failures for one installation on versions
0.8.172 and 0.8.173. The shared row predates the attribution field. The
reported error is truncated and the affected device's edits are unavailable.

1. Reproduce a competing text edit on an older row with the normal save
   defaults. Replay the historical GitHub change against a simulated local
   edit in an isolated repository. Keep project data out of committed tests.
2. Allow the existing three-way attribution merge to run. Preserve both
   versions for editor review on overlap and keep rejecting unknown fields.
3. Verify the native merge tests, the isolated rebase and conflict journal,
   and editor conflict tests. Leave project data and Sentry status unchanged.

## Verification

The isolated rebase reproduced the reported failure when a simulated local
save added empty attributions alongside a competing edit. Before the fix,
Git restored the local commit on abort. With the fix, Git finished cleanly
and the editor received one conflict with the original and local versions
in its journal and the remote text on disk. All three languages were checked.

The native sync, merge and attribution suites passed (50 tests), as did
3,650 frontend tests and 26 workflow tests. The workflow suite needed
localhost access. The unused-code audit still reports unrelated JS files
and exports. Production confirmation requires a retry with the affected
checkout after a build containing the fix is available.
