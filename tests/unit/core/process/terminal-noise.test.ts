import { describe, expect, it } from "vitest";
import { normalizeConversation } from "../../../../src/core/normalize/normalize-conversation";
import { processConversation } from "../../../../src/core/process/pipeline";
import { sanitizeContent } from "../../../../src/core/process/sanitize";

const conv = (messages: [("user" | "assistant"), string][]) => normalizeConversation({
  conversationId: "t", title: null, platform: "claude",
  messages: messages.map(([role, content]) => ({ role, content })),
});

const pasted = [
  "PS D:\\AI Context Bridge> (Get-Content tests/unit/content/platform-detection.test.ts) -replace 'Perplexity identified\\.",
  "Conversation extraction is not implemented yet\\.','Perplexity identified and ready.' | Set-Content tests/unit/content/platform-detection.test.ts",
  "PS D:\\AI Context Bridge> git status --short",
  " M package.json",
  " M src/core/process/classify.ts",
  "?? scripts/",
  "PS D:\\AI Context Bridge> git diff HEAD -- src/core/summarize/markdown.ts",
  "warning: in the working copy of 'src/core/summarize/markdown.ts', LF will be replaced by CRLF",
  "diff --git a/src/core/summarize/markdown.ts b/src/core/summarize/markdown.ts",
  "index 302868d..90df132 100644",
  "--- a/src/core/summarize/markdown.ts",
  "+++ b/src/core/summarize/markdown.ts",
  "@@ -1,5 +1,6 @@",
  " import type { UniversalConversation } from \"../../shared/types/conversation\";",
  "+import { hasOverviewContent } from \"./overview\";",
  "PS D:\\AI Context Bridge> npm test",
  " ✓ tests/unit/content/platform-detection.test.ts (11 tests) 10ms",
  "stdout | tests/unit/content/gemini-adapter.test.ts > GeminiAdapter",
  "[AI Context Bridge][Gemini] {",
  "  stage: 'adapter-invoked',",
  "  isTopFrame: true,",
  "}",
  " Test Files  27 passed (27)",
  "      Tests  163 passed (163)",
  "   Duration  6.25s",
  "Ab sab theek hai, lekin ye batao ke agla step kya hai.",
].join("\n");

describe("terminal output pasted into a message", () => {
  it("is removed while the user's own sentence stays", () => {
    const out = sanitizeContent(pasted);
    expect(out.content).toBe("Ab sab theek hai, lekin ye batao ke agla step kya hai.");
    expect(out.stats.noiseLines).toBeGreaterThan(15);
  });

  it("does not create technology or completed-work items from the paste", () => {
    const result = processConversation(conv([["user", pasted], ["assistant", "Theek hai, ab Chrome mein test karein."]]));
    const texts = result.context.items.map((item) => item.text).join("\n");
    expect(texts).not.toMatch(/PS D:|git status|diff --git|Set-Content|Test Files/);
    expect(result.validation.valid).toBe(true);
    expect(result.context.warnings.some((warning) => /terminal, test-runner/.test(warning))).toBe(true);
  });

  it("removes a test-runner line even when its tick mark was lost in the copy", () => {
    const out = sanitizeContent("tests/unit/content/claude-adapter.test.ts (11 tests) 258ms\n ✓ tests/unit/content/deepseek-adapter.test.ts (8 tests) 207ms\nAb build chalata hoon.");
    expect(out.content).toBe("Ab build chalata hoon.");
  });

  it("removes vite build output", () => {
    const out = sanitizeContent("vite v6.4.6 building for production...\ntransforming...\n✓ 50 modules transformed.\n../../dist/assets/popup-C6elYRgL.css   11.99 kB │ gzip: 3.06 kB\n✓ built in 3.46s\nBuild theek chala.");
    expect(out.content).toBe("Build theek chala.");
  });

  it("keeps real error text that is not a prompt or runner line", () => {
    const out = sanitizeContent("Error: Cannot find module 'vitest'\nAssertionError: expected 1 to be 2");
    expect(out.content).toContain("Cannot find module");
    expect(out.content).toContain("AssertionError");
  });
});

describe("Roman Urdu rules and hypothetical sentences", () => {
  it("applies Roman Urdu requirement rules to the user only", () => {
    const result = processConversation(conv([
      ["user", "Mujhy 1 page ka paper chahiye."],
      ["assistant", "Is file ka naam markdown.test.ts hi rehna chahiye."],
    ]));
    const requirements = result.context.items.filter((item) => item.category === "requirement");
    expect(requirements.map((item) => item.originRole)).toEqual(["user"]);
  });

  it("does not report 'if a test fails' from the assistant as a problem", () => {
    const result = processConversation(conv([
      ["assistant", "Agar koi test phir bhi fail ho, to uska output bhej dein."],
      ["user", "Test fail ho gaya, error aa gaya."],
    ]));
    const problems = result.context.items.filter((item) => item.category === "problem");
    expect(problems.some((item) => item.originRole === "assistant")).toBe(false);
    expect(problems.some((item) => item.originRole === "user")).toBe(true);
  });
});


