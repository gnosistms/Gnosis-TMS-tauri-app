import test from "node:test";
import assert from "node:assert/strict";

globalThis.document = {
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
};

globalThis.window = {
  __TAURI__: {
    core: {
      invoke: async () => null,
    },
    dialog: {
      save: async () => null,
    },
  },
  __TAURI_INTERNALS__: null,
  open() {},
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame(callback) {
    callback?.();
    return 1;
  },
  setTimeout() {
    return 1;
  },
  clearTimeout() {},
};

const originalClipboardItem = globalThis.ClipboardItem;
const originalNavigator = globalThis.navigator;

const {
  createEditorChapterState,
  createEditorExportModalState,
  createStatusBadgesState,
  resetSessionState,
  state,
} = await import("./state.js");
const { EDITOR_MODE_PREVIEW } = await import("./editor-preview.js");
const { updateEditorPreviewLanguage } = await import("./editor-preview-flow.js");
const { clearActiveStorageLogin, setActiveStorageLogin } = await import("./team-storage.js");
const { saveStoredEditorExportPaperSize } = await import("./editor-export-defaults.js");
const {
  closeEditorExportOptions,
  editorExportCategories,
  findEditorExportOption,
  forgetPdfFontApproval,
  handleChapterPdfExportProgress,
  openEditorExportOptions,
  refreshPdfFontInspection,
  selectEditorExportPaperSize,
  selectEditorExportOption,
  submitEditorExport,
  toggleEditorExportCategory,
  toggleEditorExportFootnoteLinks,
  writeClipboardFormats,
} = await import("./editor-export-flow.js");

class TestClipboardItem {
  constructor(items) {
    this.items = items;
  }
}

function installNavigator(options = {}) {
  const hasNavigatorOptions = Object.hasOwn(options, "platform") || Object.hasOwn(options, "clipboard");
  const clipboard = hasNavigatorOptions ? options.clipboard : options;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      platform: options.platform ?? "MacIntel",
      clipboard,
    },
  });
}

function installEditorExportFixture(editorChapterOverrides = {}) {
  resetSessionState();
  state.selectedTeamId = "team-1";
  state.teams = [{
    id: "team-1",
    installationId: 42,
  }];
  state.projects = [{
    id: "project-1",
    title: "Project",
    name: "project-repo",
    fullName: "org/project-repo",
    chapters: [{
      id: "chapter-1",
      name: "Chapter One",
      status: "active",
      languages: [
        { code: "es", name: "Spanish", role: "source" },
        { code: "vi", name: "Vietnamese", role: "target" },
      ],
    }],
  }];
  state.deletedProjects = [];
  state.statusBadges = createStatusBadgesState();
  state.editorChapter = {
    ...createEditorChapterState(),
    chapterId: "chapter-1",
    projectId: "project-1",
    fileTitle: "Chapter One",
    mode: EDITOR_MODE_PREVIEW,
    languages: [
      { code: "es", name: "Spanish", role: "source" },
      { code: "vi", name: "Vietnamese", role: "target" },
    ],
    selectedSourceLanguageCode: "es",
    selectedTargetLanguageCode: "vi",
    rows: [{
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "paragraph",
      fields: { vi: "Text one[1]", es: "Texto uno" },
      footnotes: { vi: "footnote 1" },
    }],
    ...editorChapterOverrides,
  };
}

function openExportModal(optionId) {
  openEditorExportOptions(() => {});
  if (optionId) {
    state.editorChapter = {
      ...state.editorChapter,
      exportModal: {
        ...state.editorChapter.exportModal,
        selectedOptionId: optionId,
      },
    };
  }
}

test.afterEach(() => {
  saveStoredEditorExportPaperSize(null, "paper-size-tester");
  clearActiveStorageLogin();
  resetSessionState();
  globalThis.ClipboardItem = originalClipboardItem;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: originalNavigator,
  });
});

test("the export catalog covers the three categories with stable option ids", () => {
  installNavigator({ platform: "MacIntel" });
  const categories = editorExportCategories();
  assert.deepEqual(categories.map((category) => category.id), ["file", "copy", "link"]);
  assert.ok(categories.find((category) => category.id === "copy")?.options.some((option) => option.id === "copy:vellum"));
  for (const category of categories) {
    for (const option of category.options) {
      assert.equal(option.id, `${category.id}:${option.format}`);
      assert.equal(findEditorExportOption(option.id), option);
    }
  }
  assert.equal(findEditorExportOption("file:unknown"), null);
});

test("the SRT export option only appears for chapters imported from an SRT file", () => {
  installNavigator({ platform: "MacIntel" });
  installEditorExportFixture();
  openEditorExportOptions(() => {});

  // The fixture chapter was not imported from SRT.
  assert.equal(findEditorExportOption("file:srt"), null);

  state.editorChapter = {
    ...state.editorChapter,
    sourceFormats: ["srt"],
  };
  const srtOption = findEditorExportOption("file:srt");
  assert.ok(srtOption);
  assert.equal(srtOption.format, "srt");

  // The projects-page chapter summary gates the option when the chapter is
  // not the one open in the editor.
  state.editorChapter = {
    ...state.editorChapter,
    chapterId: "other-chapter",
    sourceFormats: [],
  };
  assert.equal(findEditorExportOption("file:srt"), null);
  state.projects[0].chapters[0].sourceFormats = ["srt"];
  state.editorChapter.exportModal = {
    ...state.editorChapter.exportModal,
    chapterId: "chapter-1",
  };
  assert.ok(findEditorExportOption("file:srt"));
});

test("the Vellum export option is hidden outside macOS", () => {
  installNavigator({ platform: "Win32" });

  assert.equal(findEditorExportOption("copy:vellum"), null);
  assert.equal(
    editorExportCategories().find((category) => category.id === "copy")
      ?.options.some((option) => option.id === "copy:vellum"),
    false,
  );
});

