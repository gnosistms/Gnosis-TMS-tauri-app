import { expect, test } from "./test.js";

for (const [screen, moduleName, renderer, dialog] of [
  ["teams", "teams/index", "renderTeamsScreen", "team-rename"],
  ["users", "users", "renderUsersScreen", "team-member-removal"],
  ["glossaries", "glossaries", "renderGlossariesScreen", "glossary-rename"],
  ["qa", "qa", "renderQaScreen", "qa-list-rename"],
  ["glossaryEditor", "glossary-editor", "renderGlossaryEditorScreen", "glossary-term-editor"],
  ["qaListEditor", "qa-list-editor", "renderQaListEditorScreen", "qa-term-editor"],
]) {
  test(`${screen} keeps the last row interactive and in place after scrolling`, async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => window.__gnosisDebug?.waitForBootstrap);
    await page.evaluate(async ({ screen, moduleName, renderer }) => {
      await window.__gnosisDebug.waitForBootstrap();
      const { state } = await import(`${location.origin}/app/state.js`);
      const render = (await import(`${location.origin}/screens/${moduleName}.js`))[renderer];
      const ids = Array.from({ length: 24 }, (_, i) => String(i));
      state.screen = screen;
      state.offline.isEnabled = false;
      state.telemetryDisclosureModal.isOpen = false;
      state.selectedTeamId = "0";
      state.teams = ids.map((id) => ({
        id, name: `Team ${id}`, githubOrg: `team-${id}`, installationId: Number(id) + 1,
        membershipRole: "owner", canDelete: true, canManageMembers: true, canManageProjects: true,
      }));
      state.users = ids.map((id) => ({ name: `Member ${id}`, username: `member-${id}`, role: "Translator" }));
      const sourceLanguage = { code: "es", name: "Spanish" };
      const targetLanguage = { code: "vi", name: "Vietnamese" };
      state.glossaries = ids.map((id) => ({
        id, title: `Glossary ${id}`, repoName: `glossary-${id}`, sourceLanguage, targetLanguage, lifecycleState: "active",
      }));
      state.qaLists = ids.map((id) => ({
        id, title: `QA ${id}`, repoName: `qa-${id}`, language: targetLanguage, lifecycleState: "active",
      }));
      state.selectedGlossaryId = "0";
      state.selectedQaListId = "0";
      Object.assign(state.glossaryEditor, {
        status: "ready", glossaryId: "0", sourceLanguage, targetLanguage,
        terms: ids.map((termId) => ({ termId, sourceTerms: [`Source ${termId}`], targetTerms: [`Target ${termId}`] })),
      });
      Object.assign(state.qaListEditor, {
        status: "ready", qaListId: "0", language: targetLanguage,
        terms: ids.map((termId) => ({ termId, text: `Text ${termId}`, notes: "" })),
      });
      const app = document.querySelector("#app");
      app.innerHTML = render(state);
      app.firstElementChild.dataset.screen = screen;
      await document.fonts.ready;
    }, { screen, moduleName, renderer });

    const pane = page.locator(".page-body");
    const rows = pane.locator(".card--list-row, .term-grid--row");
    await expect(rows).toHaveCount(24);
    await expect(rows.last().locator("..")).toHaveCSS("will-change", "transform");
    const bottom = await pane.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      return element.scrollTop;
    });
    expect(bottom).toBeGreaterThan(0);
    await expect(rows.last()).toBeInViewport();
    await rows.last().getByRole("button", { name: /^(Rename|Remove|Edit)$/ }).click();
    await page.locator(`[data-modal-dialog="${dialog}"] [data-action="cancel-${dialog}"]`).click();
    await expect(pane).toHaveJSProperty("scrollTop", bottom);
    await expect(rows.last()).toBeInViewport();
  });
}
