import { conflictSourceDiff } from "./editor-conflict-comparison.js";
import { parseInlineMarkup } from "./editor-inline-markup/parser.js";
import {
  editorFootnoteMarkerSequencesEqual,
  mergeEditorFootnoteCorrections,
  normalizeEditorFootnotes,
} from "./editor-footnotes.js";

const footnoteMarkerError = "The footnote markers have changed. Run a new review for these notes.";
const wordSegmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;

// Use the same fields for the preview and the write. Each numbered footnote
// is its own field, so selecting a diff can never edit its neighbors.
export function editorAiReviewFieldChanges(review, { text, footnotes, imageCaption }) {
  const fields = [];
  const add = (kind, before, after, marker = null) => {
    if (before !== after) fields.push({ kind, marker, before, after });
  };
  const replaceText = review.replaceText ?? Boolean(review.suggestedText?.trim());
  if (replaceText) add("field", text, review.suggestedText);

  const notes = normalizeEditorFootnotes(footnotes);
  const corrections = review.suggestedFootnotes?.length
    ? review.suggestedFootnotes
    : normalizeEditorFootnotes(review.suggestedFootnote);
  const merged = mergeEditorFootnoteCorrections(notes, corrections);
  if (merged.ok) {
    merged.footnotes.forEach((note, index) => add("footnote", notes[index].text, note.text, note.marker));
  }
  if (review.suggestedImageCaption?.trim()) {
    add("image-caption", imageCaption, review.suggestedImageCaption);
  }
  const error = !merged.ok || (replaceText && !editorFootnoteMarkerSequencesEqual(text, review.suggestedText))
    ? footnoteMarkerError : "";
  return { fields, error };
}

// Keep the exact opening and closing tags for the write. Only descend into
// styling elements, since a link or ruby annotation must be applied whole.
function formattingRuns(source) {
  const runs = [];
  let cursor = 0;
  function boundary(start, end) {
    runs.push({ text: source.slice(cursor, start), tag: source.slice(start, end) });
    cursor = end;
  }
  function visit(nodes) {
    for (const node of nodes) {
      if (!["em", "strong", "u"].includes(node.tag) || node.closeStart < 0) continue;
      boundary(node.openStart, node.openEnd);
      visit(node.children);
      boundary(node.closeStart, node.closeEnd);
    }
  }
  visit(parseInlineMarkup(source).nodes);
  runs.push({ text: source.slice(cursor), tag: "" });
  return runs;
}

export function buildEditorAiReviewDiff(field) {
  return reviewParts(field).flatMap((part) => {
    if (!part.changed || !part.before.includes("<") || !part.after.includes("<")) return [part];
    const left = formattingRuns(part.before);
    const right = formattingRuns(part.after);
    // If the styling changed or a marker crossed a boundary, keep the
    // original replacement intact. Otherwise each run can be edited safely.
    if (left.length === 1 || left.length !== right.length || left.some(({ text, tag }, i) =>
      tag !== right[i].tag || (field.kind === "field" && !editorFootnoteMarkerSequencesEqual(text, right[i].text))
    )) return [part];

    const parts = left.flatMap(({ text: before, tag }, i) => {
      const after = right[i].text;
      const run = before || after ? reviewParts({ before, after, kind: field.kind }) : [];
      if (tag) run.push({ before: tag, after: tag, changed: false, formatBoundary: true });
      return run;
    });
    return parts.filter((item) => !item.formatBoundary).length > 1 ? parts : [part];
  });
}

// Adjacent insertions and deletions are the two sides of one replacement.
function reviewParts({ before, after, kind }) {
  const parts = [];
  let change = null;
  const segments = conflictSourceDiff(before, after, { wordSegmenter });
  for (const [index, segment] of segments.entries()) {
    if (!segment.change) {
      // Spaces alone between changed words can belong to the same phrase.
      if (change && !segment.text.trim() && !/[\r\n]/.test(segment.text) && segments[index + 1]?.change) {
        change.before += segment.text;
        change.after += segment.text;
        continue;
      }
      parts.push({ before: segment.text, after: segment.text, changed: false });
      change = null;
      continue;
    }
    if (!change) {
      change = { before: "", after: "", changed: true };
      parts.push(change);
    }
    if (segment.change === "delete") change.before += segment.text;
    else change.after += segment.text;
  }

  if (kind !== "field" || !/\[\d+\]/.test(before + after)) return parts;
  // A marker that moves together with its text can span several diff parts.
  // Keep those parts together so one click preserves the marker sequence.
  const markerChanges = [];
  let offset = 0;
  for (const [index, part] of parts.entries()) {
    const end = offset + part.before.length;
    if (part.changed && !editorFootnoteMarkerSequencesEqual(before, before.slice(0, offset) + part.after + before.slice(end))) {
      markerChanges.push(index);
    }
    offset = end;
  }
  if (!markerChanges.length) return parts;
  const first = markerChanges[0];
  const last = markerChanges.at(-1);
  const moved = parts.slice(first, last + 1);
  const combined = {
    before: moved.map((part) => part.before).join(""),
    after: moved.map((part) => part.after).join(""),
    changed: true,
  };
  const grouped = [...parts.slice(0, first), combined, ...parts.slice(last + 1)];
  const applied = grouped.map((part) => part === combined ? part.after : part.before).join("");
  return editorFootnoteMarkerSequencesEqual(before, applied) ? grouped : [{ before, after, changed: true }];
}

export function resolveEditorAiReviewPart(review, request, rowId, fields) {
  if (request.requestKey !== review.requestKey || request.rowId !== rowId
    || request.languageCode !== review.languageCode) return null;
  const field = fields.find(({ kind, marker }) => kind === request.kind && marker === request.marker);
  const selection = resolveEditorDiffPart(field, request);
  if (selection && field.kind === "field" && !editorFootnoteMarkerSequencesEqual(field.before, selection.value)) return null;
  return selection;
}

export function resolveEditorDiffPart(field, request) {
  // The field may have changed after rendering, for example during a sync.
  if (!field || field.before !== request.before || field.after !== request.after) return null;
  const parts = buildEditorAiReviewDiff(field);
  if (!parts[request.index]?.changed) return null;
  const value = parts.map((part, index) => index === request.index ? part.after : part.before).join("");
  if (value === field.before) return null;
  return { field, value };
}

// Completed fields drop out, while a partially accepted field keeps the same
// suggested wording and is compared against the newly saved text.
export function remainingEditorAiReviewResult(review, fields, selection = null) {
  const pending = fields.filter((field) => field !== selection?.field || selection.value !== field.after);
  const body = pending.find((field) => field.kind === "field");
  return {
    ...review,
    suggestedText: body?.after ?? "",
    ...(Object.hasOwn(review, "replaceText") ? { replaceText: Boolean(body) } : {}),
    suggestedFootnote: "",
    suggestedFootnotes: pending.filter((field) => field.kind === "footnote")
      .map(({ marker, after }) => ({ marker, text: after })),
    suggestedImageCaption: pending.find((field) => field.kind === "image-caption")?.after ?? "",
  };
}

export function hasEditorAiReviewCorrections(review) {
  return Boolean((review.replaceText ?? review.suggestedText?.trim())
    || review.suggestedFootnote || review.suggestedFootnotes?.length || review.suggestedImageCaption?.trim());
}
