import { authSessionGeneration, state } from "./state.js";
import { classifySyncError } from "./sync-error.js";
import { readDevRuntimeFlags } from "./dev-runtime-flags.js";
import { reportCommandFailure } from "./telemetry.js";
import { trackInvoke } from "./invoke-activity.js";
import {
  classifyAiProviderOperationalError,
  isAiProviderAuthenticationError,
} from "./ai-provider-error.js";

const runtimeDocument = typeof document !== "undefined" ? document : null;
const runtimeWindow = typeof window !== "undefined" ? window : {};

export const app = runtimeDocument?.querySelector("#app") ?? null;

const tauri = runtimeWindow.__TAURI__ ?? {};
const tauriInvoke = tauri.core?.invoke?.bind(tauri.core);
// Every backend call (including session refreshes and retries) goes through here, so
// a slow-startup report can name the call the app was waiting on.
const rawInvoke = tauriInvoke
  ? (command, ...args) => trackInvoke(command, () => tauriInvoke(command, ...args))
  : undefined;

export const listen = tauri.event?.listen?.bind(tauri.event);

const TAURI_DRAG_DROP_EVENTS = [
  ["tauri://drag-enter", "enter"],
  ["tauri://drag-over", "over"],
  ["tauri://drag-drop", "drop"],
  ["tauri://drag-leave", "leave"],
];

function normalizeTauriDragDropPayload(event, type) {
  const payload = event?.payload ?? {};
  return {
    ...event,
    payload: {
      type,
      paths: Array.isArray(payload.paths) ? payload.paths : [],
      position: payload.position ?? null,
    },
  };
}

export async function onCurrentWebviewDragDrop(handler) {
  if (typeof listen === "function") {
    const unlisteners = await Promise.all(
      TAURI_DRAG_DROP_EVENTS.map(([eventName, type]) => (
        listen(eventName, (event) => {
          handler(normalizeTauriDragDropPayload(event, type));
        })
      )),
    );

    return () => {
      for (const unlisten of unlisteners) {
        if (typeof unlisten === "function") {
          unlisten();
        }
      }
    };
  }

  const getCurrentWebview = tauri.webview?.getCurrentWebview;
  if (typeof getCurrentWebview === "function") {
    try {
      const currentWebview = getCurrentWebview();
      if (typeof currentWebview?.onDragDropEvent === "function") {
        return currentWebview.onDragDropEvent(handler);
      }
    } catch {
      return null;
    }
  }

  return null;
}

let pendingBrokerSessionRefresh = null;
let completedBrokerSessionRefresh = null;

const TEAM_AI_CREDENTIAL_COMMANDS = new Set([
  "list_ai_provider_models",
  "probe_ai_provider_model",
  "run_ai_assistant_turn",
  "run_ai_review",
  "run_ai_review_batch",
  "run_ai_translation",
  "run_ai_translation_batch",
]);

export function resolveTeamAiCredentialRecovery(command, payload, error) {
  if (
    !TEAM_AI_CREDENTIAL_COMMANDS.has(command)
    || !isAiProviderAuthenticationError(error?.message ?? error)
  ) {
    return null;
  }
  const request = payload?.request && typeof payload.request === "object"
    ? payload.request
    : null;
  const providerId = String(payload?.providerId ?? request?.providerId ?? "").trim();
  if (!providerId) {
    return null;
  }
  const installationId = Number(payload?.installationId ?? request?.installationId);
  return {
    providerId,
    installationId: Number.isFinite(installationId) ? installationId : null,
  };
}

async function attemptTeamAiCredentialRecovery(command, payload, error) {
  const recovery = resolveTeamAiCredentialRecovery(command, payload, error);
  if (!recovery) {
    return false;
  }
  try {
    const { refreshSelectedTeamAiProviderAfterAuthenticationError } = await import(
      "./team-ai-flow.js"
    );
    return await refreshSelectedTeamAiProviderAfterAuthenticationError(
      recovery.providerId,
      { installationId: recovery.installationId },
    );
  } catch {
    return false;
  }
}

function normalizeAccessFailure(error) {
  const raw = String(error?.message ?? error ?? "");
  // The native command rejected its entry access check before running the action.
  // This contract lets new commands share recovery without a JS name allowlist.
  if (raw.startsWith("AUTH_RETRY_SAFE:AUTH_REQUIRED:")) {
    return Object.assign(new Error(raw.slice("AUTH_RETRY_SAFE:".length)), { nativeAuthRetrySafe: true });
  }
  if (!raw.startsWith("ACCESS_VERIFICATION_FAILED:")) return error;
  let payload;
  try { payload = JSON.parse(raw.slice("ACCESS_VERIFICATION_FAILED:".length)); } catch {}
  const message = payload?.message === "Could not verify active access for this team. Refresh team access and try again."
    ? payload.message
    : "Could not verify write access for this team. Refresh team access and try again.";
  const category = /^(?:session_storage|snapshot_storage|membership_unverified|unexpected|broker_(?:config|client|transport|response_read|response_parse|http_[1-5]\d{2}))$/.test(payload?.category ?? "")
    ? payload.category : "unexpected";
  return Object.assign(new Error(message), { accessFailureCategory: category });
}

