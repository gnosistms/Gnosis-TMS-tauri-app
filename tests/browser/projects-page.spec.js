import { expect, test } from "./test.js";

// Projects page virtualization + scroll restore acceptance tests. The
// projects fixture writes visible state directly (no Tauri backend), so these
// tests exercise rendering, the TanStack virtual window, and scroll behavior.

// Each Playwright test gets a fresh browser context, so localStorage starts
// clean; `reload` simulates an app restart that keeps persistent storage.
async function mountProjectsFixture(page, options = {}, { reload = false } = {}) {
  if (!reload) {
    await page.goto("/");
  } else {
    await page.reload();
  }
  await page.waitForFunction(() => typeof window.__gnosisDebug?.mountProjectsFixture === "function");
  const summary = await page.evaluate(async (fixtureOptions) => {
    await window.__gnosisDebug.waitForBootstrap();
    return await window.__gnosisDebug.mountProjectsFixture(fixtureOptions);
  }, options);
  await expect(page.locator("[data-projects-virtual-list]")).toBeVisible();
  await dismissTelemetryDisclosureModal(page);
  return summary;
}

async function dismissTelemetryDisclosureModal(page) {
  const disclosureSave = page
    .locator(".modal-backdrop")
    .getByRole("button", { name: "Save" });
  if (await disclosureSave.count()) {
    await disclosureSave.click();
    await expect(page.locator(".modal-backdrop")).toHaveCount(0);
  }
}

test("project search case toggle updates through the action dispatcher", async ({ page }) => {
  await mountProjectsFixture(page, { projectCount: 2 });
  const toggle = page.locator("[data-project-search-case-toggle]");
  await expect(toggle).toHaveText("aA");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveClass(/search-field__action--active/);
  await page.locator("[data-project-search-input]").fill("D");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-project-search-input]").fill("");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

// Windows Vietnamese Telex composes each word in the field ("vieejt" →
// "việt") until the word ends. A render that replaces the field mid-word cut
// the composition off and scrambled the typed text.
async function typeWithInputMethod(page, words) {
  const session = await page.context().newCDPSession(page);
  for (const [index, steps] of words.entries()) {
    for (const text of steps) {
      await session.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
      await page.waitForTimeout(30);
    }
    await session.send("Input.insertText", { text: steps.at(-1) });
    await page.waitForTimeout(30);
    if (index < words.length - 1) {
      await page.keyboard.type(" ");
    }
  }
}

test("project search keeps text typed with an input method (Vietnamese Telex)", async ({ page }) => {
  await mountProjectsFixture(page, { projectCount: 2 });
  const input = page.locator("[data-project-search-input]");
  await input.click();
  await typeWithInputMethod(page, [
    ["v", "vi", "vie", "viê", "việ", "việt"],
    ["n", "na", "nam"],
  ]);
  await expect(input).toHaveValue("việt nam");
  await expect(input).toBeFocused();
});

function renderedItemKeys(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("[data-projects-item-key]")].map(
      (element) => element.dataset.projectsItemKey,
    ),
  );
}

async function scrollProjectsPage(page, scrollTop) {
  await page.evaluate((top) => {
    const container = document.querySelector(".page-body");
    container.scrollTop = top;
  }, scrollTop);
  // Let scroll events, the rAF-scheduled window render, and measurement settle.
  await page.waitForTimeout(120);
}

function readScrollState(page) {
  return page.evaluate(() => {
    const container = document.querySelector(".page-body");
    return {
      scrollTop: container.scrollTop,
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
      renderedItems: document.querySelectorAll("[data-projects-item-key]").length,
      topSpacer: Number.parseInt(
        document.querySelector('[data-projects-virtual-spacer="top"]')?.style.height ?? "0",
        10,
      ),
      bottomSpacer: Number.parseInt(
        document.querySelector('[data-projects-virtual-spacer="bottom"]')?.style.height ?? "0",
        10,
      ),
      firstKey: document.querySelector("[data-projects-item-key]")?.dataset.projectsItemKey ?? "",
    };
  });
}

function topVisibleAnchor(page) {
  return page.evaluate(() => {
    const container = document.querySelector(".page-body");
    const containerRect = container.getBoundingClientRect();
    const first = [...document.querySelectorAll("[data-projects-item-key]")].find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.bottom > containerRect.top && rect.top < containerRect.bottom;
    });
    return {
      key: first?.dataset.projectsItemKey ?? "",
      offset: first ? first.getBoundingClientRect().top - containerRect.top : null,
    };
  });
}

function offsetOfItem(page, itemKey) {
  return page.evaluate((anchorKey) => {
    const container = document.querySelector(".page-body");
    const containerRect = container.getBoundingClientRect();
    const element = document.querySelector(
      `[data-projects-item-key="${CSS.escape(anchorKey)}"]`,
    );
    return element ? element.getBoundingClientRect().top - containerRect.top : null;
  }, itemKey);
}

const LARGE_FIXTURE = { projectCount: 120, filesPerProject: 15, expandAll: true };

// Minimal Tauri mock so chapter metadata writes run their full optimistic +
// queued pipeline in the browser harness. Unknown commands resolve to null;
// metadata updates resolve asynchronously like a real backend.
async function installProjectsMockTauri(page, searchRows = []) {
  await page.addInitScript((searchRows) => {
    const invokeLog = [];
    window.__projectsInvokeLog = invokeLog;
    window.__TAURI__ = {
      core: {
        async invoke(command, payload = {}) {
          invokeLog.push({ command, payload });
          if (window.__heldProjectSearchCommands?.includes(command)) {
            await new Promise((resolve) => window.addEventListener(`resume-${command}`, resolve, { once: true }));
          }
          if (command === "search_projects" && searchRows.length) {
            return {
              indexStatus: "ready",
              results: searchRows.map(({ fields, ...row }) => ({
                ...row,
                excerpts: [{ languageCode: "en", languageName: "English", snippet: fields.en }],
              })),
              total: searchRows.length,
            };
          }
          if (command === "load_project_replace_rows") {
            return payload.input.chapters.map(({ projectId, chapterId, rowIds }) => ({
              projectId, chapterId,
              languages: [{ code: "en", name: "English" }, { code: "es", name: "Spanish" }],
              rows: searchRows.filter((row) => row.projectId === projectId && row.chapterId === chapterId
                && rowIds.includes(row.rowId)).map(({ rowId, fields }) => ({ rowId, fields, footnotes: {} })),
            }));
          }
          if (command === "update_gtms_editor_row_fields_batch") {
            const { projectId, chapterId, rows } = payload.input;
            for (const update of rows) {
              const stored = searchRows.find((row) => row.projectId === projectId && row.chapterId === chapterId
                && row.rowId === update.rowId);
              stored.fields = update.fields;
            }
            return { rowIds: rows.map(({ rowId }) => rowId) };
          }
          if (command.startsWith("update_gtms_chapter_")) {
            return new Promise((resolve) => setTimeout(() => resolve(null), 30));
          }
          return null;
        },
      },
      event: {
        async listen(name, handler) {
          if (name !== "project-search-progress") return () => {};
          const listener = (event) => handler({ payload: event.detail });
          window.addEventListener(name, listener);
          return () => window.removeEventListener(name, listener);
        },
      },
      opener: {
        openUrl() {},
      },
    };
  }, searchRows);
}

