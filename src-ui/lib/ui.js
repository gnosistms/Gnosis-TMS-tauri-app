import refreshIconSvg from "../assets/icons/refresh.svg?raw";
import downloadIconSvg from "../assets/icons/download.svg?raw";

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function tooltipAttributes(text, options = {}) {
  const tooltip = String(text ?? "").trim();
  if (!tooltip) {
    return "";
  }

  const align = options.align === "start" || options.align === "end"
    ? ` data-tooltip-align="${escapeHtml(options.align)}"`
    : "";
  const side = options.side === "bottom"
    ? ` data-tooltip-side="${escapeHtml(options.side)}"`
    : "";

  return ` data-tooltip="${escapeHtml(tooltip)}"${align}${side}`;
}

function disabledActionAttributes(options = {}) {
  if (!options.disabled) {
    return "";
  }

  return ' disabled aria-disabled="true" data-offline-blocked="true"';
}

function modalControlAttributes(options = {}) {
  return [
    options.modalDefault ? " data-modal-default" : "",
    options.modalCancel ? " data-modal-cancel" : "",
    options.modalInitialFocus ? " data-modal-initial-focus" : "",
  ].join("");
}

function serializeAttributes(attributes = {}) {
  return Object.entries(attributes)
    .map(([key, value]) => {
      if (value === false || value === null || value === undefined) {
        return "";
      }

      if (value === true) {
        return ` ${escapeHtml(key)}`;
      }

      return ` ${escapeHtml(key)}="${escapeHtml(value)}"`;
    })
    .join("");
}

export function navButton(label, target, isGhost = false, options = {}) {
  const chevron = options.isBack
    ? `
      <span class="header-nav__back-chevron" aria-hidden="true">
        <svg viewBox="0 0 10 18" focusable="false" aria-hidden="true">
          <path d="M8.5 1.5 2 9l6.5 7.5" />
        </svg>
      </span>
    `
    : "";
  return `<button class="header-nav__button${
    isGhost ? " header-nav__button--ghost" : ""
  }${
    options.isBack ? " header-nav__button--back" : ""
  }${options.disabled ? " is-disabled" : ""}" data-nav-target="${escapeHtml(target)}"${disabledActionAttributes(options)}>${chevron}<span>${escapeHtml(label)}</span></button>`;
}

export function actionNavButton(label, action, isGhost = false, options = {}) {
  const chevron = options.isBack
    ? `
      <span class="header-nav__back-chevron" aria-hidden="true">
        <svg viewBox="0 0 10 18" focusable="false" aria-hidden="true">
          <path d="M8.5 1.5 2 9l6.5 7.5" />
        </svg>
      </span>
    `
    : "";
  return `<button class="header-nav__button${
    isGhost ? " header-nav__button--ghost" : ""
  }${
    options.isBack ? " header-nav__button--back" : ""
  }${options.disabled ? " is-disabled" : ""}" data-action="${escapeHtml(action)}"${disabledActionAttributes(options)}>${chevron}<span>${escapeHtml(label)}</span></button>`;
}

export function primaryButton(label, action, options = {}) {
  const tooltip = options.tooltip
    ? tooltipAttributes(options.tooltip, options.tooltipOptions)
    : "";
  return `<button class="button button--primary${options.disabled ? " is-disabled" : ""}" data-action="${escapeHtml(
    action,
  )}"${modalControlAttributes(options)}${tooltip}${disabledActionAttributes(options)}>${escapeHtml(label)}</button>`;
}

export function errorButton(label, action, options = {}) {
  return `<button class="button button--error${options.disabled ? " is-disabled" : ""}" data-action="${escapeHtml(
    action,
  )}"${modalControlAttributes(options)}${disabledActionAttributes(options)}>${escapeHtml(label)}</button>`;
}

export function loadingSpinnerKeyAttribute(key) {
  const normalizedKey = String(key ?? "").trim();
  return normalizedKey
    ? ` data-loading-spinner-key="${escapeHtml(normalizedKey)}"`
    : "";
}

// Standalone spinner (no button chrome) for waits that have no action to attach
// to, such as the startup session restore. `key` opts into animation-phase
// continuity across re-renders; `label` is announced to assistive technology.
export function loadingSpinner({ key = "", className = "", label = "Loading" } = {}) {
  const classes = ["button__spinner", String(className ?? "").trim()]
    .filter(Boolean)
    .join(" ");
  return `<span class="${escapeHtml(classes)}"${loadingSpinnerKeyAttribute(key)} role="status" aria-label="${escapeHtml(label)}"></span>`;
}

