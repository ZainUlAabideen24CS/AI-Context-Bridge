// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { ClaudeAdapter } from "../../../src/content/adapters/claude-adapter";
import { normalizeConversation } from "../../../src/core/normalize/normalize-conversation";
import { validateConversation } from "../../../src/core/validate/validate-conversation";

const adapter = new ClaudeAdapter();
const PAGE_URL = "https://claude.ai/chat/claude-conversation-1";

function userTurn(content: string, id: number): string {
  return `
    <div data-turn-key="turn-${id}">
      <div data-testid="user-message" class="user-message-body">
        <div class="user-message-body"><div data-testid="user-message"><p>${content}</p></div></div>
        <button data-testid="user-message">Feedback control</button>
        <time>private time</time>
      </div>
    </div>`;
}

function assistantTurn(content: string, id: number): string {
  return `
    <div data-testid="assistant-message" data-turn-key="assistant-${id}">
      ${content}
      <div role="toolbar"><button>Helpful</button><span>Feedback label</span></div>
      <button data-testid="copy-response">Copy response</button>
    </div>`;
}

function page(feedContent: string): void {
  document.title = "Test conversation | Claude";
  document.body.innerHTML = `
    <aside><button><span class="user">Sidebar label</span></button></aside>
    <main>
      <div role="feed">${feedContent}</div>
      <div data-chat-input-container><div class="message user"><p>Composer draft</p></div></div>
      <div data-testid="response"></div>
    </main>`;
}

beforeEach(() => {
  document.body.innerHTML = "";
  document.title = "Claude";
});

describe("ClaudeAdapter", () => {
  it("extracts three user and three assistant messages in UAUAUA DOM order", () => {
    page([
      userTurn("Question one", 1), assistantTurn("<p>Answer one</p>", 1),
      userTurn("Question two", 2), assistantTurn("<p>Answer two</p>", 2),
      userTurn("Question three", 3), assistantTurn("<p>Answer three</p>", 3),
    ].join(""));

    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.platform).toBe("claude");
    expect(result.conversation.conversationId).toBe("claude-conversation-1");
    expect(result.conversation.title).toBe("Test conversation");
    expect(result.conversation.messages).toHaveLength(6);
    expect(result.conversation.messages.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
    expect(result.conversation.messages.map((message) => message.content)).toEqual([
      "Question one", "Answer one", "Question two", "Answer two", "Question three", "Answer three",
    ]);
    const { conversation: validatedConversation } = validateConversation(normalizeConversation(result.conversation));
    expect(validatedConversation.messages).toHaveLength(6);
    expect(validatedConversation.messages.map((message) => message.role)).toEqual([
      "user", "assistant", "user", "assistant", "user", "assistant",
    ]);
    expect(result.diagnostics).toEqual({
      transcriptContainerCount: 1,
      userRootCandidateCount: 6,
      assistantRootCandidateCount: 3,
      selectedMessageRootCount: 6,
      userContentRegionCount: 3,
      assistantContentRegionCount: 3,
      nonEmptySerializedMessageCount: 6,
      extractionErrors: [],
    });
  });

  it("selects div user-message roots once and excludes nested candidates, matching buttons, and controls", () => {
    page(userTurn("Only once", 1));
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toHaveLength(1);
    expect(result.conversation.messages[0]?.content).toBe("Only once");
    expect(result.conversation.messages[0]?.content).not.toContain("Copy");
    expect(result.conversation.messages[0]?.content).not.toContain("private time");
  });

  it("does not emit nested assistant candidates or duplicate markdown content", () => {
    page(`<div data-testid="assistant-message"><div data-testid="assistant-message"><p>Visible answer</p></div></div>`);
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toHaveLength(1);
    expect(result.conversation.messages[0]?.content).toBe("Visible answer");
    expect(result.conversation.messages[0]?.content.match(/Visible answer/g)).toHaveLength(1);
  });

  it("preserves paragraphs, headings, lists, links, inline code, and fenced code once", () => {
    page(assistantTurn(`
      <h2>Heading</h2><h3>Subheading</h3><p>First paragraph</p><p>Read <a href="https://example.com/docs">the docs</a> and <code>inline()</code>.</p>
      <ul><li>One</li><li>Two</li></ul>
      <pre><code class="language-ts">const result = 42;</code></pre>`, 1));
    const content = adapter.extract(document, PAGE_URL).conversation.messages[0]!.content;

    expect(content).toContain("## Heading");
    expect(content).toContain("### Subheading");
    expect(content).toContain("First paragraph");
    expect(content).toContain("[the docs](https://example.com/docs)");
    expect(content).toContain("`inline()`");
    expect(content).toContain("- One\n- Two");
    expect(content).toContain("```ts\nconst result = 42;\n```");
    expect(content.match(/const result = 42;/g)).toHaveLength(1);
  });

  it("retains identical text from separate turns through shared validation", () => {
    page(`${userTurn("Same question", 1)}${userTurn("Same question", 2)}`);
    const extracted = adapter.extract(document, PAGE_URL).conversation;
    const normalized = normalizeConversation(extracted);
    const { conversation, validation } = validateConversation(normalized);

    expect(conversation.messages).toHaveLength(2);
    expect(conversation.messages[0]?.message_id).not.toBe(conversation.messages[1]?.message_id);
    expect(validation.duplicateMessageCount).toBe(1);
    expect(validation.warnings.join(" ")).toContain("detected and retained");
  });

  it("excludes composer, sidebar controls, and the empty response placeholder", () => {
    page(`${userTurn("Actual message", 1)}<div data-testid="response">Placeholder</div>`);
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toHaveLength(1);
    expect(result.conversation.messages[0]?.content).toBe("Actual message");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Sidebar");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Composer");
    expect(JSON.stringify(result.conversation.messages)).not.toContain("Placeholder");
  });

  it("returns a warning and no messages when the transcript feed is missing", () => {
    document.body.innerHTML = `<main>${userTurn("Outside feed", 1)}</main>`;
    const result = adapter.extract(document, PAGE_URL);
    expect(result.conversation.messages).toEqual([]);
    expect(result.warnings.join(" ")).toContain("[role=feed] was not found");
    expect(result.diagnostics).toMatchObject({
      transcriptContainerCount: 0,
      userRootCandidateCount: 0,
      assistantRootCandidateCount: 0,
      selectedMessageRootCount: 0,
      nonEmptySerializedMessageCount: 0,
      extractionErrors: ["transcript-feed-not-found"],
    });
  });

  it("handles malformed and control-only roots without throwing; shared validation removes empties", () => {
    page(`<div data-testid="user-message"><button>Only controls</button><time>timestamp</time></div>
      <div data-testid="assistant-message"><div role="toolbar"><button>Feedback</button><span aria-hidden="true">hidden label</span></div></div>`);
    const extracted = adapter.extract(document, PAGE_URL);
    expect(extracted.conversation.messages).toHaveLength(2);
    expect(extracted.conversation.messages.every((message) => message.content === "")).toBe(true);
    const normalized = normalizeConversation(extracted.conversation);
    const validated = validateConversation(normalized);
    expect(validated.conversation.messages).toEqual([]);
    expect(validated.validation.emptyMessageCount).toBe(2);
  });

  it("does not invent message IDs or timestamps when the diagnostic has not verified them", () => {
    page(`${userTurn("Message", 1)}${assistantTurn("<p>Reply</p>", 1)}`);
    const messages = adapter.extract(document, PAGE_URL).conversation.messages;
    expect(messages.every((message) => message.sourceId === null && message.timestamp === null)).toBe(true);
    const normalized = normalizeConversation(adapter.extract(document, PAGE_URL).conversation);
    expect(normalized.platform).toBe("claude");
    expect(normalized.messages.every((message) => message.message_id.startsWith("msg_"))).toBe(true);
    expect(normalized.messages.every((message) => message.platform === "claude")).toBe(true);
  });

  it("matches only the approved Claude hostname", () => {
    expect(adapter.matches(new URL("https://claude.ai/chat/123"))).toBe(true);
    expect(adapter.matches(new URL("https://claude.ai.example.test/chat/123"))).toBe(false);
  });
});

