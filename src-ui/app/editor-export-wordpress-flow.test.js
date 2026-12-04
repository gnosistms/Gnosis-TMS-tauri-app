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

const {
  createEditorChapterState,
  createStatusBadgesState,
  resetSessionState,
  state,
} = await import("./state.js");
const { clearActiveStorageLogin, setActiveStorageLogin } = await import("./team-storage.js");
const {
  findStoredWordPressDestination,
  loadStoredEditorExportDefault,
  saveStoredEditorExportDefault,
  upsertStoredWordPressDestination,
} = await import("./editor-export-defaults.js");
const { EDITOR_MODE_PREVIEW } = await import("./editor-preview.js");
const {
  findEditorExportOption,
  openEditorExportOptions,
  selectEditorExportOption,
} = await import("./editor-export-flow.js");
const {
  closeWordPressExportSuccessModal,
  connectWordPress,
  currentWordPressExportState,
  forgetWordPressSite,
  ensureWordPressPaneReady,
  handleWordPressAuthEvent,
  handleWordPressExportProgressEvent,
  loadWordPressConnection,
  searchWordPressPosts,
  selectWordPressSite,
  selectWordPressPost,
  selectedWordPressPost,
  setWordPressExportMode,
  showWordPressSitePicker,
  submitWordPressExport,
  updateWordPressSearchQuery,
  updateWordPressTitle,
} = await import("./editor-export-wordpress-flow.js");

function installWordPressFixture(editorChapterOverrides = {}) {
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
  openEditorExportOptions(() => {});
  state.editorChapter = {
    ...state.editorChapter,
    exportModal: {
      ...state.editorChapter.exportModal,
      selectedOptionId: "link:wordpress",
    },
  };
}

function setWordPress(patch) {
  state.editorChapter = {
    ...state.editorChapter,
    exportModal: {
      ...state.editorChapter.exportModal,
      wordpress: {
        ...state.editorChapter.exportModal.wordpress,
        ...patch,
      },
    },
  };
}

function readyWordPressSubmitOperations(overrides = {}) {
  return {
    flushDirtyEditorRows: async () => true,
    waitForEditorOperations: async () => {},
    waitForRepoQueue: async () => {},
    assertRowsReady() {},
    async reloadChapter() {
      state.editorChapter = { ...state.editorChapter, status: "ready" };
    },
    ...overrides,
  };
}

test.afterEach(() => {
  resetSessionState();
  clearActiveStorageLogin();
});

test("a successful export remembers the post and reopening defaults to overwriting it", async () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  setWordPress({
    jobId: "job-1",
    connection: {
      siteId: "wpcom:12345", kind: "wordpressCom", siteUrl: "https://example.wordpress.com",
    },
  });
  state.editorChapter = {
    ...state.editorChapter,
    exportModal: { ...state.editorChapter.exportModal, status: "exporting" },
  };

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "success",
    message: "Created a new WordPress draft.",
    postLink: "https://example.wordpress.com/?p=24994",
    postId: 24994,
    postTitle: "Chương 3",
  }, () => {});

  assert.deepEqual(loadStoredEditorExportDefault("chapter-1"), {
    optionId: "link:wordpress",
    wordpress: {
      lastSiteId: "wpcom:12345",
      destinations: [{
        siteId: "wpcom:12345", postId: 24994, postTitle: "Chương 3",
        siteKind: "wordpressCom", siteUrl: "https://example.wordpress.com",
      }],
    },
  });

  // Reopen: the modal defaults to WordPress overwrite of the remembered post.
  openEditorExportOptions(() => {});
  assert.equal(state.editorChapter.exportModal.selectedOptionId, "link:wordpress");
  assert.ok(state.editorChapter.exportModal.expandedCategoryIds.includes("link"));
  const wordpress = currentWordPressExportState();
  assert.equal(wordpress.mode, "overwrite");
  assert.equal(wordpress.selectedPostId, 24994);
  assert.equal(wordpress.searchResults[0].title, "Chương 3");
});

