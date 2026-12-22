import type { ContextItem } from "./types";

/**
 * Makes "high confidence" mean something. An item stays high only when the user said it,
 * the user accepted it, or it appears in more than one message. A single assistant statement
 * that nobody confirmed is downgraded to medium.
 */
export function calibrateConfidence(items: readonly ContextItem[]): ContextItem[] {
  return items.map((item) => {
    if (item.confidence !== "high") return item;
    const messageIds = new Set(item.sourceRefs.map((source) => source.messageId));
    const confirmedByUser = item.status === "accepted" || item.sourceRefs.some((source) => source.role === "user");
    return confirmedByUser || messageIds.size > 1 ? item : { ...item, confidence: "medium" as const };
  });
}