test("Projects search shows progress for the active query and replacement preview", async ({ page }) => {
  await installProjectsMockTauri(page, [{
    projectId: "fixture-project-001", projectTitle: "Fixture Project 001",
    chapterId: "fixture-chapter-0-0", chapterTitle: "File 001",
    rowId: "row-1", rowOrderKey: "a1", fields: { en: "Bản thể" },
  }]);
  await mountProjectsFixture(page, { projectCount: 1, filesPerProject: 1 });
  await page.evaluate(() => { window.__heldProjectSearchCommands = ["search_projects", "load_project_replace_rows"]; });
  const find = page.getByRole("textbox", { name: "Search all project files" });
  await page.getByRole("checkbox", { name: "Replace", exact: true }).check();
  await find.fill("Bản thể");
  const bar = page.getByRole("progressbar");
  await expect(bar).toHaveAccessibleName("Searching projects…");
  await expect(bar).not.toHaveAttribute("value", /.+/);

  async function report(command, phase, completed, total) {
    await page.waitForFunction((name) => window.__projectsInvokeLog.some((call) => call.command === name), command);
    await page.evaluate(({ command, phase, completed, total }) => {
      const { payload } = window.__projectsInvokeLog.findLast((call) => call.command === command);
      window.dispatchEvent(new CustomEvent("project-search-progress", {
        detail: { progressId: payload.input.progressId, phase, completed, total },
      }));
    }, { command, phase, completed, total });
  }
  await report("search_projects", "ranking", 30, 100);
  await expect(bar).toHaveAccessibleName("Ranking matching passages…");
  await expect(bar).toHaveAttribute("value", "30");
  await expect(bar).toHaveAttribute("max", "100");
  await expect(find).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event("resume-search_projects")));

  await report("load_project_replace_rows", "preview", 0, 1);
  await report("search_projects", "ranking", 100, 100);
  await expect(bar).toHaveAccessibleName("Preparing replacements…");
  await expect(bar).toHaveAttribute("aria-valuetext", "0 of 1 file");
  await page.evaluate(() => window.dispatchEvent(new Event("resume-load_project_replace_rows")));
  await expect(page.getByText("1 match in 1 row")).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("Projects replace starts off and cascades selections through collapsed results", async ({ page }) => {
  const searchRow = (project, file, rowId, en) => ({
    projectId: `fixture-project-00${project + 1}`,
    projectTitle: `Fixture Project 00${project + 1}`,
    chapterId: `fixture-chapter-${project}-${file}`,
    chapterTitle: `File 00${file + 1}`,
    rowId,
    rowOrderKey: rowId,
    fields: { en, es: "Drukpa en español" },
  });
  await installProjectsMockTauri(page, [
    searchRow(0, 0, "row-1", "Drukpa one"),
    searchRow(0, 0, "row-2", "Drukpa two"),
    searchRow(0, 1, "row-1", "Drukpa three"),
    searchRow(1, 0, "row-1", "Drukpa four"),
    searchRow(1, 0, "row-2", "drukpa five"),
  ]);
  await mountProjectsFixture(page, { projectCount: 2, filesPerProject: 2 });

  const toggle = page.getByRole("checkbox", { name: "Replace", exact: true });
  const find = page.getByRole("textbox", { name: "Search all project files" });
  const replacement = page.getByRole("textbox", { name: "Replace with" });
  const lastSearch = () => page.evaluate(() => window.__projectsInvokeLog
    .findLast(({ command }) => command === "search_projects")?.payload.input);
  await expect(toggle).not.toBeChecked();
  await expect(replacement).toHaveCount(0);
  await page.getByRole("button", { name: "Enable case-sensitive search" }).click();
  await find.fill("Drukpa");
  await expect(page.getByText("5 strong matching rows")).toBeVisible();
  expect(await lastSearch()).not.toHaveProperty("replaceLanguage");
  await toggle.check();
  await replacement.fill("Kagyu");
  const findBox = await find.boundingBox();
  const replacementBox = await replacement.boundingBox();
  expect(Math.abs(findBox.y - replacementBox.y)).toBeLessThan(1);
  expect(replacementBox.x).toBeGreaterThan(findBox.x + findBox.width);

  await page.getByRole("combobox", { name: "Replacement language" }).selectOption("en");
  await expect(page.getByText("4 matches in 4 rows")).toBeVisible();
  expect(await lastSearch()).toMatchObject({ caseSensitive: true, replaceLanguage: "en" });
  await expect(page.getByText("0 rows selected · 0 replacements")).toBeVisible();
  const all = page.getByRole("checkbox", { name: "Select all listed rows" });
  const firstProject = page.getByRole("checkbox", { name: "Select all matching rows in Fixture Project 001" });
  const firstFile = page.getByRole("checkbox", { name: "Select all matching rows in File 001" });
  const secondFile = page.getByRole("checkbox", { name: "Select all matching rows in File 002" });
  const replaceSelected = page.getByRole("button", { name: "Replace selected", exact: true });
  await expect(replaceSelected).toBeDisabled();

  // The project and its files are collapsed when the selection is made.
  await firstProject.check();
  await expect(page.getByText("3 rows selected · 3 replacements")).toBeVisible();
  await page.getByRole("button", { name: /Fixture Project 001/ }).click();
  await expect(firstFile).toBeChecked();
  await expect(secondFile).toBeChecked();
  await firstFile.uncheck();
  await expect(firstProject).toHaveJSProperty("indeterminate", true);
  await page.getByRole("button", { name: /File 001.*2 rows/ }).click();
  const visibleRows = page.getByRole("checkbox", { name: "Select row for replacement" });
  await expect(visibleRows).toHaveCount(2);
  await expect(visibleRows.first()).not.toBeChecked();
  await expect(visibleRows.last()).not.toBeChecked();
  await firstFile.check();
  await expect(visibleRows.first()).toBeChecked();
  await expect(visibleRows.last()).toBeChecked();
  await firstProject.uncheck();
  await expect(firstFile).not.toBeChecked();
  await expect(secondFile).not.toBeChecked();
  await all.check();
  await expect(page.getByText("4 rows selected · 4 replacements")).toBeVisible();
  await all.uncheck();
  await expect(replaceSelected).toBeDisabled();

  const dialog = page.getByRole("dialog", { name: "Confirm Replace" });
  const warning = "This action can not be undone. If you are not sure, cancel and check carefully before continuing.";
  const writes = () => page.evaluate(() => window.__projectsInvokeLog
    .filter(({ command }) => command === "update_gtms_editor_row_fields_batch").map(({ payload }) => payload.input));
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  await firstFile.check();
  for (const [value, message] of [
    ["", "This will delete 2 occurrences of “Drukpa”."],
    [" ", "You are replacing 2 occurrences of “Drukpa” with a single space character."],
    ["   ", "You are replacing 2 occurrences of “Drukpa” with 3 space characters. THIS IS LIKELY A MISTAKE. Are you sure you want to replace this word with multiple space characters?"],
  ]) {
    await replacement.fill(value);
    await replaceSelected.click();
    await expect(dialog).toHaveAccessibleDescription(`${message} ${warning}`);
    await cancel.click();
    await expect(dialog).toBeHidden();
  }
  expect(await writes()).toEqual([]);

  await replacement.fill("Kagyu");
  await visibleRows.last().uncheck();
  await expect(firstFile).toHaveJSProperty("indeterminate", true);
  await replaceSelected.click();
  await expect(dialog).toHaveAccessibleDescription(`This will batch replace 1 occurrence of “Drukpa” with “Kagyu”. ${warning}`);
  await expect(dialog.getByText(warning, { exact: false })).toHaveClass(/modal__supporting--please-check/);
  expect(await writes()).toEqual([]);
  await cancel.click();
  await expect(visibleRows.first()).toBeChecked();
  await replaceSelected.click();
  await dialog.getByRole("button", { name: "Replace selected", exact: true }).click();
  await expect(page.getByText("Replaced text in 1 row across 1 chapter.")).toBeVisible();
  await expect(page.getByText("3 matches in 3 rows")).toBeVisible();
  expect(await writes()).toEqual([expect.objectContaining({
    chapterId: "fixture-chapter-0-0",
    summaryOnly: true,
    rows: [expect.objectContaining({
      rowId: "row-1",
      fields: { en: "Kagyu one", es: "Drukpa en español" },
      baseFields: { en: "Drukpa one", es: "Drukpa en español" },
    })],
  })]);
  await toggle.uncheck();
  await expect.poll(lastSearch).not.toHaveProperty("replaceLanguage");
});

