import { closestEventTarget } from "./event-target.js";
import { editorFluencyTone } from "./editor-ai-review-request.js";
import { state } from "./state.js";

const splitSelector = "[data-fluency-split]";
const triggerSelector = "[data-fluency-tone-trigger]";
const optionSelector = "[data-fluency-tone]";

export function registerEditorFluencyToneMenu(app, render) {
  const findOpenTrigger = () => app.querySelector(`${triggerSelector}[aria-expanded="true"]`);
  const menuFor = (trigger) => trigger.parentElement.querySelector(".fluency-split__menu");

  function dismiss(trigger = findOpenTrigger()) {
    if (!trigger) return;
    menuFor(trigger).hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }

  function dismissFromOutside(event) {
    if (!closestEventTarget(event.target, splitSelector)) dismiss();
  }

  app.addEventListener("pointerdown", dismissFromOutside);
  app.addEventListener("focusin", dismissFromOutside);
  app.addEventListener("scroll", () => dismiss(), { passive: true, capture: true });
  window.addEventListener("resize", () => dismiss());
  window.addEventListener("blur", () => dismiss());

  app.addEventListener("click", (event) => {
    const trigger = closestEventTarget(event.target, triggerSelector);
    if (trigger && !trigger.disabled) {
      const menu = menuFor(trigger);
      if (!menu.hidden) {
        dismiss(trigger);
        return;
      }
      menu.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      const anchor = trigger.getBoundingClientRect();
      const rect = menu.getBoundingClientRect();
      const below = anchor.bottom + 4;
      const above = anchor.top - rect.height - 4;
      const top = below + rect.height <= document.documentElement.clientHeight - 8 ? below : above;
      menu.style.top = `${Math.max(8, top)}px`;
      menu.style.left = `${Math.max(8, anchor.right - rect.width)}px`;
      if (event.detail === 0) menu.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      return;
    }

    const option = closestEventTarget(event.target, optionSelector);
    if (!option || !state.editorChapter) return;
    const restoreFocus = option === document.activeElement;
    dismiss();
    state.editorChapter = { ...state.editorChapter, fluencyTone: editorFluencyTone(option.dataset.fluencyTone).id };
    render?.({ scope: "translate-sidebar" });
    if (restoreFocus) app.querySelector(triggerSelector)?.focus({ preventScroll: true });
  });

  app.addEventListener("keydown", (event) => {
    const trigger = findOpenTrigger();
    if (event.key !== "Escape" || !trigger) return;
    const restoreFocus = menuFor(trigger).contains(event.target);
    dismiss(trigger);
    if (restoreFocus) trigger.focus({ preventScroll: true });
    event.preventDefault();
    event.stopImmediatePropagation();
  });
}
