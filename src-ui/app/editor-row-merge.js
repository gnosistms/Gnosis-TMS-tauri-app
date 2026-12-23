import { cloneRowTimings, timingValuesEqual } from "./editor-timing.js";
import { normalizeEditorRowTextStyle } from "./editor-row-text-style.js";
import { editorFieldImageEqual, imageUrlIsResolvable, normalizeEditorFieldImage } from "./editor-images.js";
import { serializeEditorFootnotesForLegacy } from "./editor-footnotes.js";
import { normalizeEditorRow } from "./editor-state-flow.js";
import { cloneRowFields, cloneRowFieldStates, cloneRowFootnotes, cloneRowImages, normalizeFieldState } from "./editor-utils.js";

function stringValue(map, key) {
  return typeof map?.[key] === "string" ? map[key] : String(map?.[key] ?? "");
}

function unionKeys(...maps) {
  return [...new Set(
    maps.flatMap((value) =>
      Object.keys(value && typeof value === "object" ? value : {}),
    ),
  )];
}

function mergeStringSlices(contentKind, baseMap, localMap, remoteMap) {
  const mergedMap = cloneRowFields(remoteMap);
  const conflicts = [];

  for (const languageCode of unionKeys(baseMap, localMap, remoteMap)) {
    const baseValue = stringValue(baseMap, languageCode);
    const localValue = stringValue(localMap, languageCode);
    const remoteValue = stringValue(remoteMap, languageCode);
    const localChanged = localValue !== baseValue;
    const remoteChanged = remoteValue !== baseValue;

    if (!localChanged) {
      mergedMap[languageCode] = remoteValue;
      continue;
    }

    if (!remoteChanged || localValue === remoteValue) {
      mergedMap[languageCode] = localValue;
      continue;
    }

    conflicts.push({ languageCode, contentKind });
  }

  return {
    mergedMap,
    conflicts,
  };
}

function footnoteStringValue(map, key) {
  return serializeEditorFootnotesForLegacy(map?.[key]);
}

function mergeFootnoteSlices(baseMap, localMap, remoteMap) {
  const mergedMap = cloneRowFootnotes(remoteMap);
  const conflicts = [];

  for (const languageCode of unionKeys(baseMap, localMap, remoteMap)) {
    const baseValue = footnoteStringValue(baseMap, languageCode);
    const localValue = footnoteStringValue(localMap, languageCode);
    const remoteValue = footnoteStringValue(remoteMap, languageCode);
    const localChanged = localValue !== baseValue;
    const remoteChanged = remoteValue !== baseValue;

    if (!localChanged) {
      mergedMap[languageCode] = cloneRowFootnotes({ [languageCode]: remoteMap?.[languageCode] })[languageCode] ?? [];
      continue;
    }

    if (!remoteChanged || localValue === remoteValue) {
      mergedMap[languageCode] = cloneRowFootnotes({ [languageCode]: localMap?.[languageCode] })[languageCode] ?? [];
      continue;
    }

    conflicts.push({ languageCode, contentKind: "footnote" });
  }

  return {
    mergedMap,
    conflicts,
  };
}

function imageValue(map, key) {
  return normalizeEditorFieldImage(map?.[key]);
}

function mergeImageSlices(baseImages, localImages, remoteImages) {
  const mergedImages = cloneRowImages(remoteImages);
  const conflicts = [];
  let hasUnsupportedConflict = false;

  for (const languageCode of unionKeys(baseImages, localImages, remoteImages)) {
    const baseValue = imageValue(baseImages, languageCode);
    const localValue = imageValue(localImages, languageCode);
    const remoteValue = imageValue(remoteImages, languageCode);
    const localChanged = !editorFieldImageEqual(localValue, baseValue);
    const remoteChanged = !editorFieldImageEqual(remoteValue, baseValue);

    if (!localChanged) {
      if (remoteValue) {
        mergedImages[languageCode] = remoteValue;
      } else {
        delete mergedImages[languageCode];
      }
      continue;
    }

    if (!remoteChanged || editorFieldImageEqual(localValue, remoteValue)) {
      if (localValue) {
        mergedImages[languageCode] = localValue;
      } else {
        delete mergedImages[languageCode];
      }
      continue;
    }

    // Both sides changed the image differently. URL-vs-URL (or URL-vs-removed)
    // divergence is resolvable in the conflict modal; anything involving an
    // uploaded file stays an unsupported merge.
    if (imageUrlIsResolvable(localValue) && imageUrlIsResolvable(remoteValue)) {
      conflicts.push({ languageCode, contentKind: "image" });
      continue;
    }

    hasUnsupportedConflict = true;
  }

  return {
    mergedImages,
    conflicts,
    hasUnsupportedConflict,
  };
}

function mergeFieldStates(baseFieldStates, localFieldStates, remoteFieldStates) {
  const mergedFieldStates = cloneRowFieldStates(remoteFieldStates);
  const candidateCodes = unionKeys(baseFieldStates, localFieldStates, remoteFieldStates);
  const flags = ["reviewed", "pleaseCheck"];

  for (const languageCode of candidateCodes) {
    const baseFieldState = normalizeFieldState(baseFieldStates?.[languageCode]);
    const localFieldState = normalizeFieldState(localFieldStates?.[languageCode]);
    const remoteFieldState = normalizeFieldState(remoteFieldStates?.[languageCode]);
    const nextFieldState = normalizeFieldState(mergedFieldStates[languageCode]);
    const localTouchedAny = flags.some((flag) => localFieldState[flag] !== baseFieldState[flag]);
    const remoteTouchedAny = flags.some((flag) => remoteFieldState[flag] !== baseFieldState[flag]);

    for (const flag of flags) {
      const baseValue = baseFieldState[flag];
      const localValue = localFieldState[flag];
      const remoteValue = remoteFieldState[flag];
      const localChanged = localValue !== baseValue;
      const remoteChanged = remoteValue !== baseValue;

      // When both sides changed marker state for the same language and the
      // resulting flag values disagree, prefer the safer review posture.
      if (localTouchedAny && remoteTouchedAny && localValue !== remoteValue) {
        nextFieldState[flag] = flag === "pleaseCheck";
        continue;
      }

      if (!localChanged) {
        nextFieldState[flag] = remoteValue;
        continue;
      }

      if (!remoteChanged || localValue === remoteValue) {
        nextFieldState[flag] = localValue;
        continue;
      }
    }

    mergedFieldStates[languageCode] = nextFieldState;
  }

  return {
    mergedFieldStates,
    hasUnsupportedConflict: false,
  };
}