describe("assistant thinking label", () => {
  it("is dropped from the start of an assistant message but not from a user message", () => {
    const result = processConversation(conv([
      ["user", "Adding terminal filters\n\nUser ka apna jumla yahan hai."],
      ["assistant", "Adding terminal filters for Vite build output\n\nVite ka build output ab filter hota hai."],
    ]));
    const texts = result.context.items.map((item) => item.text).join("\n");
    expect(texts).not.toContain("Adding terminal filters for Vite build output");
    expect(result.context.markdown).toContain("Vite ka build output ab filter hota hai.");
  });
});


describe("Roman Urdu 'baqi'", () => {
  it("is a pending task only when it says work is left, not for 'the rest'", () => {
    const result = processConversation(conv([
      ["assistant", "Extraction theek ho gaya, ab sirf chhote masle baqi hain."],
      ["assistant", "Ek kaam baqi hai: Chrome mein test karna."],
    ]));
    const tasks = result.context.items.filter((item) => item.category === "task").map((item) => item.text);
    expect(tasks.some((text) => text.includes("chhote masle baqi hain"))).toBe(false);
    expect(tasks.some((text) => text.includes("kaam baqi hai"))).toBe(true);
  });
});

describe("ChatGPT source links and pasted package lists", () => {
  it("drops tracking URLs but keeps the sentence and the link text", () => {
    const out = sanitizeContent([
      "Supabase ke docs dekho [Supabase Docs](https://supabase.com/docs?utm_source=chatgpt.com) aur phir login karo.",
      "(https://devpost.com/software/medha-ai?utm_source=chatgpt.com)",
      "Next step: backend run karo (https://example.com/a?utm_source=chatgpt.com).",
    ].join("\n"));
    expect(out.content).not.toContain("utm_source");
    expect(out.content).toContain("Supabase ke docs dekho Supabase Docs aur phir login karo.");
    expect(out.content).toContain("Next step: backend run karo");
    expect(out.content).not.toContain("devpost");
  });

  it("removes a pasted requirements list but not a normal short list in a sentence", () => {
    const pasted = ["Ye requirements.txt hai:", "fastapi==0.141.1", "python-jose==3.5.0", "python-dotenv==1.2.3", "uvicorn==0.30.0", "python-multipart==0.0.32", "Isme kya missing hai?"].join("\n");
    const out = sanitizeContent(pasted);
    expect(out.content).toBe("Ye requirements.txt hai:\nIsme kya missing hai?");
    expect(sanitizeContent("haan\nnahi\nthik hai").content).toBe("haan\nnahi\nthik hai");
  });

  it("treats the ChatGPT wording of the generic notice as noise in a pasted summary", () => {
    const out = sanitizeContent("- Only messages currently rendered on this page were extracted. Full conversation completeness could not be verified.\nAb kya karun?");
    expect(out.content).toBe("Ab kya karun?");
  });
});

describe("questions, instructions and feature descriptions", () => {
  it("does not turn questions into requirements or next steps", () => {
    const result = processConversation(conv([
      ["user", "is ka kia karo"],
      ["user", "ye btao ke ye kis folder se run karo"],
      ["user", "Mujhy 1 page ka paper chahiye."],
      ["assistant", "Ab hum kahan se continue karenge?"],
      ["assistant", "Next step: pehle backend ko run karte hain."],
    ]));
    const requirements = result.context.items.filter((item) => item.category === "requirement").map((item) => item.text);
    expect(requirements).toEqual(["Mujhy 1 page ka paper chahiye."]);
    const steps = result.context.items.filter((item) => item.category === "next_step").map((item) => item.text);
    expect(steps.some((text) => text.includes("kahan se continue"))).toBe(false);
    expect(steps.some((text) => text.includes("pehle backend ko run"))).toBe(true);
  });

  it("does not report step-by-step instructions as decisions or feature lists as progress", () => {
    const result = processConversation(conv([
      ["assistant", "Networking step mein 'Select existing virtual cloud network' choose karein."],
      ["assistant", "Change status to In Progress or Resolved."],
      ["assistant", "View total, pending and resolved complaints."],
      ["assistant", "Maine backend project ready kar diya hai."],
    ]));
    const decisions = result.context.items.filter((item) => item.category === "decision");
    expect(decisions).toHaveLength(0);
    const texts = result.context.items.filter((item) => item.category === "completed_work" || item.category === "task").map((item) => item.text);
    expect(texts.some((text) => text.startsWith("Change status"))).toBe(false);
    expect(texts.some((text) => text.startsWith("View total"))).toBe(false);
    expect(texts.some((text) => text.includes("backend project ready kar diya"))).toBe(true);
  });
});
