import { readPersistentValue, writePersistentValue } from "./persistent-store.js";
import { getActiveStorageLogin } from "./team-storage.js";

export const EDITOR_FLUENCY_TONES = [
  { id: "standard", label: "Standard", tooltip: "Don't give the AI translator any specific guidance on tone" },
  { id: "direct", label: "Direct", tooltip: "Simple, clear, direct, modern" },
  { id: "conversational", label: "Conversational", tooltip: "Casual speech, humor, colloquialisms" },
  { id: "formal", label: "Formal", tooltip: "Formal, traditional style" },
  { id: "poetic", label: "Poetic", tooltip: "Literary, poetic or archaic language" },
];

export function editorFluencyTone(id) {
  return EDITOR_FLUENCY_TONES.find((tone) => tone.id === id) ?? EDITOR_FLUENCY_TONES[0];
}

function fluencyTonePreferenceKey() {
  const login = getActiveStorageLogin();
  return login ? `gnosis-tms-editor-fluency-tone:${login}` : null;
}

export function loadEditorFluencyTone() {
  const key = fluencyTonePreferenceKey();
  return editorFluencyTone(key ? readPersistentValue(key) : null);
}

export function saveEditorFluencyTone(id) {
  const key = fluencyTonePreferenceKey();
  if (key) writePersistentValue(key, editorFluencyTone(id).id);
}
