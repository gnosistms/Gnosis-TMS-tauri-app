import test from "node:test";
import assert from "node:assert/strict";

import {
  applyCustomHtmlPlainTextPolicy,
  applyMediaLinkPolicy,
  buildEditorPreviewDocument,
  countEditorPreviewSearchMatches,
  EDITOR_MODE_PREVIEW,
  extractWordPressLeadingHeadingTitle,
  normalizeEditorPreviewSearchForDocument,
  renderEditorPreviewDocumentHtml,
  selectedEditorPreviewLanguageCode,
  serializeEditorPreviewHtml,
  serializeEditorPreviewPlainText,
  serializeEditorPreviewWordPress,
  stepEditorPreviewSearchState,
} from "./editor-preview.js";
import { renderEditorMediaTile } from "./editor-media-tile.js";

function customHtmlBlocks() {
  return buildEditorPreviewDocument([
    {
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Keep me" },
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "custom_html",
      fields: { vi: "<div class=\"callout\"><hr>Raw <b>HTML</b></div>" },
    },
  ], "vi");
}

test("serializeEditorPreviewHtml passes custom HTML rows through as a wp:html block", () => {
  const html = serializeEditorPreviewHtml(customHtmlBlocks());
  assert.match(html, /<!-- wp:html -->/);
  assert.match(html, /<div class="callout"><hr>Raw <b>HTML<\/b><\/div>/);
  // The inner "<hr>" must not be split into a separator block.
  assert.doesNotMatch(html, /wp:separator/);
});

test("serializeEditorPreviewPlainText prints caption link URLs under the footnote link option", () => {
  const blocks = [{
    kind: "image",
    rowId: "row-image",
    languageCode: "en",
    image: { kind: "url", url: "https://example.com/plate.png" },
    caption: "From <a href=\"https://example.com/source\">the archive</a>",
  }];
  assert.equal(
    serializeEditorPreviewPlainText(blocks, { showFootnoteLinkUrls: true }),
    "From the archive (https://example.com/source)",
  );
  assert.equal(serializeEditorPreviewPlainText(blocks), "From the archive");
});

test("serializeEditorPreviewPlainText omits or flattens custom HTML rows", () => {
  const omitted = serializeEditorPreviewPlainText(customHtmlBlocks(), { omitCustomHtml: true });
  assert.match(omitted, /Keep me/);
  assert.doesNotMatch(omitted, /Raw/);

  const flattened = serializeEditorPreviewPlainText(customHtmlBlocks(), { omitCustomHtml: false });
  assert.match(flattened, /Keep me/);
  assert.match(flattened, /Raw HTML/);
  assert.doesNotMatch(flattened, /<b>/);
});

test("applyCustomHtmlPlainTextPolicy drops or flattens custom HTML blocks", () => {
  const omitted = applyCustomHtmlPlainTextPolicy(customHtmlBlocks(), true);
  assert.equal(omitted.length, 1);
  assert.equal(omitted[0].text, "Keep me");

  const flattened = applyCustomHtmlPlainTextPolicy(customHtmlBlocks(), false);
  assert.equal(flattened.length, 2);
  assert.equal(flattened[1].textStyle, "paragraph");
  assert.equal(flattened[1].text, "Raw HTML");
});

test("selectedEditorPreviewLanguageCode allows previewing the source language", () => {
  const chapterState = {
    languages: [
      { code: "es", name: "Spanish", role: "source" },
      { code: "vi", name: "Vietnamese", role: "target" },
    ],
    selectedSourceLanguageCode: "es",
    selectedTargetLanguageCode: "vi",
    previewLanguageCode: "es",
  };

  assert.equal(selectedEditorPreviewLanguageCode(chapterState), "es");
  assert.equal(selectedEditorPreviewLanguageCode({
    ...chapterState,
    previewLanguageCode: "missing",
  }), "vi");
});

test("buildEditorPreviewDocument attaches target-language footnotes to text blocks", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "heading1",
    fields: { es: "source", vi: "Alpha title" },
    footnotes: { vi: "Footnote first" },
    imageCaptions: { vi: "Image caption alpha" },
    images: {
      vi: {
        kind: "upload",
        path: "chapters/ch-1/images/row-1/image.png",
        filePath: "/tmp/image.png",
      },
    },
  }], "vi");

  assert.deepEqual(
    blocks.map((block) => block.kind),
    ["text", "image"],
  );
  assert.equal(blocks[0].textStyle, "heading1");
  assert.equal(blocks[0].text, "Alpha title");
  assert.deepEqual(blocks[0].footnotes, [{ marker: 1, text: "Footnote first" }]);
  assert.equal(blocks[1].caption, "Image caption alpha");
});

test("buildEditorPreviewDocument skips all deleted-row preview content", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "row-deleted",
      lifecycleState: "deleted",
      fields: { vi: "Deleted text" },
      footnotes: { vi: "Deleted footnote" },
      imageCaptions: { vi: "Deleted caption" },
      images: {
        vi: {
          kind: "url",
          url: "https://example.com/deleted.png",
        },
      },
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "" },
      footnotes: { vi: "Visible footnote" },
      imageCaptions: { vi: "Visible caption" },
      images: {
        vi: {
          kind: "url",
          url: "https://example.com/visible.png",
        },
      },
    },
  ], "vi");

  assert.deepEqual(
    blocks.map((block) => block.kind),
    ["text", "image"],
  );
  assert.equal(blocks[0].kind, "text");
  assert.equal(blocks[0].text, "");
  assert.deepEqual(blocks[0].footnotes, [{ marker: 1, text: "Visible footnote" }]);
  assert.equal(blocks[1].kind, "image");
  assert.equal(blocks[1].caption, "Visible caption");
  assert.equal(blocks.some((block) => block.rowId === "row-deleted"), false);

  const rendered = renderEditorPreviewDocumentHtml(blocks, {
    resolveImageSrc: (image) => image?.url ?? "",
  }).html;
  assert.match(rendered, /Visible footnote/);
  assert.match(rendered, /Visible caption/);
  assert.match(rendered, /visible\.png/);
  assert.doesNotMatch(rendered, /Deleted text/);
  assert.doesNotMatch(rendered, /Deleted footnote/);
  assert.doesNotMatch(rendered, /Deleted caption/);
  assert.doesNotMatch(rendered, /deleted\.png/);

  const serialized = serializeEditorPreviewHtml(blocks);
  assert.match(serialized, /Visible footnote/);
  assert.match(serialized, /role="doc-endnotes"/);
  assert.match(serialized, /Visible caption/);
  assert.match(serialized, /visible\.png/);
  assert.doesNotMatch(serialized, /Deleted text/);
  assert.doesNotMatch(serialized, /Deleted footnote/);
  assert.doesNotMatch(serialized, /Deleted caption/);
  assert.doesNotMatch(serialized, /deleted\.png/);
});

test("renderEditorPreviewDocumentHtml highlights visible preview text and tracks active match", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Alpha body" },
    footnotes: { vi: "Alpha footnote" },
    imageCaptions: { vi: "Alpha caption" },
    images: {
      vi: {
        kind: "url",
        url: "https://example.com/alpha.png",
      },
    },
  }], "vi");

  const { html, searchState } = renderEditorPreviewDocumentHtml(blocks, {
    searchState: {
      query: "alpha",
      activeMatchIndex: 1,
      totalMatchCount: 0,
    },
    resolveImageSrc: (image) => image?.url ?? "",
  });

  assert.equal(searchState.totalMatchCount, 3);
  assert.match(html, /data-preview-search-match-index="0"/);
  assert.match(html, /data-preview-search-match-index="1"/);
  assert.match(html, /data-preview-search-match-index="2"/);
  assert.match(html, /translate-preview__search-match is-active/);
});