export function mergeEditorRowVersions(input = {}) {
  const remoteRow = input?.remoteRow ? normalizeEditorRow(input.remoteRow) : null;
  if (!remoteRow) {
    return {
      status: "missing-remote-row",
      remoteRow: null,
      conflicts: [],
    };
  }

  const fieldMerge = mergeStringSlices(
    "field",
    cloneRowFields(input?.baseFields),
    cloneRowFields(input?.localFields),
    remoteRow.fields,
  );
  const footnoteMerge = mergeFootnoteSlices(
    cloneRowFootnotes(input?.baseFootnotes),
    cloneRowFootnotes(input?.localFootnotes),
    remoteRow.footnotes,
  );
  const imageCaptionMerge = mergeStringSlices(
    "image-caption",
    cloneRowFields(input?.baseImageCaptions),
    cloneRowFields(input?.localImageCaptions),
    remoteRow.imageCaptions,
  );
  const attributionMerge = mergeStringSlices(
    "attribution",
    cloneRowFields(input?.baseAttributions),
    cloneRowFields(input?.localAttributions),
    remoteRow.attributions,
  );
  const imageMerge = mergeImageSlices(
    cloneRowImages(input?.baseImages),
    cloneRowImages(input?.localImages),
    remoteRow.images,
  );
  const fieldStateMerge = mergeFieldStates(
    cloneRowFieldStates(input?.baseFieldStates),
    cloneRowFieldStates(input?.localFieldStates),
    remoteRow.fieldStates,
  );

  // A cue is a single interval. Never splice the start of one edit
  // together with the end of another, even on a line-clean Git merge.
  const mergedTimings = cloneRowTimings(remoteRow.timings);
  const timingConflicts = [];
  for (const languageCode of unionKeys(input.baseTimings, input.localTimings)) {
    const base = input.baseTimings?.[languageCode];
    const local = input.localTimings?.[languageCode];
    const remote = remoteRow.timings?.[languageCode];
    if (timingValuesEqual(local, base)) continue;
    if (!timingValuesEqual(remote, base) && !timingValuesEqual(remote, local)) {
      timingConflicts.push({ languageCode, contentKind: "timing" });
    } else if (local) {
      mergedTimings[languageCode] = { ...local };
    } else {
      delete mergedTimings[languageCode];
    }
  }
  const baseStyle = normalizeEditorRowTextStyle(input.baseTextStyle ?? remoteRow.textStyle);
  const localStyle = normalizeEditorRowTextStyle(input.localTextStyle ?? baseStyle);
  const mergedTextStyle = localStyle === baseStyle ? remoteRow.textStyle : localStyle;
  const conflicts = [
    ...fieldMerge.conflicts,
    ...footnoteMerge.conflicts,
    ...imageCaptionMerge.conflicts,
    ...attributionMerge.conflicts,
    ...imageMerge.conflicts,
    ...timingConflicts,
  ];
  if (localStyle !== baseStyle && remoteRow.textStyle !== baseStyle && localStyle !== remoteRow.textStyle) {
    conflicts.push({ contentKind: "text-style" });
  }
  if (conflicts.length > 0) {
    return {
      status: "conflict",
      remoteRow,
      conflicts,
    };
  }

  if (imageMerge.hasUnsupportedConflict || fieldStateMerge.hasUnsupportedConflict) {
    return {
      status: "unsupported",
      remoteRow,
      conflicts: [],
    };
  }

  return {
    status: "merged",
    remoteRow,
    mergedFields: fieldMerge.mergedMap,
    mergedFootnotes: footnoteMerge.mergedMap,
    mergedImageCaptions: imageCaptionMerge.mergedMap,
    mergedAttributions: attributionMerge.mergedMap,
    mergedImages: imageMerge.mergedImages,
    mergedTimings,
    mergedTextStyle,
    mergedFieldStates: fieldStateMerge.mergedFieldStates,
    conflicts: [],
  };
}

export function mergeDirtyEditorRowWithRemote(row, remoteRow) {
  return mergeEditorRowVersions({
    baseTimings: row?.baseTimings ?? row?.persistedTimings,
    localTimings: row?.timings,
    baseTextStyle: row?.persistedTextStyle,
    localTextStyle: row?.textStyle,
    baseFields: row?.baseFields,
    baseFootnotes: row?.baseFootnotes,
    baseImageCaptions: row?.baseImageCaptions,
    baseAttributions: row?.baseAttributions,
    baseImages: row?.baseImages ?? row?.persistedImages,
    baseFieldStates: row?.persistedFieldStates,
    localFields: row?.fields,
    localFootnotes: row?.footnotes,
    localImageCaptions: row?.imageCaptions,
    localAttributions: row?.attributions,
    localImages: row?.images,
    localFieldStates: row?.fieldStates,
    remoteRow,
  });
}
