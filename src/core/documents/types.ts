import type { DestinationPlatform } from "../../shared/types/platform";

export interface ContextDocumentDraft {
  id: string;
  conversationId: string;
  title: string;
  sourcePlatform: string;
  createdAt: string;
  markdown: string;
}

export interface SavedContextDocument extends ContextDocumentDraft {
  updatedAt: string;
}

export interface DestinationDefinition {
  id: DestinationPlatform;
  label: string;
  url: string;
}

export type DocumentEditState =
  | { kind: "generated"; markdown: string; dirty: false }
  | { kind: "edited"; markdown: string; dirty: true };
