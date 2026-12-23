import test from "node:test";
import assert from "node:assert/strict";

import { normalizeEditorRow } from "./editor-state-flow.js";
import { mergeDirtyEditorRowWithRemote } from "./editor-row-merge.js";
import {
  applyEditorRowMergedWithRemote,
  applyEditorRowPersistSucceeded,
  applyEditorRowConflictDetected,
} from "./editor-persistence-state.js";
import { conflictedLanguageCodesForRow } from "./editor-conflicts.js";
import { chooseConflictPassage, conflictReviewPendingCount } from "./editor-conflict-review.js";
import {
  buildEditorConflictResolutionModalState,
  buildEditorConflictResolutionSaveState,
} from "./editor-conflict-resolution-model.js";
import { renderEditorConflictResolutionModal } from "../screens/editor-conflict-resolution-modal.js";

const cue = (startMs, endMs) => ({ startMs, endMs });
const image = (url) => ({ kind: "url", url });
const row = { rowId: "1", fields: { en: "one", vi: "two" } };
const original = cue(100, 1000);
const localCue = cue(200, 1000);
const remoteCue = cue(100, 1500);

function imported(local, remote, conflictKind = "text-conflict") {
  return normalizeEditorRow({
    ...row, ...local, revisionToken: "local",
    importedConflict: {
      conflictKind,
      remoteRow: { ...row, ...remote, revisionToken: "disk" },
      baseRow: { ...row, textStyle: "paragraph", timings: { vi: original } },
    },
  });
}

function choose(candidate, code, side) {
  const modal = buildEditorConflictResolutionModalState(candidate, code);
  const chosen = chooseConflictPassage(modal, "all", side);
  assert.equal(conflictReviewPendingCount(chosen), 0);
  return buildEditorConflictResolutionSaveState(candidate, code, chosen);
}

test("disjoint timings survive a dirty-row merge including a deliberate clear", () => {
  for (const local of [{ vi: localCue }, {}]) {
    const draft = { ...normalizeEditorRow({ ...row, timings: { vi: original } }), timings: local };
    const remote = { ...row, timings: { vi: original, en: remoteCue } };
    const result = mergeDirtyEditorRowWithRemote(draft, remote);
    assert.equal(result.status, "merged");
    const merged = applyEditorRowMergedWithRemote(draft, remote, result);
    assert.deepEqual(merged.timings, { ...local, en: remoteCue });
    assert.deepEqual(merged.persistedTimings, remote.timings);
    assert.equal(merged.saveStatus, "dirty");
  }
});

test("two edits to one interval are never spliced or acknowledged as a text-only success", () => {
  const base = { ...row, timings: { vi: original } };
  const remote = { ...row, timings: { vi: remoteCue } };
  const draft = { ...normalizeEditorRow(base), timings: { vi: localCue } };
  const result = mergeDirtyEditorRowWithRemote(draft, remote);
  assert.equal(result.status, "conflict");
  assert.deepEqual(result.conflicts, [{ languageCode: "vi", contentKind: "timing" }]);
  const conflict = applyEditorRowPersistSucceeded(draft, remote, base);
  assert.equal(conflict.saveStatus, "conflict");
  assert.deepEqual(conflict.conflictState.baseTimings, base.timings);
  assert.deepEqual([...conflictedLanguageCodesForRow(conflict)], ["vi"]);
  assert.deepEqual(choose(conflict, "vi", "local").timingsToPersist, draft.timings);
});