export const invoke = rawInvoke
  ? async function invoke(command, payload = {}) {
      const generation = authSessionGeneration;
      const nativeTeamId = state.selectedTeamId;
      const payloadSessionToken = extractBrokerSessionToken(payload);
      const nativeSessionToken = payloadSessionToken ? null : state.auth.session?.sessionToken;
      const currentSessionToken = payloadSessionToken ?? nativeSessionToken;
      try {
        return await rawInvoke(command, payload);
      } catch (error) {
        error = normalizeAccessFailure(error);
        if (await attemptTeamAiCredentialRecovery(command, payload, error)) {
          try {
            return await rawInvoke(command, payload);
          } catch (retryError) {
            maybeReportCommandFailure(command, retryError);
            throw retryError;
          }
        }
        if (!shouldAttemptBrokerSessionRefresh(command, currentSessionToken, error, Boolean(payloadSessionToken))) {
          maybeReportCommandFailure(command, error);
          throw error;
        }

        let refreshedSession = null;
        let refreshFailure = null;
        try {
          refreshedSession = await refreshBrokerSession(currentSessionToken, generation);
        } catch (error) {
          refreshFailure = error;
        }
        if (!refreshedSession?.sessionToken) {
          if (refreshFailure?.code === "AUTH_SESSION_CHANGED" || refreshFailure?.code === "AUTH_STORAGE_FAILED") {
            throw refreshFailure;
          }
          // Preserve the refresh's connectivity failure so callers retain the
          // login and show connection recovery instead of expiring the session.
          if (
            refreshFailure
            && classifySyncError(refreshFailure).type === "connection_unavailable"
          ) {
            throw refreshFailure;
          }
          throw new Error("AUTH_REQUIRED:Your GitHub session expired. Please log in with GitHub again to continue.");
        }

        assertCurrentBrokerSession(refreshedSession.sessionToken, generation);
        if (nativeSessionToken && state.selectedTeamId !== nativeTeamId) {
          throw Object.assign(new Error("The selected team changed. Retry saving in the original team."), {
            code: "EDITOR_CONTEXT_CHANGED",
          });
        }
        try {
          return await rawInvoke(
            command,
            updatePayloadSessionToken(payload, refreshedSession.sessionToken),
          );
        } catch (retryError) {
          retryError = normalizeAccessFailure(retryError);
          // A refreshed broker session may still yield a rejected installation token
          // or a genuinely non-auth command failure. Preserve that final failure in
          // telemetry instead of letting the retry bypass the normal report boundary.
          assertCurrentBrokerSession(refreshedSession.sessionToken, generation);
          maybeReportCommandFailure(command, retryError);
          throw retryError;
        }
      }
    }
  : null;

// Malformed AI assistant responses reject with a JSON payload that embeds the raw
// model output and prompt so the editor can show them locally. That payload is
// document content and must never reach telemetry (telemetry-plan hard constraint).
const AI_ASSISTANT_MALFORMED_RESPONSE_ERROR_PREFIX = "AI_ASSISTANT_MALFORMED_RESPONSE_JSON:";

const RESOURCE_CREATE_COMMANDS = new Set([
  "create_gnosis_project_repo",
  "create_gnosis_glossary_repo",
  "create_gnosis_qa_list_repo",
]);

const LOCAL_TEAM_METADATA_LIST_COMMANDS = new Set([
  "list_local_gnosis_project_metadata_records",
  "list_local_gnosis_glossary_metadata_records",
  "list_local_gnosis_qa_list_metadata_records",
]);

/**
 * Decide whether and how a failed command is reported to telemetry. Returns `null`
 * to skip, or `{ error, options }` to forward to `reportCommandFailure`. Pure, so
 * the skip/downgrade rules are unit-testable without a Sentry stub.
 *
 * Expected control flow and operational failures are skipped or downgraded — they
 * are routine, not defects, and drown real signal (plans/sentry-triage-plan.md, W2).
 */