test("openEditorExportOptions opens the modal with the default selection", () => {
  installEditorExportFixture();
  let renderCount = 0;

  openEditorExportOptions(() => {
    renderCount += 1;
  });

  assert.equal(renderCount, 1);
  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "file:html");
  assert.equal(state.editorChapter.exportModal.pdfPaperSize, "a4");
  assert.deepEqual(state.editorChapter.exportModal.expandedCategoryIds, ["file"]);
});

test("openEditorExportOptions does nothing without an open chapter", () => {
  resetSessionState();
  state.editorChapter = createEditorChapterState();
  let renderCount = 0;

  openEditorExportOptions(() => {
    renderCount += 1;
  });

  assert.equal(renderCount, 0);
  assert.equal(state.editorChapter.exportModal.isOpen, false);
});

test("toggleEditorExportCategory expands and collapses categories", () => {
  installEditorExportFixture();
  openExportModal();

  toggleEditorExportCategory(() => {}, "copy");
  assert.deepEqual(state.editorChapter.exportModal.expandedCategoryIds, ["file", "copy"]);
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "copy:text");

  toggleEditorExportCategory(() => {}, "file");
  assert.deepEqual(state.editorChapter.exportModal.expandedCategoryIds, ["copy"]);
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "copy:text");

  toggleEditorExportCategory(() => {}, "not-a-category");
  assert.deepEqual(state.editorChapter.exportModal.expandedCategoryIds, ["copy"]);
});

test("selectEditorExportOption switches the selected option and clears errors", () => {
  installEditorExportFixture();
  openExportModal();
  state.editorChapter.exportModal.error = "old error";

  selectEditorExportOption(() => {}, "copy:text");
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "copy:text");
  assert.equal(state.editorChapter.exportModal.error, "");

  selectEditorExportOption(() => {}, "copy:bogus");
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "copy:text");
});

test("closeEditorExportOptions closes the modal but keeps the selection for reopening", () => {
  installEditorExportFixture();
  openExportModal("copy:html");

  closeEditorExportOptions(() => {});
  assert.equal(state.editorChapter.exportModal.isOpen, false);

  openEditorExportOptions(() => {});
  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "copy:html");
});

test("writeClipboardFormats writes every flavor through rich clipboard writes", async () => {
  const writes = [];
  installNavigator({
    async write(items) {
      writes.push(items);
    },
  });
  globalThis.ClipboardItem = TestClipboardItem;

  await writeClipboardFormats({
    "text/html": "<p>Text one</p>",
    "text/plain": "Text one",
  });

  assert.equal(writes.length, 1);
  const clipboardItem = writes[0][0];
  assert.deepEqual(Object.keys(clipboardItem.items).sort(), ["text/html", "text/plain"]);
  assert.equal(await clipboardItem.items["text/html"].text(), "<p>Text one</p>");
  assert.equal(await clipboardItem.items["text/plain"].text(), "Text one");
});

test("writeClipboardFormats falls back to writeText with the plain flavor", async () => {
  const writes = [];
  installNavigator({
    async writeText(text) {
      writes.push(text);
    },
  });
  globalThis.ClipboardItem = undefined;

  await writeClipboardFormats({
    "text/html": "<p>Fallback</p>",
    "text/plain": "Fallback",
  });

  assert.deepEqual(writes, ["Fallback"]);
});

test("submitEditorExport copy HTML publishes WordPress block markup and plain text, then closes", async () => {
  installEditorExportFixture();
  const writes = [];
  installNavigator({
    async write(items) {
      writes.push(items);
    },
  });
  globalThis.ClipboardItem = TestClipboardItem;
  openExportModal("copy:html");

  await submitEditorExport(() => {});

  assert.equal(writes.length, 1);
  const html = await writes[0][0].items["text/html"].text();
  assert.match(html, /^<meta charset='utf-8'>/);
  assert.match(html, /<!-- wp:paragraph -->/);
  assert.match(html, /<p>Text one<sup/);
  assert.match(html, /<sup class="fn"><a id="[0-9a-f-]{36}-link" href="#[0-9a-f-]{36}" role="doc-noteref" aria-label="Footnote 1">1<\/a><\/sup>/);
  assert.doesNotMatch(html, /<!-- wp:footnotes \/-->/);
  const noteId = html.match(/href="#([0-9a-f-]{36})"/)[1];
  assert.ok(html.includes(`<li id="${noteId}" tabindex="-1">footnote 1`));
  assert.ok(html.includes(`<a href="#${noteId}-link" role="doc-backlink"`));
  const plain = await writes[0][0].items["text/plain"].text();
  assert.equal(plain, "Text one[1]\n\n[1] footnote 1");
  assert.equal(state.editorChapter.exportModal.isOpen, false);
});

test("submitEditorExport copy plain text publishes only the plain flavor", async () => {
  installEditorExportFixture();
  const writes = [];
  installNavigator({
    async write(items) {
      writes.push(items);
    },
  });
  globalThis.ClipboardItem = TestClipboardItem;
  openExportModal("copy:text");

  await submitEditorExport(() => {});

  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0][0].items), ["text/plain"]);
  assert.equal(await writes[0][0].items["text/plain"].text(), "Text one[1]\n\n[1] footnote 1");
});

