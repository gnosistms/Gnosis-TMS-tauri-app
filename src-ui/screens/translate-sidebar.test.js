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
    event: {
      listen: async () => () => {},
    },
  },
};

const {
  createAiActionConfigurationState,
} = await import("../app/ai-action-config.js");
const {
  renderTranslateSidebar,
} = await import("./translate-sidebar.js");
const {
  applyEditorHistoryGroupExpandedToggle,
} = await import("../app/editor-history-state.js");

const { setEditorAiReview } = await import("../app/editor-ai-review-state.js");

function activeEditorChapter({ aiReview, ...overrides } = {}) {
  return {
    chapterId: "chapter-1",
    activeRowId: "row-1",
    activeLanguageCode: "vi",
    selectedSourceLanguageCode: "es",
    selectedTargetLanguageCode: "vi",
    sidebarTab: "assistant",
    assistant: {},
    reviewExpandedSectionKeys: new Set(),
    ...overrides,
    ...(aiReview && setEditorAiReview({}, aiReview)),
  };
}

const rows = [
  {
    id: "row-1",
    sections: [
      { code: "es", text: "Hola" },
      { code: "vi", text: "" },
    ],
  },
];

const languages = [
  { code: "es", name: "Spanish", role: "source" },
  { code: "vi", name: "Vietnamese", role: "target" },
];

for (const aiLatest of [true, false]) {
  test(`history keeps human/AI status revisions expandable and credits the latest ${aiLatest ? "AI" : "human"}`, () => {
    const entry = (commitSha, overrides = {}) => ({
      commitSha,
      authorName: "translator",
      authorLogin: "translator",
      plainText: "Xin chao",
      operationType: "field-status",
      committedAt: "2026-11-06T00:00:00Z",
      ...overrides,
    });
    const chapter = activeEditorChapter({
      sidebarTab: "history",
      history: {
        status: "ready",
        entries: [
          entry("latest", { aiModel: aiLatest ? "gpt-5.4" : null, reviewed: true }),
          entry("middle", { aiModel: aiLatest ? null : "gpt-5.4", pleaseCheck: true }),
          entry("oldest", { operationType: "editor-update" }),
          entry("previous-text", { authorLogin: "other", plainText: "Xin chau" }),
        ],
      },
    });
    const historyRows = [{
      id: "row-1",
      sections: [{ code: "vi", text: "Xin chao", reviewed: true }],
    }];
    const render = (current) => renderTranslateSidebar(
      current, historyRows, languages, "es", "vi", createAiActionConfigurationState(),
    );
    const collapsed = render(chapter);
    assert.equal((collapsed.match(/<section class="history-group">/g) ?? []).length, 2);
    assert.equal((collapsed.match(/<article class="history-item">/g) ?? []).length, 2);
    assert.match(collapsed, /data-action="toggle-editor-history-group:oldest" aria-expanded="false"/);
    assert.match(collapsed, /3 revisions/);
    const latestCredit = aiLatest ? "GPT 5.4 - translator" : "translator";
    assert.ok(collapsed.includes(`<span class="history-group__author">${latestCredit}</span>`));
    assert.doesNotMatch(collapsed, /class="history-item__author"/);
    assert.doesNotMatch(collapsed, /restore-editor-history:middle/);

    const expandedChapter = applyEditorHistoryGroupExpandedToggle(chapter, "oldest");
    const expanded = render(expandedChapter);
    assert.match(expanded, /data-action="toggle-editor-history-group:oldest" aria-expanded="true"/);
    assert.equal((expanded.match(/<article class="history-item">/g) ?? []).length, 4);
    assert.match(expanded, /restore-editor-history:middle/);
    assert.match(expanded, /restore-editor-history:oldest/);
    const authors = [...expanded.matchAll(/<p class="history-item__author">([^<]*)<\/p>/g)].map((match) => match[1]);
    assert.deepEqual(authors, [latestCredit, aiLatest ? "translator" : "GPT 5.4 - translator", "translator"]);
    assert.equal(render(applyEditorHistoryGroupExpandedToggle(expandedChapter, "oldest")), collapsed);
  });
}

