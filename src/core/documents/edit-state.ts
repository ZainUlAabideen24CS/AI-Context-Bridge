import type { DocumentEditState } from "./types";

export function createGeneratedState(markdown: string): DocumentEditState {
  return { kind: "generated", markdown, dirty: false };
}

export function editDocument(state: DocumentEditState, markdown: string): DocumentEditState {
  if (markdown === state.markdown && !state.dirty) return createGeneratedState(markdown);
  return { kind: "edited", markdown, dirty: true };
}

export function regenerateDocument(state: DocumentEditState, markdown: string, confirmOverwrite: boolean): DocumentEditState {
  if (state.dirty && !confirmOverwrite) return state;
  return createGeneratedState(markdown);
}