test("submitEditorExport copy Vellum uses the native Vellum writer with fallbacks", async () => {
  installNavigator({ platform: "MacIntel" });
  installEditorExportFixture({
    rows: [{
      rowId: "row-1",
      lifecycleState: "active",
      textStyle: "heading1",
      fields: { vi: "Heading <strong>bold</strong>", es: "Titulo" },
      footnotes: {},
    }],
  });
  const vellumCalls = [];
  openExportModal("copy:vellum");

  await submitEditorExport(() => {}, {
    copyVellumTextEditorContent: async (input) => {
      vellumCalls.push(input);
    },
  });

  assert.equal(vellumCalls.length, 1);
  assert.match(vellumCalls[0].decodedPropertyListXml, /OGImagePreservingArchiver/);
  assert.match(vellumCalls[0].decodedPropertyListXml, /NSMutableAttributedString/);
  assert.match(vellumCalls[0].decodedPropertyListXml, /OGSubheadAttachmentCell/);
  assert.match(vellumCalls[0].decodedPropertyListXml, /<string>Heading bold<\/string>/);
  assert.match(vellumCalls[0].decodedPropertyListXml, /OGBoldText/);
  assert.match(vellumCalls[0].ogElementPrivateDecodedPropertyListXml, /OGTypedTextElement/);
  assert.match(vellumCalls[0].ogElementPrivateDecodedPropertyListXml, /<string>Heading bold<\/string>/);
  assert.doesNotMatch(vellumCalls[0].ogElementPrivateDecodedPropertyListXml, /OGSubheadAttachmentCell/);
  assert.doesNotMatch(vellumCalls[0].ogElementPrivateDecodedPropertyListXml, /NSMutableAttributedString/);
  assert.equal(vellumCalls[0].plainText, "Heading bold");
  assert.match(vellumCalls[0].html, /<!-- wp:heading/);
  assert.equal(state.editorChapter.exportModal.isOpen, false);
});

for (const [label, imageCaptions] of [
  ["a caption", { vi: "Image caption" }],
  ["an empty caption", { vi: "" }],
  ["no caption metadata", undefined],
]) {
  test(`submitEditorExport copy Vellum prepares images with ${label}`, async () => {
    installNavigator({ platform: "MacIntel" });
    installEditorExportFixture({
      rows: [{
        rowId: "row-image",
        lifecycleState: "active",
        textStyle: "paragraph",
        fields: { vi: "", es: "" },
        footnotes: {},
        imageCaptions,
        images: {
          vi: {
            kind: "url",
            url: "https://example.com/images/Diogenes.webp",
          },
        },
      }],
    });
    const prepareCalls = [];
    const vellumCalls = [];
    openExportModal("copy:vellum");

    await submitEditorExport(() => {}, {
      prepareVellumImageResources: async (input) => {
        prepareCalls.push(input);
        return [{
          index: 1,
          fileName: "Diogenes.webp",
          imageKey: "diogenes",
          preservedUrl: "file:///tmp/co.180g.Vellum/preserved-images.abc123/Diogenes.webp",
          lastAbsolutePath: "/tmp/co.180g.Vellum/vellum-process-attachment.def456/Diogenes.webp",
          uti: "org.webmproject.webp",
          tooltip: "Diogenes.webp\n3840 × 2920 px",
          pixelWidth: 3840,
          pixelHeight: 2920,
          colorSpace: "sRGB",
          colorSpaceModel: "RGB",
          hasAlpha: false,
          canUpsize: false,
        }];
      },
      copyVellumTextEditorContent: async (input) => {
        vellumCalls.push(input);
      },
    });

    assert.deepEqual(prepareCalls, [{
      images: [{
        index: 1,
        source: "https://example.com/images/Diogenes.webp",
        fileName: "Diogenes.webp",
        uti: "org.webmproject.webp",
      }],
    }]);
    assert.equal(vellumCalls.length, 1);
    assert.match(vellumCalls[0].decodedPropertyListXml, /file:\/\/\/tmp\/co\.180g\.Vellum\/preserved-images\.abc123\/Diogenes\.webp/);
    assert.match(vellumCalls[0].decodedPropertyListXml, /\/tmp\/co\.180g\.Vellum\/vellum-process-attachment\.def456\/Diogenes\.webp/);
    assert.doesNotMatch(vellumCalls[0].decodedPropertyListXml, /https:\/\/example\.com\/images\/Diogenes\.webp/);
    assert.match(vellumCalls[0].ogElementPrivateDecodedPropertyListXml, /file:\/\/\/tmp\/co\.180g\.Vellum\/preserved-images\.abc123\/Diogenes\.webp/);
    assert.match(vellumCalls[0].ogElementPrivateDecodedPropertyListXml, /\/tmp\/co\.180g\.Vellum\/vellum-process-attachment\.def456\/Diogenes\.webp/);
    assert.doesNotMatch(vellumCalls[0].ogElementPrivateDecodedPropertyListXml, /https:\/\/example\.com\/images\/Diogenes\.webp/);
    assert.equal(vellumCalls[0].plainText, imageCaptions?.vi ?? "");
    assert.equal(state.editorChapter.exportModal.isOpen, false);
  });
}

test("copy exports follow the preview language without changing editor selections", async () => {
  installEditorExportFixture();
  const writes = [];
  installNavigator({
    async write(items) {
      writes.push(items);
    },
  });
  globalThis.ClipboardItem = TestClipboardItem;

  updateEditorPreviewLanguage(() => {}, "es");
  openExportModal("copy:html");
  await submitEditorExport(() => {});

  assert.equal(state.editorChapter.previewLanguageCode, "es");
  assert.equal(state.editorChapter.selectedSourceLanguageCode, "es");
  assert.equal(state.editorChapter.selectedTargetLanguageCode, "vi");
  const html = await writes.at(-1)[0].items["text/html"].text();
  assert.match(html, /Texto uno/);
  assert.doesNotMatch(html, /Text one/);
});

test("submitEditorExport saves a file through the native dialog and export command", async () => {
  installEditorExportFixture();
  openExportModal("file:html");
  const saveDialogCalls = [];
  const invokeCalls = [];
  const repoQueueWaits = [];

  await submitEditorExport(() => {}, {
    saveDialog: async (options) => {
      saveDialogCalls.push(options);
      return "/tmp/chapter-one.html";
    },
    invoke: async (command, payload) => {
      invokeCalls.push({ command, payload });
      return null;
    },
    waitForRepoQueue: async (scope) => {
      repoQueueWaits.push(scope);
    },
  });

  assert.equal(saveDialogCalls.length, 1);
  assert.equal(saveDialogCalls[0].defaultPath, "Chapter One-vi.html");
  assert.deepEqual(saveDialogCalls[0].filters, [{ name: "HTML document", extensions: ["html"] }]);
  assert.equal(repoQueueWaits.length, 1);
  assert.equal(invokeCalls.length, 1);
  assert.equal(invokeCalls[0].command, "export_gtms_chapter_file");
  assert.deepEqual(invokeCalls[0].payload, {
    input: {
      installationId: 42,
      repoName: "project-repo",
      projectId: "project-1",
      projectFullName: "org/project-repo",
      chapterId: "chapter-1",
      languageCode: "vi",
      format: "html",
      outputPath: "/tmp/chapter-one.html",
      footnoteLinksAsPlainText: false,
      omitCustomHtml: false,
    },
  });
  assert.equal(state.editorChapter.exportModal.isOpen, false);
});

