import { describe, expect, it } from "vitest";
import { platformForHostname } from "../../../src/shared/platform-matching";

describe("platformForHostname", () => {
  it.each([
    ["chatgpt.com", "chatgpt"],
    ["chat.openai.com", "chatgpt"],
    ["claude.ai", "claude"],
    ["gemini.google.com", "gemini"],
    ["chat.deepseek.com", "deepseek"],
    ["perplexity.ai", "perplexity"],
    ["www.perplexity.ai", "perplexity"],
    ["copilot.microsoft.com", "copilot"],
  ])("identifies %s as %s", (hostname, expected) => {
    expect(platformForHostname(hostname)).toBe(expected);
  });

  it("allows explicitly supported ChatGPT subdomains only", () => {
    expect(platformForHostname("labs.chatgpt.com")).toBe("chatgpt");
    expect(platformForHostname("CHATGPT.COM.")).toBe("chatgpt");
    expect(platformForHostname("evilchatgpt.com")).toBeNull();
    expect(platformForHostname("chatgpt.com.example.org")).toBeNull();
  });

  it.each([
    "claude.ai.example.org",
    "sub.claude.ai",
    "gemini.google.com.evil.test",
    "deepseek.com",
    "perplexity.ai.attacker.test",
    "www.perplexity.ai.attacker.test",
    "copilot.microsoft.com.example",
    "example.com",
  ])("rejects unsupported or lookalike hostname %s", (hostname) => {
    expect(platformForHostname(hostname)).toBeNull();
  });
});