export function resolveCommandFailureReport(command, error) {
  error = normalizeAccessFailure(error);
  if (error?.accessFailureCategory) {
    const category = error.accessFailureCategory;
    // Keep expected connectivity/auth/permission handling consistent with other
    // commands. Storage, malformed responses and unverified membership still report.
    if (category === "broker_transport" || category === "broker_http_403") return null;
    return {
      error: error.message,
      options: {
        ...(/^broker_http_5\d{2}$/.test(category) ? { level: "warning" } : {}),
        tags: { access_failure: category },
      },
    };
  }
  const rawMessage = String(error?.message ?? error ?? "").trim();
  // Native details may include a project path, custom metadata or row text.
  // Send only bounded diagnostic categories, even for future native versions.
  const conflict = rawMessage.match(/\[project-conflict:([^:\]]+)(?::([^\]]+))?\]/);
  if (conflict) {
    const category = [
      "row_metadata", "row_identity", "row_stages", "uploaded_image", "unsupported_file",
      "chapter_metadata", "project_metadata", "journal_read", "journal_parse", "journal_write", "journal_encode",
    ].includes(conflict[1]) ? conflict[1] : "other";
    const field = category === "row_metadata" && [
      "fields", "origin", "structure", "status", "format_metadata", "format_state",
      "lifecycle", "guidance", "variants", "placeholders", "text_style",
    ].includes(conflict[2]) ? conflict[2] : "other";
    return {
      error: `Project conflict (${category}, ${field})`,
      options: {
        tags: { conflict_category: category, conflict_field: field },
        fingerprint: ["project-conflict", category, field],
      },
    };
  }
  if (rawMessage === "Resolve the pending conflict before editing this row."
    || rawMessage === "This conflict changed. Reopen the chapter to review the latest versions.") return null;
  const normalizedMessage = rawMessage.toLowerCase();
  if (normalizedMessage.startsWith("auth_required:") || normalizedMessage.startsWith("auth_session_changed:")) {
    return null;
  }
  // Forced-update control flow; updater-flow.js owns the user-facing handling.
  if (rawMessage.startsWith("APP_UPDATE_REQUIRED:")) {
    return null;
  }
  if (rawMessage.startsWith("ALIGNMENT_CANCELED:")) {
    return null;
  }
  // Offline / broker unreachable / DNS / connection reset.
  if (classifySyncError(error).type === "connection_unavailable") {
    return null;
  }
  if (rawMessage.startsWith(AI_ASSISTANT_MALFORMED_RESPONSE_ERROR_PREFIX)) {
    return { error: "The AI assistant returned a malformed response." };
  }
  // Provider throttling and exhausted user credits are actionable in the UI, not
  // product defects. Unknown provider failures remain reportable.
  const aiProviderErrorCategory = classifyAiProviderOperationalError(rawMessage);
  if (
    aiProviderErrorCategory === "rate_limited"
    || aiProviderErrorCategory === "quota_exhausted"
    || aiProviderErrorCategory === "team_access_unverified"
  ) {
    return null;
  }
  // AI provider safety-filter declines are content policy, not app defects.
  // Keep them countable (false-positive rates matter) under one fingerprint per
  // command, tagged by category, without error-level noise.
  const aiSafetyRefusal = rawMessage.match(
    /^(\w+)'s safety filter declined this request(?: \(category: ([^)]+)\))?/,
  );
  if (aiSafetyRefusal) {
    return {
      error: `${aiSafetyRefusal[1]} safety filter declined a request`,
      options: {
        level: "warning",
        fingerprint: ["command-failure", String(command ?? "unknown"), "ai-safety-refusal"],
        tags: { ai_refusal_category: aiSafetyRefusal[2] ?? "unspecified" },
      },
    };
  }
  // GitHub 5xx: transient upstream outage. Worth counting, not an app defect —
  // report as warning under one stable fingerprint per command, and drop the
  // response body (an HTML error page with no diagnostic value).
  const githubServerError = rawMessage.match(/^GitHub API (5\d\d):/);
  if (githubServerError) {
    return {
      error: `GitHub API ${githubServerError[1]}`,
      options: {
        level: "warning",
        fingerprint: ["command-failure", String(command ?? "unknown"), "github-5xx"],
      },
    };
  }
  // Remote permission denials: access rules working as intended for that account.
  // The UI surfaces these; standalone telemetry groups do not indicate defects.
  if (
    normalizedMessage.includes("write access to repository not granted")
    || normalizedMessage.includes("cannot manage shared resources")
    || normalizedMessage.includes("account type cannot edit shared content")
    || normalizedMessage.includes("need admin access in @")
  ) {
    return null;
  }
  // A failed team-metadata bootstrap is reported by ensure/sync. Concurrent local
  // project/glossary/QA readers can observe the same absent checkout; suppress those
  // consequential command groups so one root failure does not fan out into three more.
  if (
    LOCAL_TEAM_METADATA_LIST_COMMANDS.has(command)
    && normalizedMessage.includes("local team-metadata repo")
    && normalizedMessage.includes("is not available yet")
  ) {
    return null;
  }
  // Expected user-input / validation failures. The UI already surfaces these and they
  // are corrected by user action, not a code fix — do not report them as defects
  // (matches the telemetry policy in src-ui/AGENTS.md; see JAVASCRIPT-13/S/T/Q).
  if (
    command === "upsert_gtms_glossary_term"
    && (
      rawMessage === "Enter at least one source term."
      || rawMessage === "Some source variants are repeated within this term. Remove or change the duplicates before saving."
      || rawMessage === "The terms highlighted in red below are redundant with other parts of this glossary. Please remove them before saving."
      || rawMessage.startsWith("Remove or change these duplicate source variants before saving: ")
    )
  ) {
    return null;
  }
  if (command === "upsert_gtms_qa_list_term" && rawMessage === "Enter QA term text.") {
    return null;
  }
  if (
    command === "import_xlsx_to_gtms"
    && /^Column \d+ in row \d+ has unsupported language code ".*"\. Use supported codes such as /s.test(rawMessage)
  ) {
    return null;
  }
  if (
    normalizedMessage.includes("no source text to") // nothing to translate/discuss/align yet
    || normalizedMessage.includes("is not a file") // dropped a folder / non-file
    || normalizedMessage.includes("not a valid supported image") // unsupported upload
    || normalizedMessage.includes("extension does not match its image contents") // misnamed upload
    || normalizedMessage.includes("extension does not match its audio contents") // misnamed upload
    || normalizedMessage.includes("not a valid mp3, m4a, or wav recording") // unsupported audio upload
    || normalizedMessage.includes("not a supported image or audio file") // unsupported upload
    || normalizedMessage.includes("api key was rejected") // user's saved key is wrong
    || normalizedMessage.includes("expected an srt timing line") // malformed subtitle input
    || normalizedMessage.includes("openai is temporarily unavailable") // provider outage
  ) {
    return null;
  }
  if (
    RESOURCE_CREATE_COMMANDS.has(command)
    && normalizedMessage.includes("name already exists on this account")
  ) {
    return null;
  }
  return { error };
}