test("renderEditorPreviewDocumentHtml numbers a caption match spanning a styled boundary once", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "" },
      imageCaptions: { vi: "Al<strong>pha</strong>" },
      images: {
        vi: {
          kind: "url",
          url: "https://example.com/alpha.png",
        },
      },
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Alpha body" },
    },
  ], "vi");

  const { html, searchState } = renderEditorPreviewDocumentHtml(blocks, {
    searchState: {
      query: "alpha",
      activeMatchIndex: 0,
      totalMatchCount: 0,
    },
    resolveImageSrc: (image) => image?.url ?? "",
  });

  assert.equal(searchState.totalMatchCount, 2);

  // The caption match is split into two mark segments by <strong>, but both
  // segments belong to the same logical match: same index, both active.
  const captionHtml = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/.exec(html)[1];
  const captionIndexes = [...captionHtml.matchAll(/data-preview-search-match-index="(\d+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(captionIndexes, ["0", "0"]);
  assert.equal((captionHtml.match(/translate-preview__search-match is-active/g) ?? []).length, 2);

  // The next match on the page continues from the logical match count, not
  // from the number of rendered mark segments.
  const bodyHtml = /<p[^>]*data-row-id="row-2"[^>]*>([\s\S]*?)<\/p>/.exec(html)[1];
  assert.match(bodyHtml, /data-preview-search-match-index="1"/);
});

test("renderEditorPreviewDocumentHtml keeps row and language metadata on text blocks", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Alpha body" },
    footnotes: {},
    imageCaptions: {},
    images: {},
  }], "vi");

  const { html } = renderEditorPreviewDocumentHtml(blocks);

  assert.match(
    html,
    /<p class="translate-preview__block translate-preview__block--paragraph" data-preview-block="paragraph" data-row-id="row-1" lang="vi" data-tooltip="Double-click to edit\.">Alpha body<\/p>/,
  );
});

test("preview rendering and serialization preserve supported inline markup", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { ja: "<strong>Alpha</strong> <ruby>漢字<rt>よみ</rt></ruby>" },
    footnotes: {},
    imageCaptions: {},
    images: {},
  }], "ja");

  const rendered = renderEditorPreviewDocumentHtml(blocks, {
    searchState: {
      query: "よみ",
      activeMatchIndex: 0,
      totalMatchCount: 0,
    },
  });
  const serialized = serializeEditorPreviewHtml(blocks);

  assert.equal(rendered.searchState.totalMatchCount, 1);
  assert.match(rendered.html, /<strong>Alpha<\/strong>/);
  assert.match(rendered.html, /<ruby>漢字<rt><mark class="translate-preview__search-match is-active"/);
  assert.match(serialized, /<strong>Alpha<\/strong>/);
  assert.match(serialized, /<ruby>漢字<rt>よみ<\/rt><\/ruby>/);
});

test("every preview content block carries an edit hint and its own row and language", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "body-row",
      fields: { es: "Body [1]<hr>After separator" },
      footnotes: { es: [{ marker: 1, text: "First note" }] },
      images: { es: { kind: "url", url: "https://example.com/image.png" } },
      imageCaptions: { es: "Image caption" },
    },
    { rowId: "heading-row", textStyle: "heading1", fields: { es: "Heading" } },
    { rowId: "html-row", textStyle: "custom_html", fields: { es: "<div>Custom HTML</div>" } },
    { rowId: "note-only-row", fields: {}, footnotes: { es: [{ marker: 1, text: "Note without body text" }] } },
  ], "es");
  const { html } = renderEditorPreviewDocumentHtml(blocks, { resolveImageSrc: (image) => image.url });

  for (const [kind, rowId] of [
    ["paragraph", "body-row"], ["separator", "body-row"],
    ["image", "body-row"], ["image-caption", "body-row"],
    ["footnote", "body-row"], ["footnote", "note-only-row"],
    ["heading1", "heading-row"], ["custom-html", "html-row"],
  ]) {
    assert.ok(html.includes(`data-preview-block="${kind}" data-row-id="${rowId}" lang="es" data-tooltip="Double-click to edit."`), `${kind}: ${rowId}`);
  }
  assert.match(html, /href="#fnref-/);
  assert.doesNotMatch(serializeEditorPreviewHtml(blocks), /data-preview-block=|Double-click to edit/);
  assert.doesNotMatch(serializeEditorPreviewWordPress(blocks).content, /data-preview-block=|Double-click to edit/);
});

test("preview rendering and export escape literal quotes only once", () => {
  const quotedText = '"Hỡi các vị thần, hãy biết rằng Thượng Đế tồn tại."';
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: quotedText },
    footnotes: {},
    imageCaptions: {},
    images: {},
  }], "vi");

  const rendered = renderEditorPreviewDocumentHtml(blocks).html;
  const serialized = serializeEditorPreviewHtml(blocks);
  const plainText = serializeEditorPreviewPlainText(blocks);

  assert.match(rendered, /&quot;Hỡi các vị thần/);
  assert.doesNotMatch(rendered, /&amp;quot;/);
  assert.match(serialized, /<p>&quot;Hỡi các vị thần/);
  assert.doesNotMatch(serialized, /&amp;quot;/);
  assert.equal(plainText, quotedText);
});

test("preview rendering splits separator markup into a horizontal rule block", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Alpha<hr>Beta" },
    footnotes: {},
    imageCaptions: {},
    images: {},
  }], "vi");

  const rendered = renderEditorPreviewDocumentHtml(blocks);
  const serialized = serializeEditorPreviewWordPress(blocks);
  const plainText = serializeEditorPreviewPlainText(blocks);

  assert.match(rendered.html, /<p class="translate-preview__block translate-preview__block--paragraph"[^>]*>Alpha<\/p><hr class="translate-preview__separator"/);
  assert.match(rendered.html, /<hr class="translate-preview__separator"[\s\S]*<p class="translate-preview__block translate-preview__block--paragraph"[^>]*>Beta<\/p>/);
  assert.match(
    serialized.content,
    /<!-- wp:paragraph -->\n<p>Alpha<\/p>\n<!-- \/wp:paragraph -->\n\n<!-- wp:separator -->\n<hr class="wp-block-separator has-alpha-channel-opacity"\/>\n<!-- \/wp:separator -->\n\n<!-- wp:paragraph -->\n<p>Beta<\/p>/,
  );
  assert.equal(plainText, "Alpha\n\n---\n\nBeta");
});

function paragraphRow(fields, extra = {}) {
  return {
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields,
    footnotes: {},
    imageCaptions: {},
    images: {},
    ...extra,
  };
}

test("a blank line in a row makes paragraphs set like separate rows", () => {
  const blocks = buildEditorPreviewDocument([
    paragraphRow({ vi: "First <em>one\n\ntwo</em>\n \n\nThird line\nsame paragraph" }),
  ], "vi");
  assert.deepEqual(blocks.map((block) => [block.rowId, block.text]), [
    ["row-1", "First <em>one</em>"],
    ["row-1", "<em>two</em>"],
    ["row-1", "Third line\nsame paragraph"],
  ]);

  const rendered = renderEditorPreviewDocumentHtml(blocks);
  assert.equal(rendered.html.match(/<p class="translate-preview__block translate-preview__block--paragraph"/g).length, 3);
  assert.match(rendered.html, /data-row-id="row-1"[^>]*>Third line<br>same paragraph<\/p>/);
  assert.match(serializeEditorPreviewWordPress(blocks).content, /<p><em>two<\/em><\/p>\n<!-- \/wp:paragraph -->\n\n<!-- wp:paragraph -->\n<p>Third line<br>same paragraph<\/p>/);
  assert.equal(serializeEditorPreviewPlainText(blocks), "First one\n\ntwo\n\nThird line\nsame paragraph");
});

test("paragraph blocks keep their own footnotes and the quote attribution goes last", () => {
  const blocks = buildEditorPreviewDocument([
    paragraphRow(
      { vi: "Cites two[2].\n\nCites one[1].\n\nCites none." },
      {
        textStyle: "quote",
        footnotes: { vi: "[1] Note one\n\n[2] Note two\n\n[3] Note three" },
        attributions: { vi: "Author" },
      },
    ),
  ], "vi");
  assert.deepEqual(blocks.map((block) => block.footnotes.map((entry) => entry.marker)), [[2], [1], [3]]);
  assert.deepEqual(blocks.map((block) => block.attribution ?? ""), ["", "", "Author"]);

  const rendered = renderEditorPreviewDocumentHtml(blocks).html;
  assert.equal(rendered.match(/<blockquote /g).length, 3);
  assert.match(rendered, /Cites two<sup[^>]*><a[^>]*>1<\/a><\/sup>/);
  assert.match(rendered, /Cites one<sup[^>]*><a[^>]*>2<\/a><\/sup>/);
  assert.match(rendered, /Cites none\.<sup[^>]*><a[^>]*>3<\/a><\/sup><cite/);
});