test("submitEditorExport forwards the footnote-link-as-plain-text option for DOCX", async () => {
  installEditorExportFixture();
  openExportModal("file:docx");
  toggleEditorExportFootnoteLinks(() => {}, true);
  const invokeCalls = [];

  await submitEditorExport(() => {}, {
    saveDialog: async () => "/tmp/chapter-one.docx",
    invoke: async (command, payload) => {
      invokeCalls.push({ command, payload });
      return null;
    },
    waitForRepoQueue: async () => {},
  });

  assert.equal(invokeCalls.length, 1);
  assert.equal(invokeCalls[0].payload.input.format, "docx");
  assert.equal(invokeCalls[0].payload.input.footnoteLinksAsPlainText, true);
});

test("PDF export starts a background job and closes only after its completion event", async () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  const invokeCalls = [];
  let renders = 0;
  selectEditorExportPaperSize(() => { renders += 1; }, "a4");

  await submitEditorExport(() => { renders += 1; }, {
    saveDialog: async (options) => {
      assert.deepEqual(options.filters, [{ name: "PDF document", extensions: ["pdf"] }]);
      return "/tmp/chapter-one.pdf";
    },
    invoke: async (command, payload) => {
      invokeCalls.push({ command, payload });
      if (command === "inspect_gtms_chapter_pdf_fonts") {
        return {
          supported: true,
          requiredBytes: 4_335_688,
          missingBytes: 4_335_688,
          installed: false,
          fontFamilies: ["Noto Serif"],
        };
      }
      return payload.input.jobId;
    },
    waitForRepoQueue: async () => {},
  });

  assert.equal(invokeCalls[0].command, "inspect_gtms_chapter_pdf_fonts");
  assert.equal(invokeCalls[1].command, "start_gtms_chapter_pdf_export");
  assert.equal(invokeCalls[1].payload.input.format, "pdf");
  assert.equal(invokeCalls[1].payload.input.paperSize, "a4");
  assert.equal(invokeCalls[1].payload.input.pdfGrayscaleImages, false);
  assert.equal(invokeCalls[1].payload.input.pdfFootnoteLinkMode, "qr");
  assert.ok(invokeCalls[1].payload.input.jobId);
  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.equal(state.editorChapter.exportModal.status, "exporting");

  handleChapterPdfExportProgress({
    jobId: invokeCalls[1].payload.input.jobId,
    status: "complete",
    message: "PDF export complete.",
  }, () => { renders += 1; });

  assert.equal(state.editorChapter.exportModal.isOpen, false);
  assert.equal(state.editorChapter.exportModal.status, "idle");
  assert.ok(renders >= 2);
});

test("PDF paper-size selection rejects values outside the export catalog", () => {
  installEditorExportFixture();
  openExportModal("file:pdf");

  selectEditorExportPaperSize(() => {}, "a5");
  assert.equal(state.editorChapter.exportModal.pdfPaperSize, "a5");

  selectEditorExportPaperSize(() => {}, "arbitrary-typst-source");
  assert.equal(state.editorChapter.exportModal.pdfPaperSize, "a5");
  assert.equal(createEditorExportModalState().pdfPaperSize, "a4");
});

test("PDF paper-size selection is remembered across fresh export modal sessions", () => {
  installEditorExportFixture();
  setActiveStorageLogin("paper-size-tester");
  openExportModal("file:pdf");

  assert.equal(state.editorChapter.exportModal.pdfPaperSize, "a4");
  selectEditorExportPaperSize(() => {}, "us-legal");
  assert.equal(state.editorChapter.exportModal.pdfPaperSize, "us-legal");

  installEditorExportFixture();
  setActiveStorageLogin("paper-size-tester");
  openExportModal("file:pdf");
  assert.equal(state.editorChapter.exportModal.pdfPaperSize, "us-legal");
});

test("an invalid stored PDF paper size falls back to A4", () => {
  saveStoredEditorExportPaperSize("not-a-paper-size", "paper-size-tester");
  installEditorExportFixture();
  setActiveStorageLogin("paper-size-tester");

  openExportModal("file:pdf");
  assert.equal(state.editorChapter.exportModal.pdfPaperSize, "a4");
});

test("book PDF links default to QR and honor saved choices", async () => {
  const { replaceBookSettings } = await import("./project-book-settings.js");
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  installEditorExportFixture();
  setActiveStorageLogin("pdf-link-default-test");
  for (const [options, expected] of [
    [{}, "qr"],
    [{ footnoteLinksAsPlainText: true }, "qr"],
    [{ footnoteLinksAsPlainText: false }, "links"],
    [{ pdfFootnoteLinkMode: "urls", footnoteLinksAsPlainText: false }, "urls"],
    [{ pdfFootnoteLinkMode: "compact-qr", footnoteLinksAsPlainText: false }, "qr"],
    [{ pdfFootnoteLinkMode: "links", footnoteLinksAsPlainText: true }, "links"],
  ]) {
    replaceBookSettings("project-1", { options });
    openProjectExportOptions(() => {}, "project-1");
    assert.equal(state.editorChapter.exportModal.pdfFootnoteLinkMode, expected);
  }
});

