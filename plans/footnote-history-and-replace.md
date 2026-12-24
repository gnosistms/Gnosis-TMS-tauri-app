# Preserve footnotes across History and Replace

1. Reproduce a translation history restore with a separate source note,
   then check how the next edit and save compare with the stored row.
2. Trace other copies and string conversions of editor footnotes, including
   the snapshot used to undo Replace. Check what the native commands expect.
3. Preserve structured entries in editor state and serialize at the command
   boundary. Cover the affected paths with synthetic regression tests.
4. Run the relevant frontend and browser checks, then replay the conflict
   without writing to any translation repository.

## Review follow-up

1. Reproduce the pending restore races, the single labeled note conflict
   and the marker left behind by a dirty background merge in tests.
2. Match the editor's compact representation for a single nonempty
   marker-1 note in Rust merge comparisons. Keep empty notes, other
   markers and genuinely competing edits distinct.
3. Reconcile restore results against the optimistic row, keeping later
   edits dirty on success and failure. Advance or roll back the text
   and footnote merge bases together.
4. Rerun native, frontend, workflow and browser tests and check the build.

## Findings and changes

History copied arrays of footnote entries with a helper for text fields.
That turned each entry into `[object Object]` in both the draft and the
last saved copy. The native three-way merge preserved the real note on
disk during unrelated saves. Deleting the placeholder later looked like
an edit against a different original.

- Restore copies the marker and text for each language independently.
  The body and notes advance or roll back together for background merges.
  Success and failure preserve newer drafts, even after a selection change.
- A queued save of a different language takes the settled text and notes
  for untouched columns, so it cannot replay a rejected restore.
- Rust compares labeled and compact single notes using the existing
  parser and serializer. Empty notes retain their markers, and comparisons
  leave the original stored spelling alone.
- Replace keeps structured notes in the snapshot it saves for undo.
  The existing command serializer writes the marker labels.
- Glossary lookup uses the text of every note when asking for the source
  term and checking that the answer actually occurs in the row.

## Verification

An isolated replay of a restore and 11 later saves preserved the source
note. A deletion merged normally, and a separate competing edit to the
same note still produced a conflict. The tests use synthetic content.

An isolated replay also passed real editor save inputs to the Rust merge
functions. Editing and deleting a single labeled note each took one write.
A competing remote edit produced a conflict on the first attempt.

All 3,676 frontend tests, 26 workflow tests, 1,206 enabled Rust tests and
66 selected browser cases in WebKit and Chromium passed. The Rust suite
skipped 17 opt-in tests. The production frontend build passed with the
existing bundle size warning. The unused-code report and seven existing
lint warnings in the affected modules were unchanged.