test("a quote row of several paragraphs is one quote; the next quote row is another", () => {
  const blocks = buildEditorPreviewDocument([
    paragraphRow({ vi: "First.\n\nSecond.\n\nThird." }, { rowId: "q", textStyle: "quote", attributions: { vi: "Author" } }),
    paragraphRow({ vi: "Another quote." }, { rowId: "r", textStyle: "quote" }),
  ], "vi");
  const paragraph = (text) => `<!-- wp:paragraph -->\n<p>${text}</p>\n<!-- /wp:paragraph -->`;
  assert.equal(
    serializeEditorPreviewWordPress(blocks).content,
    `<!-- wp:quote -->\n<blockquote class="wp-block-quote">${paragraph("First.")}\n\n${paragraph("Second.")}\n\n${paragraph("Third.")}<cite>Author</cite></blockquote>\n<!-- /wp:quote -->`
      + `\n\n<!-- wp:quote -->\n<blockquote class="wp-block-quote">${paragraph("Another quote.")}</blockquote>\n<!-- /wp:quote -->`,
  );
  assert.equal(serializeEditorPreviewHtml(blocks).match(/<blockquote /g).length, 2);

  // The preview keeps a block per paragraph and marks those that continue a quote.
  const rendered = renderEditorPreviewDocumentHtml(blocks).html;
  assert.deepEqual(
    [...rendered.matchAll(/<blockquote class="([^"]*)"[^>]*>([^<]*)/g)].map((match) => [match[2], match[1].includes("quote-continued")]),
    [["First.", false], ["Second.", true], ["Third.", true], ["Another quote.", false]],
  );
});

test("a quote's footnotes keep their order and a separator ends the quote", () => {
  const footnoted = buildEditorPreviewDocument([
    paragraphRow(
      { vi: "Cites two[2].\n\nCites one[1]." },
      { rowId: "q", textStyle: "quote", footnotes: { vi: "[1] Note one\n\n[2] Note two" } },
    ),
  ], "vi");
  const { content, footnotes } = serializeEditorPreviewWordPress(footnoted);
  assert.equal(content.match(/<!-- wp:quote -->/g).length, 1);
  assert.match(content, /Cites two<sup[^]*>1<\/a><\/sup>[^]*Cites one<sup[^]*>2<\/a><\/sup>/);
  assert.deepEqual(footnotes.map((note) => note.content), ["Note two", "Note one"]);

  const separated = buildEditorPreviewDocument([
    paragraphRow({ vi: "One.\n\nTwo.<hr>Three." }, { rowId: "q", textStyle: "quote" }),
  ], "vi");
  const wp = serializeEditorPreviewWordPress(separated).content;
  assert.equal(wp.match(/<!-- wp:quote -->/g).length, 2);
  assert.match(wp, /<p>One\.<\/p>[^]*<p>Two\.<\/p>[^]*<\/blockquote>[^]*wp:separator[^]*<p>Three\.<\/p>/);
});

test("headings split at a blank line like separate heading rows", () => {
  const blocks = buildEditorPreviewDocument([
    paragraphRow({ vi: "Part one\n\nThe beginning\nof it" }, { textStyle: "heading1" }),
  ], "vi");
  const rendered = renderEditorPreviewDocumentHtml(blocks).html;
  assert.equal(rendered.match(/<h1 /g).length, 2);
  assert.match(rendered, /<h1 [^>]*>The beginning<br>of it<\/h1>/);
});

test("subtitle cues and custom HTML keep blank lines inside their block", () => {
  const blocks = buildEditorPreviewDocument([
    paragraphRow({ vi: "Line one\n\nline two" }, { srtTiming: { startMs: 0, endMs: 1000 } }),
    paragraphRow({ vi: "<p>A</p>\n\n<p>B</p>" }, { rowId: "row-2", textStyle: "custom_html" }),
  ], "vi");
  assert.deepEqual(blocks.map((block) => block.text), ["Line one\n\nline two", "<p>A</p>\n\n<p>B</p>"]);
  assert.match(renderEditorPreviewDocumentHtml(blocks).html, />Line one<br><br>line two<\/p>/);
});

test("preview footnote refs preserve inline markup when markers are inside tags", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "<strong>Alpha [1] body</strong>" },
    footnotes: { vi: "Marked note" },
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /<!-- wp:paragraph -->/);
  assert.match(html, /<strong>Alpha <sup class="fn">/);
  assert.match(html, /<a id="[0-9a-f-]{36}-link" href="#[0-9a-f-]{36}" role="doc-noteref" aria-label="Footnote 1">1<\/a>/);
  assert.match(html, /<\/sup> body<\/strong>/);
  assert.doesNotMatch(html, /&lt;\/strong&gt;/);
});

test("preview renders a footnote ref once when a search match ends inside its marker", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "foo[1] body" },
    footnotes: { vi: "Split note" },
    imageCaptions: {},
    images: {},
  }], "vi");

  const { html } = renderEditorPreviewDocumentHtml(blocks, {
    searchState: {
      // Matches "o[1", so the search range ends inside the "[1]" marker (3..6).
      query: "o[1",
      activeMatchIndex: 0,
      totalMatchCount: 0,
    },
  });

  assert.equal((html.match(/translate-preview__footnote-ref/g) ?? []).length, 1);
  assert.match(html, /translate-preview__search-match/);
});

test("preview footnotes do not render an automatic separator", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Alpha body [1]" },
    footnotes: { vi: "Plain note" },
    imageCaptions: {},
    images: {},
  }], "vi");

  const { html } = renderEditorPreviewDocumentHtml(blocks);

  assert.match(html, /<ol class="wp-block-footnotes">/);
  assert.doesNotMatch(html, /translate-preview__separator[\s\S]*wp-block-footnotes/);
});

test("preview appends footnote refs with no matching marker without changing text", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Alpha body [100]" },
    footnotes: {
      vi: [
        { marker: 3, text: "Third note" },
        { marker: 1, text: "First note" },
      ],
    },
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /Alpha body \[100\]<sup class="fn">/);
  assert.match(html, /<\/sup><sup class="fn-sep" aria-hidden="true">,<\/sup><sup class="fn"><a id="[0-9a-f-]{36}-link" href="#[0-9a-f-]{36}" role="doc-noteref" aria-label="Footnote 2">2<\/a><\/sup>/);
});

test("adjacent inline footnote markers separate with a superscript comma", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Twin[1][2] end" },
    footnotes: {
      vi: [
        { marker: 1, text: "First note" },
        { marker: 2, text: "Second note" },
      ],
    },
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /1<\/a><\/sup><sup class="fn-sep" aria-hidden="true">,<\/sup><sup class="fn"><a id="[0-9a-f-]{36}-link" href="#[0-9a-f-]{36}" role="doc-noteref" aria-label="Footnote 2">2<\/a><\/sup> end/);
});

test("adjacent markers across a style boundary still take the comma", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "<strong>Twin[1]</strong>[2] end" },
    footnotes: {
      vi: [
        { marker: 1, text: "First note" },
        { marker: 2, text: "Second note" },
      ],
    },
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /1<\/a><\/sup><\/strong><sup class="fn-sep" aria-hidden="true">,<\/sup><sup class="fn"><a id="[0-9a-f-]{36}-link" href="#[0-9a-f-]{36}" role="doc-noteref" aria-label="Footnote 2">2<\/a><\/sup> end/);
});

test("space-separated footnote markers keep the space and get no comma", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Twin[1] [2] end" },
    footnotes: {
      vi: [
        { marker: 1, text: "First note" },
        { marker: 2, text: "Second note" },
      ],
    },
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /1<\/a><\/sup> <sup class="fn">/);
  assert.doesNotMatch(html, /fn-sep/);
});