test("remembered wordpress post survives a later non-WordPress default and restores when selected", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  setWordPress({
    jobId: "job-1",
    connection: {
      siteId: "wpcom:12345", kind: "wordpressCom", siteUrl: "https://example.wordpress.com",
    },
  });
  state.editorChapter = {
    ...state.editorChapter,
    exportModal: { ...state.editorChapter.exportModal, status: "exporting" },
  };

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "success",
    message: "Created a new WordPress draft.",
    postLink: "https://example.wordpress.com/?p=24994",
    postId: 24994,
    postTitle: "Chương 3",
  }, () => {});
  const nonWordPressOptionId = findEditorExportOption("copy:vellum")?.id ?? "copy:text";
  saveStoredEditorExportDefault("chapter-1", { optionId: nonWordPressOptionId });

  openEditorExportOptions(() => {});
  assert.equal(state.editorChapter.exportModal.selectedOptionId, nonWordPressOptionId);

  selectEditorExportOption(() => {}, "link:wordpress");

  assert.equal(state.editorChapter.exportModal.selectedOptionId, "link:wordpress");
  const wordpress = currentWordPressExportState();
  assert.equal(wordpress.mode, "overwrite");
  assert.equal(wordpress.selectedPostId, 24994);
  assert.equal(wordpress.searchResults[0].title, "Chương 3");
});

test("a successful export to another site preserves the first site's post", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  upsertStoredWordPressDestination("chapter-1", {
    siteId: "wpcom:1", siteKind: "wordpressCom", siteUrl: "https://one.example",
    postId: 7, postTitle: "First post",
  });
  setWordPress({
    jobId: "job-2",
    connection: { siteId: "wpcom:2", kind: "wordpressCom", siteUrl: "https://two.example" },
  });

  handleWordPressExportProgressEvent({
    jobId: "job-2", status: "success", postId: 8, postTitle: "Second post",
  }, () => {});

  const stored = loadStoredEditorExportDefault("chapter-1");
  assert.equal(stored.wordpress.lastSiteId, "wpcom:2");
  assert.equal(findStoredWordPressDestination(stored.wordpress, "wpcom:1").postId, 7);
  assert.equal(findStoredWordPressDestination(stored.wordpress, "wpcom:2").postId, 8);
});

test("a draft export opens the success modal linking to the WordPress editor", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  setWordPress({ jobId: "job-1" });

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "success",
    message: "Created a new WordPress draft.",
    postLink: "https://example.wordpress.com/?p=24994",
    postEditLink: "https://wordpress.com/post/12345/24994",
    postId: 24994,
    postStatus: "draft",
    postTitle: "Chương 3",
  }, () => {});

  assert.deepEqual(state.editorChapter.wordpressExportSuccessModal, {
    isOpen: true,
    isDraft: true,
    url: "https://wordpress.com/post/12345/24994",
  });

  closeWordPressExportSuccessModal(() => {});
  assert.equal(state.editorChapter.wordpressExportSuccessModal.isOpen, false);
});

test("a published export opens the success modal linking to the live post", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  setWordPress({ jobId: "job-1" });

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "success",
    message: "Overwrote the WordPress post.",
    postLink: "https://example.wordpress.com/2026/06/11/chapter-3/",
    postEditLink: "https://wordpress.com/post/12345/24994",
    postId: 24994,
    postStatus: "publish",
    postTitle: "Chương 3",
  }, () => {});

  assert.deepEqual(state.editorChapter.wordpressExportSuccessModal, {
    isOpen: true,
    isDraft: false,
    url: "https://example.wordpress.com/2026/06/11/chapter-3/",
  });
});

test("a success payload without links falls back to the notice badge", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  setWordPress({ jobId: "job-1" });

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "success",
    message: "Created a new WordPress draft.",
    postId: 24994,
    postTitle: "Chương 3",
  }, () => {});

  assert.equal(state.editorChapter.wordpressExportSuccessModal.isOpen, false);
});

test("ensureWordPressPaneReady seeds the title and loads the connection once", async () => {
  installWordPressFixture();
  const invokeCalls = [];

  ensureWordPressPaneReady(() => {}, {
    invoke: async (command) => {
      invokeCalls.push(command);
      return [{ siteId: "wpcom:12345", kind: "wordpressCom", blogId: "12345", siteUrl: "https://example.wordpress.com" }];
    },
  });
  await Promise.resolve();
  await Promise.resolve();

  assert.deepEqual(invokeCalls, ["list_wordpress_connections"]);
  const wordpress = currentWordPressExportState();
  assert.equal(wordpress.title, "Chapter One");
  assert.equal(wordpress.connectionStatus, "disconnected");
  assert.equal(wordpress.connection, null);
  assert.deepEqual(wordpress.connections, [{
    siteId: "wpcom:12345",
    kind: "wordpressCom",
    blogId: "12345",
    siteUrl: "https://example.wordpress.com",
  }]);

  ensureWordPressPaneReady(() => {}, {
    invoke: async (command) => {
      invokeCalls.push(command);
      return null;
    },
  });
  await Promise.resolve();
  assert.deepEqual(invokeCalls, ["list_wordpress_connections"]);
});

