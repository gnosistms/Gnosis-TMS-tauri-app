import test from "node:test";
import assert from "node:assert/strict";

import { mergeDirtyEditorRowWithRemote, mergeEditorRowVersions } from "./editor-row-merge.js";
import { applyEditorRowHistoryRestored } from "./editor-history-state.js";

function rowFixture(overrides = {}) {
  return {
    rowId: "row-1",
    fields: { es: "hola", en: "hello" },
    footnotes: { es: "", en: "" },
    imageCaptions: { es: "", en: "" },
    images: {},
    baseFields: { es: "hola", en: "hello" },
    baseFootnotes: { es: "", en: "" },
    baseImageCaptions: { es: "", en: "" },
    baseImages: {},
    fieldStates: {
      es: { reviewed: false, pleaseCheck: false },
      en: { reviewed: false, pleaseCheck: false },
    },
    persistedFieldStates: {
      es: { reviewed: false, pleaseCheck: false },
      en: { reviewed: false, pleaseCheck: false },
    },
    ...overrides,
  };
}

function remoteRowFixture(overrides = {}) {
  return {
    rowId: "row-1",
    orderKey: "00001",
    lifecycleState: "active",
    fields: { es: "hola", en: "hello" },
    footnotes: { es: "", en: "" },
    imageCaptions: { es: "", en: "" },
    images: {},
    fieldStates: {
      es: { reviewed: false, pleaseCheck: false },
      en: { reviewed: false, pleaseCheck: false },
    },
    ...overrides,
  };
}

test("mergeDirtyEditorRowWithRemote auto-merges disjoint language text changes", () => {
  const result = mergeDirtyEditorRowWithRemote(
    rowFixture({
      fields: { es: "hola", en: "hello local" },
    }),
    remoteRowFixture({
      fields: { es: "hola remoto", en: "hello" },
    }),
  );

  assert.equal(result.status, "merged");
  assert.deepEqual(result.mergedFields, {
    es: "hola remoto",
    en: "hello local",
  });
});

test("a background merge keeps the deletion of a restored note and its marker together", () => {
  const restored = applyEditorRowHistoryRestored(rowFixture(), "en", {
    plainText: "hello[1]", footnote: "[1] Note",
  });
  const result = mergeDirtyEditorRowWithRemote(
    {
      ...restored,
      fields: { ...restored.fields, en: "hello" },
      footnotes: { ...restored.footnotes, en: [] },
    },
    remoteRowFixture({
      fields: { es: "hola remoto", en: "hello[1]" },
      footnotes: { es: "", en: "Note" },
    }),
  );

  assert.equal(result.status, "merged");
  assert.deepEqual(result.mergedFields, { es: "hola remoto", en: "hello" });
  assert.deepEqual(result.mergedFootnotes.en, []);
});

test("mergeDirtyEditorRowWithRemote promotes same-language text overlaps to conflict", () => {
  const result = mergeDirtyEditorRowWithRemote(
    rowFixture({
      fields: { es: "hola local", en: "hello" },
    }),
    remoteRowFixture({
      fields: { es: "hola remoto", en: "hello" },
    }),
  );

  assert.equal(result.status, "conflict");
  assert.deepEqual(result.conflicts, [{ languageCode: "es", contentKind: "field" }]);
});

test("mergeEditorRowVersions resolves simultaneous marker edits to the safer state", () => {
  const result = mergeEditorRowVersions({
    baseFields: { es: "hola", en: "hello" },
    baseFootnotes: { es: "", en: "" },
    baseImageCaptions: { es: "", en: "" },
    baseImages: {},
    baseFieldStates: {
      es: { reviewed: false, pleaseCheck: false },
      en: { reviewed: false, pleaseCheck: false },
    },
    localFields: { es: "hola", en: "hello local" },
    localFootnotes: { es: "", en: "" },
    localImageCaptions: { es: "", en: "" },
    localImages: {},
    localFieldStates: {
      es: { reviewed: false, pleaseCheck: true },
      en: { reviewed: false, pleaseCheck: false },
    },
    remoteRow: remoteRowFixture({
      fields: { es: "hola remoto", en: "hello" },
      fieldStates: {
        es: { reviewed: true, pleaseCheck: false },
        en: { reviewed: false, pleaseCheck: false },
      },
    }),
  });

  assert.equal(result.status, "merged");
  assert.deepEqual(result.mergedFieldStates.es, {
    reviewed: false,
    pleaseCheck: true,
  });
  assert.deepEqual(result.mergedFields, {
    es: "hola remoto",
    en: "hello local",
  });
});