test("expanding supervised AI edits shows both model credits and the human marker revision", () => {
  const entry = (commitSha, plainText, extra = {}) => ({
    commitSha, plainText, authorName: "translator", committedAt: "2026-11-22T00:00:00Z", ...extra,
  });
  const chapter = activeEditorChapter({
    sidebarTab: "history",
    history: { status: "ready", entries: [
      entry("approved", "Final", { reviewed: true }),
      entry("second", "Final", { aiModel: "claude" }),
      entry("reviewed", "Draft", { reviewed: true }),
      entry("first", "Draft", { aiModel: "gpt-6.2-sol" }),
      entry("baseline", "Original"),
    ] },
  });
  const render = (chapter) => renderTranslateSidebar(chapter, rows, languages, "es", "vi", createAiActionConfigurationState());
  const collapsed = render(chapter);
  assert.match(collapsed, /AI edits · translator/);
  assert.match(collapsed, /3 revisions/);
  assert.match(collapsed, /restore-editor-history:approved/);
  assert.doesNotMatch(collapsed, /restore-editor-history:reviewed/);
  const expanded = render(applyEditorHistoryGroupExpandedToggle(chapter, "first"));
  const credits = [...expanded.matchAll(/<p class="history-item__author">([^<]*)<\/p>/g)].map((match) => match[1]);
  assert.deepEqual(credits, ["Claude - translator", "translator", "GPT 6.2 Sol - translator"]);
  assert.match(expanded, /restore-editor-history:reviewed/);
});

test("collapsed history retains style changes against hidden previous commits", () => {
  const entry = (commitSha, textStyle) => ({
    commitSha,
    authorName: "translator",
    plainText: "Xin chao",
    textStyle,
  });
  const chapter = activeEditorChapter({
    sidebarTab: "history",
    history: {
      status: "ready",
      entries: [entry("latest", "heading1"), entry("oldest", "paragraph")],
    },
  });
  const historyRows = [{
    id: "row-1",
    textStyle: "heading1",
    sections: [{ code: "vi", text: "Xin chao" }],
  }];
  for (const current of [chapter, applyEditorHistoryGroupExpandedToggle(chapter, "oldest")]) {
    const html = renderTranslateSidebar(
      current, historyRows, languages, "es", "vi", createAiActionConfigurationState(),
    );
    assert.match(html, /Style change/);
    assert.match(html, /history-diff__delete">P<\/span>/);
    assert.match(html, /history-diff__insert">H1<\/span>/);
  }
});

test("assistant sidebar disables AI translate and composer while offline", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter(),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
    null,
    true,
  );

  assert.match(html, /AI actions are unavailable offline/);
  assert.match(html, /data-action="run-editor-ai-translate:translate1"[\s\S]*disabled/);
  assert.match(html, /data-editor-assistant-draft[\s\S]*disabled/);
});

test("assistant translate button uses provider label and relies on composer placeholder for empty prompt guidance", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter(),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, />Translate with OpenAI<\/span>/);
  assert.match(html, /placeholder="Ask AI Assistant about this translation\.\.\."/);
  assert.doesNotMatch(html, /Chat with the AI Assistant about the selected translation\./);
});

test("assistant sidebar identifies the empty source language", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter(),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "" },
        { code: "vi", text: "" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Warning: the selected row has no text in Spanish\./);
});

test("assistant translate button remains visible with spinner while translation is running", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      aiTranslate: {
        translate1: {
          status: "loading",
          rowId: "row-1",
          sourceLanguageCode: "es",
          targetLanguageCode: "vi",
          requestKey: "request-1",
          sourceText: "Hola",
        },
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Translating...", isAiTranslating: true },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /data-action="run-editor-ai-translate:translate1"/);
  assert.match(html, /Translate with OpenAI/);
  assert.match(html, /button--loading/);
  assert.match(html, /translate-ai-action-button__spinner/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /data-loading-spinner-key="run-editor-ai-translate:translate1"/);
});

test("detailed AI translate actions receive distinct loading keys", () => {
  const actionConfig = createAiActionConfigurationState();
  actionConfig.detailedConfiguration = true;
  const loadingAction = (requestKey) => ({
    status: "loading",
    rowId: "row-1",
    sourceLanguageCode: "es",
    targetLanguageCode: "vi",
    requestKey,
    sourceText: "Hola",
  });
  const html = renderTranslateSidebar(
    activeEditorChapter({
      aiTranslate: {
        translate1: loadingAction("request-1"),
        translate2: loadingAction("request-2"),
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Translating...", isAiTranslating: true },
      ],
    }],
    languages,
    "es",
    "vi",
    actionConfig,
  );

  assert.match(html, /data-loading-spinner-key="run-editor-ai-translate:translate1"/);
  assert.match(html, /data-loading-spinner-key="run-editor-ai-translate:translate2"/);
});