test("PDF font inspection records the exact missing download before export", async () => {
  installEditorExportFixture();
  openExportModal("file:pdf");

  await refreshPdfFontInspection(() => {}, {
    invoke: async () => ({
      supported: true,
      requiredBytes: 17_910_040,
      missingBytes: 13_574_352,
      installed: false,
      fontFamilies: ["Noto Serif", "Noto Serif JP"],
    }),
  });

  assert.equal(state.editorChapter.exportModal.pdfFontStatus, "ready");
  assert.equal(state.editorChapter.exportModal.pdfFontMissingBytes, 13_574_352);
  assert.deepEqual(state.editorChapter.exportModal.pdfFontFamilies, ["Noto Serif", "Noto Serif JP"]);
});

test("PDF inspection opens immediately and waits for local saves in the background", async () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  let release;
  const queue = new Promise((resolve) => { release = resolve; });
  let invoked = false;
  const inspection = refreshPdfFontInspection(() => {}, {
    waitForRepoQueue: () => queue,
    invoke: async (_command, payload) => {
      invoked = true;
      assert.equal(payload.input.omitCustomHtml, true);
      assert.equal(payload.input.pdfFootnoteLinkMode, "qr");
      assert.equal(payload.input.footnoteLinksAsPlainText, false);
      return { supported: true, savedFallbackFonts: [{ id: "font-1", family: "Noto Sans EgyptHiero" }] };
    },
  });
  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.equal(state.editorChapter.exportModal.pdfFontStatus, "loading");
  assert.equal(invoked, false);
  release();
  await inspection;
  assert.equal(state.editorChapter.exportModal.pdfSavedFallbackFonts.length, 1);
});

test("an older inspection cannot restore saved fonts after a newer check", async () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  let finishOlder;
  const olderResponse = new Promise((resolve) => { finishOlder = resolve; });
  const older = refreshPdfFontInspection(() => {}, { waitForRepoQueue: async () => {}, invoke: () => olderResponse });
  await Promise.resolve();
  await refreshPdfFontInspection(() => {}, { waitForRepoQueue: async () => {}, invoke: async () => ({ supported: true, savedFallbackFonts: [] }) });
  finishOlder({ supported: true, savedFallbackFonts: [{ id: "old", family: "Old approval" }] });
  await older;
  assert.deepEqual(state.editorChapter.exportModal.pdfSavedFallbackFonts, []);
});

test("forgetting a font removes its app-wide approval and refreshes the contextual control", async () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  const calls = [];
  const operations = { waitForRepoQueue: async () => {}, invoke: async (command, payload) => {
    calls.push([command, payload]);
    return command === "inspect_gtms_chapter_pdf_fonts" ? { supported: true, savedFallbackFonts: [] } : true;
  } };
  state.editorChapter.exportModal.pdfSavedFallbackFonts = [{ id: "font-1", family: "Noto Sans EgyptHiero" }];
  await forgetPdfFontApproval(() => {}, "font-1", operations);
  assert.deepEqual(calls[0], ["forget_gtms_pdf_font_approval", { fontId: "font-1" }]);
  assert.equal(calls[1][0], "inspect_gtms_chapter_pdf_fonts");
  assert.deepEqual(state.editorChapter.exportModal.pdfSavedFallbackFonts, []);
  assert.equal(state.editorChapter.exportModal.pdfForgettingFontId, "");
});

test("Cancel remains available for a running PDF job and requests backend cancellation", async () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  state.editorChapter.exportModal.status = "exporting";
  state.editorChapter.exportModal.pdfJobId = "pdf-job-1";
  const calls = [];

  closeEditorExportOptions(() => {}, {
    invoke: async (command, payload) => calls.push({ command, payload }),
  });
  await Promise.resolve();

  assert.equal(state.editorChapter.exportModal.status, "cancelling");
  assert.deepEqual(calls, [{
    command: "cancel_gtms_chapter_pdf_export",
    payload: { jobId: "pdf-job-1" },
  }]);

  handleChapterPdfExportProgress({
    jobId: "pdf-job-1",
    status: "cancelled",
    message: "PDF export cancelled.",
  }, () => {});
  assert.equal(state.editorChapter.exportModal.isOpen, false);
});

test("cancelling while the repo queue is pending prevents the PDF job from starting", async () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  let releaseQueue;
  const queue = new Promise((resolve) => { releaseQueue = resolve; });
  const calls = [];

  const submission = submitEditorExport(() => {}, {
    saveDialog: async () => "/tmp/chapter-one.pdf",
    invoke: async (command) => {
      calls.push(command);
      if (command === "inspect_gtms_chapter_pdf_fonts") {
        return {
          supported: true,
          requiredBytes: 4_335_688,
          missingBytes: 0,
          installed: true,
          fontFamilies: ["Noto Serif"],
        };
      }
      return null;
    },
    waitForRepoQueue: async () => queue,
  });
  for (let attempt = 0; attempt < 10 && !state.editorChapter.exportModal.pdfStartPending; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  assert.equal(state.editorChapter.exportModal.pdfStartPending, true);
  closeEditorExportOptions(() => {});
  assert.equal(state.editorChapter.exportModal.isOpen, false);

  releaseQueue();
  await submission;
  assert.deepEqual(calls, ["inspect_gtms_chapter_pdf_fonts"]);
});

test("PDF export progress ignores events from another job", () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  state.editorChapter.exportModal.status = "exporting";
  state.editorChapter.exportModal.pdfJobId = "current-job";

  handleChapterPdfExportProgress({
    jobId: "other-job",
    status: "error",
    message: "wrong error",
  }, () => {});

  assert.equal(state.editorChapter.exportModal.status, "exporting");
  assert.equal(state.editorChapter.exportModal.error, "");
});

function openFontReview() {
  installEditorExportFixture();
  openExportModal("file:pdf");
  state.editorChapter.exportModal.status = "exporting";
  state.editorChapter.exportModal.pdfJobId = "current-job";
  handleChapterPdfExportProgress({
    jobId: "current-job", status: "font-review",
    fontReview: { reviewId: "review-1", fontFamilies: ["Noto Sans Egyptian Hieroglyphs"], excerpts: [
      { label: "Paragraph 4", imageDataUrl: "data:image/svg+xml;base64,PHN2Zy8+" },
    ] },
  }, () => {});
}