test("an appended footnote ref directly after an inline marker takes the comma", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "End[1]" },
    footnotes: {
      vi: [
        { marker: 1, text: "Inline note" },
        { marker: 2, text: "Row-level note" },
      ],
    },
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /End<sup class="fn"><a id="[0-9a-f-]{36}-link" href="#[0-9a-f-]{36}" role="doc-noteref" aria-label="Footnote 1">1<\/a><\/sup><sup class="fn-sep" aria-hidden="true">,<\/sup><sup class="fn">/);
});

test("preview mode separates adjacent footnote markers with a superscript comma", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Twin[1][2] end" },
    footnotes: {
      vi: [
        { marker: 1, text: "First note" },
        { marker: 2, text: "Second note" },
      ],
    },
    imageCaptions: {},
    images: {},
  }], "vi");

  const { html } = renderEditorPreviewDocumentHtml(blocks);

  assert.match(html, /1<\/a><\/sup><sup class="translate-preview__footnote-sep" aria-hidden="true">,<\/sup><sup class="translate-preview__footnote-ref fn"/);
});

test("preview ignores escaped literal markers before footnote refs", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Literal \\[100\\] then note [1] end" },
    footnotes: {
      vi: [{ marker: 1, text: "One" }],
    },
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /Literal \[100\] then note <sup class="fn">/);
  assert.match(html, /<\/sup> end<\/p>/);
  assert.doesNotMatch(html, /\[1<sup/);
});

test("preview search counting and stepping wrap through all matches", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "alpha beta alpha" },
    footnotes: {},
    imageCaptions: {},
    images: {},
  }], "vi");

  assert.equal(countEditorPreviewSearchMatches(blocks, "alpha"), 2);
  assert.deepEqual(
    normalizeEditorPreviewSearchForDocument(blocks, {
      query: "alpha",
      activeMatchIndex: 8,
      totalMatchCount: 0,
    }),
    {
      query: "alpha",
      activeMatchIndex: 1,
      totalMatchCount: 2,
    },
  );
  assert.deepEqual(
    stepEditorPreviewSearchState(blocks, {
      query: "alpha",
      activeMatchIndex: 1,
      totalMatchCount: 2,
    }, "next"),
    {
      query: "alpha",
      activeMatchIndex: 0,
      totalMatchCount: 2,
    },
  );
});

test("serializeEditorPreviewHtml uses semantic tags and repo-relative uploaded image paths", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "heading1",
      fields: { vi: "Chapter Title" },
      footnotes: {},
      imageCaptions: {},
      images: {},
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "quote",
      fields: { vi: "Quoted line" },
      footnotes: { vi: "Footnote line" },
      imageCaptions: { vi: "Caption line" },
      images: {
        vi: {
          kind: "upload",
          path: "chapters/chapter-1/images/row-2/image.png",
          filePath: "/tmp/row-2/image.png",
        },
      },
    },
  ], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /^<meta charset='utf-8'>/);
  assert.match(html, /<!-- wp:heading \{"level":1\} -->/);
  assert.match(html, /<h1 class="wp-block-heading">Chapter Title<\/h1>/);
  assert.match(html, /<!-- wp:quote -->/);
  assert.match(
    html,
    /<blockquote class="wp-block-quote"><!-- wp:paragraph -->\n<p>Quoted line<sup class="fn">/,
  );
  assert.doesNotMatch(html, /<!-- wp:footnotes \/-->/);
  assert.match(html, /role="doc-endnotes"/);
  assert.match(html, /Footnote line/);
  assert.match(html, /<figure/);
  assert.match(html, /src="chapters\/chapter-1\/images\/row-2\/image.png"/);
  assert.match(html, /<figcaption/);
});

test("serializeEditorPreviewHtml uses centered HTML for centered plain text", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "centered",
    fields: { vi: "Centered line" },
    footnotes: {},
    imageCaptions: {},
    images: {},
  }], "vi");

  const html = serializeEditorPreviewHtml(blocks);

  assert.match(html, /<!-- wp:paragraph \{"style":\{"typography":\{"textAlign":"center"\}\}\} -->/);
  assert.match(html, /<p class="has-text-align-center">Centered line<\/p>/);
});

test("serializeEditorPreviewPlainText strips markup and numbers footnotes across blocks", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "heading1",
      fields: { vi: "<strong>Title</strong>" },
      imageCaptions: {},
      images: {},
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Alpha [1] body" },
      footnotes: { vi: [{ marker: 1, text: "First note" }] },
      imageCaptions: {},
      images: {},
    },
    {
      rowId: "row-3",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Beta end" },
      footnotes: { vi: [{ marker: 1, text: "Second note" }] },
      imageCaptions: {},
      images: {},
    },
  ], "vi");

  const text = serializeEditorPreviewPlainText(blocks);

  assert.equal(text, [
    "Title",
    "Alpha [1] body",
    "Beta end [2]",
    "[1] First note\n[2] Second note",
  ].join("\n\n"));
});

test("book clipboard formats restart footnotes for each chapter", () => {
  const note = (bookItemId, rowId, text, body) => ({
    kind: "text", bookItemId, rowId, text, footnotes: [{ marker: 1, text: body }],
  });
  const blocks = [
    note("chapter-a", "row-1", "Alpha[1]", "First note"),
    note("chapter-a", "row-2", "Beta[1]", "Second note"),
    note("chapter-b", "row-1", "Gamma[1]", "Third note"),
  ];
  assert.equal(serializeEditorPreviewPlainText(blocks), [
    "Alpha[1]", "Beta[2]", "[1] First note\n[2] Second note", "Gamma[1]", "[1] Third note",
  ].join("\n\n"));

  const html = serializeEditorPreviewHtml(blocks);
  const references = [...html.matchAll(/href="#([^"]+)" role="doc-noteref" aria-label="Footnote \d+">(\d+)<\/a>/g)];
  assert.deepEqual(references.map((reference) => reference[2]), ["1", "2", "1"]);
  assert.equal(new Set(references.map((reference) => reference[1])).size, 3);
  assert.match(html, /First note[\s\S]*Second note[\s\S]*<p>Gamma[\s\S]*Third note/);
  for (const [, target] of references) assert.ok(html.includes(`<li id="${target}"`));
});

test("serializeEditorPreviewPlainText keeps escaped literal markers as text", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Literal \\[100\\] then note [1] end" },
    footnotes: { vi: [{ marker: 1, text: "One" }] },
    imageCaptions: {},
    images: {},
  }], "vi");

  const text = serializeEditorPreviewPlainText(blocks);

  assert.equal(text, "Literal [100] then note [1] end\n\n[1] One");
});

test("serializeEditorPreviewPlainText includes image captions and skips captionless images", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Before image" },
      imageCaptions: { vi: "A <em>nice</em> caption" },
      images: { vi: { kind: "url", url: "https://example.com/image.png" } },
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: {},
      imageCaptions: {},
      images: { vi: { kind: "url", url: "https://example.com/plain.png" } },
    },
  ], "vi");

  const text = serializeEditorPreviewPlainText(blocks);

  assert.equal(text, "Before image\n\nA nice caption");
});

test("preview mode constant remains stable", () => {
  assert.equal(EDITOR_MODE_PREVIEW, "preview");
});