test("assistant sidebar hides translate buttons when the selected translation is non-empty", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter(),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.doesNotMatch(html, /data-action="run-editor-ai-translate:translate1"/);
  assert.doesNotMatch(html, /Translate with OpenAI/);
  assert.match(html, /data-editor-assistant-draft/);
});

test("assistant transcript renders one transient query status", () => {
  const baseThread = {
    "row-1::es::vi": {
      rowId: "row-1",
      sourceLanguageCode: "es",
            targetLanguageCode: "vi",
      items: [{
        id: "user-1",
        type: "user-message",
        createdAt: "2026-04-30T00:00:00.000Z",
        text: "Please explain this.",
        summary: "Please explain this.",
        sourceLanguageCode: "es",
        targetLanguageCode: "vi",
      }],
    },
  };
  const sendingHtml = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "sending",
        activeThreadKey: "row-1::es::vi",
        requestKey: "request-1",
        threadsByKey: baseThread,
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );
  const thinkingHtml = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "thinking",
        activeThreadKey: "row-1::es::vi",
        requestKey: "request-1",
        threadsByKey: baseThread,
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );
  const repliedHtml = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            ...baseThread["row-1::es::vi"],
            items: [
              ...baseThread["row-1::es::vi"].items,
              {
                id: "assistant-1",
                type: "assistant-message",
                createdAt: "2026-04-30T00:00:01.000Z",
                text: "Here is the explanation.",
                summary: "Here is the explanation.",
                sourceLanguageCode: "es",
                targetLanguageCode: "vi",
              },
            ],
          },
        },
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(sendingHtml, /class="assistant-transcript__status">Sending\.\.\.<\/p>/);
  assert.doesNotMatch(sendingHtml, /Thinking\.\.\./);
  assert.match(thinkingHtml, /class="assistant-transcript__status">Thinking\.\.\.<\/p>/);
  assert.doesNotMatch(thinkingHtml, /Sending\.\.\./);
  assert.match(repliedHtml, /Here is the explanation\./);
  assert.doesNotMatch(repliedHtml, /assistant-transcript__status/);
});

test("assistant sidebar hides translate buttons after the active thread has history", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "user-1",
              type: "user-message",
              createdAt: "2026-04-30T00:00:00.000Z",
              text: "Translate this more literally.",
              summary: "Translate this more literally.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
            }],
          },
        },
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.doesNotMatch(html, /data-action="run-editor-ai-translate:translate1"/);
  assert.match(html, /Translate this more literally\./);
  assert.match(html, /data-editor-assistant-draft/);
});

test("assistant draft translation shows a diff when the active target field is non-empty", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "draft-1",
              type: "draft-translation",
              createdAt: "2026-04-30T00:00:00.000Z",
              text: "Suggested update.",
              summary: "Suggested update.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              draftTranslationText: "Xin chao moi",
            }],
          },
        },
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao cu" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /class="assistant-item__draft"/);
  assert.match(html, /history-diff__delete/);
  assert.match(html, /history-diff__insert/);
  assert.match(html, /data-action="toggle-editor-assistant-draft-diff:draft-1"/);
  assert.match(html, />Hide diff<\/button>/);
  assert.match(html, /data-tooltip="Hide the markings that indicate the differences between this draft and the translation on the left\."/);
  assert.match(html, /cu/);
  assert.match(html, /moi/);
});

test("assistant draft translation can render with diff markings hidden", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "draft-1",
              type: "draft-translation",
              createdAt: "2026-04-30T00:00:00.000Z",
              text: "Suggested update.",
              summary: "Suggested update.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              draftTranslationText: "Xin chao moi",
              draftDiffHidden: true,
            }],
          },
        },
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao cu" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /<pre class="assistant-item__draft">Xin chao moi<\/pre>/);
  assert.doesNotMatch(html, /history-diff__/);
  assert.match(html, />Show diff<\/button>/);
  assert.match(html, /data-tooltip="Show markings that indicate the differences between this draft and the translation on the left\."/);
});

