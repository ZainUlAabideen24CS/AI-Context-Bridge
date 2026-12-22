import type { ConversationRole, MessageContentType } from "../../shared/types/conversation";
import type { SupportedPlatform } from "../../shared/types/platform";

export interface ExtractedMessage {
  sourceId?: string | null;
  role: ConversationRole;
  content: string;
  timestamp?: string | null;
  contentType?: MessageContentType;
}

export interface ExtractedConversation {
  platform?: SupportedPlatform;
  conversationId: string;
  title: string | null;
  messages: ExtractedMessage[];
}
