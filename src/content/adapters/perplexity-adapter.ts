import type { MessageContentType } from "../../shared/types/conversation";
import type { ExtractedMessage } from "../../core/normalize/types";
import type { AdapterExtractionResult, PlatformAdapter } from "./platform-adapter";

const SELECTORS = {
  conversationContainer: ".scrollable-container",
  userMessage: '[class*="group/user-bubble"]',
  assistantMessage: '[class*="group/final-text"]',
} as const;

const EXCLUDED_TAGS = new Set([
  "BUTTON", "INPUT", "NAV", "OPTION", "SCRIPT", "SELECT", "STYLE", "SVG", "TEXTAREA", "TIME",
]);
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

function isExcludedElement(element: Element, messageRoot: Element, selectedRoots: Set<Element>): boolean {
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  const testId = element.getAttribute("data-testid")?.toLowerCase() ?? "";
  return EXCLUDED_TAGS.has(element.tagName)
    || element.getAttribute("aria-hidden") === "true"
    || EXCLUDED_ROLES.has(role)
    || testId.includes("toolbar")
    || testId.includes("copy")
    || element.getAttribute("contenteditable") === "true"
    || element.matches("input, textarea, select, [contenteditable='true']")
    || Boolean(element.closest("nav, aside, header, form"))
    || (element !== messageRoot && selectedRoots.has(element));
}

