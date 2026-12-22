import type { MessageContentType } from "../../shared/types/conversation";
import type { ExtractedMessage } from "../../core/normalize/types";
import type { AdapterExtractionResult, PlatformAdapter } from "./platform-adapter";

// These roots and content regions come from the supplied live Gemini DOM diagnostic.
const SELECTORS = {
  boundary: "main.chat",
  scroller: "infinite-scroller",
  userRoot: "user-query",
  userContent: ".user-query-content, user-query-content",
  assistantRoot: "model-response",
  assistantContent: ".model-response-content, model-response-content",
  messageContent: ".message-content, message-content",
  responseElement: "response-element",
} as const;

const EXCLUDED_TAGS = new Set(["BUTTON", "INPUT", "NAV", "OPTION", "SCRIPT", "SELECT", "STYLE", "SVG", "TEXTAREA", "TIME"]);
const EXCLUDED_ROLES = new Set(["button", "menu", "menuitem", "navigation", "tab", "tablist", "toolbar"]);
const BLOCK_TAGS = new Set(["ADDRESS", "ARTICLE", "ASIDE", "DIV", "P", "SECTION"]);

function cleanBlock(value: string): string {
  return value.split("\n").map((line) => line.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function safeLink(href: string, baseUrl: string): string | null {
  try {
    const url = new URL(href, baseUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function isExcluded(element: Element, messageRoot: Element): boolean {
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  const testId = element.getAttribute("data-testid")?.toLowerCase() ?? "";
  return EXCLUDED_TAGS.has(element.tagName)
    || element.getAttribute("aria-hidden") === "true"
    || EXCLUDED_ROLES.has(role)
    || testId.includes("toolbar")
    || testId.includes("copy")
    || element.getAttribute("contenteditable") === "true"
    || element.matches("input, textarea, select, [contenteditable='true']")
    || element !== messageRoot && element.matches(`${SELECTORS.userRoot}, ${SELECTORS.assistantRoot}`);
}

function renderList(element: Element, baseUrl: string, messageRoot: Element, depth: number): string {
  const ordered = element.tagName === "OL";
  return Array.from(element.children)
    .filter((child) => child.tagName === "LI")
    .map((item, index) => {
      const nestedLists = Array.from(item.children).filter((child) => child.tagName === "UL" || child.tagName === "OL");
      const content = Array.from(item.childNodes)
        .filter((child) => !(child instanceof Element && (child.tagName === "UL" || child.tagName === "OL")))
        .map((child) => renderNode(child, baseUrl, messageRoot, depth + 1)).join("").trim();
      const marker = ordered ? `${index + 1}.` : "-";
      const nested = nestedLists.map((list) => renderList(list, baseUrl, messageRoot, depth + 1)).filter(Boolean).join("\n");
      return `${"  ".repeat(depth)}${marker} ${content}${nested ? `\n${nested}` : ""}`;
    })
    .join("\n");
}

function renderCodeBlock(element: Element): string {
  const pre = element.tagName === "PRE" ? element : element.querySelector("pre");
  const code = pre?.querySelector("code") ?? element.querySelector("code");
  const source = code ?? pre ?? element;
  const content = (source.textContent ?? "").replace(/\n+$/, "");
  const language = code?.className.match(/(?:^|\s)language-([\w+-]+)/)?.[1] ?? "";
  return content ? `\n\n\`\`\`${language}\n${content}\n\`\`\`\n\n` : "";
}

function renderNode(node: Node, baseUrl: string, messageRoot: Element, depth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof Element)) return "";

  const element = node;
  if (isExcluded(element, messageRoot)) return "";
  if (element.tagName === "PRE") return renderCodeBlock(element);
  if (element.tagName === "BR") return "\n";
  if (element.tagName === "UL" || element.tagName === "OL") return `\n${renderList(element, baseUrl, messageRoot, depth)}\n`;

  const children = Array.from(element.childNodes).map((child) => renderNode(child, baseUrl, messageRoot, depth)).join("");
  if (/^H[1-6]$/.test(element.tagName)) return `\n\n${"#".repeat(Number(element.tagName.slice(1)))} ${children.trim()}\n\n`;
  if (element.tagName === "A") {
    const href = element.getAttribute("href");
    const url = href ? safeLink(href, baseUrl) : null;
    const label = children.trim() || url || "";
    return url ? `[${label}](${url})` : label;
  }
  if (element.tagName === "CODE") return `\`${children.trim()}\``;
  if (element.tagName === "BLOCKQUOTE") return `\n\n${children.trim().split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
  if (element.tagName === "LI") return `- ${children.trim()}`;
  if (BLOCK_TAGS.has(element.tagName)) return `\n${children.trim()}\n`;
  return children;
}

function serializeContent(element: Element, baseUrl: string, messageRoot: Element): { content: string; contentType: MessageContentType } {
  const content = cleanBlock(Array.from(element.childNodes).map((child) => renderNode(child, baseUrl, messageRoot)).join(""));
  const contentType = element.querySelector("pre, code, h1, h2, h3, h4, h5, h6, ul, ol, a, blockquote") ? "rich_text" : "text";
  return { content, contentType };
}

function outermostMatches(elements: Element[]): Element[] {
  const set = new Set(elements);
  return elements.filter((element) => {
    let ancestor = element.parentElement;
    while (ancestor) {
      if (set.has(ancestor)) return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  });
}

function roleRoots(scope: Element): Array<{ element: Element; role: "user" | "assistant" }> {
  const users = outermostMatches(Array.from(scope.querySelectorAll(SELECTORS.userRoot)));
  const assistants = outermostMatches(Array.from(scope.querySelectorAll(SELECTORS.assistantRoot)));
  return [
    ...users.map((element) => ({ element, role: "user" as const })),
    ...assistants.map((element) => ({ element, role: "assistant" as const })),
  ].sort((left, right) => {
    const position = left.element.compareDocumentPosition(right.element);
    return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1
      : position & Node.DOCUMENT_POSITION_PRECEDING ? 1
        : 0;
  });
}

function outermostContentRegions(root: Element, selector: string): Element[] {
  const matches = Array.from(root.querySelectorAll(selector));
  return matches.filter((element) => !matches.some((other) => other !== element && other.contains(element)));
}

function conversationIdFromUrl(url: URL): string {
  const parts = url.pathname.split("/").filter(Boolean);
  const appIndex = parts.lastIndexOf("app");
  const id = appIndex >= 0 ? parts[appIndex + 1] : undefined;
  return id || `page_${url.pathname.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "home"}`;
}

function conversationTitle(document: Document): string | null {
  const title = document.title.trim().replace(/\s*[|–—-]\s*Gemini\s*$/i, "").trim();
  return title && title.toLowerCase() !== "gemini" ? title : null;
}

function logGeminiStage(stage: string, details: Record<string, string | number | boolean | null>): void {
  // Deliberately log structural counters only. Never log title, URL, message text, or DOM nodes.
  console.info("[AI Context Bridge][Gemini]", { stage, ...details });
}

function selectConversationScope(document: Document, boundaries: Element[]): {
  scope: Element | null;
  warning: string | null;
  candidateScrollerCount: number;
  selectedScrollerIndex: number | null;
  userRootCount: number;
  assistantRootCount: number;
} {
  const scrollers = Array.from(document.querySelectorAll(SELECTORS.scroller));
  const candidates = scrollers.map((scope, index) => {
    const userRootCount = scope.querySelectorAll(SELECTORS.userRoot).length;
    const assistantRootCount = scope.querySelectorAll(SELECTORS.assistantRoot).length;
    const candidate = { scope, index: index + 1, userRootCount, assistantRootCount, recognizedMessageCount: userRootCount + assistantRootCount };
    logGeminiStage("scroller-candidate", {
      candidateIndex: candidate.index,
      userQueryRootCount: userRootCount,
      modelResponseRootCount: assistantRootCount,
      recognizedMessageCount: candidate.recognizedMessageCount,
    });
    return candidate;
  });
  logGeminiStage("scroller-candidates", { candidateScrollerCount: candidates.length });

  const populated = candidates.filter((candidate) => candidate.recognizedMessageCount > 0);
  if (populated.length > 0) {
    const highestCount = Math.max(...populated.map((candidate) => candidate.recognizedMessageCount));
    const highest = populated.filter((candidate) => candidate.recognizedMessageCount === highestCount);
    if (highest.length === 1) {
      const selected = highest[0]!;
      return {
        scope: selected.scope,
        warning: candidates.length > 1 ? "Selected the Gemini infinite-scroller containing the most recognized message roots." : null,
        candidateScrollerCount: candidates.length,
        selectedScrollerIndex: selected.index,
        userRootCount: selected.userRootCount,
        assistantRootCount: selected.assistantRootCount,
      };
    }

    // Nested scrollers with equal counts represent the same candidate region; prefer the innermost one.
    const innermost = highest.filter((candidate) => !highest.some((other) => other !== candidate && candidate.scope.contains(other.scope)));
    if (innermost.length === 1) {
      const selected = innermost[0]!;
      return {
        scope: selected.scope,
        warning: "Multiple Gemini scrollers had the same message count; the innermost matching scroller was selected.",
        candidateScrollerCount: candidates.length,
        selectedScrollerIndex: selected.index,
        userRootCount: selected.userRootCount,
        assistantRootCount: selected.assistantRootCount,
      };
    }
    return {
      scope: null,
      warning: "Multiple unrelated Gemini infinite-scrollers contained the same highest number of message roots; extraction was stopped to avoid combining unrelated content.",
      candidateScrollerCount: candidates.length,
      selectedScrollerIndex: null,
      userRootCount: 0,
      assistantRootCount: 0,
    };
  }

  if (boundaries.length === 1) {
    return {
      scope: boundaries[0]!,
      warning: candidates.length > 0
        ? "No infinite-scroller contained recognized message roots; extraction fell back to main.chat."
        : "Gemini infinite-scroller was not found; extraction fell back to main.chat.",
      candidateScrollerCount: candidates.length,
      selectedScrollerIndex: null,
      userRootCount: boundaries[0]!.querySelectorAll(SELECTORS.userRoot).length,
      assistantRootCount: boundaries[0]!.querySelectorAll(SELECTORS.assistantRoot).length,
    };
  }
  return {
    scope: null,
    warning: boundaries.length === 0
      ? "No populated Gemini infinite-scroller or main.chat fallback was found; no messages were extracted."
      : "No infinite-scroller contained recognized message roots and multiple main.chat fallbacks were ambiguous; no messages were extracted.",
    candidateScrollerCount: candidates.length,
    selectedScrollerIndex: null,
    userRootCount: 0,
    assistantRootCount: 0,
  };
}

function contentRegions(root: Element, role: "user" | "assistant"): Element[] {
  if (role === "user") return outermostContentRegions(root, SELECTORS.userContent);
  const modelContent = outermostContentRegions(root, SELECTORS.assistantContent);
  if (modelContent.length > 0) return modelContent;
  const messageContent = outermostContentRegions(root, SELECTORS.messageContent);
  if (messageContent.length > 0) return messageContent;
  const responseElements = outermostContentRegions(root, SELECTORS.responseElement);
  return responseElements.length > 0 ? responseElements : [root];
}

export class GeminiAdapter implements PlatformAdapter {
  readonly platform = "gemini" as const;

  matches(url: URL): boolean {
    return url.protocol === "https:" && url.hostname.toLowerCase() === "gemini.google.com";
  }

  extract(document: Document, pageUrl: string): AdapterExtractionResult {
    const url = new URL(pageUrl);
    const openShadowRootCount = Array.from(document.querySelectorAll("*"))
      .filter((element) => element.shadowRoot !== null).length;
    logGeminiStage("adapter-invoked", {
      isTopFrame: window.top === window,
      documentReadyState: document.readyState,
      iframeElementCount: document.querySelectorAll("iframe").length,
      openShadowRootCount,
      mainChatCount: document.querySelectorAll(SELECTORS.boundary).length,
      infiniteScrollerCountInDocument: document.querySelectorAll(SELECTORS.scroller).length,
      userQueryRootsInDocument: document.querySelectorAll(SELECTORS.userRoot).length,
      modelResponseRootsInDocument: document.querySelectorAll(SELECTORS.assistantRoot).length,
    });
    const warnings = [
      "Only messages currently rendered in the Gemini conversation area were extracted. Virtualized or unloaded messages may be missing; completeness could not be verified.",
    ];
    const boundaries = Array.from(document.querySelectorAll(SELECTORS.boundary));
    logGeminiStage("conversation-root", {
      mainChatBoundaryCount: boundaries.length,
      found: boundaries.length > 0,
    });
    const selection = selectConversationScope(document, boundaries);
    if (selection.warning) warnings.push(selection.warning);
    const scope = selection.scope;
    logGeminiStage("conversation-scope", {
      candidateScrollerCount: selection.candidateScrollerCount,
      selectedScrollerIndex: selection.selectedScrollerIndex,
      selectedScopeSource: scope ? scope.tagName.toLowerCase() === SELECTORS.scroller ? "infinite-scroller" : "main.chat-fallback" : "none",
      selectedUserQueryRootCount: selection.userRootCount,
      selectedModelResponseRootCount: selection.assistantRootCount,
    });
    if (!scope) {
      return {
        conversation: { platform: this.platform, conversationId: conversationIdFromUrl(url), title: conversationTitle(document), messages: [] },
        sourceUrl: url.href,
        warnings,
        diagnostics: {
          transcriptContainerCount: selection.candidateScrollerCount, userRootCandidateCount: 0, assistantRootCandidateCount: 0,
          selectedMessageRootCount: 0, userContentRegionCount: 0, assistantContentRegionCount: 0,
          nonEmptySerializedMessageCount: 0, extractionErrors: ["conversation-scope-not-found-or-ambiguous"],
        },
      };
    }

    const userRootCandidates = Array.from(scope.querySelectorAll(SELECTORS.userRoot));
    const assistantRootCandidates = Array.from(scope.querySelectorAll(SELECTORS.assistantRoot));
    logGeminiStage("message-root-candidates", {
      userQueryRootCount: userRootCandidates.length,
      modelResponseRootCount: assistantRootCandidates.length,
    });
    const roots = roleRoots(scope);
    logGeminiStage("message-roots-selected", {
      selectedRootCount: roots.length,
      selectedUserRootCount: roots.filter(({ role }) => role === "user").length,
      selectedAssistantRootCount: roots.filter(({ role }) => role === "assistant").length,
    });
    const messages: ExtractedMessage[] = [];
    let userContentRegionCount = 0;
    let assistantContentRegionCount = 0;
    let nonEmptySerializedMessageCount = 0;
    let emptySerializedMessageCount = 0;

    for (const { element, role } of roots) {
      const regions = contentRegions(element, role);
      if (role === "user") userContentRegionCount += regions.length;
      else assistantContentRegionCount += regions.length;
      if (regions.length === 0) {
        emptySerializedMessageCount += 1;
        messages.push({ sourceId: null, role, content: "", timestamp: null, contentType: "text" });
        continue;
      }
      const serialized = regions.map((region) => serializeContent(region, url.href, element));
      const content = cleanBlock(serialized.map(({ content: text }) => text).filter(Boolean).join("\n\n"));
      if (content) nonEmptySerializedMessageCount += 1;
      else emptySerializedMessageCount += 1;

      const nativeId = element.getAttribute("data-message-id")?.trim() || null;
      const datetime = element.querySelector("time[datetime]")?.getAttribute("datetime") ?? null;
      const timestamp = datetime && !Number.isNaN(Date.parse(datetime)) ? new Date(datetime).toISOString() : null;
      messages.push({
        sourceId: nativeId,
        role,
        content,
        timestamp,
        contentType: serialized.some((part) => part.contentType === "rich_text") ? "rich_text" : "text",
      });
    }

    const userRootCount = roots.filter(({ role }) => role === "user").length;
    const assistantRootCount = roots.filter(({ role }) => role === "assistant").length;
    if (userRootCount === 0) warnings.push("No user-query message roots were found inside the selected Gemini conversation area.");
    if (assistantRootCount === 0) warnings.push("No model-response message roots were found inside the selected Gemini conversation area.");
    if (emptySerializedMessageCount > 0) warnings.push(`${emptySerializedMessageCount} Gemini message${emptySerializedMessageCount === 1 ? " had" : "s had"} no serializable content; shared validation will remove empty messages.`);
    logGeminiStage("messages-serialized", {
      messageCountBeforeNormalization: messages.length,
      nonEmptySerializedMessageCount,
      emptySerializedMessageCount,
      userContentRegionCount,
      assistantContentRegionCount,
    });
    logGeminiStage("messages-extracted", { finalExtractedMessageCount: messages.length });

    return {
      conversation: {
        platform: this.platform,
        conversationId: conversationIdFromUrl(url),
        title: conversationTitle(document),
        messages,
      },
      sourceUrl: url.href,
      warnings,
      diagnostics: {
        transcriptContainerCount: selection.candidateScrollerCount,
        userRootCandidateCount: userRootCandidates.length,
        assistantRootCandidateCount: assistantRootCandidates.length,
        selectedMessageRootCount: roots.length,
        userContentRegionCount,
        assistantContentRegionCount,
        nonEmptySerializedMessageCount,
        extractionErrors: [
          ...(roots.length === 0 ? ["message-roots-not-found"] : []),
          ...(emptySerializedMessageCount > 0 ? ["empty-message-root-content"] : []),
        ],
      },
    };
  }
}