function maybeReportCommandFailure(command, error) {
  // Reporting is fire-and-forget and a no-op until the consent gate opens.
  const report = resolveCommandFailureReport(command, error);
  if (report) {
    reportCommandFailure(command, report.error, report.options);
  }
}

export function openExternalUrl(url) {
  const opener = window.__TAURI__?.opener;
  if (opener?.openUrl) {
    opener.openUrl(url);
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

export function convertLocalFileSrc(filePath) {
  const normalizedPath = typeof filePath === "string" ? filePath.trim() : "";
  if (!normalizedPath) {
    return "";
  }

  const convertFileSrc = window.__TAURI_INTERNALS__?.convertFileSrc;
  if (typeof convertFileSrc === "function") {
    return convertFileSrc(normalizedPath, "asset");
  }

  return normalizedPath;
}

/**
 * Resolves once the current state has been painted, so a loading view shows
 * before heavy work starts. A hidden or covered window is not repainted
 * (WebKit pauses animation frames), so it also resolves after a short delay:
 * otherwise work behind this wait would stall until the window is shown.
 */
export function waitForNextPaint(fallbackMs = 100) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      globalThis.clearTimeout(timer);
      resolve();
    };
    const timer = globalThis.setTimeout(finish, fallbackMs);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(finish);
    });
  });
}

export async function initializeWindowPresentation() {
  const documentElement = document.documentElement;
  const isMac = isMacPlatform();
  const isWindows = isWindowsPlatform();

  documentElement.classList.toggle("app-platform--mac", isMac);
  documentElement.classList.toggle("app-platform--windows", isWindows);

  if (!isMac) {
    documentElement.classList.remove("app-window--mac-fullscreen");
    return;
  }

  const syncPresentation = async () => {
    const isFullscreen = await readIsFullscreen();
    documentElement.classList.toggle("app-window--mac-fullscreen", isFullscreen);
  };

  await syncPresentation();
  window.addEventListener("resize", () => {
    void syncPresentation();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void syncPresentation();
    }
  });
}