export function loadingButton({
  label,
  loadingLabel,
  action,
  isLoading,
  variant = "primary",
  compact = false,
  className = "",
  modalDefault = false,
  modalCancel = false,
  modalInitialFocus = false,
}) {
  const normalizedVariant = ["primary", "secondary", "error"].includes(variant)
    ? variant
    : "primary";
  const additionalClass = String(className ?? "").trim();
  const classes = [
    "button",
    `button--${normalizedVariant}`,
    compact ? "button--compact" : "",
    isLoading ? "button--loading" : "",
    additionalClass,
  ].filter(Boolean).join(" ");

  if (isLoading) {
    return `
      <button class="${escapeHtml(classes)}" data-action="noop"${modalControlAttributes({
        modalDefault,
        modalCancel,
        modalInitialFocus,
      })}${loadingSpinnerKeyAttribute(action)} disabled aria-busy="true">
        <span class="button__spinner" aria-hidden="true"></span>
        <span>${escapeHtml(loadingLabel)}</span>
      </button>
    `;
  }

  return `
    <button class="${escapeHtml(classes)}" data-action="${escapeHtml(action)}"${modalControlAttributes({
      modalDefault,
      modalCancel,
      modalInitialFocus,
    })}>
      <span>${escapeHtml(label)}</span>
    </button>
  `;
}

export function loadingPrimaryButton(options) {
  return loadingButton({ ...options, variant: "primary" });
}

export function setImmediateLoadingButton(button, loadingLabel) {
  if (!button) {
    return;
  }

  const loadingSpinnerKey = button.dataset.action || loadingLabel;
  button.disabled = true;
  button.dataset.action = "noop";
  button.dataset.loadingSpinnerKey = loadingSpinnerKey;
  button.setAttribute("aria-busy", "true");
  button.classList.add("button--loading");
  button.innerHTML = `
    <span class="button__spinner" aria-hidden="true"></span>
    <span>${escapeHtml(loadingLabel)}</span>
  `;
}

export function secondaryButton(label, action, options = {}) {
  const tooltip = options.tooltip
    ? tooltipAttributes(options.tooltip, options.tooltipOptions)
    : "";
  const className = typeof options.className === "string" && options.className.trim()
    ? ` ${escapeHtml(options.className.trim())}`
    : "";
  return `<button class="button button--secondary${options.compact ? " button--compact" : ""}${options.disabled ? " is-disabled" : ""}${className}" data-action="${escapeHtml(
    action,
  )}"${modalControlAttributes(options)}${tooltip}${disabledActionAttributes(options)}>${escapeHtml(label)}</button>`;
}

export function textAction(label, action, options = {}) {
  const tooltip = options.tooltip
    ? tooltipAttributes(options.tooltip, options.tooltipOptions)
    : "";
  const ariaLabel = options.ariaLabel ? ` aria-label="${escapeHtml(options.ariaLabel)}"` : "";
  return `<button class="text-action${options.disabled ? " is-disabled" : ""}" data-action="${escapeHtml(
    action,
  )}"${ariaLabel}${tooltip}${disabledActionAttributes(options)}>${escapeHtml(label)}</button>`;
}

export function iconAction(label, action, iconMarkup, options = {}) {
  const tooltip = tooltipAttributes(options.tooltip ?? label, options.tooltipOptions);
  const className = typeof options.className === "string" && options.className.trim()
    ? ` ${escapeHtml(options.className.trim())}`
    : "";
  const iconClassName = typeof options.iconClassName === "string" && options.iconClassName.trim()
    ? ` ${escapeHtml(options.iconClassName.trim())}`
    : "";

  return `<button class="icon-action${options.disabled ? " is-disabled" : ""}${className}" data-action="${escapeHtml(
    action,
  )}" aria-label="${escapeHtml(label)}"${tooltip}${disabledActionAttributes(options)}><span class="icon-action__icon${iconClassName}" aria-hidden="true">${iconMarkup}</span></button>`;
}

export function renderChevronIcon(direction = "right", className = "") {
  const directionClass = direction === "down"
    ? "chevron-icon--down"
    : "";
  const classes = ["chevron-icon", directionClass, className]
    .filter(Boolean)
    .join(" ");
  return `
    <span class="${classes}" aria-hidden="true">
      <svg viewBox="0 0 12 12" focusable="false" aria-hidden="true">
        <path d="M3 2 7 6 3 10" />
      </svg>
    </span>
  `;
}

