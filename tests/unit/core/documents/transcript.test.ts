import { describe, expect, it } from "vitest";
import { formatConversationTranscript } from "../../../../src/core/documents/transcript";
import type { UniversalConversation } from "../../../../src/shared/types/conversation";

const conversation = (messages: Array<[("user" | "assistant"), string]>, title: string | null = "Oracle payment"): UniversalConversation => ({
  conversation_id: "c1", platform: "claude", title,
  messages: messages.map(([role, content], index) => ({
    conversation_id: "c1", message_id: `m${index}`, platform: "claude", role, content, timestamp: null, content_type: "text",
  })),
});

describe("formatConversationTranscript", () => {
  it("lists every message with who said it, in order", () => {
    const text = formatConversationTranscript(conversation([["user", "Naya pay card chalega?"], ["assistant", "Haan, lekin card settings check karein."]]), new Date("2026-12-20T10:00:00Z"));
    expect(text.startsWith("# Oracle payment")).toBe(true);
    expect(text).toContain("*Chat copied from Claude · 2 messages · 2026-12-20*");
    expect(text.indexOf("### You")).toBeLessThan(text.indexOf("### Claude"));
    expect(text).toContain("Naya pay card chalega?");
    expect(text).toContain("Haan, lekin card settings check karein.");
  });

  it("removes page furniture but keeps the real text and code blocks", () => {
    const text = formatConversationTranscript(conversation([
      ["assistant", "### Claude responded: Theek hai.\nUsed Claude Docs integration, read a file\nYe command chalayen:\n```bash\nnpm test\n```"],
    ]));
    expect(text).not.toContain("Claude responded");
    expect(text).not.toContain("Used Claude Docs");
    expect(text).toContain("Ye command chalayen:");
    expect(text).toContain("```bash\nnpm test\n```");
  });

  it("skips empty messages, falls back to a title, and refuses an empty chat", () => {
    const text = formatConversationTranscript(conversation([["user", "hello"], ["assistant", "   "]], null));
    expect(text).toContain("# Untitled conversation");
    expect(text).toContain("1 messages");
    expect(() => formatConversationTranscript(conversation([["user", "  "]]))).toThrow("no conversation");
  });
});