test("ensureWordPressPaneReady seeds the title from a leading H1 row", async () => {
  installWordPressFixture({
    rows: [
      {
        rowId: "row-1",
        lifecycleState: "active",
        textStyle: "heading1",
        fields: { vi: "Chương 3 – Trận chiến" },
        footnotes: {},
      },
      {
        rowId: "row-2",
        lifecycleState: "active",
        textStyle: "paragraph",
        fields: { vi: "Body" },
        footnotes: {},
      },
    ],
  });

  ensureWordPressPaneReady(() => {}, { invoke: async () => null });
  await Promise.resolve();

  assert.equal(currentWordPressExportState().title, "Chương 3 – Trận chiến");
});

test("submitWordPressExport strips the leading H1 and sends it as the overwrite title", async () => {
  installWordPressFixture({
    rows: [
      {
        rowId: "row-1",
        lifecycleState: "active",
        textStyle: "heading1",
        fields: { vi: "Chương 3" },
        footnotes: {},
      },
      {
        rowId: "row-2",
        lifecycleState: "active",
        textStyle: "paragraph",
        fields: { vi: "Body" },
        footnotes: {},
      },
    ],
  });
  setWordPress({
    connectionStatus: "connected",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
    mode: "overwrite",
    searchResults: [{ id: 7, title: "Old title", status: "draft", link: "", modified: "" }],
    selectedPostId: 7,
    searchStatus: "done",
  });

  const invokeCalls = [];
  await submitWordPressExport(() => {}, readyWordPressSubmitOperations({
    invoke: async (command, payload) => {
      invokeCalls.push({ command, payload });
    },
  }));

  assert.equal(invokeCalls.length, 1);
  const input = invokeCalls[0].payload.input;
  assert.equal(input.mode, "overwrite");
  assert.equal(input.postId, 7);
  assert.equal(input.title, "Chương 3");
  assert.doesNotMatch(input.content, /wp:heading/);
  assert.match(input.content, /Body/);
  assert.doesNotMatch(input.content, /no_toc/);
});

test("submitWordPressExport sends no overwrite title without a leading H1", async () => {
  installWordPressFixture();
  setWordPress({
    connectionStatus: "connected",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
    mode: "overwrite",
    searchResults: [{ id: 7, title: "Old title", status: "draft", link: "", modified: "" }],
    selectedPostId: 7,
    searchStatus: "done",
    title: "typed but ignored for overwrite",
  });

  const invokeCalls = [];
  await submitWordPressExport(() => {}, readyWordPressSubmitOperations({
    invoke: async (command, payload) => {
      invokeCalls.push({ command, payload });
    },
  }));

  assert.equal(invokeCalls.length, 1);
  assert.equal(invokeCalls[0].payload.input.title, "");
});

test("loadWordPressConnection marks the pane disconnected without a stored connection", async () => {
  installWordPressFixture();

  await loadWordPressConnection(() => {}, { invoke: async () => null });

  assert.equal(currentWordPressExportState().connectionStatus, "disconnected");
});

test("loadWordPressConnection migrates an unscoped legacy post when exactly one site exists", async () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  saveStoredEditorExportDefault("chapter-1", {
    optionId: "link:wordpress",
    wordpress: { postId: 7, postTitle: "Legacy post" },
  });
  setWordPress({ connectionStatus: "unknown", connection: null, selectedPostId: null });
  const site = { siteId: "wpcom:1", kind: "wordpressCom", siteUrl: "https://one.example" };

  await loadWordPressConnection(() => {}, { invoke: async () => [site] });

  assert.equal(currentWordPressExportState().connection.siteId, site.siteId);
  assert.equal(currentWordPressExportState().selectedPostId, 7);
  const stored = loadStoredEditorExportDefault("chapter-1");
  assert.equal(stored.wordpress.legacyDestination, undefined);
  assert.equal(findStoredWordPressDestination(stored.wordpress, site.siteId).postTitle, "Legacy post");
});