test("font review locks export settings and approves the existing job without another save dialog", async () => {
  openFontReview();
  assert.equal(state.editorChapter.exportModal.status, "reviewing-fonts");
  selectEditorExportOption(() => {}, "file:docx");
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "file:pdf");
  const calls = [];
  await submitEditorExport(() => {}, {
    saveDialog: () => assert.fail("Approval must reuse the selected destination"),
    invoke: async (command, input) => { calls.push([command, input]); return true; },
  });
  assert.deepEqual(calls, [["approve_gtms_chapter_pdf_fonts", { jobId: "current-job", reviewId: "review-1" }]]);
  assert.equal(state.editorChapter.exportModal.status, "exporting");
});

test("cancelling a font review cancels its job and ignores a late review event", async () => {
  openFontReview();
  const calls = [];
  closeEditorExportOptions(() => {}, { invoke: async (...args) => { calls.push(args); return true; } });
  assert.equal(state.editorChapter.exportModal.status, "cancelling");
  handleChapterPdfExportProgress({ jobId: "current-job", status: "font-review", fontReview: { reviewId: "late" } }, () => {});
  assert.equal(state.editorChapter.exportModal.status, "cancelling");
  assert.deepEqual(calls, [["cancel_gtms_chapter_pdf_export", { jobId: "current-job" }]]);
  handleChapterPdfExportProgress({ jobId: "current-job", status: "cancelled" }, () => {});
  assert.equal(state.editorChapter.exportModal.isOpen, false);
  assert.equal(state.editorChapter.exportModal.pdfFontReview, null);
});

test("a failed approval retains the review for retry, and an expired review cannot publish", async () => {
  openFontReview();
  await submitEditorExport(() => {}, { invoke: async () => { throw new Error("Try again"); } });
  assert.equal(state.editorChapter.exportModal.status, "reviewing-fonts");
  assert.equal(state.editorChapter.exportModal.pdfFontReview.reviewId, "review-1");
  await submitEditorExport(() => {}, { invoke: async () => false });
  assert.match(state.editorChapter.exportModal.error, /expired/);
  assert.equal(state.editorChapter.exportModal.pdfJobId, "");
  assert.equal(state.editorChapter.exportModal.pdfFontReview, null);
});

test("an approval failure after cancellation cannot reopen the font review", async () => {
  openFontReview();
  let rejectApproval;
  const approval = submitEditorExport(() => {}, { invoke: () => new Promise((_, reject) => { rejectApproval = reject; }) });
  closeEditorExportOptions(() => {}, { invoke: async () => true });
  rejectApproval(new Error("Late failure"));
  await approval;
  assert.equal(state.editorChapter.exportModal.status, "cancelling");
});

test("PDF export progress records determinate image preparation progress", () => {
  installEditorExportFixture();
  openExportModal("file:pdf");
  state.editorChapter.exportModal.status = "exporting";
  state.editorChapter.exportModal.pdfJobId = "current-job";

  handleChapterPdfExportProgress({
    jobId: "current-job",
    status: "exporting",
    stage: "images",
    message: "Preparing images (2 of 5)…",
    progressCurrent: 2,
    progressTotal: 5,
    progressUnit: "items",
    progressIndeterminate: false,
  }, () => {});

  const modal = state.editorChapter.exportModal;
  assert.equal(modal.pdfStage, "Preparing images (2 of 5)…");
  assert.equal(modal.pdfProgressCurrent, 2);
  assert.equal(modal.pdfProgressTotal, 5);
  assert.equal(modal.pdfProgressUnit, "items");
  assert.equal(modal.pdfProgressIndeterminate, false);
});

test("submitEditorExport keeps the modal open with an error when the command fails", async () => {
  installEditorExportFixture();
  openExportModal("file:docx");

  await submitEditorExport(() => {}, {
    saveDialog: async () => "/tmp/chapter-one.docx",
    invoke: async () => {
      throw new Error("export failed");
    },
    waitForRepoQueue: async () => {},
  });

  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.equal(state.editorChapter.exportModal.status, "idle");
  assert.match(state.editorChapter.exportModal.error, /export failed/);
});

test("submitEditorExport does nothing when the file dialog is cancelled", async () => {
  installEditorExportFixture();
  openExportModal("file:txt");
  const invokeCalls = [];

  await submitEditorExport(() => {}, {
    saveDialog: async () => null,
    invoke: async (command) => {
      invokeCalls.push(command);
    },
    waitForRepoQueue: async () => {},
  });

  assert.equal(invokeCalls.length, 0);
  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.equal(state.editorChapter.exportModal.error, "");
});

test("submitEditorExport exports the Phase 2 file formats with matching filters", async () => {
  installEditorExportFixture();
  const expected = [
    { optionId: "file:xlsx", format: "xlsx", filter: { name: "XLSX workbook", extensions: ["xlsx"] } },
    { optionId: "file:rtf", format: "rtf", filter: { name: "RTF document", extensions: ["rtf"] } },
    { optionId: "file:md", format: "md", filter: { name: "Markdown document", extensions: ["md"] } },
    { optionId: "file:epub", format: "epub", filter: { name: "EPUB ebook", extensions: ["epub"] } },
  ];

  for (const { optionId, format, filter } of expected) {
    openExportModal(optionId);
    const saveDialogCalls = [];
    const invokeCalls = [];

    await submitEditorExport(() => {}, {
      saveDialog: async (options) => {
        saveDialogCalls.push(options);
        return `/tmp/chapter-one.${format}`;
      },
      invoke: async (command, payload) => {
        invokeCalls.push({ command, payload });
        return null;
      },
      waitForRepoQueue: async () => {},
    });

    assert.equal(saveDialogCalls.length, 1);
    assert.equal(saveDialogCalls[0].defaultPath, `Chapter One-vi.${format}`);
    assert.deepEqual(saveDialogCalls[0].filters, [filter]);
    assert.equal(invokeCalls.length, 1);
    assert.equal(invokeCalls[0].payload.input.format, format);
    assert.equal(state.editorChapter.exportModal.isOpen, false);
  }
});

