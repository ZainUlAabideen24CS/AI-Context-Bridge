// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { inspectClaudeAdapterStructure } from "../../../../src/core/diagnostics/claude-adapter-inspector";

describe("inspectClaudeAdapterStructure", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("reports the verified div user-message selector and candidate hierarchy without content", () => {
    document.body.innerHTML = `
      <main><div role="feed">
        <div data-testid="user-message" class="user-message-body dynamic-id-xyz">
          <div class="user-query-content"><p>PRIVATE USER TEXT</p></div>
          <button data-testid="user-message">COMPOSER SECRET</button>
        </div>
      </div><div data-chat-input-container><div data-testid="user-message">COMPOSER SECRET</div></div></main>`;

    const report = inspectClaudeAdapterStructure();
    const output = JSON.stringify(report);

    expect(report.feedCount).toBe(1);
    expect(report.userRootMatchCount).toBe(1);
    expect(report.userStructuralCandidates.length).toBeGreaterThan(0);
    expect(report.userStructuralCandidates.some((candidate) => candidate.selectorMatches.includes("userRoot"))).toBe(true);
    expect(report.userRootSelectorCountDiscrepancy).toBe(0);
    expect(report.userStructuralCandidates.some((candidate) => candidate.structuralAttributes["data-testid"] === "user-message")).toBe(true);
    expect(output).not.toContain("PRIVATE USER TEXT");
    expect(output).not.toContain("COMPOSER SECRET");
    expect(output).not.toContain("812");
    expect(output).not.toContain("dynamic-id-xyz");
    expect(output).not.toContain("claude.ai");
  });

  it("separates raw markdown matches from nested-filter rejections per assistant root", () => {
    document.body.innerHTML = `
      <main><div role="feed">
        <div data-testid="assistant-message" class="assistant message assistant-message">
          <div class="markdown"><p>PRIVATE ANSWER</p></div>
        </div>
        <div data-testid="assistant-message" class="assistant message assistant-message">
          <div class="assistant message assistant-message"><div class="markdown"><p>PRIVATE NESTED ANSWER</p></div></div>
        </div>
        <div data-testid="assistant-message" class="assistant message assistant-message">
          <section class="response-content"><pre><code>PRIVATE CODE</code></pre></section>
        </div>
      </div></main>`;

    const report = inspectClaudeAdapterStructure();
    const output = JSON.stringify(report);

    expect(report.selectedAssistantRootCount).toBe(3);
    expect(report.assistantRoots.map((root) => root.rawMarkdownDescendantCount)).toEqual([1, 1, 0]);
    expect(report.assistantRoots.map((root) => root.markdownElementMatchesCount)).toEqual([1, 1, 0]);
    expect(report.assistantRoots.every((root) => root.markdownSelectorCountDiscrepancy === 0)).toBe(true);
    expect(report.assistantRoots.map((root) => root.retainedAfterNestedAssistantFilterCount)).toEqual([1, 0, 0]);
    expect(report.assistantRoots.map((root) => root.rejectedByNestedAssistantFilterCount)).toEqual([0, 1, 0]);
    expect(report.assistantRoots[1]?.rejectedByNestedAssistantFilter[0]?.reason)
      .toContain("nested assistant wrapper that is not the selected root");
    expect(report.assistantRoots[2]?.relevantDescendants.some((node) => node.tag === "code" && node.selectorMatches.length === 0)).toBe(true);
    expect(output).not.toContain("PRIVATE ANSWER");
    expect(output).not.toContain("PRIVATE NESTED ANSWER");
    expect(output).not.toContain("PRIVATE CODE");
  });

  it("reports exact classList tokens and keeps compound classes distinct from selector matches", () => {
    document.body.innerHTML = `
      <main><div role="feed">
        <div data-testid="assistant-message">
          <div class="markdown block"><p>PRIVATE</p></div>
          <div class="markdown-block"><p>PRIVATE</p></div>
        </div>
        <div class="user-message"><p>PRIVATE USER</p></div>
        <div class="text-message-heading user"><p>PRIVATE USER</p></div>
        <div class="user message body"><p>PRIVATE USER</p></div>
        <div data-testid="user-message"><p>PRIVATE USER</p></div>
      </div></main>`;

    const report = inspectClaudeAdapterStructure();
    const assistant = report.assistantRoots[0]!;
    const descendants = assistant.relevantDescendants;
    const markdownBlock = descendants.find((node) => node.classTokens.includes("markdown-block"));
    const actualMarkdown = descendants.find((node) => node.classTokens.includes("markdown"));
    const compoundUser = report.userStructuralCandidates.find((node) => node.classTokens.includes("user-message"));
    const separatedUser = report.userStructuralCandidates.find((node) => node.classTokens.includes("user") && node.classTokens.includes("message"));
    const verifiedUserRoot = report.userStructuralCandidates.find((node) => node.selectorMatches.includes("userRoot"));

    expect(assistant.rawMarkdownDescendantCount).toBe(1);
    expect(assistant.markdownElementMatchesCount).toBe(1);
    expect(markdownBlock?.selectorMatches).not.toContain("assistantMarkdownProbe");
    expect(actualMarkdown?.selectorMatches).toContain("assistantMarkdownProbe");
    expect(compoundUser?.classTokens).toEqual(["user-message"]);
    expect(compoundUser?.selectorMatches).not.toContain("userRoot");
    expect(separatedUser?.selectorMatches).not.toContain("userRoot");
    expect(verifiedUserRoot?.selectorMatches).toContain("userRoot");
    expect(report.userRootMatchCount).toBe(report.userRootElementMatchesCount);
    expect(report.userRootSelectorCountDiscrepancy).toBe(0);
  });

  it("reports other current outermost-filter exclusions and absent feeds safely", () => {
    document.body.innerHTML = `
      <div role="feed">
        <div data-testid="assistant-message">
          <div class="markdown"><div class="markdown"><p>PRIVATE</p></div></div>
          <div data-chat-input-container><div class="markdown">COMPOSER</div></div>
        </div>
      </div>`;
    const withFeed = inspectClaudeAdapterStructure();
    expect(withFeed.assistantRoots[0]?.rawMarkdownDescendantCount).toBe(3);
    expect(withFeed.assistantRoots[0]?.otherMarkdownExclusions).toHaveLength(2);
    expect(withFeed.assistantRoots[0]?.otherMarkdownExclusions.map((entry) => entry.reason).join(" "))
      .toContain("Nested under another .markdown match");

    document.body.innerHTML = "<main></main>";
    const withoutFeed = inspectClaudeAdapterStructure();
    expect(withoutFeed.feedCount).toBe(0);
    expect(withoutFeed.feedSelectionStatus).toBe("missing");
    expect(withoutFeed.selectedAssistantRootCount).toBe(0);
    expect(JSON.stringify(withoutFeed)).not.toMatch(/https?:\/\/|claude\.ai|private-conversation/i);
  });
});