test("HTML exports complete formatted notes with reciprocal links and row-local markers", () => {
  const blocks = [
    {
      kind: "text", rowId: "row-1", languageCode: "vi", textStyle: "paragraph",
      text: "Literal \\[2\\], first <strong>[2]</strong> then [1].",
      footnotes: [
        { marker: 1, text: 'Second <a href="https://example.com/source?a=1&b=2">source</a>' },
        { marker: 2, text: "Đầu tiên <em>formatted</em> & safe\nNext line\n\nNext paragraph" },
      ],
    },
    {
      kind: "text", rowId: "row-2", languageCode: "vi", textStyle: "paragraph",
      text: "Another row [1].",
      footnotes: [{ marker: 1, text: "Distinct row note" }, { marker: 3, text: "Unmarked note" }],
    },
  ];
  const html = serializeEditorPreviewHtml(blocks);
  const refs = [...html.matchAll(/<a id="([^"]+)" href="#([^"]+)" role="doc-noteref" aria-label="Footnote (\d+)">/g)];
  assert.deepEqual(refs.map((ref) => ref[3]), ["1", "2", "3", "4"]);
  for (const [, referenceId, noteId] of refs) {
    assert.ok(html.includes(`<li id="${noteId}" tabindex="-1">`));
    assert.ok(html.includes(`<a href="#${referenceId}" role="doc-backlink"`));
  }
  assert.match(html, /Literal \[2\], first <strong><sup/);
  assert.match(html, /Đầu tiên <em>formatted<\/em> &amp; safe<br>Next line<\/p><p[^>]+text-indent:1.5em">Next paragraph/);
  assert.match(html, /Second <a href="https:\/\/example.com\/source\?a=1&amp;b=2">source<\/a>/);
  assert.match(html, /Distinct row note/);
  assert.match(html, /Unmarked note/);
  assert.match(html, /<h2 id="[^"]+">Footnotes<\/h2>\n<ol>/);
  assert.doesNotMatch(html, /data-fn=|wp:footnotes/);
});

test("HTML repeated citations share one note and return to each occurrence across separators", () => {
  const html = serializeEditorPreviewHtml([{
    kind: "text", rowId: "repeated", languageCode: "en", textStyle: "paragraph",
    text: "First [1], again <em>[1]</em>.<hr>Last [1].",
    footnotes: [{ marker: 1, text: "One shared note" }],
  }]);
  const refs = [...html.matchAll(/<a id="([^"]+)" href="#([^"]+)" role="doc-noteref"/g)];
  assert.equal(refs.length, 3);
  assert.equal(new Set(refs.map((ref) => ref[1])).size, 3);
  assert.equal(new Set(refs.map((ref) => ref[2])).size, 1);
  assert.equal((html.match(/One shared note/g) ?? []).length, 1);
  assert.equal((html.match(/<li /g) ?? []).length, 1);
  refs.forEach((ref, index) => {
    assert.ok(html.includes(`<a href="#${ref[1]}" role="doc-backlink" aria-label="Back to reference ${index + 1} for footnote 1">`));
  });
  assert.doesNotMatch(html, /\[1\]/);
});

test("HTML without footnotes has no empty notes section", () => {
  for (const blocks of [[], [{ kind: "text", text: "No notes [1].", textStyle: "paragraph" }]]) {
    assert.doesNotMatch(serializeEditorPreviewHtml(blocks), /Footnotes|doc-endnotes|doc-noteref|wp:footnotes/);
  }
});

test("serializeEditorPreviewWordPress returns content plus matching footnote meta", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Alpha body [1]" },
    footnotes: { vi: "Footnote <strong>bold</strong> text" },
    imageCaptions: { vi: "Caption" },
    images: {
      vi: {
        kind: "upload",
        path: "chapters/ch-1/images/row-1/image.png",
        filePath: "/tmp/image.png",
      },
    },
  }], "vi");

  const { content, footnotes, title } = serializeEditorPreviewWordPress(blocks);

  assert.equal(title, null);
  assert.doesNotMatch(content, /<meta charset/);
  assert.match(content, /^<!-- wp:paragraph -->/);
  assert.match(content, /<!-- wp:footnotes \/-->/);
  assert.doesNotMatch(content, /doc-endnotes|doc-noteref|Footnote <strong>/);
  assert.doesNotMatch(
    content,
    /<!-- wp:separator -->\n<hr class="wp-block-separator has-alpha-channel-opacity"\/>\n<!-- \/wp:separator -->\n\n<!-- wp:footnotes \/-->/,
  );
  assert.match(
    content,
    /<\/figure>\n<!-- \/wp:image -->\n\n<!-- wp:footnotes \/-->/,
  );
  assert.match(content, /src="chapters\/ch-1\/images\/row-1\/image\.png"/);
  // Captions are upright: no italics wrapped around the caption text.
  assert.match(content, /<figcaption class="wp-element-caption">Caption<\/figcaption>/);

  assert.equal(footnotes.length, 1);
  assert.match(footnotes[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(footnotes[0].content, "Footnote <strong>bold</strong> text");
  assert.ok(content.includes(`<sup data-fn="${footnotes[0].id}" class="fn">`));
});

test("serializeEditorPreviewWordPress omits footnote markup without footnotes", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: "Plain paragraph" },
    footnotes: {},
    imageCaptions: {},
    images: {},
  }], "vi");

  const { content, footnotes } = serializeEditorPreviewWordPress(blocks);

  assert.deepEqual(footnotes, []);
  assert.doesNotMatch(content, /wp:footnotes/);
  assert.doesNotMatch(content, /wp:separator/);
  assert.match(content, /<!-- wp:paragraph -->/);
});

test("serializeEditorPreviewWordPress maps every text style to its block markup", () => {
  const styleRow = (rowId, textStyle, text) => ({
    rowId,
    lifecycleState: "active",
    textStyle,
    fields: { vi: text },
    footnotes: {},
    imageCaptions: {},
    images: {},
  });
  // The paragraph row leads so the H1 stays an in-body heading instead of
  // being promoted to the post title.
  const blocks = buildEditorPreviewDocument([
    styleRow("row-p", "paragraph", "Plain paragraph"),
    styleRow("row-h1", "heading1", "Another chapter"),
    styleRow("row-h2", "heading2", "Section"),
    styleRow("row-h3", "heading3", "Subsection"),
    styleRow("row-q", "quote", "Quoted passage"),
    styleRow("row-i", "indented", "Indented passage"),
    styleRow("row-c", "centered", "Centered passage"),
  ], "vi");

  const { content, title } = serializeEditorPreviewWordPress(blocks);

  assert.equal(title, null);
  assert.ok(content.includes("<!-- wp:paragraph -->\n<p>Plain paragraph</p>\n<!-- /wp:paragraph -->"));
  assert.ok(content.includes('<!-- wp:heading -->\n<h2 class="wp-block-heading">Another chapter</h2>\n<!-- /wp:heading -->'));
  assert.ok(content.includes('<!-- wp:heading -->\n<h2 class="wp-block-heading">Section</h2>\n<!-- /wp:heading -->'));
  assert.ok(content.includes('<!-- wp:heading {"level":3} -->\n<h3 class="wp-block-heading">Subsection</h3>\n<!-- /wp:heading -->'));
  assert.doesNotMatch(content, /<h1\b/);
  assert.match(renderEditorPreviewDocumentHtml(blocks).html, /<h3\b[^>]*>Subsection<\/h3>/);
  const clipboardHtml = serializeEditorPreviewHtml(blocks);
  assert.match(clipboardHtml, /<h1 class="wp-block-heading">Another chapter<\/h1>/);
  assert.match(clipboardHtml, /<h2 [^>]*font-size:2em">Section<\/h2>/);
  assert.match(clipboardHtml, /<h3 [^>]*font-size:1.5em">Subsection<\/h3>/);
  assert.ok(content.includes(
    '<!-- wp:quote -->\n<blockquote class="wp-block-quote"><!-- wp:paragraph -->\n<p>Quoted passage</p>\n<!-- /wp:paragraph --></blockquote>\n<!-- /wp:quote -->',
  ));
  assert.ok(content.includes(
    '<!-- wp:paragraph {"style":{"spacing":{"padding":{"left":"2em"}}}} -->\n<p style="padding-left:2em">Indented passage</p>\n<!-- /wp:paragraph -->',
  ));
  assert.ok(content.includes(
    '<!-- wp:paragraph {"style":{"typography":{"textAlign":"center"}}} -->\n<p class="has-text-align-center">Centered passage</p>\n<!-- /wp:paragraph -->',
  ));
  assert.doesNotMatch(content, /no_toc/);
});

test("serializeEditorPreviewWordPress keeps inline links in body and footnotes", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: { vi: 'Read <a href="https://example.com/page?a=1&amp;b=2">the page</a> [1]' },
    footnotes: { vi: 'See <a href="https://example.com/note">the note</a>' },
    imageCaptions: {},
    images: {},
  }], "vi");

  const { content, footnotes } = serializeEditorPreviewWordPress(blocks);

  assert.ok(content.includes('Read <a href="https://example.com/page?a=1&amp;b=2">the page</a>'));
  assert.equal(footnotes.length, 1);
  assert.equal(footnotes[0].content, 'See <a href="https://example.com/note">the note</a>');
});

