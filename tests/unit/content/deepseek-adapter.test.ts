// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { DeepSeekAdapter } from "../../../src/content/adapters/deepseek-adapter";
import { AdapterRegistry } from "../../../src/content/adapters/registry";
import { normalizeConversation } from "../../../src/core/normalize/normalize-conversation";
import { validateConversation } from "../../../src/core/validate/validate-conversation";

const adapter = new DeepSeekAdapter();
const PAGE_URL = "https://chat.deepseek.com/a/chat/deepseek-conversation-1";

function userMessage(content: string, extra = ""): string {
  return `<div class="d29f3d7d ds-message _63c77b1" ${extra}>${content}<button data-testid="copy-user">Copy</button></div>`;
}

function assistantMessage(content: string, extra = ""): string {
  return `<div class="ds-message _63c77b1" ${extra}><div class="ds-markdown ds-assistant-message-main-content">${content}</div><div role="toolbar"><button>Helpful</button><span>Feedback label</span></div><button data-testid="copy-response">Copy response</button></div>`;
}

function page(content: string): void {
  document.title = "Test conversation | DeepSeek";
  document.body.innerHTML = `<aside><div class="ds-message d29f3d7d">Sidebar item</div></aside>
    <main>${content}<div contenteditable="true"><div class="d29f3d7d ds-message">Composer draft</div></div></main>`;
}

beforeEach(() => {
  document.body.innerHTML = "";
  document.title = "DeepSeek";
});

describe("DeepSeekAdapter", () => {
  it("extracts three user and assistant messages in chronological DOM order", () => {
    page([
      userMessage("Question one"), assistantMessage("<p>Answer one</p>"),
      userMessage("Question two"), assistantMessage("<p>Answer two</p>"),
      userMessage("Question three"), assistantMessage("<p>Answer three</p>"),
    ].join(""));

    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.platform).toBe("deepseek");
    expect(result.conversation.conversationId).toBe("deepseek-conversation-1");
    expect(result.conversation.title).toBe("Test conversation");
    expect(result.conversation.messages).toHaveLength(6);
    expect(result.conversation.messages.map(({ role }) => role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
    expect(result.conversation.messages.map(({ content }) => content)).toEqual([
      "Question one", "Answer one", "Question two", "Answer two", "Question three", "Answer three",
    ]);
  });

  it("preserves headings, paragraphs, lists, links, inline code, and code blocks once", () => {
    page(assistantMessage(`
      <h2>Heading</h2><p>Paragraph with <a href="https://example.com/docs">a link</a> and <code>inline()</code>.</p>
      <ul><li>First</li><li>Second</li></ul>
      <div class="md-code-block"><pre><code class="language-ts">const answer = 42;</code></pre><button>Copy code</button></div>`));

    const content = adapter.extract(document, PAGE_URL).conversation.messages[0]!.content;
    expect(content).toContain("## Heading");
    expect(content).toContain("Paragraph with [a link](https://example.com/docs) and `inline()`.");
    expect(content).toContain("- First\n- Second");
    expect(content).toContain("```ts\nconst answer = 42;\n```");
    expect(content.match(/const answer = 42;/g)).toHaveLength(1);
    expect(content).not.toContain("Copy code");
    expect(content).not.toContain("Helpful");
  });

  it("uses structural role signals rather than alternating order", () => {
    page(`${assistantMessage("<p>First in DOM</p>")}${userMessage("Second in DOM")}`);
    const messages = adapter.extract(document, PAGE_URL).conversation.messages;
    expect(messages.map(({ role }) => role)).toEqual(["assistant", "user"]);
    expect(messages.map(({ content }) => content)).toEqual(["First in DOM", "Second in DOM"]);
  });

  it("emits one message for nested matching roots and keeps identical text in separate turns", () => {
    page(`${userMessage(`<div class="d29f3d7d ds-message _63c77b1">Repeated</div>`)}${userMessage("Repeated")}`);
    const extracted = adapter.extract(document, PAGE_URL).conversation;
    expect(extracted.messages).toHaveLength(2);
    expect(extracted.messages.map(({ content }) => content)).toEqual(["Repeated", "Repeated"]);
    const { conversation, validation } = validateConversation(normalizeConversation(extracted));
    expect(conversation.messages).toHaveLength(2);
    expect(conversation.messages[0]?.message_id).not.toBe(conversation.messages[1]?.message_id);
    expect(validation.duplicateMessageCount).toBe(1);
  });

  it("excludes sidebar and composer candidates, buttons, toolbars, and empty messages", () => {
    page(`${userMessage("Visible")}${userMessage("<button>Only button</button>")}${assistantMessage("")}`);
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toHaveLength(3);
    expect(result.conversation.messages.map(({ content }) => content)).toEqual(["Visible", "", ""]);
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Sidebar");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Composer");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Copy");
    expect(result.warnings.some((warning) => warning.includes("produced no serializable content"))).toBe(true);
    const validated = validateConversation(normalizeConversation(result.conversation));
    expect(validated.conversation.messages).toHaveLength(1);
    expect(validated.validation.emptyMessageCount).toBe(2);
  });

  it("preserves verified native IDs and valid timestamps and leaves unavailable metadata null", () => {
    page(`${userMessage("With metadata", `data-message-id="native-1"`)}
      ${assistantMessage(`<p>Reply</p><time datetime="2026-11-28T08:00:00Z"></time>`)}`);
    const messages = adapter.extract(document, PAGE_URL).conversation.messages;
    expect(messages[0]?.sourceId).toBe("native-1");
    expect(messages[0]?.timestamp).toBeNull();
    expect(messages[1]?.sourceId).toBeNull();
    expect(messages[1]?.timestamp).toBe("2026-11-28T08:00:00.000Z");
  });

  it("warns when role markers are missing instead of guessing from order", () => {
    page(`<div class="ds-message _63c77b1"><p>Unclassified message</p></div>`);
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toEqual([]);
    expect(result.warnings.some((warning) => warning.includes("No user messages matching"))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes("No assistant messages containing"))).toBe(true);
  });

  it("matches only HTTPS chat.deepseek.com and registers under the DeepSeek platform", () => {
    expect(adapter.matches(new URL("https://chat.deepseek.com/a/chat/123"))).toBe(true);
    expect(adapter.matches(new URL("http://chat.deepseek.com/a/chat/123"))).toBe(false);
    expect(adapter.matches(new URL("https://deepseek.com/chat/123"))).toBe(false);
    const registry = new AdapterRegistry([adapter]);
    expect(registry.findByUrl(PAGE_URL)?.platform).toBe("deepseek");
    expect(registry.findByPlatform("deepseek")).toBe(adapter);
  });
});