function shouldAttemptBrokerSessionRefresh(command, sessionToken, error, hasPayloadSessionToken) {
  if (!rawInvoke) {
    return false;
  }

  if (
    command === "refresh_broker_auth_session"
    || command === "save_broker_auth_session"
    || command === "load_broker_auth_session"
    || command === "clear_broker_auth_session"
    || command === "begin_broker_auth"
  ) {
    return false;
  }

  if (!sessionToken) {
    return false;
  }

  if (!hasPayloadSessionToken && !error?.nativeAuthRetrySafe) {
    return false;
  }

  if (String(error?.message ?? error ?? "").includes("Rollback failed:")) {
    return false;
  }

  return classifySyncError(error).type === "auth_invalid";
}

function extractBrokerSessionToken(payload) {
  if (payload && typeof payload === "object" && typeof payload.sessionToken === "string") {
    const sessionToken = payload.sessionToken.trim();
    return sessionToken || null;
  }

  return null;
}

function updatePayloadSessionToken(payload, sessionToken) {
  if (!payload || typeof payload !== "object") {
    return payload;
  }

  if (!("sessionToken" in payload)) {
    return payload;
  }

  return {
    ...payload,
    sessionToken,
  };
}

function assertCurrentBrokerSession(sessionToken, generation) {
  if (!sessionToken || generation !== authSessionGeneration || state.auth.session?.sessionToken !== sessionToken) {
    throw Object.assign(new Error("GitHub login changed. The previous request was canceled."), {
      code: "AUTH_SESSION_CHANGED",
    });
  }
}

async function refreshBrokerSession(sessionToken, generation) {
  // Another request may have already refreshed this login while ours was failing.
  if (
    generation === authSessionGeneration
    && completedBrokerSessionRefresh?.generation === generation
    && completedBrokerSessionRefresh.sessionToken === sessionToken
    && completedBrokerSessionRefresh.refreshedToken === state.auth.session?.sessionToken
  ) {
    return state.auth.session;
  }
  assertCurrentBrokerSession(sessionToken, generation);
  if (
    pendingBrokerSessionRefresh?.sessionToken === sessionToken
    && pendingBrokerSessionRefresh.generation === generation
  ) {
    return pendingBrokerSessionRefresh.promise;
  }

  const login = state.auth.session.login;
  const pending = { sessionToken, generation, promise: null };
  pending.promise = (async () => {
    let refreshedSession;
    try {
      refreshedSession = await rawInvoke("refresh_broker_auth_session", { sessionToken });
    } catch (error) {
      assertCurrentBrokerSession(sessionToken, generation);
      throw error;
    }
    assertCurrentBrokerSession(sessionToken, generation);
    if (!refreshedSession?.sessionToken || refreshedSession?.login !== login) {
      throw new Error("GitHub session refresh failed.");
    }

    try {
      await rawInvoke("save_broker_auth_session", {
        session: refreshedSession,
        expectedSessionToken: sessionToken,
      });
    } catch (error) {
      assertCurrentBrokerSession(sessionToken, generation);
      if (String(error?.message ?? error).startsWith("AUTH_SESSION_CHANGED:")) {
        throw Object.assign(new Error("GitHub login changed. The previous request was canceled."), {
          code: "AUTH_SESSION_CHANGED",
        });
      }
      const storageError = Object.assign(new Error("Could not save your refreshed GitHub login on this computer. Please try again."), {
        code: "AUTH_STORAGE_FAILED",
      });
      maybeReportCommandFailure("save_broker_auth_session", storageError);
      throw storageError;
    }

    assertCurrentBrokerSession(sessionToken, generation);
    state.auth = { ...state.auth, session: refreshedSession };
    completedBrokerSessionRefresh = { generation, sessionToken, refreshedToken: refreshedSession.sessionToken };
    return refreshedSession;
  })();
  pendingBrokerSessionRefresh = pending;

  try {
    return await pending.promise;
  } finally {
    if (pendingBrokerSessionRefresh === pending) {
      pendingBrokerSessionRefresh = null;
    }
  }
}

function platformName() {
  const platformOverride = readDevRuntimeFlags().platformOverride;
  if (platformOverride === "windows") {
    return "Windows";
  }

  if (platformOverride === "mac") {
    return "Mac";
  }

  return (
    navigator.userAgentData?.platform
    ?? navigator.platform
    ?? ""
  );
}

export function isMacPlatform() {
  return /mac/i.test(platformName());
}

export function isWindowsPlatform() {
  return /win/i.test(platformName());
}

async function readIsFullscreen() {
  if (!rawInvoke) {
    return false;
  }

  const label = window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label;
  if (typeof label !== "string" || !label.trim()) {
    return false;
  }

  try {
    return (await rawInvoke("plugin:window|is_fullscreen", { label })) === true;
  } catch {
    return false;
  }
}
