// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest";
import { GeminiAdapter } from "../../../src/content/adapters/gemini-adapter";
import { AdapterRegistry } from "../../../src/content/adapters/registry";
import { normalizeConversation } from "../../../src/core/normalize/normalize-conversation";
import { validateConversation } from "../../../src/core/validate/validate-conversation";

const adapter = new GeminiAdapter();
const PAGE_URL = "https://gemini.google.com/app/gemini-conversation-1";

function userMessage(content: string, extra = ""): string {
  return `<user-query ${extra}><user-query-content>${content}<button>Copy</button></user-query-content></user-query>`;
}

function assistantMessage(content: string, extra = ""): string {
  return `<model-response ${extra}><div class="model-response-content"><message-content><response-element>${content}</response-element></message-content></div><div role="toolbar"><button>Feedback</button><span>Toolbar label</span></div></model-response>`;
}

function page(content: string): void {
  document.title = "Gemini test conversation | Gemini";
  document.body.innerHTML = `<aside>${userMessage("Sidebar message")}</aside>
    <main class="chat"><infinite-scroller>${content}</infinite-scroller><div contenteditable="true">Composer draft</div></main>`;
}

beforeEach(() => {
  document.body.innerHTML = "";
  document.title = "Gemini";
});

describe("GeminiAdapter", () => {
  it("extracts three user and three assistant roots in DOM order", () => {
    page([
      userMessage("Question one"), assistantMessage("<p>Answer one</p>"),
      userMessage("Question two"), assistantMessage("<p>Answer two</p>"),
      userMessage("Question three"), assistantMessage("<p>Answer three</p>"),
    ].join(""));

    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.platform).toBe("gemini");
    expect(result.conversation.conversationId).toBe("gemini-conversation-1");
    expect(result.conversation.title).toBe("Gemini test conversation");
    expect(result.conversation.messages).toHaveLength(6);
    expect(result.conversation.messages.map(({ role }) => role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
    expect(result.conversation.messages.map(({ content }) => content)).toEqual([
      "Question one", "Answer one", "Question two", "Answer two", "Question three", "Answer three",
    ]);
    expect(result.diagnostics).toMatchObject({
      transcriptContainerCount: 1,
      userRootCandidateCount: 3,
      assistantRootCandidateCount: 3,
      selectedMessageRootCount: 6,
      userContentRegionCount: 3,
      assistantContentRegionCount: 3,
      nonEmptySerializedMessageCount: 6,
    });
  });

  it("logs structural stage counters only, without conversation content", () => {
    page(`${userMessage("PRIVATE USER CONTENT")}${assistantMessage("<p>PRIVATE ASSISTANT CONTENT</p>")}`);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      adapter.extract(document, PAGE_URL);
      const output = JSON.stringify(info.mock.calls);
      expect(output).toContain("adapter-invoked");
      expect(output).toContain("conversation-root");
      expect(output).toContain("conversation-scope");
      expect(output).toContain("message-root-candidates");
      expect(output).toContain("message-roots-selected");
      expect(output).toContain("scroller-candidates");
      expect(output).toContain("scroller-candidate");
      expect(output).toContain("messages-serialized");
      expect(output).toContain("messages-extracted");
      expect(output).toContain("userQueryRootCount");
      expect(output).toContain("modelResponseRootCount");
      expect(output).not.toContain("PRIVATE USER CONTENT");
      expect(output).not.toContain("PRIVATE ASSISTANT CONTENT");
    } finally {
      info.mockRestore();
    }
  });

  it("uses outer message roots and keeps nested response elements inside one assistant message", () => {
    page(`<user-query><div class="outer"><user-query-content>Nested question</user-query-content><user-query>Nested duplicate</user-query></div></user-query>
      <model-response><div class="model-response-content"><message-content><response-element><p>Response once</p><response-element>Nested duplicate</response-element></response-element></message-content></div></model-response>`);
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toHaveLength(2);
    expect(result.conversation.messages[0]?.content).toBe("Nested question");
    expect(result.conversation.messages[1]?.content).toBe("Response once\nNested duplicate");
    expect(result.conversation.messages[1]?.content.match(/Nested duplicate/g)).toHaveLength(1);
  });

  it("preserves headings, paragraphs, lists, links, inline code, and fenced code blocks", () => {
    page(assistantMessage(`
      <h2>Heading</h2><p>Text with <a href="https://example.com/docs">a link</a> and <code>inline()</code>.</p>
      <ul><li>First</li><li>Second</li></ul>
      <pre><code class="language-ts">const value = 42;</code></pre>`));
    const content = adapter.extract(document, PAGE_URL).conversation.messages[0]!.content;
    expect(content).toContain("## Heading");
    expect(content).toContain("[a link](https://example.com/docs)");
    expect(content).toContain("`inline()`");
    expect(content).toContain("- First\n- Second");
    expect(content).toContain("```ts\nconst value = 42;\n```");
    expect(content.match(/const value = 42;/g)).toHaveLength(1);
  });

  it("does not infer roles from alternating order and retains identical separate turns", () => {
    page(`${assistantMessage("Same text")}${assistantMessage("Same text")}${userMessage("Same text")}`);
    const extracted = adapter.extract(document, PAGE_URL).conversation;
    expect(extracted.messages.map(({ role }) => role)).toEqual(["assistant", "assistant", "user"]);
    const validated = validateConversation(normalizeConversation(extracted));
    expect(validated.conversation.messages).toHaveLength(3);
    expect(validated.validation.duplicateMessageCount).toBe(1);
  });

  it("excludes roots outside main.chat and toolbar/composer content", () => {
    page(`${userMessage("Visible")}${assistantMessage("<p>Answer</p>")}`);
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toHaveLength(2);
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Sidebar");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Copy");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Toolbar");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Composer");
  });

  it("chooses the populated second scroller when the first scroller is empty", () => {
    document.body.innerHTML = `<infinite-scroller></infinite-scroller>
      <infinite-scroller>${userMessage("Question")}${assistantMessage("<p>Answer</p>")}</infinite-scroller>`;
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      const result = adapter.extract(document, PAGE_URL);
      expect(result.conversation.messages.map(({ content }) => content)).toEqual(["Question", "Answer"]);
      const scopeLog = info.mock.calls.map((call) => call[1] as Record<string, unknown>)
        .find((entry) => entry.stage === "conversation-scope");
      expect(scopeLog).toMatchObject({ candidateScrollerCount: 2, selectedScrollerIndex: 2, selectedUserQueryRootCount: 1, selectedModelResponseRootCount: 1 });
    } finally {
      info.mockRestore();
    }
  });

  it("selects the only populated scroller when one candidate exists", () => {
    document.body.innerHTML = `<infinite-scroller>${userMessage("Question")}${assistantMessage("<p>Answer</p>")}</infinite-scroller>`;
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages.map(({ role }) => role)).toEqual(["user", "assistant"]);
    expect(result.conversation.messages).toHaveLength(2);
  });

  it("falls back safely when scrollers exist but none contains messages", () => {
    document.body.innerHTML = `<main class="chat"><infinite-scroller></infinite-scroller><infinite-scroller></infinite-scroller></main>`;
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toEqual([]);
    expect(result.warnings.some((warning) => warning.includes("No infinite-scroller contained recognized message roots"))).toBe(true);
  });

  it("selects the scroller with the highest recognized root count among multiple candidates", () => {
    document.body.innerHTML = `<main class="chat">
      <infinite-scroller>${userMessage("Unrelated")}</infinite-scroller>
      <infinite-scroller>${userMessage("Question one")}${assistantMessage("<p>Answer one</p>")}${userMessage("Question two")}</infinite-scroller>
    </main>`;
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      const result = adapter.extract(document, PAGE_URL);
      expect(result.conversation.messages.map(({ content }) => content)).toEqual(["Question one", "Answer one", "Question two"]);
      const scopeLog = info.mock.calls.map((call) => call[1] as Record<string, unknown>)
        .find((entry) => entry.stage === "conversation-scope");
      expect(scopeLog).toMatchObject({ candidateScrollerCount: 2, selectedScrollerIndex: 2, selectedUserQueryRootCount: 2, selectedModelResponseRootCount: 1 });
    } finally {
      info.mockRestore();
    }
  });

  it("handles empty roots and missing boundaries safely with warnings", () => {
    page(`${userMessage("")}${assistantMessage("")}`);
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toHaveLength(2);
    expect(result.conversation.messages.every(({ content }) => content === "")).toBe(true);
    expect(result.warnings.some((warning) => warning.includes("no serializable content"))).toBe(true);
    expect(validateConversation(normalizeConversation(result.conversation)).validation.emptyMessageCount).toBe(2);

    document.body.innerHTML = `<user-query><user-query-content>Outside conversation</user-query-content></user-query>`;
    const missing = adapter.extract(document, PAGE_URL);
    expect(missing.conversation.messages).toEqual([]);
    expect(missing.warnings.some((warning) => warning.includes("No populated Gemini infinite-scroller or main.chat fallback"))).toBe(true);
  });

  it("preserves native message IDs and valid timestamps when available", () => {
    page(`<user-query data-message-id="user-1"><user-query-content>Question<time datetime="2026-11-28T08:00:00Z"></time></user-query-content></user-query>`);
    const message = adapter.extract(document, PAGE_URL).conversation.messages[0];
    expect(message?.sourceId).toBe("user-1");
    expect(message?.timestamp).toBe("2026-11-28T08:00:00.000Z");
  });

  it("matches and registers only the Gemini hostname", () => {
    expect(adapter.matches(new URL("https://gemini.google.com/app/123"))).toBe(true);
    expect(adapter.matches(new URL("http://gemini.google.com/app/123"))).toBe(false);
    expect(adapter.matches(new URL("https://gemini.google.com.evil.test/app/123"))).toBe(false);
    const registry = new AdapterRegistry([adapter]);
    expect(registry.findByUrl(PAGE_URL)?.platform).toBe("gemini");
    expect(registry.findByPlatform("gemini")).toBe(adapter);
  });
});
