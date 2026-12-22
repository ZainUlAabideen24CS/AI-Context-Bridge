import type { SupportedPlatform } from "./platform";

export type ConversationRole = "user" | "assistant";
export type MessageContentType = "text" | "rich_text";

export interface UniversalMessage {
  conversation_id: string;
  message_id: string;
  platform: SupportedPlatform;
  role: ConversationRole;
  content: string;
  timestamp: string | null;
  content_type: MessageContentType;
}

export interface UniversalConversation {
  conversation_id: string;
  platform: SupportedPlatform;
  title: string | null;
  messages: UniversalMessage[];
}

export interface ConversationValidation {
  emptyMessageCount: number;
  duplicateMessageCount: number;
  warnings: string[];
}

/** Structural extraction counters only. Values never contain page content or identifiers. */
export interface ExtractionDiagnostics {
  detectedPlatform: SupportedPlatform | null;
  selectedAdapter: string | null;
  transcriptContainerCount: number | null;
  userRootCandidateCount: number | null;
  assistantRootCandidateCount: number | null;
  selectedMessageRootCount: number | null;
  userContentRegionCount: number | null;
  assistantContentRegionCount: number | null;
  nonEmptySerializedMessageCount: number | null;
  emptyMessagesRejectedByValidation: number | null;
  extractionErrors: string[];
}

export interface ConversationExtractionResult {
  conversation: UniversalConversation;
  source_url: string;
  extracted_at: string;
  warnings: string[];
  validation: ConversationValidation;
  diagnostics?: ExtractionDiagnostics;
}

export type ExtractionProgressStage = "connecting" | "extracting" | "validating" | "complete";

export interface ExtractionProgress {
  requestId: string;
  stage: ExtractionProgressStage;
  message: string;
}