function renderList(element: Element, baseUrl: string, messageRoot: Element, selectedRoots: Set<Element>, depth: number): string {
  const ordered = element.tagName === "OL";
  return Array.from(element.children)
    .filter((child) => child.tagName === "LI")
    .map((item, index) => {
      const nestedLists = Array.from(item.children).filter((child) => child.tagName === "UL" || child.tagName === "OL");
      const content = Array.from(item.childNodes)
        .filter((child) => !(child instanceof Element && (child.tagName === "UL" || child.tagName === "OL")))
        .map((child) => renderNode(child, baseUrl, messageRoot, selectedRoots, depth + 1))
        .join("").trim();
      const marker = ordered ? `${index + 1}.` : "-";
      const nested = nestedLists
        .map((list) => renderList(list, baseUrl, messageRoot, selectedRoots, depth + 1))
        .filter(Boolean)
        .join("\n");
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

function renderNode(
  node: Node,
  baseUrl: string,
  messageRoot: Element,
  selectedRoots: Set<Element>,
  depth = 0,
): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof Element)) return "";

  const element = node;
  if (isExcludedElement(element, messageRoot, selectedRoots)) return "";
  if (element.tagName === "PRE") return renderCodeBlock(element);
  if (element.tagName === "BR") return "\n";
  if (element.tagName === "UL" || element.tagName === "OL") {
    return `\n${renderList(element, baseUrl, messageRoot, selectedRoots, depth)}\n`;
  }

  const children = Array.from(element.childNodes)
    .map((child) => renderNode(child, baseUrl, messageRoot, selectedRoots, depth))
    .join("");
  if (/^H[1-6]$/.test(element.tagName)) {
    return `\n\n${"#".repeat(Number(element.tagName.slice(1)))} ${children.trim()}\n\n`;
  }
  if (element.tagName === "A") {
    const href = element.getAttribute("href");
    const url = href ? safeLink(href, baseUrl) : null;
    const label = children.trim() || url || "";
    return url ? `[${label}](${url})` : label;
  }
  if (element.tagName === "CODE") return `\`${children.trim()}\``;
  if (element.tagName === "BLOCKQUOTE") {
    return `\n\n${children.trim().split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
  }
  if (element.tagName === "LI") return `- ${children.trim()}`;
  if (BLOCK_TAGS.has(element.tagName)) return `\n${children.trim()}\n`;
  return children;
}

function serializeMessage(
  root: Element,
  pageUrl: string,
  selectedRoots: Set<Element>,
): { content: string; contentType: MessageContentType } {
  const content = cleanBlock(Array.from(root.childNodes)
    .map((child) => renderNode(child, pageUrl, root, selectedRoots))
    .join(""));
  const contentType = root.querySelector("pre, code, h1, h2, h3, h4, h5, h6, ul, ol, a, blockquote")
    ? "rich_text"
    : "text";
  return { content, contentType };
}

function isExcludedRoot(element: Element): boolean {
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  return EXCLUDED_TAGS.has(element.tagName)
    || element.getAttribute("aria-hidden") === "true"
    || EXCLUDED_ROLES.has(role)
    || element.getAttribute("contenteditable") === "true"
    || Boolean(element.closest("nav, aside, header, form, [contenteditable='true']"));
}

function outermostMatches(scope: ParentNode, selector: string): Element[] {
  const matches = Array.from(scope.querySelectorAll(selector)).filter((element) => !isExcludedRoot(element));
  const matchSet = new Set(matches);
  return matches.filter((element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (matchSet.has(parent)) return false;
    }
    return true;
  });
}

function countMessageRoots(scope: ParentNode): { users: Element[]; assistants: Element[]; count: number } {
  const users = outermostMatches(scope, SELECTORS.userMessage);
  const assistants = outermostMatches(scope, SELECTORS.assistantMessage);
  return { users, assistants, count: users.length + assistants.length };
}

function selectScope(document: Document): { scope: ParentNode; containerCount: number; warnings: string[] } {
  const containers = Array.from(document.querySelectorAll(SELECTORS.conversationContainer));
  if (containers.length === 0) {
    return {
      scope: document,
      containerCount: 0,
      warnings: ["Perplexity .scrollable-container was not found; extraction fell back to the current document."],
    };
  }
  if (containers.length === 1) return { scope: containers[0]!, containerCount: 1, warnings: [] };

  const ranked = containers
    .map((scope, index) => ({ scope, index, ...countMessageRoots(scope) }))
    .sort((left, right) => right.count - left.count);
  const first = ranked[0];
  const second = ranked[1];
  if (first && first.count > 0 && first.count !== second?.count) {
    return {
      scope: first.scope,
      containerCount: containers.length,
      warnings: ["Multiple Perplexity scroll containers were found; the one containing the most observed message roots was selected."],
    };
  }

  const tied = first && second && first.count > 0 && first.count === second.count
    ? ranked.filter((entry) => entry.count === first.count)
    : [];
  const innermost = tied.filter((candidate) => !tied.some((other) =>
    other !== candidate && candidate.scope.contains(other.scope),
  ));
  if (innermost.length === 1) {
    return {
      scope: innermost[0]!.scope,
      containerCount: containers.length,
      warnings: ["Nested Perplexity scroll containers had the same message count; the innermost matching container was selected."],
    };
  }

  return {
    scope: document,
    containerCount: containers.length,
    warnings: ["Multiple Perplexity scroll containers were ambiguous; extraction fell back to the current document."],
  };
}

function conversationIdFromUrl(url: URL): string {
  const path = url.pathname.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `page_${path || "home"}`;
}

function conversationTitle(document: Document): string | null {
  const title = document.title.trim().replace(/\s*[|–—-]\s*Perplexity\s*$/i, "").trim();
  return title && title.toLowerCase() !== "perplexity" ? title : null;
}

export class PerplexityAdapter implements PlatformAdapter {
  readonly platform = "perplexity" as const;

  matches(url: URL): boolean {
    const hostname = url.hostname.toLowerCase();
    return url.protocol === "https:" && (hostname === "perplexity.ai" || hostname === "www.perplexity.ai");
  }

  extract(document: Document, pageUrl: string): AdapterExtractionResult {
    const url = new URL(pageUrl);
    const selected = selectScope(document);
    const { users, assistants } = countMessageRoots(selected.scope);
    const candidates = [
      ...users.map((element) => ({ element, role: "user" as const })),
      ...assistants.map((element) => ({ element, role: "assistant" as const })),
    ].sort((left, right) => {
      const position = left.element.compareDocumentPosition(right.element);
      return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1
        : position & Node.DOCUMENT_POSITION_PRECEDING ? 1
          : 0;
    });
    const selectedRoots = new Set(candidates.map(({ element }) => element));
    const messages: ExtractedMessage[] = [];
    let emptyMessageCount = 0;

    for (const { element, role } of candidates) {
      const { content, contentType } = serializeMessage(element, url.href, selectedRoots);
      if (!content.trim()) emptyMessageCount += 1;
      const sourceId = element.getAttribute("data-message-id")?.trim() || null;
      const rawTimestamp = element.querySelector("time[datetime]")?.getAttribute("datetime") ?? null;
      const timestamp = rawTimestamp && !Number.isNaN(Date.parse(rawTimestamp))
        ? new Date(rawTimestamp).toISOString()
        : null;
      messages.push({ sourceId, role, content, timestamp, contentType });
    }

    const warnings = [
      "Only Perplexity messages currently rendered in the selected page scope were extracted. Full conversation completeness could not be verified.",
      ...selected.warnings,
    ];
    if (users.length === 0) warnings.push("No user messages matching [class*=\"group/user-bubble\"] were found.");
    if (assistants.length === 0) warnings.push("No assistant messages matching [class*=\"group/final-text\"] were found.");
    if (emptyMessageCount > 0) {
      warnings.push(`${emptyMessageCount} Perplexity message${emptyMessageCount === 1 ? " produced" : "s produced"} no serializable content; shared validation will remove empty messages.`);
    }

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
        transcriptContainerCount: selected.containerCount,
        userRootCandidateCount: users.length,
        assistantRootCandidateCount: assistants.length,
        selectedMessageRootCount: candidates.length,
        userContentRegionCount: users.length,
        assistantContentRegionCount: assistants.length,
        nonEmptySerializedMessageCount: candidates.length - emptyMessageCount,
        extractionErrors: [
          ...(candidates.length === 0 ? ["message-roots-not-found"] : []),
          ...(emptyMessageCount > 0 ? ["empty-message-root-content"] : []),
        ],
      },
    };
  }
}