test("assistant draft translation renders plain text when the active target field is empty", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "draft-1",
              type: "draft-translation",
              createdAt: "2026-04-30T00:00:00.000Z",
              text: "Suggested translation.",
              summary: "Suggested translation.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              draftTranslationText: "Xin chao",
            }],
          },
        },
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /<pre class="assistant-item__draft">Xin chao<\/pre>/);
  assert.doesNotMatch(html, /history-diff__/);
  assert.doesNotMatch(html, /toggle-editor-assistant-draft-diff/);
});

test("assistant draft apply button stays applied while the current translation matches the draft", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "draft-1",
              type: "draft-translation",
              createdAt: "2026-04-30T00:00:00.000Z",
              text: "Suggested translation.",
              summary: "Suggested translation.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              draftTranslationText: "Xin chao",
              applyStatus: "applied",
            }],
          },
        },
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, />Applied<\/button>/);
  assert.match(html, /data-action="apply-editor-assistant-draft:draft-1"[\s\S]*disabled/);
});

test("assistant draft apply button reactivates after the current translation changes", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "draft-1",
              type: "draft-translation",
              createdAt: "2026-04-30T00:00:00.000Z",
              text: "Suggested translation.",
              summary: "Suggested translation.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              draftTranslationText: "Xin chao",
              applyStatus: "applied",
            }],
          },
        },
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao moi" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, />Apply<\/button>/);
  assert.doesNotMatch(html, /data-action="apply-editor-assistant-draft:draft-1"[^>]*disabled/);
});

test("translation log details show only what was sent to the model", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "translation-1",
              type: "translation-log",
              createdAt: "2026-04-30T00:00:01.000Z",
              text: "Translate 1 applied to Vietnamese.",
              summary: "Translate 1 applied to Vietnamese.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              promptText: "Translate Spanish to Vietnamese: Hola",
              details: {
                providerId: "openai",
                modelId: "gpt-5.5",
                sourceText: "Hola",
                glossarySourceText: "Hola",
                translatedText: "Xin chao",
                appliedText: "Xin chao",
              },
            }],
          },
        },
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /<p class="assistant-item__label">Translate<\/p>/);
  assert.match(html, /<pre class="assistant-item__draft">Xin chao<\/pre>/);
  assert.doesNotMatch(html, /Translate 1 applied to Vietnamese\./);
  assert.doesNotMatch(html, /toggle-editor-assistant-draft-diff/);
  assert.doesNotMatch(html, /apply-editor-assistant-draft/);
  assert.match(html, /Prompt/);
  assert.match(html, /Translate Spanish to Vietnamese: Hola/);
  assert.doesNotMatch(html, /Translation/);
  assert.doesNotMatch(html, /Model Output/);
  assert.doesNotMatch(html, /Applied Text/);
  assert.doesNotMatch(html, /Source/);
  assert.doesNotMatch(html, /Glossary Source/);
});

test("translation log details omit distinct glossary source text", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "translation-1",
              type: "translation-log",
              createdAt: "2026-04-30T00:00:01.000Z",
              text: "Translate 1 applied to Vietnamese.",
              summary: "Translate 1 applied to Vietnamese.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              promptText: "Translate Spanish to Vietnamese: Hola",
              details: {
                providerId: "openai",
                modelId: "gpt-5.5",
                sourceText: "Hola",
                glossarySourceText: "Hola desde el glosario",
                translatedText: "Xin chao",
                appliedText: "Xin chao",
              },
            }],
          },
        },
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.doesNotMatch(html, /Glossary Source/);
  assert.doesNotMatch(html, /Hola desde el glosario/);
});

test("assistant error appears in chat history with prompt and raw model output details", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      assistant: {
        status: "idle",
        activeThreadKey: "row-1::es::vi",
        threadsByKey: {
          "row-1::es::vi": {
            rowId: "row-1",
            sourceLanguageCode: "es",
            targetLanguageCode: "vi",
            items: [{
              id: "error-1",
              type: "assistant-error",
              createdAt: "2026-04-30T00:00:01.000Z",
              text: "The AI assistant returned a malformed response.",
              summary: "The AI assistant returned a malformed response.",
              sourceLanguageCode: "es",
              targetLanguageCode: "vi",
              promptText: "Prompt sent to the model",
              details: {
                kind: "translate_refinement",
                providerId: "openai",
                modelId: "gpt-5.5",
                rawModelResponse: "Plain text response instead of JSON",
              },
            }],
          },
        },
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /assistant-item__error-box/);
  assert.match(html, /The AI assistant returned a malformed response\./);
  assert.match(html, /Raw Model Output/);
  assert.match(html, /Plain text response instead of JSON/);
  assert.match(html, /Prompt sent to the model/);
});

