// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { PerplexityAdapter } from "../../../src/content/adapters/perplexity-adapter";

const URL_ = "https://www.perplexity.ai/search/naya-pay-card-abc";

describe("PerplexityAdapter", () => {
  beforeEach(() => {
    document.title = "Naya Pay card for Oracle - Perplexity";
    document.body.innerHTML = `
      <nav><a href="/library">Library</a></nav>
      <main>
        <div class="scrollable-container">
          <div class="group/user-bubble relative"><span>Kia Naya Pay card Oracle par chalega?</span></div>
          <div class="group/final-text">
            <div class="prose">
              <h2>Short answer</h2>
              <p>Haan, lekin <strong>international payments</strong> on karni hongi.</p>
              <ul><li>Card settings kholein</li><li>Online payments on karein</li></ul>
              <pre><code class="language-bash">npm run build</code></pre>
              <p>Dekhein <a href="https://docs.example.com/cards">official docs</a>.</p>
              <button>Copy</button>
            </div>
          </div>
          <div class="group/user-bubble"><span>is ka free trial kitna hota hai</span></div>
          <div class="group/final-text"><div class="prose"><p>Trial 30 din ka hota hai.</p></div></div>
        </div>
      </main>`;
  });

  it("recognises Perplexity pages only", () => {
    const adapter = new PerplexityAdapter();
    expect(adapter.matches(new URL("https://www.perplexity.ai/search/x"))).toBe(true);
    expect(adapter.matches(new URL("https://perplexity.ai/"))).toBe(true);
    expect(adapter.matches(new URL("https://perplexity.ai.attacker.test/"))).toBe(false);
    expect(adapter.matches(new URL("http://www.perplexity.ai/"))).toBe(false);
  });

  it("extracts questions and answers in page order with their roles", () => {
    const result = new PerplexityAdapter().extract(document, URL_);
    const messages = result.conversation.messages;
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(messages[0]?.content).toBe("Kia Naya Pay card Oracle par chalega?");
    expect(messages[3]?.content).toBe("Trial 30 din ka hota hai.");
    expect(result.conversation.platform).toBe("perplexity");
    expect(result.conversation.title).toBe("Naya Pay card for Oracle");
  });

  it("keeps headings, lists, code and links in the answer and leaves buttons out", () => {
    const answer = new PerplexityAdapter().extract(document, URL_).conversation.messages[1]?.content ?? "";
    expect(answer).toContain("## Short answer");
    expect(answer).toContain("- Card settings kholein");
    expect(answer).toContain("```bash\nnpm run build\n```");
    expect(answer).toContain("[official docs](https://docs.example.com/cards)");
    expect(answer).not.toContain("Copy");
  });

  it("warns instead of failing when the page layout is not found", () => {
    document.body.innerHTML = "<main><p>Something else</p></main>";
    const result = new PerplexityAdapter().extract(document, URL_);
    expect(result.conversation.messages).toHaveLength(0);
    expect(result.warnings.join(" ")).toMatch(/No user messages|No assistant messages/);
  });
});
