import { describe, expect, it } from "vitest";
import { detectPlatform } from "../../../src/content/platform-detection";

describe("detectPlatform", () => {
  it.each([
    ["https://chatgpt.com/c/abc", "chatgpt", "ChatGPT identified and ready for conversation extraction."],
    ["https://claude.ai/chat/abc", "claude", "Claude identified and ready for conversation extraction."],
    ["https://gemini.google.com/app", "gemini", "Gemini identified. Conversation extraction is not implemented yet."],
    ["https://chat.deepseek.com/", "deepseek", "DeepSeek identified. Conversation extraction is not implemented yet."],
    ["https://perplexity.ai/", "perplexity", "Perplexity identified and ready for conversation extraction."],
    ["https://www.perplexity.ai/", "perplexity", "Perplexity identified and ready for conversation extraction."],
    ["https://perplexity.ai/search/example-conversation", "perplexity", "Perplexity identified and ready for conversation extraction."],
    ["https://www.perplexity.ai/search/example-conversation", "perplexity", "Perplexity identified and ready for conversation extraction."],
    ["https://copilot.microsoft.com/", "copilot", "Microsoft Copilot identified. Conversation extraction is not implemented yet."],
  ])("identifies supported platform for %s", (url, platform, message) => {
    expect(detectPlatform(url, "Test page")).toMatchObject({
      platform,
      supported: true,
      message,
      pageUrl: url,
    });
  });

  it("reports unsupported websites without claiming identification", () => {
    expect(detectPlatform("https://claude.ai.example.org/chat", "Spoof page")).toMatchObject({
      platform: null,
      supported: false,
      message: "This page is not one of the supported AI platforms.",
    });
  });

  it("handles malformed page addresses", () => {
    expect(detectPlatform("not a url", "Broken page")).toMatchObject({
      platform: null,
      supported: false,
      message: "This page address could not be recognized.",
    });
  });
});
