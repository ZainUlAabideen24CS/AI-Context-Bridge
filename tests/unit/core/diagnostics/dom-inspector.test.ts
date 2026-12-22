// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectDomStructure } from "../../../../src/core/diagnostics/dom-inspector";
import { platformForHostname } from "../../../../src/core/diagnostics/platform-hosts";
import { createDetailedClaudeDiagnosticReport } from "../../../../src/core/diagnostics/compact-report";

function setPage(hostname: string, href = `https://${hostname}/chat/private-conversation-id?token=private-query#private-fragment`): void {
  vi.stubGlobal("window", { location: { hostname, href } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("diagnostic hostname validation", () => {
  it.each([
    ["chatgpt.com", "chatgpt"],
    ["CHAT.OPENAI.COM", "chatgpt"],
    ["claude.ai", "claude"],
    ["gemini.google.com", "gemini"],
    ["chat.deepseek.com", "deepseek"],
    ["perplexity.ai", "perplexity"],
    ["www.perplexity.ai", "perplexity"],
    ["copilot.microsoft.com", "copilot"],
  ])("accepts the explicit hostname %s", (hostname, platform) => {
    expect(platformForHostname(hostname)).toBe(platform);
  });

  it.each(["evilchatgpt.com", "sub.claude.ai", "copilot.microsoft.com.evil.test", "localhost"]) (
    "rejects unapproved hostname %s", (hostname) => {
      expect(platformForHostname(hostname)).toBeNull();
    },
  );
});

describe("DOM diagnostic inspector", () => {
  it.each([
    ["claude.ai", "claude"],
    ["gemini.google.com", "gemini"],
    ["chat.deepseek.com", "deepseek"],
    ["perplexity.ai", "perplexity"],
    ["www.perplexity.ai", "perplexity"],
  ])("runs on %s and reports platform %s", (hostname, platform) => {
    setPage(hostname);
    expect(inspectDomStructure().platform).toBe(platform);
  });

  it("sanitizes sensitive attribute values and never includes page text or input values", () => {
    setPage("claude.ai");
    document.body.innerHTML = `
      <article id="private-id-9381" title="private title marker" data-testid="private-testid-9282"
        data-message-id="private-message-id-123" data-message-author-role="user"
        class="message wrapper" aria-label="You said private content">
        SECRET_CONVERSATION_BODY
        <input value="SECRET_INPUT_VALUE" />
      </article>`;

    const report = inspectDomStructure();
    const serialized = JSON.stringify(report);

    expect(report.elements[0]).toMatchObject({
      tag: "article",
      role: "user",
      safeAttributes: {
        "data-testid": "<redacted>",
        "data-message-id": "<redacted>",
        "data-message-author-role": "user",
        class: "<1 relevant class tokens>",
        "aria-label": "<role-label:user>",
      },
    });
    expect(report.pageUrl).toBe("https://claude.ai/chat/%3Credacted%3E");
    expect(serialized).not.toContain("SECRET_CONVERSATION_BODY");
    expect(serialized).not.toContain("SECRET_INPUT_VALUE");
    expect(serialized).not.toContain("private-id-9381");
    expect(serialized).not.toContain("private title marker");
    expect(serialized).not.toContain("private-message-id-123");
  });

  it("reports structural tags and distinguishes user, assistant, and unknown elements", () => {
    setPage("claude.ai");
    document.body.innerHTML = `
      <main>
        <article data-message-author-role="user"><p>Hidden user message text</p></article>
        <div data-turn="assistant"><section><pre><code></code></pre></section></div>
        <article><span></span></article>
      </main>`;

    const report = inspectDomStructure();

    expect(report.platform).toBe("claude");
    expect(report.classifiedCounts).toEqual({ user: 1, assistant: 1, unknown: 1 });
    expect(report.elements.map((element) => element.tag)).toEqual(["article", "div", "article"]);
    expect(report.elements[1]).toMatchObject({
      role: "assistant",
      parentTags: ["html", "body", "main"],
      childTags: ["section"],
      observedAttributeSelectors: ["[data-turn]"],
    });
    expect(report.privacy).toContain("No text nodes");
    expect(JSON.stringify(report)).not.toContain("Hidden user message text");
  });

  it("reports observed data and aria attributes, hierarchy, order, and code elements without content", () => {
    setPage("gemini.google.com");
    document.body.innerHTML = `
      <main aria-live="polite">
        <section data-testid="conversation-turn-23" class="conversation message-container">
          <div data-message-author-role="user" data-message-id="private-user-id" aria-label="You said: SECRET_USER_TEXT" class="user-message-private-identifier">
            <p>SECRET_USER_TEXT</p>
          </div>
          <div data-turn="assistant" aria-busy="false" class="assistant-response-private-identifier">
            <pre data-code-block="private-code-id"><code class="language-ts">SECRET_CODE_TEXT</code></pre>
          </div>
        </section>
      </main>`;

    const report = inspectDomStructure();
    const serialized = JSON.stringify(report);
    const user = report.elements.find((element) => element.role === "user");
    const assistant = report.elements.find((element) => element.role === "assistant");

    expect(report.platform).toBe("gemini");
    expect(report.scannedElementCount).toBeGreaterThan(report.messageLikeCount);
    expect(report.messageLikeCount).toBeGreaterThanOrEqual(2);
    expect(report.classifiedCounts.user).toBe(1);
    expect(report.classifiedCounts.assistant).toBe(1);
    expect(user?.dataAttributes).toMatchObject({
      "data-message-author-role": "user",
      "data-message-id": "<redacted>",
    });
    expect(user?.ariaAttributes["aria-label"]).toBe("<role-label:user>");
    expect(user?.relevantClasses).toContain("user-message");
    expect(assistant?.ariaAttributes["aria-busy"]).toBe("false");
    expect(report.codeBlockCount).toBe(1);
    expect(report.codeElementCount).toBe(1);
    expect(report.codeElements.map((element) => element.tag)).toEqual(["pre", "code"]);
    expect(report.codeElements[1]?.relevantClasses).toContain("language-ts");
    expect(report.elements.map((element) => element.order)).toEqual([...report.elements.map((element) => element.order)].sort((a, b) => a - b));
    expect(report.elements.filter((element) => element.role !== "unknown").map((element) => element.role)).toEqual(["user", "assistant"]);
    expect(serialized).not.toContain("SECRET_USER_TEXT");
    expect(serialized).not.toContain("SECRET_CODE_TEXT");
    expect(serialized).not.toContain("private-user-id");
    expect(serialized).not.toContain("private-identifier");
  });

  it("groups nested message candidates, excludes role-like toolbar buttons, and explains each role", () => {
    setPage("claude.ai");
    document.body.innerHTML = `
      <main data-testid="conversation">
        <div data-cds="user-message"><div><button data-testid="user" aria-label="private toolbar label">x</button><p>SECRET_USER_TEXT</p></div></div>
        <div data-cds="assistant-response"><div><pre><code>SECRET_CODE_TEXT</code></pre></div></div>
      </main>`;
    const report = inspectDomStructure();
    const serialized = JSON.stringify(report);

    expect(report.messageGroups?.map((group) => group.role)).toEqual(["user", "assistant"]);
    expect(report.messageGroups?.[0]?.roleReason).toContain("Claude");
    expect(report.messageGroups?.[0]?.confidence).toBe("platform-signal");
    expect(report.messageGroups?.[0]?.container.path).toContain("nth-of-type");
    expect(report.messageGroups?.[1]).toMatchObject({ preCount: 1, codeCount: 1 });
    expect(report.interactiveControlCount).toBe(1);
    expect(report.messageGroups?.some((group) => group.container.tag === "button")).toBe(false);
    expect(report.conversationBoundaries?.some((boundary) => boundary.tag === "main")).toBe(true);
    expect(serialized).not.toContain("SECRET_USER_TEXT");
    expect(serialized).not.toContain("SECRET_CODE_TEXT");
    expect(serialized).not.toContain("private toolbar label");
  });

  it("keeps all role candidates available to Claude detail mode when generic candidates are capped", () => {
    setPage("claude.ai");
    document.body.innerHTML = `${Array.from({ length: 260 }, () => "<article><span></span></article>").join("")}<div data-cds="user-message"><p>SECRET_BODY</p></div>`;
    const report = inspectDomStructure();
    const detailed = createDetailedClaudeDiagnosticReport(report);

    expect(report.truncated).toBe(true);
    expect(report.elements.some((candidate) => candidate.role === "user")).toBe(false);
    expect(report.classifiedElements?.filter((candidate) => candidate.role === "user")).toHaveLength(1);
    expect(detailed.report.roleCandidates).toHaveLength(1);
    expect(detailed.report.completeness.roleCandidatesOmitted).toBe(0);
    expect(detailed.json).not.toContain("SECRET_BODY");
  });

  it.each([
    ["chat.deepseek.com", `<div class="assistant-message-main-content markdown"><pre><code></code></pre></div>`, "assistant", "DeepSeek"],
    ["gemini.google.com", `<user-query><div class="user-query-content">x</div></user-query><response-element><div class="message-content">x</div></response-element>`, "user", "Gemini"],
    ["perplexity.ai", `<button class="prose">toolbar</button><div class="prose"><p>x</p></div>`, "assistant", "Perplexity"],
  ])("records platform evidence and does not promote controls (%s)", (hostname, markup, expectedRole, reasonPart) => {
    setPage(hostname);
    document.body.innerHTML = markup;
    const report = inspectDomStructure();
    const group = report.messageGroups?.find((candidate) => candidate.role === expectedRole);
    expect(group).toBeDefined();
    expect(group?.roleReason).toContain(reasonPart);
    expect(group?.confidence).not.toBe("unknown");
    expect(group?.container.path).toContain("nth-of-type");
    expect(report.interactiveControlCount).toBeGreaterThanOrEqual(hostname === "perplexity.ai" ? 1 : 0);
  });

  it("adds DeepSeek exact safe class tokens and structural relationships without page content", () => {
    setPage("chat.deepseek.com");
    document.body.innerHTML = `
      <main>
        <div class="message user-message" data-message-author-role="user" data-message-id="private-message-id-739">
          <div class="user-content dyn-x9a3"><p>SECRET USER BODY</p></div>
        </div>
        <div class="message">
          <div class="assistant-message-main-content markdown"><h2>SECRET RESPONSE</h2><pre><span>SECRET CODE</span></pre></div>
        </div>
      </main>`;

    const report = inspectDomStructure();
    const deepseek = report.deepseekStructure;
    const output = JSON.stringify(deepseek);
    const userCandidate = deepseek?.candidates.find((candidate) => candidate.exactClassTokens.includes("user-message"));
    const assistantCandidate = deepseek?.candidates.find((candidate) => candidate.roleReason === "DeepSeek class marker: assistant-message-main-content");
    const assistantWrapper = deepseek?.candidates.find((candidate) => candidate.order !== assistantCandidate?.order
      && candidate.exactClassTokens.includes("message") && candidate.containedAssistantRootOrders.length > 0);

    expect(deepseek).toMatchObject({
      format: "deepseek-structure-diagnostic-v4",
      messageClassCandidateCount: 3,
      assistantMarkerCandidateCount: 1,
      omittedCandidateCount: 0,
    });
    expect(userCandidate).toMatchObject({
      exactClassTokens: ["message", "user-message"],
      role: "user",
      confidence: "explicit",
      structuralAttributes: {
        "data-message-author-role": "user",
      },
    });
    expect(userCandidate?.followingAssistantRootOrder).toBe(assistantCandidate?.order);
    expect(assistantWrapper?.containedAssistantRootOrders).toContain(assistantCandidate?.order);
    expect(assistantCandidate?.exactClassTokens).toEqual(["assistant-message-main-content", "markdown"]);
    expect(userCandidate?.children[0]?.exactClassTokens).toEqual(["user-content"]);
    expect(userCandidate?.children[0]?.redactedClassTokenCount).toBe(1);
    expect(userCandidate?.hasTextBearingDescendant).toBe(true);
    expect(output).not.toContain("SECRET USER BODY");
    expect(output).not.toContain("SECRET RESPONSE");
    expect(output).not.toContain("SECRET CODE");
    expect(output).not.toContain("private-message-id-739");
    expect(output).not.toContain("dyn-x9a3");
    expect(output).not.toContain("chat.deepseek.com");
  });

  it("reports candidate text-node presence and assistant sibling structure without reading text", () => {
    setPage("chat.deepseek.com");
    document.body.innerHTML = `
      <main>
        <div class="message"><div class="user-query"><p>PRIVATE USER TEXT</p></div></div>
        <div class="message"><span></span><div class="assistant-message-main-content"><p>PRIVATE ASSISTANT TEXT</p></div><span></span></div>
        <div class="message"><div class="assistant-message-main-content"><pre><code>PRIVATE CODE</code></pre></div></div>
      </main>`;

    const report = inspectDomStructure().deepseekStructure!;
    const userLike = report.candidates.find((candidate) => candidate.exactClassTokens.includes("message")
      && candidate.role === "unknown" && candidate.hasTextBearingDescendant);
    const assistantRoots = report.candidates.filter((candidate) => candidate.roleReason === "DeepSeek class marker: assistant-message-main-content");
    const serialized = JSON.stringify(report);

    expect(report.format).toBe("deepseek-structure-diagnostic-v4");
    expect(userLike?.children[0]).toMatchObject({ tag: "div", exactClassTokens: ["user-query"], hasTextBearingDescendant: true });
    expect(assistantRoots).toHaveLength(2);
    expect(assistantRoots[0]?.previousElementSibling?.tag).toBe("span");
    expect(assistantRoots[0]?.nextElementSibling?.tag).toBe("span");
    expect(assistantRoots[0]?.hasTextBearingDescendant).toBe(true);
    expect(serialized).not.toContain("PRIVATE USER TEXT");
    expect(serialized).not.toContain("PRIVATE ASSISTANT TEXT");
    expect(serialized).not.toContain("PRIVATE CODE");
  });

  it("groups ds-message structures without inferring that non-assistant wrappers are user messages", () => {
    setPage("chat.deepseek.com");
    document.body.innerHTML = `
      <main>
        <div class="ds-message"><div class="ds-user-message"><p>PRIVATE USER A</p></div></div>
        <div class="ds-message"><div class="ds-assistant-message-main-content"><p>PRIVATE ASSISTANT A</p></div></div>
        <div class="ds-message"><div class="ds-user-message"><p>PRIVATE USER B</p></div></div>
      </main>`;

    const structure = inspectDomStructure().deepseekStructure!;
    const wrappers = structure.dsMessageCandidates;
    const userLikeCandidates = wrappers.filter((candidate) => !candidate.containsAssistantContentRoot);
    const assistantWrapper = wrappers.find((candidate) => candidate.containsAssistantContentRoot);
    const serialized = JSON.stringify(structure);

    expect(structure.dsMessageCandidateCount).toBe(3);
    expect(wrappers).toHaveLength(3);
    expect(wrappers.every((candidate) => candidate.exactClassTokens.includes("ds-message"))).toBe(true);
    expect(wrappers[0]?.children[0]?.exactClassTokens).toContain("ds-user-message");
    expect(wrappers[0]?.hasTextBearingDescendant).toBe(true);
    expect(assistantWrapper?.containsAssistantContentRoot).toBe(true);
    expect(assistantWrapper?.containedAssistantRootOrders).toHaveLength(1);
    expect(userLikeCandidates.every((candidate) => candidate.role === "unknown")).toBe(true);
    expect(userLikeCandidates.every((candidate) => candidate.userSpecificStructuralMarkers.length > 0)).toBe(true);
    expect(structure.dsMessagePatterns).toEqual(expect.arrayContaining([
      expect.objectContaining({ containsAssistantContentRoot: false, occurrences: 2, relevantDescendants: expect.any(Array) }),
      expect.objectContaining({ containsAssistantContentRoot: true, occurrences: 1, relevantDescendants: expect.any(Array) }),
    ]));
    expect(structure.dsMessageComparison).toMatchObject({
      assistantRootWrapperCount: 1,
      noAssistantRootWrapperCount: 2,
      noAssistantRootWithUserMarkersCount: 2,
      noAssistantRootWithoutUserMarkersCount: 0,
    });
    expect(userLikeCandidates[0]?.relevantDescendants.some((descendant) => descendant.hasMeaningfulTextBearingDescendant)).toBe(true);
    expect(serialized).not.toContain("PRIVATE USER A");
    expect(serialized).not.toContain("PRIVATE USER B");
    expect(serialized).not.toContain("PRIVATE ASSISTANT A");
  });

  it("reports nearby non-message sibling structures without promoting heuristic user markers", () => {
    setPage("chat.deepseek.com");
    document.body.innerHTML = `
      <main>
        <section class="turn-wrapper">
          <div class="ds-user-message"><p>PRIVATE USER TURN</p></div>
          <div class="ds-message"><div class="ds-markdown ds-assistant-message-main-content"><p>PRIVATE ASSISTANT</p></div></div>
        </section>
        <section class="turn-wrapper">
          <div class="ds-user-message"><p>PRIVATE SECOND USER</p></div>
          <div class="ds-message"><div class="ds-user-query"><p>PRIVATE USER BODY</p></div></div>
        </section>
      </main>`;

    const structure = inspectDomStructure().deepseekStructure!;
    const nonAssistantWrapper = structure.dsMessageCandidates.find((candidate) => !candidate.containsAssistantContentRoot);
    const nearby = nonAssistantWrapper?.nearbyNonMessageStructures[0];
    const serialized = JSON.stringify(structure);

    expect(structure.format).toBe("deepseek-structure-diagnostic-v4");
    expect(nonAssistantWrapper?.role).toBe("unknown");
    expect(nonAssistantWrapper?.parentChildStructures).toHaveLength(2);
    expect(nearby).toMatchObject({
      relationship: "sibling-under-same-parent",
      exactClassTokens: ["ds-user-message"],
      role: "unknown",
      userSpecificStructuralMarkers: [{ source: "class", value: "ds-user-message" }],
    });
    expect(nearby?.descendants.some((node) => node.tag === "p" && node.hasMeaningfulTextBearingDescendant)).toBe(true);
    expect(serialized).not.toContain("PRIVATE USER TURN");
    expect(serialized).not.toContain("PRIVATE SECOND USER");
    expect(serialized).not.toContain("PRIVATE USER BODY");
    expect(serialized).not.toContain("PRIVATE ASSISTANT");
  });

  it.each(["not-a-platform.example", "chatgpt.com", "copilot.microsoft.com"])("rejects non-diagnostic hostnames: %s", (hostname) => {
    setPage(hostname);
    expect(() => inspectDomStructure()).toThrow("Unsupported diagnostic hostname.");
  });
});
