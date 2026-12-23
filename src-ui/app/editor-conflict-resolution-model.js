import { conflictedLanguageCodesForRow } from "./editor-conflicts.js";
import { cloneRowTimings, formatTimingMs, timingValuesEqual } from "./editor-timing.js";
import { normalizeEditorRowTextStyle } from "./editor-row-text-style.js";
import { createEditorConflictResolutionModalState } from "./state.js";
import { serializeEditorFootnotesForLegacy } from "./editor-footnotes.js";
import { cloneRowFields, cloneRowFootnotes } from "./editor-utils.js";
import { editorFieldImageUrl, urlImageFromString } from "./editor-images.js";
import { initializeConflictReview } from "./editor-conflict-review.js";

export function normalizeEditorConflictResolutionValue(value) {
  return typeof value === "string" ? value : String(value ?? "");
}

function serializeFootnoteMap(footnotes) {
  return Object.fromEntries(
    Object.entries(footnotes && typeof footnotes === "object" ? footnotes : {}).map(([code, value]) => [
      code,
      serializeEditorFootnotesForLegacy(value),
    ]),
  );
}

const KEEP_ROW = "Keep the edited row";
const DELETE_ROW = "Move the entire row to Deleted (recoverable)";

function timingLabel(timing) {
  return timing ? `${formatTimingMs(timing.startMs)} → ${formatTimingMs(timing.endMs)}` : "Use the original cue timing";
}

export function buildEditorConflictResolutionModalState(row, languageCode) {
  const localText = normalizeEditorConflictResolutionValue(row?.fields?.[languageCode]);
  const remoteText = normalizeEditorConflictResolutionValue(
    row?.conflictState?.remoteRow?.fields?.[languageCode],
  );
  const localFootnote = serializeEditorFootnotesForLegacy(row?.footnotes?.[languageCode]);
  const remoteFootnote = serializeEditorFootnotesForLegacy(row?.conflictState?.remoteRow?.footnotes?.[languageCode]);
  const localImageCaption = normalizeEditorConflictResolutionValue(row?.imageCaptions?.[languageCode]);
  const remoteImageCaption = normalizeEditorConflictResolutionValue(
    row?.conflictState?.remoteRow?.imageCaptions?.[languageCode],
  );
  const localAttribution = normalizeEditorConflictResolutionValue(row?.attributions?.[languageCode]);
  const remoteAttribution = normalizeEditorConflictResolutionValue(
    row?.conflictState?.remoteRow?.attributions?.[languageCode],
  );
  const localImageUrl = editorFieldImageUrl(row?.images?.[languageCode]);
  const remoteImageUrl = editorFieldImageUrl(row?.conflictState?.remoteRow?.images?.[languageCode]);

  const conflict = row?.conflictState;
  const remote = conflict?.remoteRow;
  const localTiming = row?.timings?.[languageCode];
  const remoteTiming = remote?.timings?.[languageCode];
  const localStyle = normalizeEditorRowTextStyle(row?.textStyle);
  const remoteStyle = normalizeEditorRowTextStyle(remote?.textStyle);
  const deletion = ["delete-local", "delete-remote"].includes(row?.importedConflictKind);
  const deletionDeferred = deletion && conflictedLanguageCodesForRow(row).size > 1;
  const hasSharedBase = conflict?.hasSharedBase ?? ["baseFields", "baseFootnotes", "baseImageCaptions", "baseAttributions", "baseImages", "baseTimings"]
    .some((key) => Object.hasOwn(conflict?.[key] ?? {}, languageCode));
  return initializeConflictReview({
    ...createEditorConflictResolutionModalState(),
    isOpen: true,
    rowId: row?.rowId ?? null,
    languageCode,
    localText,
    remoteText,
    finalText: remoteText,
    localFootnote,
    remoteFootnote,
    finalFootnote: remoteFootnote,
    localImageCaption,
    localAttribution,
    remoteImageCaption,
    remoteAttribution,
    finalImageCaption: remoteImageCaption,
    finalAttribution: remoteAttribution,
    localImageUrl,
    remoteImageUrl,
    finalImageUrl: remoteImageUrl,
    remoteVersion: row?.conflictState?.remoteVersion ?? null,
    hasSharedBase,
    baseText: normalizeEditorConflictResolutionValue(conflict?.baseFields?.[languageCode]),
    baseFootnote: serializeEditorFootnotesForLegacy(conflict?.baseFootnotes?.[languageCode]),
    baseImageCaption: normalizeEditorConflictResolutionValue(conflict?.baseImageCaptions?.[languageCode]),
    baseAttribution: normalizeEditorConflictResolutionValue(conflict?.baseAttributions?.[languageCode]),
    baseImageUrl: editorFieldImageUrl(conflict?.baseImages?.[languageCode]),
    localRevision: row?.revisionToken ?? "",
    remoteRevision: remote?.revisionToken ?? "",
    ...(!timingValuesEqual(localTiming, remoteTiming) ? {
      baseTiming: timingLabel(conflict?.baseTimings?.[languageCode]),
      localTiming: timingLabel(localTiming),
      remoteTiming: timingLabel(remoteTiming),
    } : {}),
    ...(localStyle !== remoteStyle ? {
      baseTextStyle: normalizeEditorRowTextStyle(conflict?.baseTextStyle),
      localTextStyle: localStyle,
      remoteTextStyle: remoteStyle,
    } : {}),
    deletionDeferred,
    ...(deletion && !deletionDeferred ? {
      baseLifecycle: KEEP_ROW,
      localLifecycle: row.importedConflictKind === "delete-local" ? DELETE_ROW : KEEP_ROW,
      remoteLifecycle: row.importedConflictKind === "delete-remote" ? DELETE_ROW : KEEP_ROW,
    } : {}),
    showMarkup: false,
  });
}

