import { invoke, listen } from "./runtime.js";

export async function invokeWithSearchProgress(command, input, onProgress) {
  if (!listen) return invoke(command, { input });
  const progressId = crypto.randomUUID();
  let active = true;
  const unlisten = await listen("project-search-progress", ({ payload }) => {
    if (active && payload?.progressId === progressId) onProgress(payload);
  }).catch(() => null);
  try {
    return await invoke(command, { input: unlisten ? { ...input, progressId } : input });
  } finally {
    active = false;
    unlisten?.();
  }
}