test("review sidebar shows its empty state before a chapter is available", () => {
  const html = renderTranslateSidebar(null, [], [], null, null, createAiActionConfigurationState());

  assert.match(html, /Select a translation to view review tools\./);
  assert.doesNotMatch(html, /data-fluency-tone-trigger/);
});

test("review sidebar disables review mode buttons while offline", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
    null,
    true,
  );

  assert.match(html, /AI actions are unavailable offline/);
  assert.match(html, /data-action="review-editor-text-now:grammar"[^>]*disabled/);
  assert.match(html, /data-action="review-editor-text-now:meaning"[^>]*disabled/);
  assert.match(html, /data-action="review-editor-text-now:fluency"[^>]*disabled/);
});

test("review sidebar renders full, grammar, and fluency actions with tooltips", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chau" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /data-action="review-editor-text-now:meaning"/);
  assert.match(html, /data-ai-review-mode="meaning"/);
  assert.match(html, />Full review<\/span>/);
  assert.match(html, /Check to see if the translation is correct in addition to checking spelling and grammar\./);
  assert.match(html, /data-action="review-editor-text-now:grammar"/);
  assert.match(html, /data-ai-review-mode="grammar"/);
  assert.match(html, />Grammar<\/span>/);
  assert.match(html, /Check only for spelling and grammar errors\./);
  assert.match(html, />Fluency<\/span>/);
  assert.match(html, /data-ai-review-mode="fluency"/);
  assert.match(html, /Suggest more natural wording where the translation could read more smoothly, while expressing the same idea in the target language\./);
  assert.ok(
    html.indexOf('data-action="review-editor-text-now:meaning"')
      < html.indexOf('data-action="review-editor-text-now:grammar"'),
  );
  assert.ok(
    html.indexOf('data-action="review-editor-text-now:grammar"')
      < html.indexOf('data-action="review-editor-text-now:fluency"'),
  );
});

test("review sidebar shows current text when editor text is ahead of latest history", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "latest",
            authorName: "translator",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao!" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Current text/);
  assert.match(html, /Compared with the latest saved version/);
  assert.match(html, /history-diff__insert">!<\/span>/);
  assert.doesNotMatch(html, /Last update - translator/);
});

test("review sidebar keeps committed last update when editor text matches latest history", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "latest",
            authorName: "translator",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "previous",
            authorName: "translator",
            plainText: "Xin chau",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Last update - translator/);
  assert.match(html, /Compared with the previous commit/);
  assert.match(html, /history-diff__delete">u<\/span>/);
  assert.match(html, /history-diff__insert">o<\/span>/);
  assert.doesNotMatch(html, /Current text/);
});

test("review sidebar treats labeled multi-footnote history as matching unchanged editor content", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "latest",
            authorName: "translator",
            plainText: "Xin chao",
            footnote: "[1] ghi chu mot\n\n[2] ghi chu hai",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        {
          code: "vi",
          text: "Xin chao",
          footnote: "ghi chu mot\n\nghi chu hai",
          footnotes: [
            { marker: 1, text: "ghi chu mot" },
            { marker: 2, text: "ghi chu hai" },
          ],
        },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Last update - translator/);
  assert.doesNotMatch(html, /Current text/);
  assert.doesNotMatch(html, /history-diff__delete/);
});

test("review sidebar labels optimistic history as a pending local save", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "optimistic:op-1",
            optimistic: true,
            operationId: "op-1",
            authorName: "Pending local save",
            plainText: "Xin chao!",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "latest",
            authorName: "translator",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao!" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Saving locally\.\.\./);
  assert.match(html, /history-group__spinner button__spinner/);
  assert.doesNotMatch(html, /Not saved yet/);
  assert.doesNotMatch(html, /This edit is queued for a local save and is not committed yet/);
  assert.doesNotMatch(html, /Local save op-1/);
  assert.doesNotMatch(html, /Last update - Saving/);
});

test("review sidebar shows an error when a pending local save is overdue", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "optimistic:op-1",
            optimistic: true,
            operationId: "op-1",
            authorName: "Pending local save",
            committedAt: "2000-01-01T00:00:00.000Z",
            plainText: "Xin chao!",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "latest",
            authorName: "translator",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao!" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Local save stalled/);
  assert.match(html, /Error/);
  assert.match(html, /This edit is not committed locally yet/);
  assert.match(html, /Leaving the editor is blocked until it finishes or reports an error/);
  assert.doesNotMatch(html, /history-group__spinner button__spinner/);
});