test("mergeEditorRowVersions keeps a remote-only reviewed marker change when local markers are untouched", () => {
  const result = mergeEditorRowVersions({
    baseFields: { es: "hola", en: "hello" },
    baseFootnotes: { es: "", en: "" },
    baseImageCaptions: { es: "", en: "" },
    baseImages: {},
    baseFieldStates: {
      es: { reviewed: false, pleaseCheck: false },
      en: { reviewed: false, pleaseCheck: false },
    },
    localFields: { es: "hola", en: "hello local" },
    localFootnotes: { es: "", en: "" },
    localImageCaptions: { es: "", en: "" },
    localImages: {},
    localFieldStates: {
      es: { reviewed: false, pleaseCheck: false },
      en: { reviewed: false, pleaseCheck: false },
    },
    remoteRow: remoteRowFixture({
      fields: { es: "hola remoto", en: "hello" },
      fieldStates: {
        es: { reviewed: true, pleaseCheck: false },
        en: { reviewed: false, pleaseCheck: false },
      },
    }),
  });

  assert.equal(result.status, "merged");
  assert.deepEqual(result.mergedFieldStates.es, {
    reviewed: true,
    pleaseCheck: false,
  });
});

test("mergeDirtyEditorRowWithRemote surfaces overlapping image URL changes as a conflict", () => {
  const result = mergeDirtyEditorRowWithRemote(
    rowFixture({
      baseImages: { en: { kind: "url", url: "https://example.com/base.png" } },
      images: { en: { kind: "url", url: "https://example.com/local.png" } },
    }),
    remoteRowFixture({
      images: { en: { kind: "url", url: "https://example.com/remote.png" } },
    }),
  );

  assert.equal(result.status, "conflict");
  assert.deepEqual(result.conflicts, [{ languageCode: "en", contentKind: "image" }]);
});

test("mergeDirtyEditorRowWithRemote keeps overlapping uploaded image changes unsupported", () => {
  const result = mergeDirtyEditorRowWithRemote(
    rowFixture({
      baseImages: { en: { kind: "url", url: "https://example.com/base.png" } },
      images: { en: { kind: "upload", path: "images/local.png", fileName: "local.png" } },
    }),
    remoteRowFixture({
      images: { en: { kind: "url", url: "https://example.com/remote.png" } },
    }),
  );

  assert.equal(result.status, "unsupported");
});

test("attributions merge separately from the quote body and conflicting sources require resolution", () => {
  const original = { fields: { en: "Body" }, attributions: { en: "Author" } };
  const merged = mergeEditorRowVersions({
    baseFields: original.fields, localFields: { en: "Edited body" },
    baseAttributions: original.attributions, localAttributions: original.attributions,
    remoteRow: { ...original, attributions: { en: "Remote author" } },
  });
  assert.equal(merged.status, "merged");
  assert.equal(merged.mergedAttributions.en, "Remote author");
  assert.equal(merged.mergedFields.en, "Edited body");
  const conflict = mergeEditorRowVersions({
    baseFields: original.fields, localFields: original.fields,
    baseAttributions: original.attributions, localAttributions: { en: "Local author" },
    remoteRow: { ...original, attributions: { en: "Remote author" } },
  });
  assert.equal(conflict.status, "conflict");
  assert.deepEqual(conflict.conflicts, [{ languageCode: "en", contentKind: "attribution" }]);
});