test("loadWordPressConnection does not guess a site for an unscoped legacy post", async () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  saveStoredEditorExportDefault("chapter-1", {
    optionId: "link:wordpress",
    wordpress: { postId: 7, postTitle: "Legacy post" },
  });
  setWordPress({ connectionStatus: "unknown", connection: null, selectedPostId: null });

  await loadWordPressConnection(() => {}, { invoke: async () => [
    { siteId: "wpcom:1", kind: "wordpressCom", siteUrl: "https://one.example" },
    { siteId: "wpcom:2", kind: "wordpressCom", siteUrl: "https://two.example" },
  ] });

  assert.equal(currentWordPressExportState().connectionStatus, "disconnected");
  assert.equal(currentWordPressExportState().connection, null);
  assert.equal(loadStoredEditorExportDefault("chapter-1").wordpress.legacyDestination.postId, 7);
});

test("connectWordPress opens the broker auth URL and waits for the callback", async () => {
  installWordPressFixture();
  const openedUrls = [];

  await connectWordPress(() => {}, {
    invoke: async (command) => {
      assert.equal(command, "begin_wordpress_auth");
      return { authUrl: "https://broker.example/auth/wordpress/start?state=x" };
    },
    openExternalUrl: (url) => openedUrls.push(url),
  });

  assert.deepEqual(openedUrls, ["https://broker.example/auth/wordpress/start?state=x"]);
  assert.equal(currentWordPressExportState().connectionStatus, "connecting");
});

test("handleWordPressAuthEvent applies success and error callbacks", () => {
  installWordPressFixture();
  setWordPress({ connectionStatus: "connecting" });

  handleWordPressAuthEvent({
    status: "success",
    message: "Connected.",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
  }, () => {});
  assert.equal(currentWordPressExportState().connectionStatus, "connected");
  assert.equal(currentWordPressExportState().connection.blogId, "12345");

  handleWordPressAuthEvent({ status: "error", message: "Sign-in failed." }, () => {});
  assert.equal(currentWordPressExportState().connectionStatus, "connected");
  assert.equal(currentWordPressExportState().reauthRequired, true);
  assert.equal(state.editorChapter.exportModal.error, "Sign-in failed.");
});

test("showWordPressSitePicker clears session selection without deleting remembered posts", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  saveStoredEditorExportDefault("chapter-1", {
    optionId: "link:wordpress",
    wordpress: { siteId: "wpcom:12345", siteKind: "wordpressCom", siteUrl: "https://example.wordpress.com", postId: 7, postTitle: "Hello" },
  });
  setWordPress({
    connectionStatus: "connected",
    connection: { siteId: "wpcom:12345", siteUrl: "https://example.wordpress.com" },
    searchResults: [{ id: 7, title: "Hello", status: "publish", link: "", modified: "" }],
    selectedPostId: 7,
    searchStatus: "done",
  });

  const storedBeforeSwitch = loadStoredEditorExportDefault("chapter-1");
  showWordPressSitePicker(() => {});
  const wordpress = currentWordPressExportState();
  assert.equal(wordpress.connectionStatus, "disconnected");
  assert.equal(wordpress.connection, null);
  assert.deepEqual(wordpress.searchResults, []);
  assert.equal(wordpress.selectedPostId, null);
  assert.deepEqual(loadStoredEditorExportDefault("chapter-1"), storedBeforeSwitch);
});

test("site selection restores each site's remembered post while switching back and forth", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  const first = { siteId: "wpcom:1", kind: "wordpressCom", siteUrl: "https://one.example" };
  const second = { siteId: "wpcom:2", kind: "wordpressCom", siteUrl: "https://two.example" };
  upsertStoredWordPressDestination("chapter-1", {
    ...first, siteKind: first.kind, postId: 7, postTitle: "First post",
  });
  upsertStoredWordPressDestination("chapter-1", {
    ...second, siteKind: second.kind, postId: 8, postTitle: "Second post",
  });
  setWordPress({ connectionStatus: "disconnected", connection: null, connections: [first, second] });

  selectWordPressSite(() => {}, first.siteId);
  assert.equal(currentWordPressExportState().mode, "overwrite");
  assert.equal(currentWordPressExportState().selectedPostId, 7);
  assert.equal(selectedWordPressPost(currentWordPressExportState()).title, "First post");

  showWordPressSitePicker(() => {});
  selectWordPressSite(() => {}, second.siteId);
  assert.equal(currentWordPressExportState().selectedPostId, 8);
  assert.equal(selectedWordPressPost(currentWordPressExportState()).title, "Second post");

  showWordPressSitePicker(() => {});
  selectWordPressSite(() => {}, first.siteId);
  assert.equal(currentWordPressExportState().selectedPostId, 7);
  assert.equal(selectedWordPressPost(currentWordPressExportState()).title, "First post");
});