export function renderCollapseChevron(isOpen = false, className = "") {
  const classes = ["collapse-chevron", isOpen ? "is-open" : "", className]
    .filter(Boolean)
    .join(" ");
  return renderChevronIcon(isOpen ? "down" : "right", classes);
}

export function renderFlowArrowIcon(className = "") {
  const classes = ["flow-arrow-icon", className]
    .filter(Boolean)
    .join(" ");
  return `
    <span class="${classes}" aria-hidden="true">
      <svg viewBox="0 0 16 10" focusable="false" aria-hidden="true">
        <path d="M1 5h12" />
        <path d="m9.5 1.5 4 3.5-4 3.5" />
      </svg>
    </span>
  `;
}

export function titleRefreshButton(action, options = {}) {
  const spinDelayMs =
    options.spinning && Number.isFinite(options.spinStartedAt)
      ? Math.max(0, Math.floor(performance.now() - options.spinStartedAt))
      : 0;
  const spinStyle =
    options.spinning && spinDelayMs > 0
      ? ` style="--title-icon-spin-delay: -${spinDelayMs}ms;"`
      : "";
  return `
    <button
      class="title-icon-button${options.disabled ? " is-disabled" : ""}${options.spinning ? " is-spinning" : ""}"
      data-action="${escapeHtml(action)}"
      aria-label="Refresh page"
      ${tooltipAttributes("Refresh page", { side: "bottom" })}
      ${options.disabled ? 'aria-disabled="true" data-offline-blocked="true"' : ""}
    >
      <span
        class="title-icon-button__icon${options.spinning ? " is-spinning" : ""}"
        aria-hidden="true"
        ${spinStyle}
      >${refreshIconSvg}</span>
    </button>
  `;
}

export function buildPageRefreshAction(appState, syncState = appState?.pageSync, action = "refresh-page", options = {}) {
  const backgroundRefreshing = options.backgroundRefreshing === true;
  const spinning = syncState?.status === "syncing" || backgroundRefreshing;
  const spinStartedAt = Number.isFinite(syncState?.startedAt)
    ? syncState.startedAt
    : options.backgroundRefreshStartedAt;
  return titleRefreshButton(action, {
    spinning,
    spinStartedAt,
    disabled: appState?.offline?.isEnabled === true || (spinning && options.disableWhileSpinning !== false),
  });
}

export function sectionSeparator({ label, action, isOpen = false }) {
  return `
    <button class="section-separator" data-action="${escapeHtml(action)}">
      <span class="section-separator__line" aria-hidden="true"></span>
      <span class="section-separator__label collapse-affordance">
        ${escapeHtml(label)}
        ${renderCollapseChevron(isOpen, "section-separator__chevron")}
      </span>
      <span class="section-separator__line" aria-hidden="true"></span>
    </button>
  `;
}

const sectionNavConfig = {
  teams: [
    { label: "Logout", target: "start" },
  ],
  projects: [
    { label: "Teams", target: "teams", isBack: true },
    { label: "Members", target: "users" },
    { label: "Glossaries", target: "glossaries" },
    { label: "QA", target: "qa" },
    { label: "AI Settings", target: "aiKey", ownerOnly: true },
    { label: "Logout", target: "start" },
  ],
  users: [
    { label: "Teams", target: "teams", isBack: true },
    { label: "Projects", target: "projects" },
    { label: "Glossaries", target: "glossaries" },
    { label: "QA", target: "qa" },
    { label: "AI Settings", target: "aiKey", ownerOnly: true },
    { label: "Logout", target: "start" },
  ],
  glossaries: [
    { label: "Teams", target: "teams", isBack: true },
    { label: "Projects", target: "projects" },
    { label: "Members", target: "users" },
    { label: "QA", target: "qa" },
    { label: "AI Settings", target: "aiKey", ownerOnly: true },
    { label: "Logout", target: "start" },
  ],
  aiKey: [
    { label: "Teams", target: "teams", isBack: true },
    { label: "Projects", target: "projects" },
    { label: "Glossaries", target: "glossaries" },
    { label: "QA", target: "qa" },
    { label: "Members", target: "users" },
    { label: "Logout", target: "start" },
  ],
  qa: [
    { label: "Teams", target: "teams", isBack: true },
    { label: "Projects", target: "projects" },
    { label: "Members", target: "users" },
    { label: "Glossaries", target: "glossaries" },
    { label: "AI Settings", target: "aiKey", ownerOnly: true },
    { label: "Logout", target: "start" },
  ],
  glossaryEditor: [
    { label: "Glossaries", target: "glossaries", isBack: true },
    { label: "QA", target: "qa" },
    { label: "Projects", target: "projects" },
  ],
  qaListEditor: [
    { label: "QA Lists", target: "qa", isBack: true },
    { label: "Glossaries", target: "glossaries" },
    { label: "Projects", target: "projects" },
  ],
  translate: [
    { label: "Projects", target: "projects", isBack: true },
    { label: "Glossaries", target: "glossaries" },
    { label: "QA", target: "qa" },
  ],
};

