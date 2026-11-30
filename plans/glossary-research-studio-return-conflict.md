# Return to the glossary after a research save conflict

1. Reproduce leaving a paused Step 9 study after another window saves a newer revision. Verify that the native revision check protects the saved study.
2. Let the shared return action proceed after a concurrent update or deletion and show a notice in the glossary. Keep the existing error handling for other save failures.
3. Verify that reopening loads the newer checkpoint, unrelated save errors keep the draft open, and ordinary return navigation still works.

## Verification

- Reproduced the blocked return before the fix. The conflict, deletion, and disk-write regressions now pass in Chromium and WebKit.
- The Chromium run passed 89 tests. The remaining citation test passed on rerun after its fixture was updated to create the checkpoint before writing evidence.
- The frontend build, lint, and all 3,574 unit tests passed. Four separate dev launcher tests could not bind their local test servers in the sandbox.