test("selecting a site without a remembered post starts in create mode", () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  const site = { siteId: "wpcom:new", kind: "wordpressCom", siteUrl: "https://new.example" };
  setWordPress({ connectionStatus: "disconnected", connection: null, connections: [site], mode: "overwrite" });

  selectWordPressSite(() => {}, site.siteId);
  assert.equal(currentWordPressExportState().mode, "create");
  assert.equal(currentWordPressExportState().selectedPostId, null);
});

test("site selection is in-session and forgetting a site unlinks only that site's memories", async () => {
  installWordPressFixture();
  setActiveStorageLogin("tester");
  const site = { siteId: "wpcom:12345", kind: "wordpressCom", siteUrl: "https://example.wordpress.com" };
  setWordPress({ connectionStatus: "disconnected", connections: [site] });
  const storedBeforeSelection = loadStoredEditorExportDefault("chapter-1");
  selectWordPressSite(() => {}, site.siteId);
  assert.equal(currentWordPressExportState().connection.siteId, site.siteId);
  assert.deepEqual(loadStoredEditorExportDefault("chapter-1"), storedBeforeSelection);

  for (const chapterId of ["chapter-1", "chapter-2"]) {
    upsertStoredWordPressDestination(chapterId, {
      siteId: "wpcom:other", siteKind: "wordpressCom", siteUrl: "https://other.example",
      postId: 8, postTitle: "Other",
    });
    upsertStoredWordPressDestination(chapterId, {
      siteId: site.siteId, siteKind: site.kind, siteUrl: site.siteUrl,
      postId: 7, postTitle: "Hello",
    });
  }
  const calls = [];
  await forgetWordPressSite(() => {}, site.siteId, {
    confirm: () => true,
    invoke: async (command, args) => calls.push({ command, args }),
  });
  assert.equal(calls[0].command, "forget_wordpress_connection");
  for (const chapterId of ["chapter-1", "chapter-2"]) {
    const stored = loadStoredEditorExportDefault(chapterId);
    assert.equal(stored.wordpress.lastSiteId, undefined);
    assert.equal(findStoredWordPressDestination(stored.wordpress, site.siteId), null);
    assert.equal(findStoredWordPressDestination(stored.wordpress, "wpcom:other").postId, 8);
  }
  assert.equal(currentWordPressExportState().connection, null);
});

test("search and post selection drive the overwrite picker", async () => {
  installWordPressFixture();
  setWordPress({ connectionStatus: "connected" });
  setWordPressExportMode(() => {}, "overwrite");
  updateWordPressSearchQuery("hello");

  await searchWordPressPosts(() => {}, {
    invoke: async (command, payload) => {
      assert.equal(command, "search_wordpress_posts");
      assert.equal(payload.search, "hello");
      return [
        { id: 7, title: "Hello World", status: "publish", link: "", modified: "" },
        { id: 9, title: "Other", status: "draft", link: "", modified: "" },
      ];
    },
  });

  const wordpress = currentWordPressExportState();
  assert.equal(wordpress.searchStatus, "done");
  assert.equal(wordpress.searchResults.length, 2);
  assert.equal(wordpress.selectedPostId, null);

  selectWordPressPost(() => {}, "7");
  assert.equal(currentWordPressExportState().selectedPostId, 7);
  assert.equal(selectedWordPressPost(currentWordPressExportState()).title, "Hello World");

  selectWordPressPost(() => {}, "999");
  assert.equal(currentWordPressExportState().selectedPostId, 7);
});

test("an overwrite search selects its only post and clears it when the next search is empty", async () => {
  installWordPressFixture();
  setWordPress({ mode: "overwrite", connectionStatus: "connected" });
  const post = { id: 12, title: "Con đường độc thân" };
  for (const results of [[post], []]) {
    await searchWordPressPosts(() => {}, {
      invoke: async (command) => {
        assert.equal(command, "search_wordpress_posts");
        return results;
      },
    });
    assert.equal(selectedWordPressPost(currentWordPressExportState()), results[0] ?? null);
    assert.equal(currentWordPressExportState().selectedPostId, results[0]?.id ?? null);
  }
});