// A conflict discovered in a running editor may have no Git journal yet.
// Give the backend the other unsaved cells so the first decision can make
// those drafts durable before dismissing the dialog.
function remainingDrafts(row, selected) {
  if (row?.importedConflictKind) return {};
  const drafts = {};
  for (const code of conflictedLanguageCodesForRow(row)) {
    if (code === selected) continue;
    const image = row.images?.[code];
    drafts[code] = {
      text: row.fields?.[code] ?? "",
      footnote: serializeEditorFootnotesForLegacy(row.footnotes?.[code]),
      imageCaption: row.imageCaptions?.[code] ?? "",
      attribution: row.attributions?.[code] ?? "",
      image: image ? { kind: image.kind, url: image.url, path: image.path } : null,
      timing: row.timings?.[code] ?? null,
    };
  }
  return drafts;
}

export function buildEditorConflictResolutionSaveState(row, languageCode, modal) {
  const remoteFields = cloneRowFields(row?.conflictState?.remoteRow?.fields);
  const remoteFootnotes = serializeFootnoteMap(row?.conflictState?.remoteRow?.footnotes);
  const remoteImageCaptions = cloneRowFields(row?.conflictState?.remoteRow?.imageCaptions);
  const remoteAttributions = cloneRowFields(row?.conflictState?.remoteRow?.attributions);
  const remoteImage = row?.conflictState?.remoteRow?.images?.[languageCode] ?? null;
  const resolvedImage = urlImageFromString(modal?.finalImageUrl);
  const nextLocalFields = {
    ...cloneRowFields(row?.fields),
    [languageCode]: normalizeEditorConflictResolutionValue(modal?.finalText),
  };
  const nextLocalFootnotes = {
    ...cloneRowFootnotes(row?.footnotes),
    [languageCode]: normalizeEditorConflictResolutionValue(modal?.finalFootnote),
  };
  const nextLocalImageCaptions = {
    ...cloneRowFields(row?.imageCaptions),
    [languageCode]: normalizeEditorConflictResolutionValue(modal?.finalImageCaption),
  };
  const nextLocalAttributions = {
    ...cloneRowFields(row?.attributions),
    [languageCode]: normalizeEditorConflictResolutionValue(modal?.finalAttribution),
  };
  const resolvesImageConflict = editorConflictResolutionShowsImages(modal);
  const baseTimings = cloneRowTimings(row?.conflictState?.remoteRow?.timings);
  const timingsToPersist = cloneRowTimings(baseTimings);
  if (modal?.review?.some((entry) => entry.kind === "timing" && entry.choice === "local")) {
    if (row.timings?.[languageCode]) timingsToPersist[languageCode] = { ...row.timings[languageCode] };
    else delete timingsToPersist[languageCode];
  }

  return {
    resolution: {
      languageCode,
      imported: Boolean(row?.importedConflictKind),
      remaining: remainingDrafts(row, languageCode),
      localRevision: modal?.localRevision ?? row?.revisionToken ?? "",
      remoteRevision: modal?.remoteRevision ?? row?.conflictState?.remoteRow?.revisionToken ?? "",
      ...(modal?.finalTextStyle ? { textStyle: modal.finalTextStyle } : {}),
      ...(modal?.finalLifecycle ? { deleteRow: modal.finalLifecycle === DELETE_ROW } : {}),
    },
    baseTimings,
    timingsToPersist,
    remoteFields,
    remoteFootnotes,
    remoteImageCaptions,
    remoteAttributions,
    nextLocalFields,
    nextLocalFootnotes,
    nextLocalImageCaptions,
    nextLocalAttributions,
    fieldsToPersist: {
      ...remoteFields,
      [languageCode]: nextLocalFields[languageCode] ?? "",
    },
    footnotesToPersist: {
      ...remoteFootnotes,
      [languageCode]: nextLocalFootnotes[languageCode] ?? "",
    },
    imageCaptionsToPersist: {
      ...remoteImageCaptions,
      [languageCode]: nextLocalImageCaptions[languageCode] ?? "",
    },
    attributionsToPersist: {
      ...remoteAttributions,
      [languageCode]: nextLocalAttributions[languageCode] ?? "",
    },
    // Images are only threaded through the save when an image conflict is being
    // resolved, so unrelated rows never carry image writes into the merge command.
    imagesToPersist: resolvesImageConflict ? { [languageCode]: resolvedImage } : null,
    baseImages: resolvesImageConflict ? {
      [languageCode]: remoteImage ? {
        kind: remoteImage.kind,
        // UI images use null for unused properties; the command requires strings.
        url: remoteImage.url ?? "",
        path: remoteImage.path ?? "",
      } : null,
    } : null,
  };
}