describe("ClaudeAdapter attachments", () => {
  it("adds an [Attached: …] line for file chips in the user's turn", async () => {
    const { ClaudeAdapter } = await import("../../../src/content/adapters/claude-adapter");
    document.body.innerHTML = `
      <div role="feed">
        <div>
          <div data-testid="file-thumbnail" aria-label="Word_test.pdf"></div>
          <div data-testid="user-message">Isi tarah ka paper bna do</div>
        </div>
        <div><div data-testid="assistant-message"><p>Theek hai.</p></div></div>
      </div>`;
    const result = new ClaudeAdapter().extract(document, "https://claude.ai/chat/abc");
    expect(result.conversation.messages[0]?.content).toBe("[Attached: Word_test.pdf]\n\nIsi tarah ka paper bna do");
    expect(result.conversation.messages[1]?.content).not.toContain("Attached");
  });
});

describe("ClaudeAdapter tables", () => {
  it("keeps table cells separated instead of gluing them together", async () => {
    const { ClaudeAdapter } = await import("../../../src/content/adapters/claude-adapter");
    document.body.innerHTML = `
      <div role="feed">
        <div><div data-testid="user-message">Check kaise karun?</div></div>
        <div><div data-testid="assistant-message"><table><thead><tr><th>Check</th><th>Sahi result</th></tr></thead>
          <tbody><tr><td>Label</td><td>Duhrav nahi</td></tr></tbody></table></div></div>
      </div>`;
    const result = new ClaudeAdapter().extract(document, "https://claude.ai/chat/abc");
    expect(result.conversation.messages[1]?.content).toBe("Check | Sahi result\nLabel | Duhrav nahi");
  });
});