test("a late search from a previous site cannot select an overwrite destination", async () => {
  installWordPressFixture();
  const first = { siteId: "wpcom:first" };
  const second = { siteId: "wpcom:second" };
  setWordPress({ mode: "overwrite", connectionStatus: "connected", connection: first, connections: [first, second] });
  let finishFirstSearch;
  const firstSearch = searchWordPressPosts(() => {}, {
    invoke: () => new Promise((resolve) => { finishFirstSearch = resolve; }),
  });
  selectWordPressSite(() => {}, second.siteId);
  setWordPressExportMode(() => {}, "overwrite");
  await searchWordPressPosts(() => {}, { invoke: async () => [{ id: 8, title: "Second site" }] });
  finishFirstSearch([{ id: 17, title: "First site" }]);
  await firstSearch;
  assert.equal(selectedWordPressPost(currentWordPressExportState())?.id, 8);
});

test("submitWordPressExport sends content, footnotes, and a job id for create", async () => {
  installWordPressFixture();
  setWordPress({
    connectionStatus: "connected",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
  });
  updateWordPressTitle("My Draft");

  const invokeCalls = [];
  await submitWordPressExport(() => {}, readyWordPressSubmitOperations({
    invoke: async (command, payload) => {
      invokeCalls.push({ command, payload });
    },
  }));

  assert.equal(invokeCalls.length, 1);
  assert.equal(invokeCalls[0].command, "export_chapter_to_wordpress");
  const input = invokeCalls[0].payload.input;
  assert.equal(input.installationId, 42);
  assert.equal(input.repoName, "project-repo");
  assert.equal(input.mode, "create");
  assert.equal(input.postId, null);
  assert.equal(input.title, "My Draft");
  assert.match(input.content, /<!-- wp:paragraph -->/);
  assert.match(input.content, /<!-- wp:footnotes \/-->/);
  assert.equal(input.footnotes.length, 1);
  assert.equal(input.footnotes[0].content, "footnote 1");
  assert.equal(input.refreshWordPressImages, false);
  assert.ok(input.jobId);
  assert.equal(state.editorChapter.exportModal.status, "exporting");
  assert.equal(currentWordPressExportState().jobId, input.jobId);
});

test("submitWordPressExport can bypass and refresh cached images", async () => {
  installWordPressFixture();
  setWordPress({
    connectionStatus: "connected",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
  });
  updateWordPressTitle("Refresh image metadata");

  const invokeCalls = [];
  await submitWordPressExport(
    () => {},
    readyWordPressSubmitOperations({
      invoke: async (command, payload) => invokeCalls.push({ command, payload }),
    }),
    { refreshWordPressImages: true },
  );

  assert.equal(invokeCalls.length, 1);
  assert.equal(invokeCalls[0].command, "export_chapter_to_wordpress");
  assert.equal(invokeCalls[0].payload.input.refreshWordPressImages, true);
});

test("submitWordPressExport refreshes after pending writes before serializing quote styles", async () => {
  installWordPressFixture();
  setWordPress({
    connectionStatus: "connected",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
    title: "Fresh chapter",
  });
  const events = [];
  const invokeCalls = [];

  await submitWordPressExport(() => {}, readyWordPressSubmitOperations({
    async flushDirtyEditorRows(_render, options) {
      events.push(`flush:${options.waitForDurable}`);
      return true;
    },
    async waitForEditorOperations(predicate) {
      assert.equal(predicate({
        repoScope: "42:project-1:project-repo",
        metadata: { chapterId: "chapter-1" },
      }), true);
      events.push("editor-idle");
    },
    async waitForRepoQueue(scope) {
      events.push(`repo-idle:${scope}`);
    },
    assertRowsReady() {
      events.push("rows-ready");
    },
    async reloadChapter(_render, options) {
      events.push(`reload:${options.preserveVisibleRows}`);
      state.editorChapter = {
        ...state.editorChapter,
        status: "ready",
        rows: [{
          ...state.editorChapter.rows[0],
          textStyle: "quote",
          fields: { ...state.editorChapter.rows[0].fields, vi: "Quoted after refresh" },
        }],
      };
    },
    async invoke(command, payload) {
      events.push("invoke");
      invokeCalls.push({ command, payload });
    },
  }));

  assert.deepEqual(events, [
    "flush:true",
    "editor-idle",
    "repo-idle:42:project-1:project-repo",
    "rows-ready",
    "reload:true",
    "rows-ready",
    "invoke",
  ]);
  assert.match(invokeCalls[0].payload.input.content, /<!-- wp:quote -->/);
  assert.match(invokeCalls[0].payload.input.content, /Quoted after refresh/);
});