test("history sidebar renders pending local save as one compact saving state", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "history",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "optimistic:op-1",
            optimistic: true,
            operationId: "op-1",
            authorName: "Pending local save",
            statusNote: "Local save editor-operation-3: running.",
            plainText: "Xin chao!",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "latest",
            authorName: "translator",
            committedAt: "2026-06-02T18:00:00.000Z",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao!" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Saving locally\.\.\./);
  assert.match(html, /history-group__spinner button__spinner/);
  assert.match(html, /history-diff__insert">!<\/span>/);
  assert.doesNotMatch(html, /Pending local save/);
  assert.doesNotMatch(html, /Local save editor-operation-3/);
  assert.doesNotMatch(html, />Saving\.\.\.<\/span>/);
});

test("history sidebar shows pending local save error only when overdue", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "history",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "optimistic:op-1",
            optimistic: true,
            operationId: "op-1",
            authorName: "Pending local save",
            statusNote: "Local save editor-operation-3: running.",
            committedAt: "2000-01-01T00:00:00.000Z",
            plainText: "Xin chao!",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "latest",
            authorName: "translator",
            committedAt: "2026-06-02T18:00:00.000Z",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao!" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Local save stalled/);
  assert.match(html, /Error/);
  assert.match(html, /This edit is not committed locally yet/);
  assert.match(html, /Leaving the editor is blocked until it finishes or reports an error/);
  assert.match(html, /history-diff__insert">!<\/span>/);
  assert.doesNotMatch(html, /history-group__spinner button__spinner/);
  assert.doesNotMatch(html, /Local save editor-operation-3/);
  assert.doesNotMatch(html, />Saving\.\.\.<\/span>/);
});

test("review sidebar ignores marker-only differences when choosing current text", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "latest",
            authorName: "translator",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "previous",
            authorName: "translator",
            plainText: "Xin chau",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        {
          code: "vi",
          text: "Xin chao",
          reviewed: true,
          pleaseCheck: true,
        },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Last update - translator/);
  assert.match(html, /Compared with the previous commit/);
  assert.doesNotMatch(html, /Current text/);
});

test("review sidebar keeps the last text update visible after marker and comment-only commits", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "marker-only",
            authorName: "reviewer",
            statusNote: "Marked reviewed",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: true,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "comment-only",
            authorName: "commenter",
            statusNote: "Added comment",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "text-update",
            authorName: "text editor",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "previous-text",
            authorName: "translator",
            plainText: "Xin chau",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao", reviewed: true },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Last update - text editor/);
  assert.match(html, /Compared with the previous commit/);
  assert.match(html, /history-diff__delete">u<\/span>/);
  assert.match(html, /history-diff__insert">o<\/span>/);
  assert.doesNotMatch(html, /Last update - reviewer/);
  assert.doesNotMatch(html, /Last update - commenter/);
});

test("review sidebar ignores a pending marker-only save in Last update", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "optimistic:marker-save",
            optimistic: true,
            authorName: "Pending local save",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: true,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "text-update",
            authorName: "text editor",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
          {
            commitSha: "previous-text",
            authorName: "translator",
            plainText: "Xin chau",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "paragraph",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao", reviewed: true },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Last update - text editor/);
  assert.match(html, /history-diff__delete">u<\/span>/);
  assert.match(html, /history-diff__insert">o<\/span>/);
  assert.doesNotMatch(html, /Saving locally/);
});

test("review sidebar treats text style differences as current text", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      history: {
        status: "ready",
        entries: [
          {
            commitSha: "latest",
            authorName: "translator",
            plainText: "Xin chao",
            footnote: "",
            imageCaption: "",
            reviewed: false,
            pleaseCheck: false,
            textStyle: "paragraph",
          },
        ],
      },
    }),
    [{
      id: "row-1",
      textStyle: "heading1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Current text/);
  assert.match(html, /Compared with the latest saved version/);
  assert.match(html, /Style change/);
  assert.match(html, /history-diff__delete">P<\/span>/);
  assert.match(html, /history-diff__insert">H1<\/span>/);
});

test("review sidebar shows the loading spinner on the active full review button", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1",
        languageCode: "vi",
        status: "loading",
        sourceText: "Xin chao",
        reviewMode: "meaning",
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /class="history-item__review-mode-label">Full review<\/span>/);
  assert.match(html, /button--loading/);
  assert.match(html, /data-action="noop"/);
  assert.match(html, /data-loading-spinner-key="review-editor-text-now:meaning"/);
  assert.match(html, /data-ai-review-mode="meaning"/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, />Grammar<\/span>/);
});

for (const [mode, label] of [["grammar", "Grammar"], ["fluency", "Fluency"]]) {
  test(`review sidebar gives ${mode} review its own stable loading key`, () => {
    const html = renderTranslateSidebar(
      activeEditorChapter({
        sidebarTab: "review",
        aiReview: {
          rowId: "row-1",
          languageCode: "vi",
          status: "loading",
          sourceText: "Xin chao",
          reviewMode: mode,
        },
      }),
      [{
        id: "row-1",
        sections: [{ code: "es", text: "Hola" }, { code: "vi", text: "Xin chao" }],
      }],
      languages,
      "es",
      "vi",
      createAiActionConfigurationState(),
    );
    const keys = [...html.matchAll(/data-loading-spinner-key="review-editor-text-now:([^"]+)"/g)];
    assert.deepEqual(keys.map((match) => match[1]), [mode]);
    assert.ok(html.includes(`class="history-item__review-mode-label">${label}</span>`));
    assert.match(html, /aria-busy="true"/);
    assert.match(html, />Full review<\/span>/);
  });
}

test("review sidebar keeps existing AI review suggestions locally applicable offline", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1",
        languageCode: "vi",
        status: "ready",
        sourceText: "",
        suggestedText: "Xin chao",
      },
    }),
    rows,
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
    null,
    true,
  );

  assert.match(html, /data-action="apply-editor-ai-review"/);
  assert.doesNotMatch(html, /data-action="apply-editor-ai-review"[^>]*disabled/);
});