test("timing removal, formatting and deletion require explicit choices without free-text controls", () => {
  const conflict = imported({ textStyle: "heading1", timings: { en: original } }, {
    textStyle: "quote", timings: { vi: remoteCue, en: original },
  }, "delete-remote");
  const modal = buildEditorConflictResolutionModalState(conflict, "vi");
  assert.equal(conflictReviewPendingCount(modal), 3);
  for (const kind of ["timing", "textStyle", "lifecycle"]) {
    assert.equal(conflictReviewPendingCount(chooseConflictPassage(modal, kind, "manual", "invalid")), 3);
  }
  const html = renderEditorConflictResolutionModal({ editorChapter: { rows: [conflict], conflictResolutionModal: modal } });
  assert.match(html, /Move the entire row to Deleted/);
  assert.match(html, /Subtitle timing/);
  assert.doesNotMatch(html, /<textarea|Edit text|undefined/);
  const local = choose(conflict, "vi", "local");
  assert.deepEqual(local.baseTimings, { vi: remoteCue, en: original });
  assert.deepEqual(local.timingsToPersist, { en: original });
  assert.deepEqual(local.resolution, {
    languageCode: "vi", localRevision: "local", remoteRevision: "disk",
    imported: true, remaining: {}, textStyle: "heading1", deleteRow: false,
  });
  const remote = choose(conflict, "vi", "remote");
  assert.equal(remote.resolution.deleteRow, true);
  assert.equal(remote.resolution.textStyle, "quote");
  assert.deepEqual(remote.timingsToPersist, remote.baseTimings);
});

test("row-only deletion or style conflicts are reachable without a text difference", () => {
  for (const kind of ["delete-remote", "delete-local"]) {
    const conflict = imported({}, {}, kind);
    assert.deepEqual([...conflictedLanguageCodesForRow(conflict)], ["en"]);
    assert.equal(choose(conflict, "en", "local").resolution.deleteRow, kind === "delete-local");
    assert.equal(choose(conflict, "en", "remote").resolution.deleteRow, kind === "delete-remote");
  }
  const conflict = imported({ textStyle: "heading2" }, { textStyle: "heading3" });
  assert.deepEqual([...conflictedLanguageCodesForRow(conflict)], ["en"]);
  assert.equal(choose(conflict, "en", "local").resolution.textStyle, "heading2");
  const draft = { ...normalizeEditorRow(row), textStyle: "heading1" };
  const result = mergeDirtyEditorRowWithRemote(draft, { ...row, textStyle: "heading2" });
  assert.equal(result.status, "conflict");
  assert.deepEqual(result.conflicts, [{ contentKind: "text-style" }]);
});

test("URL-only replacement or removal keeps the exact competing URL as the base", () => {
  for (const local of [image("https://example.test/new"), null]) {
    const remote = image("https://example.test/remote");
    const conflict = imported({ images: { vi: local } }, { images: { vi: remote } });
    assert.deepEqual([...conflictedLanguageCodesForRow(conflict)], ["vi"]);
    const saved = choose(conflict, "vi", "local");
    assert.deepEqual(saved.imagesToPersist, { vi: local });
    assert.equal(saved.baseImages.vi.url, remote.url);
  }
});

test("one language resolution never writes the other local translation to the checkout", () => {
  const local = { fields: { en: "draft", vi: "mine" }, timings: { vi: localCue } };
  const remote = { fields: { en: "server", vi: "theirs" }, timings: { vi: remoteCue } };
  const importedSave = choose(imported(local, remote), "en", "local");
  assert.deepEqual(importedSave.fieldsToPersist, { en: "draft", vi: "theirs" });
  assert.deepEqual(importedSave.timingsToPersist, remote.timings);
  const live = applyEditorRowConflictDetected({ ...normalizeEditorRow(row), ...local }, { row: remote });
  const liveSave = choose(live, "en", "local");
  assert.equal(liveSave.resolution.remaining.vi.text, "mine");
  assert.deepEqual(liveSave.resolution.remaining.vi.timing, localCue);
  assert.deepEqual(liveSave.fieldsToPersist, importedSave.fieldsToPersist);
});


test("the deletion decision waits for the last language so both drafts can be reviewed", () => {
  const conflict = imported({ fields: { en: "draft", vi: "mine" } }, {}, "delete-local");
  const first = buildEditorConflictResolutionModalState(conflict, "en");
  assert.equal(first.deletionDeferred, true);
  assert.equal(first.review.some((passage) => passage.kind === "lifecycle"), false);
  assert.equal(choose(conflict, "en", "local").resolution.deleteRow, undefined);
  const last = imported({ fields: { ...row.fields, vi: "mine" } }, {}, "delete-local");
  assert.equal(choose(last, "vi", "local").resolution.deleteRow, true);
});