function wordPressTitleFixtureRows() {
  return [
    {
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "heading1",
      fields: { vi: "<strong>Chương 3</strong> – Trận chiến" },
      footnotes: {},
      imageCaptions: {},
      images: {},
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Body text" },
      footnotes: {},
      imageCaptions: {},
      images: {},
    },
  ];
}

test("serializeEditorPreviewWordPress promotes a leading H1 to the post title", () => {
  const blocks = buildEditorPreviewDocument(wordPressTitleFixtureRows(), "vi");

  const { content, title } = serializeEditorPreviewWordPress(blocks);

  assert.equal(title, "Chương 3 – Trận chiến");
  assert.equal(extractWordPressLeadingHeadingTitle(blocks), "Chương 3 – Trận chiến");
  assert.doesNotMatch(content, /wp:heading/);
  assert.doesNotMatch(content, /Chương 3/);
  assert.match(content, /Body text/);
  assert.doesNotMatch(content, /no_toc/);
});

test("serializeEditorPreviewWordPress keeps additional chapter titles in the article as H2", () => {
  const rows = [
    ...wordPressTitleFixtureRows(),
    {
      rowId: "row-3",
      lifecycleState: "active",
      textStyle: "heading1",
      fields: { vi: "Second chapter heading" },
      footnotes: {},
      imageCaptions: {},
      images: {},
    },
  ];
  const blocks = buildEditorPreviewDocument(rows, "vi");

  const { content, title } = serializeEditorPreviewWordPress(blocks);

  assert.equal(title, "Chương 3 – Trận chiến");
  assert.match(content, /<h2 class="wp-block-heading">Second chapter heading<\/h2>/);
  assert.doesNotMatch(content, /<h1\b/);
  assert.doesNotMatch(content, /no_toc/);
});

test("serializeEditorPreviewWordPress does not promote H1s that are not first or carry footnotes", () => {
  const h1WithFootnote = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "heading1",
    fields: { vi: "Heading [1]" },
    footnotes: { vi: "A note" },
    imageCaptions: {},
    images: {},
  }], "vi");
  const withFootnoteResult = serializeEditorPreviewWordPress(h1WithFootnote);
  assert.equal(withFootnoteResult.title, null);
  assert.match(withFootnoteResult.content, /<h2 class="wp-block-heading">Heading <sup data-fn=/);
  assert.equal(withFootnoteResult.footnotes[0].content, "A note");
  assert.doesNotMatch(withFootnoteResult.content, /no_toc/);

  const imageFirst = buildEditorPreviewDocument([
    {
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "" },
      footnotes: {},
      imageCaptions: { vi: "Cover" },
      images: { vi: { kind: "url", url: "https://example.com/cover.png" } },
    },
    {
      rowId: "row-2",
      lifecycleState: "active",
      textStyle: "heading1",
      fields: { vi: "Not a title" },
      footnotes: {},
      imageCaptions: {},
      images: {},
    },
  ], "vi");
  const imageFirstResult = serializeEditorPreviewWordPress(imageFirst);
  assert.equal(imageFirstResult.title, null);
  assert.match(imageFirstResult.content, /<h2 class="wp-block-heading">Not a title<\/h2>/);
});

test("WordPress nests custom HTML headings and preserves hand-authored markup around them", () => {
  const literal = '<!-- <h1> -->\n<script>const tag = "<h1>";</script><textarea><h2></textarea>';
  const markup = '<H1 id="one" title="a > <h1>">One</H1><h2>Two</h2><h3>Three</h3><h6>Six</h6>';
  const blocks = [{ kind: "text", textStyle: "custom_html", text: literal + markup }];
  const expected = '<H2 id="one" title="a > <h1>">One</H2>';
  assert.ok(serializeEditorPreviewWordPress(blocks).content.includes(literal + expected + '<h2>Two</h2><h3>Three</h3><h6>Six</h6>'));
  assert.ok(serializeEditorPreviewWordPress(blocks, { wholeBook: true }).content.includes(literal + expected + '<h3>Two</h3><h4>Three</h4><h6>Six</h6>'));
  assert.ok(serializeEditorPreviewHtml(blocks).includes(literal + markup));
});

test("quote attribution stays attached in preview, WordPress, HTML and plain text", () => {
  const blocks = buildEditorPreviewDocument([{ rowId: "q", textStyle: "quote", fields: { en: "Body" }, attributions: { en: 'Author & <b>Source</b>' } }], "en");
  const preview = renderEditorPreviewDocumentHtml(blocks, { searchState: { query: "Source" } });
  assert.match(preview.html, /<blockquote[\s\S]*<cite class="translate-preview__attribution"[\s\S]*Author &amp; <strong>[\s\S]*Source[\s\S]*<\/cite><\/blockquote>/);
  assert.equal(countEditorPreviewSearchMatches(blocks, "Source"), 1);
  const wp = serializeEditorPreviewWordPress(blocks).content;
  assert.match(wp, /<cite>Author &amp; <strong>Source<\/strong><\/cite><\/blockquote>/);
  assert.doesNotMatch(wp, /font-size|text-align/);
  assert.match(serializeEditorPreviewHtml(blocks), /<cite style="display:block;font-size:90%;text-align:right;font-style:normal">/);
  assert.match(serializeEditorPreviewHtml(blocks), /<blockquote class="wp-block-quote">/);
  assert.equal(serializeEditorPreviewPlainText(blocks), "Body\n\nAuthor & Source");
});

test("a caption or attribution paragraph break is one empty line and a single return a line break", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "q",
      textStyle: "quote",
      fields: { en: "Body" },
      attributions: { en: "Author,\nWork\n\n \n\nYear\n" },
    },
    {
      rowId: "image",
      textStyle: "paragraph",
      fields: { en: "" },
      imageCaptions: { en: "\nTitle\r\nArtist\n\n\nSource\n" },
      images: { en: { kind: "url", url: "https://example.com/plate.png" } },
    },
  ], "en");
  const preview = renderEditorPreviewDocumentHtml(blocks, { resolveImageSrc: (image) => image?.url ?? "" }).html;
  assert.match(preview, /<cite class="translate-preview__attribution"[^>]*>Author,<br>Work<br><br>Year<\/cite>/);
  assert.match(preview, /<figcaption class="translate-preview__image-caption"[^>]*>Title<br>Artist<br><br>Source<\/figcaption>/);
  const wp = serializeEditorPreviewWordPress(blocks).content;
  assert.match(wp, /<cite>Author,<br>Work<br><br>Year<\/cite>/);
  assert.match(wp, /<figcaption class="wp-element-caption">Title<br>Artist<br><br>Source<\/figcaption>/);
});

test("an attribution-only quote and quotes with separators retain their source once", () => {
  for (const text of ["", "First<hr>Second", "First<hr>"]) {
    const blocks = buildEditorPreviewDocument([{ textStyle: "quote", fields: { en: text }, attributions: { en: "Author" } }], "en");
    assert.equal((serializeEditorPreviewWordPress(blocks).content.match(/<cite>Author<\/cite>/g) ?? []).length, 1);
    assert.equal((renderEditorPreviewDocumentHtml(blocks).html.match(/>Author<\/cite>/g) ?? []).length, 1);
    assert.match(serializeEditorPreviewPlainText(blocks), /Author$/);
  }
});