test.describe("projects page virtualization", () => {
  test("small lists render without virtualization", async ({ page }) => {
    await mountProjectsFixture(page, { projectCount: 5, filesPerProject: 4 });

    const state = await readScrollState(page);
    // 5 collapsed headers only — below the threshold, everything renders.
    expect(state.renderedItems).toBe(5);
    expect(state.topSpacer).toBe(0);
    expect(state.bottomSpacer).toBe(0);
  });

  test("a fully mounted list requests a shared compositing layer only when collapsed", async ({ page }) => {
    await mountProjectsFixture(page, { projectCount: 33, filesPerProject: 20 });
    const list = page.locator("[data-projects-virtual-items]");
    await expect(list.locator("[data-projects-item-key]")).toHaveCount(33);
    await expect(list).toHaveCSS("will-change", "transform");
    await expect(list.locator(".project-vlist__item").first()).toHaveCSS("will-change", "auto");

    await scrollProjectsPage(page, 1000);
    const key = "p:fixture-project-016";
    const header = page.locator('[data-action="toggle-project:fixture-project-016"]');
    const offset = await offsetOfItem(page, key);
    await header.click();
    await expect(list).toHaveCSS("will-change", "auto");
    await expect(header).toHaveAttribute("aria-expanded", "true");
    await header.click();
    await expect(list).toHaveCSS("will-change", "transform");
    expect(Math.abs(await offsetOfItem(page, key) - offset)).toBeLessThanOrEqual(2);
  });

  test("a medium list scrolls without replacing or remeasuring rows", async ({ page }) => {
    await mountProjectsFixture(page, {
      projectCount: 33, filesPerProject: 48, expandedProjectIds: ["fixture-project-001"],
    });
    await page.evaluate(() => document.fonts.ready);
    // Cross the breakpoint that stacks actions below each title. The saved
    // anchor must reflect the new row heights.
    await page.setViewportSize({ width: 800, height: 700 });
    const result = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      await frame();
      await frame();
      const body = document.querySelector(".page-body");
      const rows = document.querySelector("[data-projects-virtual-items]");
      const original = [...rows.children];
      let reads = 0;
      for (const row of original) {
        const measure = row.getBoundingClientRect.bind(row);
        row.getBoundingClientRect = () => {
          reads++;
          return measure();
        };
      }
      for (const top of [800, 1700, body.scrollHeight, 1200]) {
        body.scrollTop = top;
        await frame();
        await frame();
      }
      return { count: original.length, retained: original.every((row, i) => rows.children[i] === row), reads };
    });
    expect(result).toEqual({ count: 81, retained: true, reads: 0 });
    const anchor = await topVisibleAnchor(page);
    expect(anchor.key).toMatch(/^f:/);
    await page.waitForTimeout(500);
    const saved = await page.evaluate(async () => {
      const { loadStoredProjectsScrollEntry } = await import("/app/projects-scroll-store.js");
      return loadStoredProjectsScrollEntry("fixture-projects-team");
    });
    expect(saved.itemKey).toBe(anchor.key);
    expect(saved.offsetTop).toBeCloseTo(anchor.offset, 0);
  });

  test("background progress skips list generation and applies changes on completion", async ({ page }) => {
    await mountProjectsFixture(page, { projectCount: 33, filesPerProject: 20 });
    await scrollProjectsPage(page, 1300);
    const before = await topVisibleAnchor(page);
    const during = await page.evaluate(async () => {
      const { state } = await import("/app/state.js");
      const { createProjectsQuerySnapshot, applyProjectsQuerySnapshotToState } = await import("/app/project-query.js");
      const projects = structuredClone(state.projects);
      projects[0].title = "Updated title";
      applyProjectsQuerySnapshotToState(createProjectsQuerySnapshot({
        items: projects, discovery: { status: "ready" },
      }), { teamId: state.selectedTeamId, isFetching: true });
      const project = state.projects.find((item) => item.id === "fixture-project-001");
      // A DOM identity check alone misses the cost of generating markup just
      // to decide whether a render is necessary.
      const title = project.title;
      let reads = 0;
      Object.defineProperty(project, "title", { configurable: true, get() { reads++; return title; } });
      const body = document.querySelector(".page-body");
      for (let i = 0; i < 4; i++) window.__gnosisDebug.renderProjectsBackground();
      const result = { reads, retained: body === document.querySelector(".page-body") };
      Object.defineProperty(project, "title", { writable: true, value: title });
      state.projectsPage.isRefreshing = false;
      window.__gnosisDebug.renderProjectsBackground();
      return result;
    });
    expect(during).toEqual({ reads: 0, retained: true });
    await expect(page.locator('[data-action="toggle-project:fixture-project-001"] .expandable-card__title'))
      .toHaveText("Updated title");
    expect(await topVisibleAnchor(page)).toEqual(before);
  });

  test("toggling across the virtualization threshold preserves the header after a resize", async ({ page }) => {
    await mountProjectsFixture(page, {
      projectCount: 33, filesPerProject: 48, expandedProjectIds: ["fixture-project-001"],
    });
    await page.setViewportSize({ width: 800, height: 700 });
    const header = page.locator('[data-action="toggle-project:fixture-project-012"]');
    const key = "p:fixture-project-012";
    await header.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(120);
    const before = await offsetOfItem(page, key);
    await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "true");
    expect((await readScrollState(page)).topSpacer).toBeGreaterThan(0);
    expect(Math.abs(await offsetOfItem(page, key) - before)).toBeLessThanOrEqual(2);
    await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "false");
    expect((await readScrollState(page)).renderedItems).toBe(81);
    expect(Math.abs(await offsetOfItem(page, key) - before)).toBeLessThanOrEqual(2);
  });

  test("large lists render a bounded window with spacers", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);

    await expect(page.locator("[data-projects-virtual-items]")).toHaveCSS("will-change", "auto");
    await expect(page.locator(".project-vlist__group").first()).toHaveCSS("will-change", "transform");
    await expect(page.locator('[data-projects-virtual-spacer="bottom"]')).toHaveCSS("will-change", "auto");
    const initial = await readScrollState(page);
    // 120 projects x (1 header + 15 files) = 1920 items; only a window mounts.
    expect(initial.renderedItems).toBeLessThan(120);
    expect(initial.topSpacer).toBe(0);
    expect(initial.bottomSpacer).toBeGreaterThan(10_000);
    expect(initial.firstKey).toBe("p:fixture-project-001");
  });

  test("scrolling mounts complete projects and retains overlapping file controls", async ({ page }) => {
    await mountProjectsFixture(page, { projectCount: 8, filesPerProject: 16, expandAll: true });
    const second = page.locator('[data-projects-item-project="fixture-project-002"]');
    await expect(second).toHaveCount(17);
    const control = await second.locator("select").first().elementHandle();
    const before = await renderedItemKeys(page);
    await scrollProjectsPage(page, 1100);
    const after = await renderedItemKeys(page);
    expect(after.at(-1)).not.toBe(before.at(-1));
    expect(await control.evaluate((element) => element.isConnected)).toBe(true);
    const mounted = await page.locator(".project-vlist__group").evaluateAll((groups) =>
      groups.map((group) => ({
        projects: new Set([...group.children].map((row) => row.dataset.projectsItemProject)).size,
        rows: group.childElementCount,
      })));
    expect(mounted.length).toBeGreaterThan(1);
    for (const group of mounted) {
      expect(group).toEqual({ projects: 1, rows: 17 });
    }
  });

  test("a single large project scrolls in bounded groups and restores a file anchor", async ({ page }) => {
    const fixture = { projectCount: 1, filesPerProject: 300, expandAll: true };
    await mountProjectsFixture(page, fixture);
    await scrollProjectsPage(page, 7000);
    const middle = await readScrollState(page);
    expect(middle.renderedItems).toBeLessThan(120);
    expect(middle.topSpacer).toBeGreaterThan(0);
    expect(middle.bottomSpacer).toBeGreaterThan(0);
    const anchor = await topVisibleAnchor(page);
    expect(anchor.key).toMatch(/^f:fixture-project-001:/);
    await page.evaluate(async (options) => {
      window.__gnosisDebug.showStartAuthMessage("leaving projects");
      await window.__gnosisDebug.mountProjectsFixture(options);
    }, fixture);
    await expect.poll(() => topVisibleAnchor(page)).toEqual(anchor);
  });

  test("scrolling moves the window and keeps DOM bounded", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);
    const { scrollHeight } = await readScrollState(page);

    await scrollProjectsPage(page, Math.floor(scrollHeight / 2));
    const middle = await readScrollState(page);
    expect(middle.renderedItems).toBeLessThan(120);
    expect(middle.topSpacer).toBeGreaterThan(10_000);
    expect(middle.firstKey).not.toBe("p:fixture-project-001");

    await scrollProjectsPage(page, scrollHeight);
    const bottom = await readScrollState(page);
    expect(bottom.bottomSpacer).toBe(0);
    const keys = await renderedItemKeys(page);
    expect(keys[keys.length - 1]).toMatch(/fixture-project-120/);

    await scrollProjectsPage(page, 0);
    const top = await readScrollState(page);
    expect(top.topSpacer).toBe(0);
    expect(top.firstKey).toBe("p:fixture-project-001");
  });

  test("scrolling in small steps never leaves a blank viewport", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);
    const { clientHeight, scrollHeight } = await readScrollState(page);

    let scrollTop = 0;
    while (scrollTop < Math.min(scrollHeight, clientHeight * 12)) {
      scrollTop += Math.floor(clientHeight * 0.8);
      await scrollProjectsPage(page, scrollTop);
      const coverage = await page.evaluate(() => {
        const container = document.querySelector(".page-body");
        const containerRect = container.getBoundingClientRect();
        const items = [...document.querySelectorAll("[data-projects-item-key]")];
        const overlapping = items.filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.bottom > containerRect.top && rect.top < containerRect.bottom;
        });
        return { overlappingCount: overlapping.length };
      });
      expect(coverage.overlappingCount).toBeGreaterThan(0);
    }
  });

  test("toggling keeps the clicked header stationary", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);
    // Walk the scroll position until project 60's header is rendered, then
    // center it.
    const { scrollHeight, clientHeight } = await readScrollState(page);
    for (
      let target = Math.floor(scrollHeight * 0.3);
      target < scrollHeight;
      target += clientHeight * 3
    ) {
      await scrollProjectsPage(page, target);
      const found = await page.evaluate(() =>
        Boolean(document.querySelector('[data-projects-item-key="p:fixture-project-060"]')),
      );
      if (found) {
        break;
      }
    }
    await page.evaluate(() => {
      document
        .querySelector('[data-projects-item-key="p:fixture-project-060"]')
        ?.scrollIntoView({ block: "center" });
    });
    await page.waitForTimeout(150);

    const headerOffset = () =>
      page.evaluate(() => {
        const container = document.querySelector(".page-body");
        const header = document.querySelector('[data-projects-item-key="p:fixture-project-060"]');
        if (!header) {
          return null;
        }
        return header.getBoundingClientRect().top - container.getBoundingClientRect().top;
      });

    const before = await headerOffset();
    expect(before).not.toBeNull();

    await page.locator('[data-action="toggle-project:fixture-project-060"]').click();
    await page.waitForTimeout(150);
    const afterCollapse = await headerOffset();
    expect(Math.abs(afterCollapse - before)).toBeLessThanOrEqual(2);

    await page.locator('[data-action="toggle-project:fixture-project-060"]').click();
    await page.waitForTimeout(150);
    const afterExpand = await headerOffset();
    expect(Math.abs(afterExpand - before)).toBeLessThanOrEqual(2);
  });

  test("viewport is preserved when content above the anchor changes", async ({ page }) => {
    // Project 1 collapsed, everything else expanded.
    const expandedExceptFirst = Array.from({ length: 120 }, (_unused, index) =>
      `fixture-project-${String(index + 1).padStart(3, "0")}`,
    ).slice(1);
    await mountProjectsFixture(page, {
      projectCount: 120,
      filesPerProject: 15,
      expandedProjectIds: expandedExceptFirst,
    });

    const { scrollHeight } = await readScrollState(page);
    await scrollProjectsPage(page, Math.floor(scrollHeight / 2));
    const before = await page.evaluate(() => {
      const container = document.querySelector(".page-body");
      const containerRect = container.getBoundingClientRect();
      const first = [...document.querySelectorAll("[data-projects-item-key]")].find((element) => {
        const rect = element.getBoundingClientRect();
        return rect.bottom > containerRect.top && rect.top < containerRect.bottom;
      });
      return {
        key: first?.dataset.projectsItemKey ?? "",
        offset: first ? first.getBoundingClientRect().top - containerRect.top : null,
      };
    });
    expect(before.key).not.toBe("");

    // Re-render with project 1 expanded: ~15 new rows appear far above the
    // viewport. The anchored item must stay put even though raw scrollTop
    // is now off by the inserted height.
    await page.evaluate(async () => {
      await window.__gnosisDebug.mountProjectsFixture({
        projectCount: 120,
        filesPerProject: 15,
        expandAll: true,
      });
    });
    await page.waitForTimeout(150);

    const after = await page.evaluate((anchorKey) => {
      const container = document.querySelector(".page-body");
      const containerRect = container.getBoundingClientRect();
      const element = document.querySelector(
        `[data-projects-item-key="${CSS.escape(anchorKey)}"]`,
      );
      return element
        ? element.getBoundingClientRect().top - containerRect.top
        : null;
    }, before.key);
    expect(after).not.toBeNull();
    expect(Math.abs(after - before.offset)).toBeLessThanOrEqual(2);
  });

  test("leaving and returning restores the Projects viewport after a large scroll", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);
    const { scrollHeight } = await readScrollState(page);
    await scrollProjectsPage(page, Math.floor(scrollHeight * 0.4));
    const destination = await readScrollState(page);
    await scrollProjectsPage(page, 0);
    await scrollProjectsPage(page, 120);
    const departed = await topVisibleAnchor(page);
    await scrollProjectsPage(page, destination.scrollTop);
    const before = await topVisibleAnchor(page);
    expect(before.key).not.toBe("");
    expect(before.key).not.toBe(departed.key);

    // Leave to the start screen, then return to the projects screen.
    await page.evaluate(() => {
      window.__gnosisDebug.showStartAuthMessage("leaving projects");
    });
    await expect(page.locator("[data-projects-virtual-list]")).toHaveCount(0);
    await page.evaluate(async (fixtureOptions) => {
      await window.__gnosisDebug.mountProjectsFixture(fixtureOptions);
    }, LARGE_FIXTURE);
    await page.waitForTimeout(150);

    const after = await offsetOfItem(page, before.key);
    expect(after).not.toBeNull();
    expect(Math.abs(after - before.offset)).toBeLessThanOrEqual(2);
  });

  test("scroll position survives an app restart", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);
    const { scrollHeight } = await readScrollState(page);
    await scrollProjectsPage(page, Math.floor(scrollHeight * 0.4));
    // Wait out the debounced save.
    await page.waitForTimeout(500);
    const before = await topVisibleAnchor(page);
    expect(before.key).not.toBe("");

    await mountProjectsFixture(page, LARGE_FIXTURE, { reload: true });
    await page.waitForTimeout(150);

    const after = await offsetOfItem(page, before.key);
    expect(after).not.toBeNull();
    expect(Math.abs(after - before.offset)).toBeLessThanOrEqual(2);
  });

  test("a new project since the last save opens the page at the top", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);
    const { scrollHeight } = await readScrollState(page);
    await scrollProjectsPage(page, Math.floor(scrollHeight * 0.4));
    await page.waitForTimeout(500);

    // Restart with one extra project: its id is not in the saved set.
    await mountProjectsFixture(page, { ...LARGE_FIXTURE, projectCount: 121 }, { reload: true });
    await page.waitForTimeout(150);

    const state = await readScrollState(page);
    expect(state.scrollTop).toBe(0);
    expect(state.firstKey).toBe("p:fixture-project-001");
  });

  test("each team keeps its own saved position", async ({ page }) => {
    // Identical content and display names still need distinct scroll sessions.
    const teamA = { ...LARGE_FIXTURE, teamId: "team-a" };
    const teamB = { ...LARGE_FIXTURE, teamId: "team-b" };

    await mountProjectsFixture(page, teamA);
    const { scrollHeight } = await readScrollState(page);
    await scrollProjectsPage(page, Math.floor(scrollHeight * 0.3));
    await page.waitForTimeout(500);
    const teamAAnchor = await topVisibleAnchor(page);

    // Switch to team B (fresh team, no saved position -> top), scroll it
    // somewhere else.
    await page.evaluate(async (fixtureOptions) => {
      await window.__gnosisDebug.mountProjectsFixture(fixtureOptions);
    }, teamB);
    await page.waitForTimeout(150);
    const teamBEntry = await readScrollState(page);
    expect(teamBEntry.scrollTop).toBe(0);
    await scrollProjectsPage(page, Math.floor(scrollHeight * 0.7));
    await page.waitForTimeout(500);
    const teamBAnchor = await topVisibleAnchor(page);
    expect(teamBAnchor.key).not.toBe(teamAAnchor.key);

    // Back to team A: its own position restores.
    await page.evaluate(async (fixtureOptions) => {
      await window.__gnosisDebug.mountProjectsFixture(fixtureOptions);
    }, teamA);
    await page.waitForTimeout(150);
    const backOnTeamA = await offsetOfItem(page, teamAAnchor.key);
    expect(backOnTeamA).not.toBeNull();
    expect(Math.abs(backOnTeamA - teamAAnchor.offset)).toBeLessThanOrEqual(2);

    // And team B again: its position, not team A's.
    await page.evaluate(async (fixtureOptions) => {
      await window.__gnosisDebug.mountProjectsFixture(fixtureOptions);
    }, teamB);
    await page.waitForTimeout(150);
    const backOnTeamB = await offsetOfItem(page, teamBAnchor.key);
    expect(backOnTeamB).not.toBeNull();
    expect(Math.abs(backOnTeamB - teamBAnchor.offset)).toBeLessThanOrEqual(2);
  });

  test("after a restart with collapsed projects, a file anchor falls back to its project header", async ({ page }) => {
    await mountProjectsFixture(page, LARGE_FIXTURE);
    const { scrollHeight } = await readScrollState(page);
    let scrollTarget = Math.floor(scrollHeight * 0.5);
    await scrollProjectsPage(page, scrollTarget);
    let before = await topVisibleAnchor(page);
    // Nudge until the top visible item is a file row (not a header), so the
    // saved anchor points inside an expanded project.
    for (let attempt = 0; attempt < 10 && !before.key.startsWith("f:"); attempt += 1) {
      scrollTarget += 90;
      await scrollProjectsPage(page, scrollTarget);
      before = await topVisibleAnchor(page);
    }
    await page.waitForTimeout(500);
    expect(before.key).toMatch(/^f:/);
    const projectId = before.key.split(":")[1];

    // Restart with everything collapsed (in-memory expand state is gone).
    await mountProjectsFixture(
      page,
      { projectCount: 120, filesPerProject: 15, expandedProjectIds: [] },
      { reload: true },
    );
    await page.waitForTimeout(150);

    const anchorAfter = await topVisibleAnchor(page);
    expect(anchorAfter.key).toBe(`p:${projectId}`);
  });

  test("rapid status and glossary selections stick across rows", async ({ page }) => {
    await installProjectsMockTauri(page);
    await mountProjectsFixture(page, {
      projectCount: 3,
      filesPerProject: 4,
      glossaryCount: 2,
      expandedProjectIds: ["fixture-project-001"],
    });

    // Click through as fast as Playwright can: alternate glossary and status
    // selects across the first project's rows.
    const rows = [0, 1, 2, 3];
    for (const rowIndex of rows) {
      const chapterId = `fixture-chapter-0-${rowIndex}`;
      await page.selectOption(
        `[data-chapter-glossary-select][data-chapter-id="${chapterId}"]`,
        "fixture-glossary-2",
      );
      await page.selectOption(
        `[data-chapter-status-select][data-chapter-id="${chapterId}"]`,
        "review2",
      );
    }

    // Optimistic: every pill reflects the choice immediately.
    for (const rowIndex of rows) {
      const chapterId = `fixture-chapter-0-${rowIndex}`;
      await expect(
        page.locator(`[data-chapter-glossary-select][data-chapter-id="${chapterId}"]`),
      ).toHaveValue("fixture-glossary-2");
      await expect(
        page.locator(`[data-chapter-status-select][data-chapter-id="${chapterId}"]`),
      ).toHaveValue("review2");
    }

    // Every write reached the backend queue, and nothing reverted after the
    // async completions landed.
    await page.waitForFunction(() =>
      (window.__projectsInvokeLog ?? []).filter((entry) =>
        entry.command.startsWith("update_gtms_chapter_"),
      ).length === 8,
    );
    await page.waitForTimeout(150);
    for (const rowIndex of rows) {
      const chapterId = `fixture-chapter-0-${rowIndex}`;
      await expect(
        page.locator(`[data-chapter-glossary-select][data-chapter-id="${chapterId}"]`),
      ).toHaveValue("fixture-glossary-2");
      await expect(
        page.locator(`[data-chapter-status-select][data-chapter-id="${chapterId}"]`),
      ).toHaveValue("review2");
    }
  });

  test("background renders hold while a chapter select is engaged", async ({ page }) => {
    await mountProjectsFixture(page, {
      projectCount: 3,
      filesPerProject: 4,
      glossaryCount: 2,
      expandedProjectIds: ["fixture-project-001"],
    });

    const selectSelector =
      '[data-chapter-glossary-select][data-chapter-id="fixture-chapter-0-0"]';
    await page.focus(selectSelector);
    await page.evaluate((selector) => {
      document.querySelector(selector).__holdMarker = true;
    }, selectSelector);

    // A full render arriving while the select is engaged must not replace it.
    // The render adds a project: a render that changes nothing is skipped
    // outright and would leave nothing to flush.
    await page.evaluate(async (fixtureOptions) => {
      await window.__gnosisDebug.mountProjectsFixture(fixtureOptions);
    }, { projectCount: 4, filesPerProject: 4, glossaryCount: 2, expandedProjectIds: ["fixture-project-001"] });
    const heldState = await page.evaluate((selector) => {
      const element = document.querySelector(selector);
      return {
        stillSameElement: element?.__holdMarker === true,
        stillFocused: document.activeElement === element,
      };
    }, selectSelector);
    expect(heldState.stillSameElement).toBe(true);
    expect(heldState.stillFocused).toBe(true);

    // Disengaging flushes the held render: the element is rebuilt.
    await page.evaluate((selector) => {
      document.querySelector(selector).blur();
    }, selectSelector);
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.__holdMarker === undefined,
      selectSelector,
    );
  });

  test("a full render that changes nothing leaves the page and scroll position in place", async ({ page }) => {
    const fixtureOptions = {
      projectCount: 40,
      filesPerProject: 45,
      expandedProjectIds: ["fixture-project-001", "fixture-project-002"],
    };
    await mountProjectsFixture(page, fixtureOptions);
    await page.evaluate(() => {
      const body = document.querySelector('[data-screen="projects"] .page-body');
      body.scrollTop = 900;
      body.__unchangedMarker = true;
    });
    await page.waitForTimeout(120);
    const scrollTopBefore = await page.evaluate(
      () => document.querySelector('[data-screen="projects"] .page-body').scrollTop,
    );
    expect(scrollTopBefore).toBeGreaterThan(0);

    // Same content as new objects, as a background sync would publish it.
    await page.evaluate(async (options) => {
      await window.__gnosisDebug.mountProjectsFixture(options);
    }, fixtureOptions);
    const afterUnchanged = await page.evaluate(() => {
      const body = document.querySelector('[data-screen="projects"] .page-body');
      return { sameBody: body?.__unchangedMarker === true, scrollTop: body?.scrollTop };
    });
    expect(afterUnchanged.sameBody).toBe(true);
    expect(afterUnchanged.scrollTop).toBe(scrollTopBefore);

    // A real change still renders.
    await page.evaluate(async (options) => {
      await window.__gnosisDebug.mountProjectsFixture({ ...options, projectCount: 41 });
    }, fixtureOptions);
    const replaced = await page.evaluate(() =>
      document.querySelector('[data-screen="projects"] .page-body')?.__unchangedMarker === undefined);
    expect(replaced).toBe(true);
  });

  test("expand and collapse work on virtualized rows", async ({ page }) => {
    await mountProjectsFixture(page, {
      projectCount: 120,
      filesPerProject: 15,
      expandedProjectIds: [],
    });

    // All collapsed: 120 header items, virtualized.
    const collapsed = await readScrollState(page);
    expect(collapsed.renderedItems).toBeLessThan(120);
    await expect(page.locator("[data-projects-virtual-items]")).toHaveCSS("will-change", "transform");

    await page.locator('[data-action="toggle-project:fixture-project-001"]').click();
    await page.waitForTimeout(120);
    const keys = await renderedItemKeys(page);
    expect(keys).toContain("f:fixture-project-001:fixture-chapter-0-0");

    await page.locator('[data-action="toggle-project:fixture-project-001"]').click();
    await page.waitForTimeout(120);
    const keysAfterCollapse = await renderedItemKeys(page);
    expect(keysAfterCollapse).not.toContain("f:fixture-project-001:fixture-chapter-0-0");
  });
});