export function buildEditorConflictResolutionVersionSelection(modal, side) {
  const isLocal = side === "local";
  return {
    finalText: normalizeEditorConflictResolutionValue(
      isLocal ? modal?.localText : modal?.remoteText,
    ),
    finalFootnote: normalizeEditorConflictResolutionValue(
      isLocal ? modal?.localFootnote : modal?.remoteFootnote,
    ),
    finalImageCaption: normalizeEditorConflictResolutionValue(
      isLocal ? modal?.localImageCaption : modal?.remoteImageCaption,
    ),
    finalAttribution: normalizeEditorConflictResolutionValue(
      isLocal ? modal?.localAttribution : modal?.remoteAttribution,
    ),
    finalImageUrl: normalizeEditorConflictResolutionValue(
      isLocal ? modal?.localImageUrl : modal?.remoteImageUrl,
    ),
  };
}

export function editorConflictResolutionShowsFootnotes(modal) {
  const footnotes = [
    modal?.localFootnote,
    modal?.remoteFootnote,
    modal?.finalFootnote,
  ].map((value) => normalizeEditorConflictResolutionValue(value));

  return footnotes.some((footnote) => footnote.trim().length > 0) || new Set(footnotes).size > 1;
}

export function editorConflictResolutionShowsImages(modal) {
  const imageUrls = [
    modal?.localImageUrl,
    modal?.remoteImageUrl,
    modal?.finalImageUrl,
  ].map((value) => normalizeEditorConflictResolutionValue(value));

  return imageUrls.some((url) => url.trim().length > 0) || new Set(imageUrls).size > 1;
}