test("submitEditorExport ignores options that are not available yet", async () => {
  installEditorExportFixture();
  const invokeCalls = [];
  for (const optionId of ["copy:docx"]) {
    openExportModal(optionId);

    await submitEditorExport(() => {}, {
      saveDialog: async () => "/tmp/never.bin",
      invoke: async (command) => {
        invokeCalls.push(command);
      },
      waitForRepoQueue: async () => {},
    });

    assert.equal(state.editorChapter.exportModal.isOpen, true);
  }

  assert.equal(invokeCalls.length, 0);
  assert.equal(createEditorExportModalState().selectedOptionId, "file:html");
});

function installProjectExportFixture() {
  installEditorExportFixture();
  const first = state.projects[0].chapters[0];
  state.projects[0].chapters = [
    { ...first, id: "chapter-10", name: "Chapter 10" },
    { ...first, id: "deleted", name: "Chapter 1", status: "deleted" },
    { ...first, id: "chapter-2", name: "Chapter 2" },
  ];
  // An unrelated open editor must never supply the export language or content.
  state.editorChapter.selectedTargetLanguageCode = "es";
}

test("project export sends every active chapter in displayed order and uses the project title", async () => {
  installProjectExportFixture();
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  const calls = [];
  await submitEditorExport(() => {}, {
    saveDialog: async (options) => {
      assert.equal(options.defaultPath, "Project-vi.html");
      return "/tmp/book.html";
    },
    waitForRepoQueue: async () => {},
    invoke: async (command, args) => { calls.push({ command, ...args }); },
  });
  assert.equal(calls[0].command, "export_gtms_chapter_file");
  assert.deepEqual(calls[0].input.chapterIds, ["chapter-2", "chapter-10"]);
  assert.equal(calls[0].input.projectTitle, "Project");
  assert.equal(calls[0].input.languageCode, "vi");
});

test("project EPUB export sends the arranged book and ebook save filter", async () => {
  installProjectExportFixture();
  setActiveStorageLogin("epub-project-test");
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  selectEditorExportOption(() => {}, "file:epub");
  const modal = state.editorChapter.exportModal;
  modal.book.items.reverse();
  modal.omitCustomHtml = true;
  modal.footnoteLinksAsPlainText = true;
  const calls = [];
  await submitEditorExport(() => {}, {
    saveDialog: async (options) => {
      assert.equal(options.defaultPath, "Project-vi.epub");
      assert.deepEqual(options.filters, [{ name: "EPUB ebook", extensions: ["epub"] }]);
      return "/tmp/book.epub";
    },
    waitForRepoQueue: async () => {},
    invoke: async (command, { input }) => { calls.push({ command, input }); },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "export_gtms_chapter_file");
  assert.equal(calls[0].input.format, "epub");
  assert.equal(calls[0].input.projectTitle, "Project");
  assert.equal(calls[0].input.languageCode, "vi");
  assert.deepEqual(calls[0].input.chapterIds, ["chapter-2", "chapter-10"]);
  assert.deepEqual(calls[0].input.bookItems.map((item) => item.chapterId), ["chapter-10", "chapter-2"]);
  assert.equal(calls[0].input.omitCustomHtml, true);
  assert.equal(calls[0].input.footnoteLinksAsPlainText, false);
  assert.equal(state.editorChapter.exportModal.isOpen, false);
});

test("EPUB export shows its own image progress and stops listening afterwards", async () => {
  installEditorExportFixture();
  openExportModal("file:epub");
  const listeners = [];
  const renders = [];
  await submitEditorExport(() => {
    renders.push({ ...state.editorChapter.exportModal });
  }, {
    saveDialog: async () => "/tmp/chapter-one.epub",
    waitForRepoQueue: async () => {},
    listen: async (eventName, handler) => {
      const listener = { eventName, handler, stopped: false };
      listeners.push(listener);
      return () => { listener.stopped = true; };
    },
    invoke: async (command, { input }) => {
      assert.equal(command, "export_gtms_chapter_file");
      assert.ok(input.jobId);
      assert.equal(listeners[0].eventName, "chapter-file-export-progress");
      // Another export's events must not move this bar.
      listeners[0].handler({ payload: { jobId: "other", message: "Other", progressCurrent: 9, progressTotal: 9 } });
      listeners[0].handler({ payload: { jobId: input.jobId, message: "Preparing images…", progressCurrent: 3, progressTotal: 8 } });
      const modal = state.editorChapter.exportModal;
      assert.equal(modal.status, "exporting");
      assert.equal(modal.pdfJobId, "");
      assert.equal(modal.pdfStage, "Preparing images…");
      assert.equal(modal.pdfProgressCurrent, 3);
      assert.equal(modal.pdfProgressTotal, 8);
      assert.equal(modal.pdfProgressUnit, "items");
      assert.equal(modal.pdfProgressIndeterminate, false);
      return null;
    },
  });

  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].stopped, true);
  assert.equal(renders[0].pdfStage, "Preparing the chapter…");
  assert.equal(renders.some((modal) => modal.pdfStage === "Other"), false);
  assert.equal(state.editorChapter.exportModal.isOpen, false);
});