for (const refreshInitially of [true, false]) {
  test(`local project removal works with refresh ${refreshInitially ? "already running" : "starting in the dialog"}`, async ({ page }) => {
    await page.route("**/local-project-removal-fixture", (route) => route.fulfill({
      contentType: "text/html",
      body: '<html><head><link rel="stylesheet" href="/styles.css"></head><body><div id="app"></div></body></html>',
    }));
    await page.goto("/local-project-removal-fixture");
    await page.evaluate(async (refreshing) => {
      window.localRemovalCalls = [];
      const nativeFinished = new Promise((resolve) => { window.finishLocalRemoval = resolve; });
      window.__TAURI__ = { core: { invoke: async (command, payload) => {
        window.localRemovalCalls.push({ command, payload });
        if (command !== "purge_local_gtms_project_repo") throw new Error(`Unexpected IPC: ${command}`);
        await nativeFinished;
      } } };
      const { state } = await import(`${location.origin}/app/state.js`);
      const { queryClient, projectKeys } = await import(`${location.origin}/app/query-client.js`);
      const { createProjectsQuerySnapshot, applyProjectsQuerySnapshotToState } = await import(`${location.origin}/app/project-query.js`);
      const { setActiveStorageLogin } = await import(`${location.origin}/app/team-storage.js`);
      const { createProjectActions } = await import(`${location.origin}/app/actions/project-actions.js`);
      const { handleInputEvent } = await import(`${location.origin}/app/input-handlers.js`);
      const { renderProjectsScreen } = await import(`${location.origin}/screens/projects.js`);
      setActiveStorageLogin("local-removal-browser-test");
      const team = { id: "team-local-removal", installationId: 42, membershipRole: "owner", githubOrg: "test-team" };
      state.teams = [team];
      state.selectedTeamId = team.id;
      state.screen = "projects";
      state.showDeletedProjects = true;
      const staleSnapshot = createProjectsQuerySnapshot({
        items: [{ id: "active-project", name: "active-repo", title: "Keep this project", lifecycleState: "active", fileLoadState: "ready", chapters: [] }],
        deletedItems: [{ id: "deleted-project", name: "deleted-repo", title: "Remove this copy", lifecycleState: "deleted", chapters: [] }],
      });
      queryClient.setQueryData(projectKeys.byTeam(team.id), staleSnapshot);
      applyProjectsQuerySnapshotToState(staleSnapshot, { teamId: team.id, isFetching: refreshing });
      const render = () => { document.querySelector("#app").innerHTML = renderProjectsScreen(state); };
      const handleAction = createProjectActions(render);
      document.addEventListener("click", (event) => {
        const action = event.target.closest("[data-action]")?.dataset.action;
        if (action) void handleAction(action, event);
      });
      document.addEventListener("input", (event) => handleInputEvent(event, render));
      window.startRemovalRefresh = () => { state.projectsPage.isRefreshing = true; };
      window.finishStaleRemovalRefresh = () => {
        applyProjectsQuerySnapshotToState(staleSnapshot, { teamId: team.id });
        render();
      };
      render();
    }, refreshInitially);
    const deleteAction = page.locator('[data-action="delete-deleted-project:deleted-project"]');
    await expect(deleteAction).toBeEnabled();
    await deleteAction.click();
    const dialog = page.locator('[data-modal-dialog="project-permanent-deletion"]');
    await expect(dialog).toBeVisible();
    if (!refreshInitially) await page.evaluate(() => window.startRemovalRefresh());
    await dialog.locator('[data-project-permanent-delete-input]').fill("Remove this copy");
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(page.getByText("PROJECT LOAD FAILED", { exact: true })).toHaveCount(0);
    await page.evaluate(() => window.finishLocalRemoval());
    await expect(dialog).toHaveCount(0);
    await expect(deleteAction).toHaveCount(0);
    await page.evaluate(() => window.finishStaleRemovalRefresh());
    await expect(deleteAction).toHaveCount(0);
    await expect(page.getByText("Keep this project", { exact: true })).toBeVisible();
    await expect(page.getByText("PROJECT LOAD FAILED", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.localRemovalCalls.map((call) => call.command)))
      .toEqual(["purge_local_gtms_project_repo"]);
  });
}