test("submitWordPressExport stops when dirty rows cannot be saved", async () => {
  installWordPressFixture();
  setWordPress({
    connectionStatus: "connected",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
    title: "Blocked export",
  });
  let invoked = false;

  await submitWordPressExport(() => {}, readyWordPressSubmitOperations({
    async flushDirtyEditorRows() {
      return false;
    },
    async invoke() {
      invoked = true;
    },
  }));

  assert.equal(invoked, false);
  assert.match(state.editorChapter.exportModal.error, /finish saving or resolve/i);
});

test("submitWordPressExport ignores soft-deleted rows during readiness validation", async () => {
  installWordPressFixture({
    status: "ready",
    rows: [
      {
        rowId: "row-1",
        lifecycleState: "active",
        textStyle: "quote",
        fields: { vi: "Visible quotation", es: "Visible quotation" },
        footnotes: {},
      },
      {
        rowId: "row-deleted",
        lifecycleState: "deleted",
        textStyle: "paragraph",
        fields: { vi: "Deleted text", es: "Deleted text" },
        footnotes: {},
      },
    ],
  });
  setWordPress({
    connectionStatus: "connected",
    connection: { blogId: "12345", blogUrl: "https://example.wordpress.com" },
    title: "Chapter with deleted row",
  });
  const readinessChecks = [];
  const invokeCalls = [];

  await submitWordPressExport(() => {}, readyWordPressSubmitOperations({
    assertRowsReady(options) {
      readinessChecks.push(options.rowIds);
    },
    async invoke(command, payload) {
      invokeCalls.push({ command, payload });
    },
  }));

  assert.deepEqual(readinessChecks, [["row-1"], ["row-1"]]);
  assert.equal(invokeCalls.length, 1);
  assert.match(invokeCalls[0].payload.input.content, /<!-- wp:quote -->/);
  assert.doesNotMatch(invokeCalls[0].payload.input.content, /Deleted text/);
});

test("submitWordPressExport validates the form before invoking", async () => {
  installWordPressFixture();
  setWordPress({
    connectionStatus: "connected",
    title: "",
  });

  const invokeCalls = [];
  const operations = {
    invoke: async (command) => {
      invokeCalls.push(command);
    },
  };

  await submitWordPressExport(() => {}, operations);
  assert.equal(state.editorChapter.exportModal.error, "Enter a title for the new post.");

  setWordPress({ mode: "overwrite", selectedPostId: null });
  await submitWordPressExport(() => {}, operations);
  assert.equal(state.editorChapter.exportModal.error, "Choose the post to overwrite first.");

  setWordPress({ mode: "create", connectionStatus: "disconnected" });
  await submitWordPressExport(() => {}, operations);
  assert.equal(state.editorChapter.exportModal.error, "Choose a connected WordPress site first.");

  assert.equal(invokeCalls.length, 0);
});

test("export progress events update the stage and close the modal on success", () => {
  installWordPressFixture();
  setWordPress({ jobId: "job-1" });
  state.editorChapter = {
    ...state.editorChapter,
    exportModal: { ...state.editorChapter.exportModal, status: "exporting" },
  };

  handleWordPressExportProgressEvent({
    jobId: "other-job",
    status: "progress",
    message: "Ignored.",
  }, () => {});
  assert.equal(currentWordPressExportState().exportStage, "");

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "progress",
    message: "Uploading image 1 of 2...",
  }, () => {});
  assert.equal(currentWordPressExportState().exportStage, "Uploading image 1 of 2...");

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "success",
    message: "Created a new WordPress draft.",
    postLink: "https://example.wordpress.com/?p=1",
  }, () => {});
  assert.equal(state.editorChapter.exportModal.isOpen, false);
  assert.equal(state.editorChapter.exportModal.status, "idle");
});

test("export error events reopen the form with the error message", () => {
  installWordPressFixture();
  setWordPress({ jobId: "job-1" });
  state.editorChapter = {
    ...state.editorChapter,
    exportModal: { ...state.editorChapter.exportModal, status: "exporting" },
  };

  handleWordPressExportProgressEvent({
    jobId: "job-1",
    status: "error",
    message: "WordPress rejected the request: invalid token.",
  }, () => {});

  assert.equal(state.editorChapter.exportModal.isOpen, true);
  assert.equal(state.editorChapter.exportModal.status, "idle");
  assert.match(state.editorChapter.exportModal.error, /invalid token/);
  assert.equal(currentWordPressExportState().jobId, "");
});