test("an attribution-only quote cites the text before it, at that text's margin", () => {
  const citing = { rowId: "a", textStyle: "quote", fields: { en: "" }, attributions: { en: "Author" } };
  const body = buildEditorPreviewDocument([
    { rowId: "p", fields: { en: "Body text [1]." }, footnotes: { en: "[1] A note." } },
    { rowId: "n", fields: { en: "" }, footnotes: { en: "A row note." } },
    citing,
  ], "en");
  // The citation joins the body text, past the footnote-only row, with no quote.
  assert.equal(body.length, 2);
  assert.equal(body[0].attribution, "Author");
  assert.equal(body[0].attributionRowId, "a");
  const preview = renderEditorPreviewDocumentHtml(body).html;
  assert.match(preview, /<p [^>]*data-row-id="p"[^>]*>Body text <sup[^]*<\/sup>\.<cite class="translate-preview__attribution" data-preview-block="attribution" data-row-id="a"[^>]*>Author<\/cite><\/p>/);
  assert.doesNotMatch(preview, /blockquote/);
  const wp = serializeEditorPreviewWordPress(body).content;
  assert.match(wp, /<!-- \/wp:paragraph -->\n\n<!-- wp:paragraph {"style":{"typography":{"textAlign":"right"}}} -->\n<p class="has-text-align-right"><cite>Author<\/cite><\/p>/);
  assert.doesNotMatch(wp, /wp:quote/);
  assert.match(serializeEditorPreviewHtml(body), /<p class="has-text-align-right"><cite style="display:block;font-size:90%;text-align:right;font-style:normal">Author<\/cite><\/p>/);
  assert.match(serializeEditorPreviewPlainText(body), /^Body text \[1\]\.\n\nAuthor\n\n/);

  // After a quote it is exactly that quote's own citation.
  const quoted = buildEditorPreviewDocument([{ rowId: "q", textStyle: "quote", fields: { en: "A quote." } }, citing], "en");
  assert.equal(quoted.length, 1);
  assert.match(renderEditorPreviewDocumentHtml(quoted).html, /<blockquote [^>]*>A quote\.<cite [^>]*data-row-id="a"[^>]*>Author<\/cite><\/blockquote>/);
  assert.match(serializeEditorPreviewWordPress(quoted).content, /<p>A quote\.<\/p>\n<!-- \/wp:paragraph --><cite>Author<\/cite><\/blockquote>/);

  // With nothing to cite, or notes of its own, it stands alone: no empty quote.
  const image = { kind: "upload", path: "chapters/c/images/i/image.png", filePath: "/tmp/image.png" };
  for (const previous of [
    [],
    [{ rowId: "h", textStyle: "heading1", fields: { en: "A heading" } }],
    [{ rowId: "l", textStyle: "list_bullet", fields: { en: "One\nTwo" } }],
    [{ rowId: "i", fields: { en: "" }, images: { en: image } }],
    [{ rowId: "s", fields: { en: "Text<hr>" } }],
    [{ rowId: "c", textStyle: "quote", fields: { en: "Cited." }, attributions: { en: "Someone" } }],
  ]) {
    const blocks = buildEditorPreviewDocument([...previous, citing], "en");
    assert.equal(blocks.at(-1).rowId, "a");
    const html = renderEditorPreviewDocumentHtml(blocks).html;
    assert.match(html, /<cite class="translate-preview__attribution" data-preview-block="attribution" data-row-id="a"[^>]*>Author<\/cite>$/);
    assert.doesNotMatch(html, /<blockquote[^>]*data-row-id="a"/);
    assert.match(serializeEditorPreviewWordPress(blocks).content, /<p class="has-text-align-right"><cite>Author<\/cite><\/p>\n<!-- \/wp:paragraph -->$/);
  }
  const noted = buildEditorPreviewDocument([
    { rowId: "p", fields: { en: "Body text." } },
    { ...citing, footnotes: { en: "A note on the source." } },
  ], "en");
  assert.equal(noted.length, 2);
  assert.match(renderEditorPreviewDocumentHtml(noted).html, /<\/p><cite [^>]*data-row-id="a"[^>]*>Author<sup[^]*<\/sup><\/cite><ol/);
});

test("blank quote attribution is absent from preview and all clipboard formats", () => {
  for (const attribution of ["", " \n\t"]) {
    const blocks = buildEditorPreviewDocument([{ textStyle: "quote", fields: { en: "Body" }, attributions: { en: attribution } }], "en");
    assert.equal(blocks[0].attribution, undefined);
    // Also tolerate callers supplying their own blocks without normalization.
    for (const input of [blocks, [{ ...blocks[0], attribution }]]) {
      assert.doesNotMatch(renderEditorPreviewDocumentHtml(input).html, /<cite/);
      assert.doesNotMatch(serializeEditorPreviewHtml(input), /<cite/);
      assert.doesNotMatch(serializeEditorPreviewWordPress(input).content, /<cite/);
    }
    assert.equal(serializeEditorPreviewPlainText(blocks), "Body");
  }
});

function listRowBlocks(textStyle = "list_number") {
  return buildEditorPreviewDocument([
    paragraphRow(
      { vi: "First <strong>bold</strong>[1]\n\tSub one\n\n\tSub two\n\t\tDeep\nSecond" },
      { rowId: "row-l", textStyle, footnotes: { vi: "[1] A note" } },
    ),
  ], "vi");
}

test("a list row stays one block, blank lines and all", () => {
  const blocks = listRowBlocks();
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].textStyle, "list_number");
  assert.equal(blocks[0].footnotes.length, 1);
});

test("preview draws a list row as nested lists with each level's style", () => {
  const html = renderEditorPreviewDocumentHtml(listRowBlocks()).html;
  assert.match(
    html,
    /^<ol class="translate-preview__block translate-preview__block--list" data-preview-block="list" data-row-id="row-l" lang="vi"[^>]*style="list-style-type:decimal"><li>First <strong>bold<\/strong><sup[^>]*>.*?<\/sup><ol style="list-style-type:lower-alpha"><li>Sub one<\/li><li>Sub two<ol style="list-style-type:lower-roman"><li>Deep<\/li><\/ol><\/li><\/ol><\/li><li>Second<\/li><\/ol>/,
  );
  const bullets = renderEditorPreviewDocumentHtml(listRowBlocks("list_bullet")).html;
  assert.match(bullets, /^<ul class="translate-preview__block translate-preview__block--list"[^>]*style="list-style-type:disc"><li>/);
  assert.match(bullets, /<ul style="list-style-type:circle"><li>Sub one/);
  assert.match(bullets, /<ul style="list-style-type:square"><li>Deep/);
});

test("WordPress gets nested core list blocks with each ordered level's type", () => {
  const { content } = serializeEditorPreviewWordPress(listRowBlocks("list_roman"));
  assert.ok(content.startsWith(
    '<!-- wp:list {"ordered":true,"type":"upper-roman"} -->\n<ol class="wp-block-list" style="list-style-type:upper-roman"><!-- wp:list-item -->\n<li>First <strong>bold</strong><sup data-fn=',
  ));
  assert.ok(content.includes(
    '<!-- wp:list {"ordered":true,"type":"upper-alpha"} -->\n<ol class="wp-block-list" style="list-style-type:upper-alpha"><!-- wp:list-item -->\n<li>Sub one</li>\n<!-- /wp:list-item --><!-- wp:list-item -->\n<li>Sub two<!-- wp:list {"ordered":true} -->\n<ol class="wp-block-list"><!-- wp:list-item -->\n<li>Deep</li>\n<!-- /wp:list-item --></ol>\n<!-- /wp:list --></li>',
  ));
  assert.match(content, /<li>Second<\/li>\n<!-- \/wp:list-item --><\/ol>\n<!-- \/wp:list -->\n\n<!-- wp:footnotes \/-->/);

  const bullets = serializeEditorPreviewWordPress(listRowBlocks("list_bullet")).content;
  assert.ok(bullets.startsWith('<!-- wp:list -->\n<ul class="wp-block-list"><!-- wp:list-item -->'));
  assert.doesNotMatch(bullets, /list-style-type/, "WordPress themes style bullets by level");
  assert.match(serializeEditorPreviewHtml(listRowBlocks("list_bullet")), /<ul class="wp-block-list" style="list-style-type:circle">/);
});