export function buildSectionNav(screen, options = {}) {
  const includeAiSettings = options.includeAiSettings === true;
  return (sectionNavConfig[screen] ?? [])
    .filter((item) => !item.ownerOnly || includeAiSettings)
    .map(({ label, target, isBack }) =>
      navButton(label, target, false, { isBack }),
    );
}

export function renderStateCard({ eyebrow = "", title = "", subtitle = "", tone = "" }) {
  const toneClass =
    tone === "error"
      ? " card--state-error"
      : tone === "warning"
        ? " card--state-warning"
        : "";

  return `
    <article class="card card--hero card--empty${toneClass}">
      <div class="card__body">
        ${eyebrow ? `<p class="card__eyebrow">${escapeHtml(eyebrow)}</p>` : ""}
        ${title ? `<h2 class="card__title card__title--small">${escapeHtml(title)}</h2>` : ""}
        ${subtitle ? `<p class="card__subtitle">${escapeHtml(subtitle)}</p>` : ""}
      </div>
    </article>
  `;
}

export function renderInlineStateBox({
  tone = "warning",
  message = "",
  help = "",
  className = "",
  actionLabel = "",
  action = "",
  actionDisabled = false,
}) {
  const normalizedMessage = String(message ?? "").trim();
  const normalizedHelp = String(help ?? "").trim();
  const normalizedActionLabel = String(actionLabel ?? "").trim();
  const normalizedAction = String(action ?? "").trim();
  if (!normalizedMessage && !normalizedHelp && !(normalizedActionLabel && normalizedAction)) {
    return "";
  }

  const toneClass =
    tone === "error"
      ? "message-box--error"
      : tone === "success"
        ? "message-box--success"
        : "message-box--warning";
  const classes = ["message-box", toneClass, className].filter(Boolean).join(" ");

  return `
    <div class="${classes}">
      <p class="message-box__text">${escapeHtml(normalizedMessage)}</p>
      ${normalizedHelp ? `<p class="message-box__text">${escapeHtml(normalizedHelp)}</p>` : ""}
      ${
        normalizedActionLabel && normalizedAction
          ? `<div class="message-box__actions">${textAction(normalizedActionLabel, normalizedAction, { disabled: actionDisabled })}</div>`
          : ""
      }
    </div>
  `;
}

function renderStatusBadge(text) {
  if (!text) {
    return "";
  }

  return `
    <div class="team-ui-debug" aria-live="polite">
      <div class="team-ui-debug__content">
        <span class="team-ui-debug__dot" aria-hidden="true"></span>
        <span>${escapeHtml(text)}</span>
      </div>
    </div>
  `;
}

function renderStatusSurfaceItem(item) {
  if (!item?.text) {
    return "";
  }

  const kind = item.kind === "notice" ? "notice" : "sync";
  return `
    <div class="team-ui-debug__item team-ui-debug__item--${kind}">
      <span class="team-ui-debug__dot" aria-hidden="true"></span>
      <span>${escapeHtml(item.text)}</span>
    </div>
  `;
}

function renderFloatingSyncBadge(pageSync = { status: "idle" }, syncBadgeText = "") {
  const text =
    syncBadgeText ||
    (pageSync.status === "syncing"
      ? "Updating..."
      : pageSync.status === "upToDate"
        ? "Up to date"
        : "");

  return renderStatusBadge(text);
}

export function renderFloatingStatusSurface({ pageSync, syncBadgeText, noticeText, statusItems }) {
  if (Array.isArray(statusItems) && statusItems.length > 0) {
    const itemsMarkup = statusItems.map(renderStatusSurfaceItem).join("");
    if (itemsMarkup) {
      return `
        <div class="team-ui-debug team-ui-debug--stack" aria-live="polite">
          ${itemsMarkup}
        </div>
      `;
    }
  }

  if (noticeText) {
    return renderStatusBadge(noticeText);
  }

  return renderFloatingSyncBadge(pageSync, syncBadgeText);
}