for (const width of [1024, 1440]) {
  for (const status of ["updateRequired", "importedEditorConflicts", "dirtyLocal"]) {
    test(`project ${status} notices stay inside the card at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route("**/project-notice-fixture", (route) => route.fulfill({
        contentType: "text/html",
        body: '<html><head><link rel="stylesheet" href="/styles.css"></head><body><div id="app"></div></body></html>',
      }));
      await page.goto("/project-notice-fixture");
      await page.evaluate(async (syncStatus) => {
        const { state } = await import(`${location.origin}/app/state.js`);
        const { renderProjectsScreen } = await import(`${location.origin}/screens/projects.js`);
        const team = { id: "notice-team", name: "Team", installationId: 42, membershipRole: "owner" };
        state.teams = [team];
        state.selectedTeamId = team.id;
        state.screen = "projects";
        state.projects = [{
          id: "notice-project", name: "subtitles", title: "Subtitles", fileLoadState: "ready",
          chapters: Array.from({ length: 7 }, (_, index) => ({
            id: `notice-chapter-${index}`, name: `Subtitle file ${index + 1}`, status: "active", sourceWordCount: 100,
          })),
        }];
        state.expandedProjects = new Set(["notice-project"]);
        state.projectDiscovery = { status: "ready" };
        state.projectRepoSyncByProjectId = {
          "notice-project": {
            status: syncStatus,
            message: "This project repo 'subtitles' was last saved by Gnosis TMS 0.8.127. You are running 0.8.125. Update Gnosis TMS before syncing so an older app version does not overwrite newer-format data.",
          },
        };
        window.renderNoticeFixture = (expanded, showNotice = true) => {
          state.expandedProjects = new Set(expanded ? ["notice-project"] : []);
          state.projectRepoSyncByProjectId["notice-project"].status = showNotice ? syncStatus : "idle";
          document.querySelector("#app").innerHTML = renderProjectsScreen(state);
        };
        window.renderNoticeFixture(true);
      }, status);
      const notice = page.locator(".project-vlist__card .expandable-card__status");
      await expect(notice).toBeVisible();
      const measure = () => page.evaluate(() => {
        const header = document.querySelector(".project-vlist__card--header");
        const notice = header.querySelector(".expandable-card__status");
        const file = document.querySelector(".project-vlist__card--body-start");
        return {
          seam: file ? file.getBoundingClientRect().top - header.getBoundingClientRect().bottom : 0,
          noticeBottomSpace: header.getBoundingClientRect().bottom - notice.getBoundingClientRect().bottom,
          noticeMargin: parseFloat(getComputedStyle(notice).marginBottom),
        };
      });
      const expanded = await measure();
      expect(Math.abs(expanded.seam)).toBeLessThanOrEqual(1);
      expect(expanded.noticeBottomSpace).toBeGreaterThanOrEqual(expanded.noticeMargin);
      await page.evaluate(() => window.renderNoticeFixture(false));
      await expect(notice).toBeVisible();
      const collapsed = await measure();
      expect(collapsed.noticeBottomSpace).toBeGreaterThanOrEqual(collapsed.noticeMargin);
      await page.evaluate(() => window.renderNoticeFixture(true, false));
      await expect(notice).toHaveCount(0);
      const seamWithoutNotice = await page.evaluate(() =>
        document.querySelector(".project-vlist__card--body-start").getBoundingClientRect().top
        - document.querySelector(".project-vlist__card--header").getBoundingClientRect().bottom,
      );
      expect(Math.abs(seamWithoutNotice)).toBeLessThanOrEqual(1);
    });
  }
}
