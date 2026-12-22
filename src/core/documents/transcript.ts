import type { UniversalConversation } from "../../shared/types/conversation";
import { PLATFORM_LABELS } from "../../shared/types/platform";
import { stripPageLabels } from "../process/sanitize";

/**
 * The whole conversation as readable Markdown, ready to paste into another AI.
 * Page furniture ("Claude responded:", tool-step labels) is removed; everything else is kept as written.
 */
export function formatConversationTranscript(conversation: UniversalConversation, copiedAt: Date = new Date()): string {
  const platform = PLATFORM_LABELS[conversation.platform] ?? conversation.platform;
  const turns = conversation.messages
    .map((message) => ({ role: message.role, text: stripPageLabels(message.content) }))
    .filter((turn) => turn.text !== "");
  if (turns.length === 0) throw new Error("There is no conversation to copy.");

  const speaker = (role: string): string => {
    if (role === "user") return "You";
    if (role === "assistant") return platform;
    return role.charAt(0).toUpperCase() + role.slice(1);
  };
  const title = conversation.title?.trim() || "Untitled conversation";
  const date = copiedAt.toISOString().slice(0, 10);
  const body = turns.map((turn) => `### ${speaker(turn.role)}\n\n${turn.text}`).join("\n\n---\n\n");
  return `# ${title}\n\n*Chat copied from ${platform} · ${turns.length} messages · ${date}*\n\n---\n\n${body}\n`;
}