test("plain text writes list markers and indents each level four spaces", () => {
  assert.equal(
    serializeEditorPreviewPlainText(listRowBlocks("list_letter")),
    "a. First bold[1]\n    i. Sub one\n    ii. Sub two\n        1. Deep\nb. Second\n\n[1] A note",
  );
});

function mediaBlocks() {
  return buildEditorPreviewDocument([
    {
      rowId: "row-audio",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: {},
      imageCaptions: { vi: "Evening <em>talk</em>" },
      images: { vi: { kind: "url", url: "https://example.org/wp-content/uploads/talk.mp3?a=1&b=2" } },
    },
    {
      rowId: "row-youtube",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: {},
      imageCaptions: {},
      images: { vi: { kind: "url", url: "https://youtu.be/dQw4w9WgXcQ?t=42" } },
    },
    {
      rowId: "row-video",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: {},
      imageCaptions: {},
      images: { vi: { kind: "url", url: "https://example.org/clip.mp4" } },
    },
    {
      rowId: "row-upload",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: {},
      imageCaptions: {},
      images: { vi: { kind: "upload", path: "chapters/ch-1/images/row-upload/chant.m4a", filePath: "/tmp/chant.m4a" } },
    },
  ], "vi");
}

test("WordPress export writes audio, video and embed blocks for media rows", () => {
  const { content } = serializeEditorPreviewWordPress(mediaBlocks());

  assert.match(content, /<!-- wp:audio -->\n<figure class="wp-block-audio"><audio controls src="https:\/\/example\.org\/wp-content\/uploads\/talk\.mp3\?a=1&amp;b=2"><\/audio><figcaption class="wp-element-caption">Evening <em>talk<\/em><\/figcaption><\/figure>\n<!-- \/wp:audio -->/);
  assert.match(content, /<!-- wp:embed \{"url":"https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ","type":"video","providerNameSlug":"youtube","responsive":true,"className":"wp-embed-aspect-16-9 wp-has-aspect-ratio"\} -->/);
  assert.match(content, /<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio"><div class="wp-block-embed__wrapper">\nhttps:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ\n<\/div><\/figure>/);
  assert.match(content, /<!-- wp:video -->\n<figure class="wp-block-video"><video controls src="https:\/\/example\.org\/clip\.mp4"><\/video><\/figure>/);
  // Uploaded audio keeps its repo path for the WordPress export to upload.
  assert.match(content, /<audio controls src="chapters\/ch-1\/images\/row-upload\/chant\.m4a"><\/audio>/);
  assert.doesNotMatch(content, /wp:image/);
});

test("WordPress block attributes escape characters that would end the comment", () => {
  const blocks = buildEditorPreviewDocument([{
    rowId: "row-1",
    lifecycleState: "active",
    textStyle: "paragraph",
    fields: {},
    images: { vi: { kind: "url", url: "https://youtu.be/ab--cdefghi" } },
  }], "vi");

  const { content } = serializeEditorPreviewWordPress(blocks);

  assert.match(content, /"url":"https:\/\/www\.youtube\.com\/watch\?v=ab\\u002d\\u002dcdefghi"/);
  // Only the comment's own "<!--" and "-->" remain in the opening line.
  assert.equal(content.split("\n")[0].split("--").length - 1, 2);
});

test("audio on a row without text, and video, stay link lines in plain text and the media link policy", () => {
  const linked = applyMediaLinkPolicy(mediaBlocks());

  assert.deepEqual(linked.slice(0, 2).map((block) => [block.kind, block.textStyle, block.rowId, block.text]), [
    ["text", "centered", "row-audio", "<strong>Audio:</strong> <a href=\"https://example.org/wp-content/uploads/talk.mp3?a=1&amp;b=2\">https://example.org/wp-content/uploads/talk.mp3?a=1&b=2</a>"],
    ["text", "centered", "row-audio", "Evening <em>talk</em>"],
  ]);
  assert.equal(linked.at(-1).text, "<strong>Audio:</strong> chant.m4a");
  assert.ok(linked.every((block) => block.kind === "text" && !("image" in block)));

  assert.equal(
    serializeEditorPreviewPlainText(mediaBlocks()),
    [
      "Audio: https://example.org/wp-content/uploads/talk.mp3?a=1&b=2",
      "Evening talk",
      "Video: https://youtu.be/dQw4w9WgXcQ?t=42",
      "Video: https://example.org/clip.mp4",
      "Audio: chant.m4a",
    ].join("\n\n"),
  );
});

test("print formats make a row's audio a footnote after the row's own notes", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "row-audio",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "First paragraph.\n\nSecond [1] paragraph." },
      footnotes: { vi: "A note" },
      imageCaptions: { vi: "Evening <em>talk.</em>" },
      images: { vi: { kind: "url", url: "https://example.org/talk.mp3?a=1&b=2" } },
    },
    {
      rowId: "row-next",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Next" },
      imageCaptions: {},
      images: { vi: { kind: "upload", path: "chapters/ch-1/images/row-next/chant.wav", filePath: "/tmp/chant.wav" } },
    },
  ], "vi");

  assert.deepEqual(applyMediaLinkPolicy(blocks).map((block) => [block.kind, block.rowId, block.text, block.footnotes]), [
    ["text", "row-audio", "First paragraph.", []],
    ["text", "row-audio", "Second [1] paragraph.", [
      { marker: 1, text: "A note" },
      {
        marker: 2,
        text: "Evening <em>talk</em>: <a href=\"https://example.org/talk.mp3?a=1&amp;b=2\">https://example.org/talk.mp3?a=1&b=2</a>",
      },
    ]],
    // Uploaded audio has no public address, so its file name stands in.
    ["text", "row-next", "Next", [{ marker: 1, text: "chant.wav" }]],
  ]);

  // Plain text has no links, so the address is bare.
  assert.equal(
    serializeEditorPreviewPlainText(blocks, { showFootnoteLinkUrls: true }),
    [
      "First paragraph.",
      "Second [1] paragraph. [2]",
      "Next [3]",
      "[1] A note\n[2] Evening talk: https://example.org/talk.mp3?a=1&b=2\n[3] chant.wav",
    ].join("\n\n"),
  );
});

test("an audio footnote takes a marker its paragraph never cites", () => {
  const blocks = buildEditorPreviewDocument([
    {
      rowId: "row-audio",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "See [1] and [2]." },
      imageCaptions: {},
      images: { vi: { kind: "url", url: "https://example.org/talk.mp3" } },
    },
  ], "vi");

  assert.deepEqual(applyMediaLinkPolicy(blocks, { links: false })[0].footnotes, [
    { marker: 3, text: "https://example.org/talk.mp3" },
  ]);
});

test("the preview shows the media tile that opens the player", () => {
  const { html } = renderEditorPreviewDocumentHtml(mediaBlocks(), {
    resolveImageSrc: (image) => image.kind === "url" ? image.url : `asset://${image.filePath}`,
    renderMediaTile: renderEditorMediaTile,
  });

  assert.match(html, /<figure class="translate-preview__image-block" data-preview-block="image" data-row-id="row-audio"[^>]*><button[^>]*translation-language-panel__media-preview--audio/);
  assert.match(html, /data-action="open-editor-image-preview"[^>]*data-editor-media-kind="audio"[^>]*data-row-id="row-audio"[^>]*data-language-code="vi"/);
  assert.match(html, /translation-language-panel__media-name">talk\.mp3</);
  assert.match(html, /src="https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg"/);
  assert.match(html, /<figcaption class="translate-preview__image-caption"[^>]*>Evening <em>talk<\/em><\/figcaption>/);
  // The preview has no image context menu, and no <img> stands in for audio.
  assert.doesNotMatch(html, /data-editor-image-context-menu-target/);
  assert.doesNotMatch(html, /<img class="translate-preview__image"/);

  // Without a tile renderer, media renders nothing rather than a broken image.
  const bare = renderEditorPreviewDocumentHtml(mediaBlocks(), { resolveImageSrc: (image) => image.url ?? "x" });
  assert.doesNotMatch(bare.html, /data-preview-block="image"/);
});