export function renderAppUpdatePill(update) {
  if (update?.available !== true) {
    return "";
  }

  const installing = update.status === "installing";
  const restarting = update.status === "restarting";
  const preparing = update.status === "preparing";
  const downloaded = update.status === "downloaded";
  const progress = update.downloadPercent;
  const hasProgress = installing && typeof progress === "number" && Number.isFinite(progress);
  const label = preparing ? "Saving..." : downloaded ? "Restart to update" : restarting
    ? "Restarting..."
    : hasProgress
      ? `${Math.max(0, Math.min(100, Math.round(progress)))}%`
      : installing
        ? "Downloading..."
        : update.status === "installError"
          ? "Retry update"
          : "Update";
  const version = String(update.version ?? "").trim();
  const action = installing || restarting || preparing ? "noop" : "install-app-update";
  const title = preparing ? "Saving changes before installing" : downloaded ? "Install the downloaded update and restart Gnosis TMS" : restarting
    ? "Restarting Gnosis TMS"
    : installing
      ? `Downloading Gnosis TMS update${hasProgress ? `: ${label}` : ""}`
      : `Download and install Gnosis TMS${version ? ` ${version}` : " update"}`;

  return `
    <button class="app-update-pill" type="button" data-action="${action}" aria-label="${escapeHtml(title)}"${installing || restarting || preparing ? ' aria-disabled="true"' : ""}${installing ? ' aria-busy="true"' : ""}>
      <span class="app-update-pill__icon" aria-hidden="true">${downloadIconSvg}</span>
      <span>${escapeHtml(label)}</span>
    </button>
  `;
}

export function pageShell({
  title,
  titleTooltip = "",
  subtitle = "",
  subtitleAction = "",
  titleAction = "",
  headerClass = "",
  bodyClass = "",
  navButtons = [],
  tools = "",
  leftTools = "",
  headerBody = "",
  body = "",
  pageSync = { status: "idle" },
  syncBadgeText = "",
  noticeText = "",
  statusItems = null,
  offlineMode = false,
  offlineReconnectState = false,
}) {
  const offlineBanner = offlineMode
    ? `
        <div class="offline-banner" aria-live="polite">
          <span>Offline mode</span>
          <button class="button button--secondary button--compact${offlineReconnectState ? " is-disabled" : ""}" data-action="reconnect-online"${offlineReconnectState ? `${loadingSpinnerKeyAttribute("reconnect-online")} aria-disabled="true" aria-busy="true"` : ""}>
            ${
              offlineReconnectState
                ? '<span class="button__spinner" aria-hidden="true"></span><span>Reconnect</span>'
                : "<span>Reconnect</span>"
            }
          </button>
        </div>
      `
    : "";

  return `
    <div class="screen screen--page">
      <header class="page-header${headerClass ? ` ${escapeHtml(headerClass)}` : ""}">
        ${offlineBanner}
        <div class="page-header__left">
          <div class="page-header__nav">${navButtons.join("")}</div>
          ${leftTools ? `<div class="page-header__left-tools">${leftTools}</div>` : ""}
        </div>
        <div class="page-header__title-wrap">
          <div class="page-header__title-row">
            <h1 class="page-header__title">${escapeHtml(title)}</h1>
            ${titleAction}
          </div>
          ${subtitle || subtitleAction ? `<div class="page-header__subtitle-row">${subtitle ? `<p class="page-header__subtitle">${escapeHtml(subtitle)}</p>` : ""}${subtitleAction}</div>` : ""}
        </div>
        <div class="page-header__tools">${tools}</div>
        ${headerBody ? `<div class="page-header__detail">${headerBody}</div>` : ""}
      </header>
      <main class="page-body${bodyClass ? ` ${escapeHtml(bodyClass)}` : ""}">${body}</main>
      ${renderFloatingStatusSurface({ pageSync, syncBadgeText, noticeText, statusItems })}
    </div>
  `;
}

export function createSearchField(config = "Search") {
  const options =
    typeof config === "string"
      ? { placeholder: config }
      : (config ?? {});
  const placeholder = options.placeholder ?? "Search";
  const value = options.value ?? "";
  const showIcon = options.showIcon !== false;
  const className = [
    "search-field",
    showIcon ? "" : "search-field--no-icon",
    typeof options.className === "string" ? options.className : "",
  ]
    .filter(Boolean)
    .join(" ");
  const inputAttributes = serializeAttributes(options.inputAttributes ?? {});
  const labelAttributes = serializeAttributes(options.labelAttributes ?? {});
  const endAdornment = typeof options.endAdornment === "string" ? options.endAdornment : "";

  return `
    <label class="${className}"${labelAttributes}>
      ${showIcon ? '<span class="search-field__icon">⌕</span>' : ""}
      <input type="text" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}"${inputAttributes} />
      ${endAdornment}
    </label>
  `;
}