test("review sidebar renders AI review prompt details when available", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1",
        languageCode: "vi",
        status: "ready",
        sourceText: "Xin chau",
        suggestedText: "Xin chao",
        promptText: "Check spelling and grammar on Xin chau",
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chau" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /<summary>Show prompt<\/summary>/);
  assert.match(html, /assistant-item__details/);
  assert.match(html, /Check spelling and grammar on Xin chau/);
});

test("review sidebar keeps full review available after clean grammar-only review", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1",
        languageCode: "vi",
        status: "ready",
        sourceText: "Xin chao",
        suggestedText: "",
        promptText: "Review latest_translation only for spelling and grammar errors.",
        reviewMode: "grammar",
        reviewed: true,
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Spelling and grammar look good!/);
  assert.match(html, /<summary>Show prompt<\/summary>/);
  assert.match(html, /data-action="review-editor-text-now:meaning"/);
  assert.match(html, />Full review<\/span>/);
  assert.match(html, /data-action="review-editor-text-now:grammar"/);
  assert.match(html, />Grammar<\/span>/);
});

test("review sidebar keeps both modes available after a clean full review", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1",
        languageCode: "vi",
        status: "ready",
        sourceText: "Xin chao",
        suggestedText: "",
        promptText: "Review latest_translation for translation accuracy, spelling, and grammar.",
        reviewMode: "meaning",
        reviewed: true,
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.match(html, /Your translation looks good!/);
  assert.match(html, /<summary>Show prompt<\/summary>/);
  assert.match(html, /data-action="review-editor-text-now:meaning"/);
  assert.match(html, /data-action="review-editor-text-now:grammar"/);
});

test("review sidebar compares a stale clean review with current text and reopens review actions", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1",
        languageCode: "vi",
        status: "ready",
        sourceText: "Xin chao",
        suggestedText: "",
        promptText: "Review latest_translation for translation accuracy, spelling, and grammar.",
        reviewMode: "meaning",
        reviewed: true,
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        { code: "vi", text: "Xin chao da sua" },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  const reviewHtml = html.slice(html.indexOf('data-editor-review-section="ai-review"'));
  assert.match(reviewHtml, /Xin chao<span class="history-diff__delete"> da sua<\/span>/);
  assert.match(reviewHtml, /class="history-item__meta">Compared with the current text in the editor\.<\/p>/);
  assert.doesNotMatch(reviewHtml, /The text changed since the last AI review\.|Your translation looks good!|apply-editor-ai-review/);
  assert.match(html, /data-action="review-editor-text-now:meaning"/);
  assert.match(html, /data-action="review-editor-text-now:grammar"/);
});

