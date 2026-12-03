# Projects find and replace

1. Add the editor-style inline Replace controls to Projects search. Start with
   Replace off and no selected rows. Use one selection set for rows and derive
   all, project, and chapter checkbox states from their matching descendants.
2. Read the currently listed rows from their local chapter files in a targeted
   batch. Build literal text and footnote previews with the editor's case
   setting and the chosen language. Review the exact changes before saving.
   Save each affected chapter through the existing editor batch writer with
   concurrency bases and current write permissions. Report the batch outcome
   and refresh search after saves.
3. Verify the control layout, collapsed-group selection, and reviewed writes
   with frontend regression coverage and the native build checks.

## Verification

- All 3,583 frontend tests, 26 workflow tests, and 26 Projects browser tests passed
  on the 0.8.162 baseline.
- The browser test checks the inline layout, default selection, and cascading
  project, chapter, and row selections through a confirmed save.
- The replacement tests cover preserving markup and footnotes, and reporting a
  chapter conflict while continuing the rest of a reviewed batch.
- Rust formatting, focused ESLint, and `git diff --check` passed.