export function renderSelectPillControl({
  label = "",
  value = "",
  className = "",
  tooltip = "",
  tooltipOptions = {},
  disabled = false,
  wrapperAttributes = {},
  selectAttributes = {},
  options = [],
}) {
  const classes = ["select-pill", "select-pill--control", className]
    .concat(disabled ? ["is-disabled"] : [])
    .filter(Boolean)
    .join(" ");
  const wrapperTooltip = tooltip
    ? tooltipAttributes(tooltip, tooltipOptions)
    : "";
  const wrapperProps = serializeAttributes({
    ...wrapperAttributes,
    "aria-disabled": disabled ? "true" : false,
  });
  const attributes = serializeAttributes({
    ...selectAttributes,
    disabled,
  });

  return `
    <label class="${classes}"${wrapperTooltip}${wrapperProps}>
      ${label ? `<span class="select-pill__label">${escapeHtml(label)}</span>` : ""}
      <span class="select-pill__value">${escapeHtml(value)}</span>
      ${renderChevronIcon("down", "select-pill__chevron")}
      <select${attributes}>
        ${options
          .map(
            (option) => `
              <option value="${escapeHtml(option?.value ?? "")}" ${option?.selected ? "selected" : ""}>${escapeHtml(option?.label ?? "")}</option>
            `,
          )
          .join("")}
      </select>
    </label>
  `;
}

export function renderListboxControl({
  id,
  label = "",
  value = "",
  placeholder = "Select",
  disabled = false,
  className = "",
  selectAttributes = {},
  options = [],
}) {
  const normalizedOptions = [
    ...(placeholder === null ? [] : [{ value: "", label: placeholder }]),
    ...options.map((option) => ({
      value: String(option?.value ?? ""),
      label: String(option?.label ?? ""),
    })),
  ];
  const selectedOption = normalizedOptions.find((option) => option.value === String(value))
    ?? normalizedOptions[0];
  const controlId = String(id || "listbox-control");
  const triggerId = `${controlId}-trigger`;
  const listId = `${controlId}-list`;
  const classes = ["listbox-control", className].filter(Boolean).join(" ");
  const nativeAttributes = serializeAttributes({
    ...selectAttributes,
    disabled,
    "aria-hidden": "true",
    tabindex: "-1",
  });

  return `
    <div class="${escapeHtml(classes)}" data-listbox-control>
      ${label ? `<label class="field__label" id="${escapeHtml(controlId)}-label">${escapeHtml(label)}</label>` : ""}
      <button
        type="button"
        class="field__input listbox-control__trigger"
        id="${escapeHtml(triggerId)}"
        aria-haspopup="listbox"
        aria-controls="${escapeHtml(listId)}"
        aria-expanded="false"
        ${label ? `aria-labelledby="${escapeHtml(controlId)}-label ${escapeHtml(triggerId)}"` : ""}
        data-listbox-trigger
        ${disabled ? "disabled" : ""}
      >
        <span data-listbox-value>${escapeHtml(selectedOption.label)}</span>
        ${renderChevronIcon("down", "listbox-control__chevron")}
      </button>
      <div class="listbox-control__popover" hidden>
        <div class="listbox-control__options" id="${escapeHtml(listId)}" role="listbox" aria-labelledby="${escapeHtml(triggerId)}">
          ${normalizedOptions.map((option) => {
            const selected = option.value === selectedOption.value;
            return `
              <button
                type="button"
                class="listbox-control__option${selected ? " is-selected" : ""}"
                role="option"
                aria-selected="${selected ? "true" : "false"}"
                data-listbox-option
                data-value="${escapeHtml(option.value)}"
              >${escapeHtml(option.label)}</button>
            `;
          }).join("")}
        </div>
      </div>
      <select class="listbox-control__native"${nativeAttributes}>
        ${normalizedOptions.map((option) => `
          <option value="${escapeHtml(option.value)}" ${option.value === selectedOption.value ? "selected" : ""}>${escapeHtml(option.label)}</option>
        `).join("")}
      </select>
    </div>
  `;
}