test("project clipboard export reads all chapters and preserves content order and footnotes", async () => {
  installProjectExportFixture();
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  selectEditorExportOption(() => {}, "copy:html");
  const chaptersRead = [];
  let clipboard;
  await submitEditorExport(() => {}, {
    waitForRepoQueue: async () => {},
    invoke: async (command, { input }) => {
      assert.equal(command, "load_gtms_chapter_editor_data");
      assert.equal(state.editorChapter.exportModal.status, "exporting");
      chaptersRead.push(input.chapterId);
      return {
        fileTitle: input.chapterId,
        languages: [{ code: "vi" }],
        rows: [{ rowId: `${input.chapterId}-row`, fields: { vi: `Content ${input.chapterId}[1]` }, footnotes: { vi: `Note ${input.chapterId}` } }],
      };
    },
    writeClipboard: async (formats) => { clipboard = formats; },
  });
  assert.deepEqual(chaptersRead, ["chapter-2", "chapter-10"]);
  assert.match(clipboard["text/html"], /Chapter 2[\s\S]*Content chapter-2[\s\S]*Chapter 10[\s\S]*Content chapter-10/);
  assert.match(clipboard["text/html"], /Note chapter-2/);
  assert.match(clipboard["text/html"], /Note chapter-10/);
  assert.doesNotMatch(clipboard["text/plain"], /Text one/);
});

test("project PDF inspection and export share the complete chapter scope", async () => {
  installProjectExportFixture();
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  state.editorChapter.exportModal.page = 3;
  state.editorChapter.exportModal.selectedOptionId = "file:pdf";
  const calls = [];
  const invoke = async (command, { input }) => {
    calls.push({ command, input });
    return { supported: true, fontFamilies: [], missingBytes: 0, requiredBytes: 0 };
  };
  await refreshPdfFontInspection(() => {}, { invoke, waitForRepoQueue: async () => {} });
  await submitEditorExport(() => {}, { invoke, waitForRepoQueue: async () => {}, saveDialog: async () => "/tmp/book.pdf" });
  assert.deepEqual(calls.map((call) => call.command), ["inspect_gtms_chapter_pdf_fonts", "start_gtms_chapter_pdf_export"]);
  for (const call of calls) {
    assert.deepEqual(call.input.chapterIds, ["chapter-2", "chapter-10"]);
    assert.equal(call.input.projectTitle, "Project");
  }
});

test("project clipboard titles and contents honor overrides without promoting a later H1", async () => {
  installProjectExportFixture();
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  const modal = state.editorChapter.exportModal;
  modal.book.items.find((item) => item.chapterId === "chapter-2").title = "Custom Vietnamese Title";
  modal.book.items.unshift({ id: "contents", kind: "contents", title: "Contents" });
  selectEditorExportOption(() => {}, "copy:html");
  let clipboard;
  await submitEditorExport(() => {}, {
    waitForRepoQueue: async () => {},
    invoke: async (_command, { input }) => ({
      languages: [{ code: "vi" }], fileTitle: "Internal file title",
      rows: [
        { rowId: "opening", textStyle: input.chapterId === "chapter-2" ? "heading1" : "paragraph", fields: { vi: "Original opening" } },
        { rowId: "later", textStyle: "heading1", fields: { vi: "Later heading" } },
      ],
    }),
    writeClipboard: async (formats) => { clipboard = formats; },
  });
  assert.match(clipboard["text/html"], /<h1[^>]*>1\. Custom Vietnamese Title<\/h1>/);
  assert.match(clipboard["text/html"], /<h1[^>]*>2\. Chapter 10<\/h1>[\s\S]*Original opening[\s\S]*Later heading/);
  assert.doesNotMatch(clipboard["text/html"], /Internal file title/);
  assert.match(clipboard["text/plain"], /Contents[\s\S]*Custom Vietnamese Title[\s\S]*Chapter 10/);
});

test("project Vellum titles honor overrides and opening headings that have notes", async () => {
  installNavigator({ platform: "MacIntel" });
  installProjectExportFixture();
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  state.editorChapter.exportModal.book.items.find((item) => item.chapterId === "chapter-2").title = "Edited Vellum Title";
  selectEditorExportOption(() => {}, "copy:vellum");
  let vellum;
  await submitEditorExport(() => {}, {
    waitForRepoQueue: async () => {},
    invoke: async (_command, { input }) => ({
      languages: [{ code: "vi" }],
      rows: [{ rowId: input.chapterId, textStyle: "heading1", fields: { vi: "Translated heading" }, footnotes: { vi: "Heading note" } }],
    }),
    copyVellumTextEditorContent: async (input) => { vellum = input; },
  });
  assert.match(vellum.ogElementPrivateDecodedPropertyListXml, /Edited Vellum Title/);
  assert.doesNotMatch(vellum.ogElementPrivateDecodedPropertyListXml, />1\. Edited Vellum Title/);
  assert.match(vellum.ogElementPrivateDecodedPropertyListXml, /Translated heading/);
  assert.doesNotMatch(vellum.ogElementPrivateDecodedPropertyListXml, /<string>Chapter 10<\/string>/);
});

test("project export offers all languages and gates SRT on included chapters", async () => {
  installProjectExportFixture();
  const { openProjectExportOptions, selectEditorExportLanguage } = await import("./editor-export-flow.js");
  state.projects[0].chapters[0].languages = [{ code: "vi", role: "target" }];
  state.projects[0].chapters[0].sourceFormats = ["srt"];
  openProjectExportOptions(() => {}, "project-1");
  assert.deepEqual(state.editorChapter.exportModal.languages.map((language) => language.code), ["es", "vi"]);
  selectEditorExportLanguage(() => {}, "es");
  assert.equal(state.editorChapter.exportModal.languageCode, "es");
  assert.deepEqual(state.editorChapter.exportModal.chapterIds, ["chapter-2"]);
  assert.equal(findEditorExportOption("file:srt"), null);
  state.projects[0].chapters[2].sourceFormats = ["srt"];
  assert.ok(findEditorExportOption("file:srt"));
});

test("project copy fails without publishing partial content when one chapter lacks the language", async () => {
  installProjectExportFixture();
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  selectEditorExportOption(() => {}, "copy:text");
  await submitEditorExport(() => {}, {
    waitForRepoQueue: async () => {},
    invoke: async (_command, { input }) => ({ languages: input.chapterId === "chapter-2" ? [{ code: "vi" }] : [], rows: [] }),
    writeClipboard: async () => assert.fail("Do not copy an incomplete book"),
  });
  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.match(state.editorChapter.exportModal.error, /no longer has the selected language/);
});
