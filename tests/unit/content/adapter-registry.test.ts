import { describe, expect, it } from "vitest";
import { AdapterRegistry } from "../../../src/content/adapters/registry";
import { ChatGptAdapter } from "../../../src/content/adapters/chatgpt-adapter";
import { ClaudeAdapter } from "../../../src/content/adapters/claude-adapter";

describe("AdapterRegistry", () => {
  it("selects the matching ChatGPT adapter and rejects malformed or unsupported URLs", () => {
    const registry = new AdapterRegistry([new ChatGptAdapter(), new ClaudeAdapter()]);
    expect(registry.findByUrl("https://chatgpt.com/c/123")?.platform).toBe("chatgpt");
    expect(registry.findByUrl("https://claude.ai/chat/123")?.platform).toBe("claude");
    expect(registry.findByPlatform("claude")?.platform).toBe("claude");
    expect(registry.findByUrl("not a url")).toBeNull();
    expect(registry.findByUrl("https://example.com")).toBeNull();
  });

  it("rejects duplicate platform registrations", () => {
    expect(() => new AdapterRegistry([new ChatGptAdapter(), new ChatGptAdapter()])).toThrow("registered more than once");
  });
});
