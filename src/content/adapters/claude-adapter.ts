import type { MessageContentType } from "../../shared/types/conversation";
import type { ExtractedMessage } from "../../core/normalize/types";
import type { AdapterExtractionResult, PlatformAdapter } from "./platform-adapter";

const SELECTORS = {
  transcript: '[role="feed"]',
  userRoot: 'div[data-testid="user-message"]',
  assistantRoot: '[data-testid="assistant-message"]',
  composer: "[data-chat-input-container]",
} as const;

const EXCLUDED_TAGS = new Set(["BUTTON", "INPUT", "NAV", "OPTION", "SCRIPT", "SELECT", "STYLE", "SVG", "TEXTAREA", "TIME"]);
const EXCLUDED_ROLES = new Set(["button", "menu", "menuitem", "navigation", "tab", "tablist", "toolbar"]);
const BLOCK_TAGS = new Set(["ADDRESS", "ARTICLE", "ASIDE", "DIV", "P", "SECTION"]);

function cleanBlock(value: string): string {
  return value
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeLink(href: string, baseUrl: string): string | null {
  try {
    const url = new URL(href, baseUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function renderList(element: Element, baseUrl: string, depth: number): string {
  const ordered = element.tagName === "OL";
  return Array.from(element.children)
    .filter((child) => child.tagName === "LI")
    .map((item, index) => {
      const nestedLists = Array.from(item.children).filter((child) => child.tagName === "UL" || child.tagName === "OL");
      const content = Array.from(item.childNodes)
        .filter((child) => !(child instanceof Element && (child.tagName === "UL" || child.tagName === "OL")))
        .map((child) => renderNode(child, baseUrl, depth + 1))
        .join("")
        .trim();
      const indent = "  ".repeat(depth);
      const marker = ordered ? `${index + 1}.` : "-";
      const nested = nestedLists.map((list) => renderList(list, baseUrl, depth + 1)).filter(Boolean).join("\n");
      return `${indent}${marker} ${content}${nested ? `\n${nested}` : ""}`;
    })
    .join("\n");
}

function renderTableRow(row: Element, baseUrl: string, depth: number): string {
  const cells = Array.from(row.children)
    .filter((cell) => cell.tagName === "TD" || cell.tagName === "TH")
    .map((cell) => Array.from(cell.childNodes).map((child) => renderNode(child, baseUrl, depth)).join("").replace(/\s+/g, " ").trim());
  return `${cells.join(" | ")}\n`;
}

function renderNode(node: Node, baseUrl: string, depth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof Element)) return "";

  const element = node;
  const tag = element.tagName;
  const testId = element.getAttribute("data-testid")?.toLowerCase() ?? "";
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  if (EXCLUDED_TAGS.has(tag)
    || element.getAttribute("aria-hidden") === "true"
    || EXCLUDED_ROLES.has(role)
    || testId.includes("toolbar")
    || element.getAttribute("contenteditable") === "true"
    || element.closest(SELECTORS.composer)) {
    return "";
  }

  if (tag === "BR") return "\n";
  if (tag === "PRE") {
    const code = element.querySelector("code");
    const content = (code?.textContent ?? element.textContent ?? "").replace(/\n+$/, "");
    const language = code?.className.match(/(?:^|\s)language-([\w+-]+)/)?.[1] ?? "";
    return `\n\n\`\`\`${language}\n${content}\n\`\`\`\n\n`;
  }
  if (tag === "UL" || tag === "OL") return `\n${renderList(element, baseUrl, depth)}\n`;
  // Keep table cells apart ("Check | Result") instead of gluing their text together.
  if (tag === "TABLE") {
    const rows = Array.from(element.querySelectorAll("tr")).map((row) => renderTableRow(row, baseUrl, depth));
    return `\n\n${rows.join("")}\n\n`;
  }
  if (tag === "TR") return renderTableRow(element, baseUrl, depth);

  const children = Array.from(element.childNodes).map((child) => renderNode(child, baseUrl, depth)).join("");
  if (/^H[1-6]$/.test(tag)) return `\n\n${"#".repeat(Number(tag.slice(1)))} ${children.trim()}\n\n`;
  if (tag === "A") {
    const href = element.getAttribute("href");
    const url = href ? safeLink(href, baseUrl) : null;
    const label = children.trim() || url || "";
    return url ? `[${label}](${url})` : label;
  }
  if (tag === "CODE") return `\`${children.trim()}\``;
  if (tag === "BLOCKQUOTE") return `\n\n${children.trim().split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
  if (tag === "LI") return `- ${children.trim()}`;
  if (BLOCK_TAGS.has(tag)) return `\n${children.trim()}\n`;
  return children;
}

function serializeContent(element: Element, baseUrl: string): { content: string; contentType: MessageContentType } {
  const content = cleanBlock(Array.from(element.childNodes).map((child) => renderNode(child, baseUrl)).join(""));
  const contentType = element.querySelector("pre, h1, h2, h3, h4, h5, h6, ul, ol, a, blockquote")
    ? "rich_text"
    : "text";
  return { content, contentType };
}

// Best-effort selectors for file chips. They are NOT verified against the live Claude DOM:
// check them with your diagnostic tool and adjust if attachments do not show up.
const ATTACHMENT_SELECTOR = '[data-testid="file-thumbnail"], [data-testid*="attachment"]';
const ATTACHMENT_NAME_RE = /[\w\-. ()]{1,80}?\.(?:pdf|docx?|xlsx?|pptx?|csv|zip|txt|md|json|png|jpe?g|webp)\b/i;

/** Names of files attached to a user message, looked up in the message's own turn wrapper. */
export function attachmentNames(element: Element): string[] {
  const allRoots = `${SELECTORS.userRoot}, ${SELECTORS.assistantRoot}`;
  let scope: Element = element;
  for (let depth = 0; depth < 3 && scope.parentElement; depth += 1) {
    const parent: Element = scope.parentElement;
    if (parent.querySelectorAll(allRoots).length > 1) break; // would reach into another turn
    scope = parent;
  }
  const names = new Set<string>();
  for (const chip of Array.from(scope.querySelectorAll(ATTACHMENT_SELECTOR))) {
    const label = chip.getAttribute("aria-label") ?? chip.getAttribute("title") ?? chip.textContent ?? "";
    const match = label.replace(/\s+/g, " ").match(ATTACHMENT_NAME_RE);
    if (match) names.add(match[0].trim());
  }
  return [...names];
}

function isInComposer(element: Element): boolean {
  return element.matches(SELECTORS.composer) || element.closest(SELECTORS.composer) !== null;
}

function isExcludedElement(element: Element): boolean {
  const role = element.getAttribute("role")?.toLowerCase() ?? "";
  return EXCLUDED_TAGS.has(element.tagName)
    || element.getAttribute("aria-hidden") === "true"
    || EXCLUDED_ROLES.has(role)
    || (element.getAttribute("data-testid")?.toLowerCase().includes("toolbar") ?? false)
    || element.getAttribute("contenteditable") === "true"
    || isInComposer(element);
}

/** Keep only the outermost elements matching the same message selector inside a transcript. */
function outermostMatches(scope: Element, selector: string): Element[] {
  const matches = Array.from(scope.querySelectorAll(selector)).filter((element) => !isExcludedElement(element));
  const matchSet = new Set(matches);
  return matches.filter((element) => {
    let parent = element.parentElement;
    while (parent && parent !== scope) {
      if (matchSet.has(parent)) return false;
      parent = parent.parentElement;
    }
    return true;
  });
}

function chooseTranscript(document: Document): { feed: Element | null; ambiguous: boolean } {
  const feeds = Array.from(document.querySelectorAll(SELECTORS.transcript));
  if (feeds.length === 0) return { feed: null, ambiguous: false };
  if (feeds.length === 1) return { feed: feeds[0] ?? null, ambiguous: false };

  const ranked = feeds.map((feed) => ({
    feed,
    count: outermostMatches(feed, SELECTORS.userRoot).length + outermostMatches(feed, SELECTORS.assistantRoot).length,
  })).sort((left, right) => right.count - left.count);
  if (!ranked[0] || ranked[0].count === 0) return { feed: null, ambiguous: true };
  if (ranked[1]?.count === ranked[0].count) return { feed: null, ambiguous: true };
  return { feed: ranked[0].feed, ambiguous: false };
}

function conversationIdFromUrl(url: URL): string {
  const parts = url.pathname.split("/").filter(Boolean);
  const chatIndex = parts.lastIndexOf("chat");
  const id = chatIndex >= 0 ? parts[chatIndex + 1] : undefined;
  return id || `page_${url.pathname.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "home"}`;
}

function conversationTitle(document: Document): string | null {
  const title = document.title.trim().replace(/\s*[|—-]\s*Claude\s*$/i, "").trim();
  return title && title.toLowerCase() !== "claude" ? title : null;
}

export class ClaudeAdapter implements PlatformAdapter {
  readonly platform = "claude" as const;

  matches(url: URL): boolean {
    return url.hostname.toLowerCase() === "claude.ai";
  }

  extract(document: Document, pageUrl: string): AdapterExtractionResult {
    const url = new URL(pageUrl);
    const warnings = [
      "Only messages currently rendered in the Claude transcript feed were extracted. Full conversation completeness could not be verified; older or virtualized messages may be missing.",
    ];
    const { feed, ambiguous } = chooseTranscript(document);
    if (!feed) {
      warnings.push(ambiguous
        ? "Multiple Claude transcript feeds were equally plausible; no messages were extracted."
        : "Claude transcript feed [role=feed] was not found; no messages were extracted.");
      return {
        conversation: { platform: this.platform, conversationId: conversationIdFromUrl(url), title: conversationTitle(document), messages: [] },
        sourceUrl: url.href,
        warnings,
        diagnostics: {
          transcriptContainerCount: document.querySelectorAll(SELECTORS.transcript).length,
          userRootCandidateCount: Array.from(document.querySelectorAll(SELECTORS.transcript)).reduce((count, container) => count + container.querySelectorAll(SELECTORS.userRoot).length, 0),
          assistantRootCandidateCount: Array.from(document.querySelectorAll(SELECTORS.transcript)).reduce((count, container) => count + container.querySelectorAll(SELECTORS.assistantRoot).length, 0),
          selectedMessageRootCount: 0,
          userContentRegionCount: 0,
          assistantContentRegionCount: 0,
          nonEmptySerializedMessageCount: 0,
          extractionErrors: [ambiguous ? "transcript-feed-ambiguous" : "transcript-feed-not-found"],
        },
      };
    }

    const userRoots = outermostMatches(feed, SELECTORS.userRoot);
    const assistantRoots = outermostMatches(feed, SELECTORS.assistantRoot);
    const candidates = [...userRoots.map((element) => ({ element, role: "user" as const })),
      ...assistantRoots.map((element) => ({ element, role: "assistant" as const }))];
    const candidateSet = new Set(candidates.map((candidate) => candidate.element));
    const roots = candidates
      .filter(({ element }) => {
        let parent = element.parentElement;
        while (parent && parent !== feed) {
          if (candidateSet.has(parent)) return false;
          parent = parent.parentElement;
        }
        return true;
      })
      .sort((left, right) => {
        const position = left.element.compareDocumentPosition(right.element);
        return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1
          : position & Node.DOCUMENT_POSITION_PRECEDING ? 1
            : 0;
      });

    const messages: ExtractedMessage[] = [];
    let userContentRegionCount = 0;
    let assistantContentRegionCount = 0;
    let nonEmptySerializedMessageCount = 0;
    let emptySerializedMessageCount = 0;
    for (const { element, role } of roots) {
      // The verified Claude structures place user and assistant content within
      // their selected message roots. Serialize the root's children and let the
      // shared message validation remove genuinely empty/placeholder roots.
      const contentRoots = [element];
      if (role === "user") userContentRegionCount += contentRoots.length;
      else assistantContentRegionCount += contentRoots.length;
      if (contentRoots.length > 1) warnings.push(`A Claude ${role} message had multiple top-level content regions; they were combined in DOM order.`);
      const parts = contentRoots.map((contentRoot) => serializeContent(contentRoot, url.href));
      const attachments = role === "user" ? attachmentNames(element) : [];
      const content = cleanBlock([
        ...(attachments.length > 0 ? [`[Attached: ${attachments.join(", ")}]`] : []),
        ...parts.map((part) => part.content).filter(Boolean),
      ].join("\n\n"));
      if (content.trim()) nonEmptySerializedMessageCount += 1;
      else emptySerializedMessageCount += 1;
      const contentType: MessageContentType = parts.some((part) => part.contentType === "rich_text") ? "rich_text" : "text";

      // The diagnostic did not verify a unique native message ID or reliable timestamp.
      messages.push({ sourceId: null, role, content, timestamp: null, contentType });
    }

    if (userRoots.length === 0 || assistantRoots.length === 0) {
      warnings.push(`The selected Claude feed contained ${userRoots.length} user roots and ${assistantRoots.length} assistant roots; one or more roles may be incomplete.`);
    }
    if (emptySerializedMessageCount > 0) {
      warnings.push(`${emptySerializedMessageCount} Claude message root${emptySerializedMessageCount === 1 ? " produced" : "s produced"} no serializable content; empty messages will be removed by shared validation.`);
    }
    if (roots.length === 0) warnings.push("No Claude user or assistant message roots were found in the selected feed.");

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
        transcriptContainerCount: document.querySelectorAll(SELECTORS.transcript).length,
        userRootCandidateCount: feed.querySelectorAll(SELECTORS.userRoot).length,
        assistantRootCandidateCount: feed.querySelectorAll(SELECTORS.assistantRoot).length,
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