test("review sidebar keeps suggestions visible against each successive edit", () => {
  const chapter = activeEditorChapter({
    sidebarTab: "review",
    aiReview: {
      rowId: "row-1",
      languageCode: "vi",
      status: "ready",
      sourceText: "Xin chau",
      suggestedText: "Xin chao",
      promptText: "Check spelling and grammar on Xin chau",
    },
  });
  for (const addition of [" ban", " ban than"]) {
    const html = renderTranslateSidebar(
      chapter,
      [{ id: "row-1", sections: [{ code: "vi", text: `Xin chao${addition}` }] }],
      languages, "es", "vi", createAiActionConfigurationState(),
    );
    const reviewHtml = html.slice(html.indexOf('data-editor-review-section="ai-review"'));
    assert.match(reviewHtml, /Xin chao<button[^>]*data-action="apply-editor-ai-review-part"/);
    assert.ok(reviewHtml.includes(`<span class="history-diff__delete">${addition}</span></button>`));
    assert.match(reviewHtml, /Compared with the current text in the editor\./);
    assert.match(reviewHtml, /Check spelling and grammar on Xin chau/);
    assert.match(reviewHtml, /data-action="review-editor-text-now:meaning"/);
    assert.match(reviewHtml, /data-action="review-editor-text-now:grammar"/);
    assert.match(reviewHtml, /data-action="apply-editor-ai-review"/);
  }
});

test("stale suggestion shows only the fields that Apply will change", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1", languageCode: "vi", status: "ready",
        sourceText: "Reviewed text",
        sourceFootnote: "Old note",
        suggestedFootnote: "Reviewed note",
        sourceImageCaption: "Reviewed caption",
      },
    }),
    [{ id: "row-1", sections: [{
      code: "vi", text: "Reviewed text edited",
      footnotes: [{ marker: 1, text: "Reviewed note edited" }],
      imageCaption: "Reviewed caption edited",
    }] }],
    languages, "es", "vi", createAiActionConfigurationState(),
  );
  const reviewHtml = html.slice(html.indexOf('data-editor-review-section="ai-review"'));
  assert.match(reviewHtml, /Reviewed note<button[^>]*data-action="apply-editor-ai-review-part"/);
  assert.ok(reviewHtml.includes('<span class="history-diff__delete"> edited</span></button>'));
  assert.doesNotMatch(reviewHtml, /Reviewed caption|Reviewed text/);
  assert.match(reviewHtml, />Footnote<\/p>/);
  assert.doesNotMatch(reviewHtml, />Image caption<\/p>/);
});

test("review sidebar does not show another selection's stale review", () => {
  for (const selection of [{ rowId: "row-2", languageCode: "vi" }, { rowId: "row-1", languageCode: "es" }]) {
    const html = renderTranslateSidebar(
      activeEditorChapter({
        sidebarTab: "review",
        aiReview: { ...selection, status: "ready", sourceText: "Old text", suggestedText: "Other suggestion" },
      }),
      rows, languages, "es", "vi", createAiActionConfigurationState(),
    );
    assert.doesNotMatch(html, /Other suggestion|Compared with the current text in the editor/);
  }
});

test("review sidebar does not mark a review stale for unchanged multi-footnote rows", () => {
  const html = renderTranslateSidebar(
    activeEditorChapter({
      sidebarTab: "review",
      aiReview: {
        rowId: "row-1",
        languageCode: "vi",
        status: "ready",
        sourceText: "Xin chao",
        sourceFootnote: "[1] ghi chu mot\n\n[2] ghi chu hai",
        suggestedText: "",
        promptText: "Review latest_translation for spelling and grammar.",
        reviewMode: "grammar",
        reviewed: true,
      },
    }),
    [{
      id: "row-1",
      sections: [
        { code: "es", text: "Hola" },
        {
          code: "vi",
          text: "Xin chao",
          footnote: "ghi chu mot\n\nghi chu hai",
          footnotes: [
            { marker: 1, text: "ghi chu mot" },
            { marker: 2, text: "ghi chu hai" },
          ],
        },
      ],
    }],
    languages,
    "es",
    "vi",
    createAiActionConfigurationState(),
  );

  assert.doesNotMatch(html, /The text changed since the last AI review\./);
  assert.match(html, /Grammar okay/);
});
