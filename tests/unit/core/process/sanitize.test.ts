import { describe, expect, it } from "vitest";
import { normalizeConversation } from "../../../../src/core/normalize/normalize-conversation";
import { processConversation } from "../../../../src/core/process/pipeline";
import { sanitizeContent } from "../../../../src/core/process/sanitize";

const conv = (messages: [("user" | "assistant"), string][]) => normalizeConversation({
  conversationId: "c", title: null, platform: "claude",
  messages: messages.map(([role, content]) => ({ role, content })),
});

describe("sanitizeContent", () => {
  it("drops a previously generated summary but keeps the user's own text after it", () => {
    const pasted = [
      "# Conversation Context", "", "## Conversation Overview", "",
      "- **Conversation:** x", "- **Processing notes:**",
      "  - Only messages currently rendered in the Claude transcript feed were extracted.", "",
      "## User Requirements", "",
      "- **User statement; high confidence** — **User statement; high confidence** — npm error Indicates that you don't want npm",
      "  Sources: `m1`",
      "    is se tumhe kia samjh a rha hy",
    ].join("\n");
    const result = sanitizeContent(pasted);
    expect(result.content).toBe("is se tumhe kia samjh a rha hy");
    expect(result.stats.summaryLines).toBeGreaterThan(5);
  });

  it("removes page labels and tool-step lines", () => {
    const text = [
      "### Claude responded: Main paper bana raha hoon.",
      "Used Claude Docs integration, read a file",
      "Ran 3 commands, read a file",
      "Document·DOCX",
      "Paper ready hai.",
    ].join("\n");
    expect(sanitizeContent(text).content).toBe("Paper ready hai.");
  });

  it("collapses npm output and package.json lines but keeps fenced code", () => {
    const lines = Array.from({ length: 10 }, (_, i) => `npm error line ${i}`);
    const text = [...lines, '"react": "^19.1.0",', '"vite": "^6.3.5"', "Ye error aya.", "```json", '"keep": "me"', "```"].join("\n");
    const out = sanitizeContent(text).content;
    expect(out.match(/npm error/g)).toHaveLength(4);
    expect(out).not.toContain('"react"');
    expect(out).toContain('"keep": "me"');
    expect(out).toContain("Ye error aya.");
  });
});

describe("processConversation with cleaned input", () => {
  it("does not turn a pasted summary into items or nested labels", () => {
    const pasted = "# Conversation Context\n\n## User Requirements\n\n- **User statement; high confidence** — npm error Limits the ability\n  Sources: `m1`\n  ab isi chat ke summary ye de rha hy kia ye thk hy";
    const result = processConversation(conv([["user", pasted], ["assistant", "Ye summary theek nahi hai."]]));
    expect(result.validation.valid).toBe(true);
    expect(result.context.markdown).not.toMatch(/confidence\*\* — \*\*/);
    expect(result.context.warnings.some((w) => /previously generated summary/.test(w))).toBe(true);
  });

  it("understands Roman Urdu requests, results and problems", () => {
    const result = processConversation(conv([
      ["user", "Is me columns add karo 3 columns me likha jae aur 1 page ka ho paper"],
      ["assistant", "Word file ban gayi hai aur 1 page mein fit hai."],
      ["user", "Mujhe masla aa raha hai, table nahi chal raha."],
    ]));
    const categories = result.context.items.map((item) => item.category);
    expect(categories).toContain("requirement");
    expect(categories).toContain("completed_work");
    expect(categories).toContain("problem");
    expect(result.validation.valid).toBe(true);
  });

  it("keeps a list together with its 'pending tasks:' heading", () => {
    const result = processConversation(conv([
      ["assistant", "Abhi pending tasks:\n- Chrome extension test karna\n- npm run typecheck chalana"],
    ]));
    const pending = result.context.items.find((item) => item.category === "task");
    expect(pending?.text).toContain("Chrome extension test karna");
    expect(pending?.text).toContain("npm run typecheck");
    expect(result.validation.valid).toBe(true);
  });

  it("downgrades a lone assistant claim to medium confidence", () => {
    const result = processConversation(conv([["assistant", "I fixed the login bug."], ["user", "The project must support Urdu."]]));
    const done = result.context.items.find((item) => item.category === "completed_work");
    const req = result.context.items.find((item) => item.category === "requirement");
    expect(done?.confidence).toBe("medium");
    expect(req?.confidence).toBe("high");
  });
});