test("project WordPress export combines saved chapter snapshots without changing the open editor", async () => {
  installWordPressFixture();
  const first = state.projects[0].chapters[0];
  state.projects[0].chapters = [
    { ...first, id: "chapter-2", name: "Chapter 2" },
    { ...first, id: "chapter-1", name: "Chapter 1" },
  ];
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  setWordPress({ connectionStatus: "connected", connection: { siteId: "site-1" }, title: "Book", mode: "create" });
  const calls = [];
  await submitWordPressExport(() => {}, {
    waitForRepoQueue: async () => {},
    flushDirtyEditorRows: async () => assert.fail("Project export must not reload the unrelated editor"),
    invoke: async (command, args) => {
      calls.push({ command, ...args });
      if (command === "load_gtms_chapter_editor_data") return {
        fileTitle: args.input.chapterId,
        languages: [{ code: "vi" }],
        rows: [
          ...(args.input.chapterId === "chapter-1" ? [{ rowId: "title", textStyle: "heading1", fields: { vi: "First chapter" } }] : []),
          { rowId: "section", textStyle: "heading2", fields: { vi: "Section" } },
          { rowId: "subsection", textStyle: "heading3", fields: { vi: "Subsection" } },
          {
            rowId: "body",
            fields: { vi: `Saved ${args.input.chapterId}[1]${args.input.chapterId === "chapter-1" ? " and another note[2]" : ""}` },
            footnotes: { vi: args.input.chapterId === "chapter-1" ? "[1] Alpha\n[2] Beta" : "[1] Gamma" },
          },
        ],
      };
    },
  });
  assert.deepEqual(calls.map((call) => call.command), ["load_gtms_chapter_editor_data", "load_gtms_chapter_editor_data", "export_chapter_to_wordpress"]);
  assert.match(calls[2].input.content, /Saved chapter-1[\s\S]*Saved chapter-2/);
  assert.equal(calls[2].input.title, "Book");
  const headings = [...calls[2].input.content.matchAll(/<h(\d) class="wp-block-heading">([^<]+)<\/h\1>/g)];
  assert.deepEqual(headings.map(([, level, title]) => [level, title]), [
    ["2", "1. First chapter"], ["3", "Section"], ["4", "Subsection"],
    ["2", "2. Chapter 2"], ["3", "Section"], ["4", "Subsection"],
  ]);
  assert.ok(calls[2].input.content.includes('<!-- wp:heading {"level":4} -->\n<h4 class="wp-block-heading">'));
  const content = calls[2].input.content;
  const references = [...content.matchAll(/id="([^"]+)" href="#([^"]+)" role="doc-noteref" aria-label="Footnote \d+">(\d+)<\/a>/g)];
  assert.deepEqual(references.map((reference) => reference[3]), ["1", "2", "1"]);
  assert.equal(new Set(references.map((reference) => reference[2])).size, 3);
  for (const [, reference, target] of references) {
    assert.ok(content.includes(`<li id="${target}"`));
    assert.ok(content.includes(`href="#${reference}" role="doc-backlink"`));
  }
  assert.match(content, /Alpha[\s\S]*Beta[\s\S]*Saved chapter-2[\s\S]*Gamma/);
  assert.deepEqual(calls[2].input.footnotes, []);
  assert.equal(state.editorChapter.chapterId, "chapter-1");
  assert.equal(state.editorChapter.rows[0].fields.vi, "Text one[1]");
});

test("project WordPress completion remembers its own destination and shows success without an open editor", async () => {
  installWordPressFixture();
  setActiveStorageLogin("project-wordpress-tester");
  const { openProjectExportOptions } = await import("./editor-export-flow.js");
  openProjectExportOptions(() => {}, "project-1");
  state.editorChapter.chapterId = "";
  setWordPress({ jobId: "project-job", connection: { siteId: "site-1", kind: "wordpressCom", siteUrl: "https://example.wordpress.com" } });
  handleWordPressExportProgressEvent({
    jobId: "project-job", status: "success", postId: 32, postTitle: "Book", postStatus: "draft",
    postEditLink: "https://example.wordpress.com/wp-admin/post.php?post=32",
  }, () => {});
  assert.equal(state.editorChapter.wordpressExportSuccessModal.isOpen, true);
  assert.equal(state.editorChapter.wordpressExportSuccessModal.isDraft, true);
  assert.equal(loadStoredEditorExportDefault("project:project-1").wordpress.destinations[0].postId, 32);
  assert.equal(loadStoredEditorExportDefault("chapter-1"), null);
});
