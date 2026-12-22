
import type {
  ConversationRole,
  MessageContentType,
} from "../../shared/types/conversation";

import type {
  ExtractedConversation,
  ExtractedMessage,
} from "../../core/normalize/types";

import type { PlatformAdapter } from "./platform-adapter";

// ChatGPT DOM selectors
const SELECTORS = {
  timeline: '[data-app-action-timeline-scroll][role="region"]',

  userBubble: '[data-user-message-bubble="true"]',

  assistantUnit: '[data-content-search-unit-key$=":assistant"]',

  messageInMain:
    'main [data-message-author-role="user"], main [data-message-author-role="assistant"]',

  messageAnywhere:
    '[data-message-author-role="user"], [data-message-author-role="assistant"]',

  turn: 'article[data-turn], article[data-testid^="conversation-turn"]',

  conversationTitle:
    '[data-testid="conversation-title"], main h1',

  timestamp: "time[datetime]",
} as const;

const EXCLUDED_TAGS = new Set([
  "BUTTON",
  "SCRIPT",
  "STYLE",
  "SVG",
  "NAV",
  "NOSCRIPT",
]);

const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "DIV",
  "P",
  "SECTION",
  "MAIN",
]);

function cleanBlock(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeLink(
  href: string,
  baseUrl: string,
): string | null {
  try {
    const url = new URL(href, baseUrl);

    return url.protocol === "http:" ||
      url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function isExcluded(element: Element): boolean {
  if (EXCLUDED_TAGS.has(element.tagName)) {
    return true;
  }

  if (
    element.getAttribute("aria-hidden") === "true" ||
    element.hasAttribute("hidden") ||
    element.hasAttribute("inert")
  ) {
    return true;
  }

  const testId = element.getAttribute("data-testid") ?? "";

  if (
    testId.includes("toolbar") ||
    testId.includes("action-bar")
  ) {
    return true;
  }

  return false;
}

function renderList(
  element: Element,
  baseUrl: string,
  depth: number,
): string {
  const ordered = element.tagName === "OL";

  const items = Array.from(element.children).filter(
    (child) => child.tagName === "LI",
  );

  return items
    .map((item, index) => {
      const nestedLists = Array.from(item.children).filter(
        (child) =>
          child.tagName === "UL" ||
          child.tagName === "OL",
      );

      const content = Array.from(item.childNodes)
        .filter(
          (child) =>
            !(
              child instanceof Element &&
              (child.tagName === "UL" ||
                child.tagName === "OL")
            ),
        )
        .map((child) =>
          renderNode(child, baseUrl, depth + 1),
        )
        .join("")
        .trim();

      const indent = "  ".repeat(depth);

      const marker = ordered
        ? `${index + 1}.`
        : "-";

      const nested = nestedLists
        .map((list) =>
          renderList(list, baseUrl, depth + 1),
        )
        .filter(Boolean)
        .join("\n");

      return `${indent}${marker} ${content}${
        nested ? `\n${nested}` : ""
      }`;
    })
    .join("\n");
}

function renderNode(
  node: Node,
  baseUrl: string,
  depth = 0,
): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }

  if (!(node instanceof Element)) {
    return "";
  }

  const element = node;
  const tag = element.tagName;

  if (isExcluded(element)) {
    return "";
  }

  if (tag === "BR") {
    return "\n";
  }

  // Preserve complete code blocks
  if (tag === "PRE") {
    const code = element.querySelector("code");

    const content = (
      code?.textContent ??
      element.textContent ??
      ""
    ).replace(/\n+$/, "");

    const languageClass =
      code?.className.match(
        /(?:^|\s)language-([\w+-]+)/,
      )?.[1] ?? "";

    return `\n\n\`\`\`${languageClass}\n${content}\n\`\`\`\n\n`;
  }

  // Preserve nested ordered and unordered lists
  if (tag === "UL" || tag === "OL") {
    return `\n${renderList(element, baseUrl, depth)}\n`;
  }

  const children = Array.from(element.childNodes)
    .map((child) => renderNode(child, baseUrl, depth))
    .join("");

  // Headings
  if (/^H[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1));

    return `\n\n${"#".repeat(level)} ${children.trim()}\n\n`;
  }

  // Links
  if (tag === "A") {
    const href = element.getAttribute("href");

    const url = href
      ? safeLink(href, baseUrl)
      : null;

    const label = children.trim() || url || "";

    return url
      ? `[${label}](${url})`
      : label;
  }

  // Inline code
  if (tag === "CODE") {
    return `\`${children.trim()}\``;
  }

  // Blockquotes
  if (tag === "BLOCKQUOTE") {
    return `\n\n${children
      .trim()
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n")}\n\n`;
  }

  // List items
  if (tag === "LI") {
    return `- ${children.trim()}`;
  }

  // Paragraphs and block elements
  if (BLOCK_TAGS.has(tag)) {
    return `\n${children.trim()}\n`;
  }

  return children;
}

function serializeMessage(
  element: Element,
  baseUrl: string,
): {
  content: string;
  contentType: MessageContentType;
} {
  // Read the complete selected message root.
  // Do not select a narrow child that may contain partial content.
  const content = cleanBlock(
    Array.from(element.childNodes)
      .map((child) => renderNode(child, baseUrl))
      .join(""),
  );

  const contentType: MessageContentType =
    element.querySelector(
      "pre, h1, h2, h3, h4, h5, h6, ul, ol, a, blockquote",
    )
      ? "rich_text"
      : "text";

  return {
    content,
    contentType,
  };
}

function findMessageElements(
  document: Document,
): Element[] {
  const timeline = document.querySelector(
    SELECTORS.timeline,
  );

  const main = document.querySelector("main");

  const scope: ParentNode =
    timeline ?? main ?? document;

  // First try semantic message roots.
  const semanticCandidates = Array.from(
    scope.querySelectorAll(
      `${SELECTORS.messageAnywhere}, ${SELECTORS.userBubble}, ${SELECTORS.assistantUnit}`,
    ),
  );

  if (semanticCandidates.length > 0) {
    const candidates = semanticCandidates.filter(
      (element) => roleFor(element) !== null,
    );

    // Remove nested duplicate roots of the same role.
    const selected = candidates.filter((element) => {
      const role = roleFor(element);

      let parent = element.parentElement;

      while (parent && parent !== scope) {
        if (
          candidates.includes(parent) &&
          roleFor(parent) === role
        ) {
          return false;
        }

        parent = parent.parentElement;
      }

      return true;
    });

    if (selected.length > 0) {
      return selected;
    }
  }

  // Legacy fallback
  const legacyInMain = Array.from(
    scope.querySelectorAll(SELECTORS.messageInMain),
  );

  if (legacyInMain.length > 0) {
    return legacyInMain;
  }

  const legacyAnywhere = Array.from(
    scope.querySelectorAll(SELECTORS.messageAnywhere),
  );

  if (legacyAnywhere.length > 0) {
    return legacyAnywhere;
  }

  // Last fallback
  return Array.from(
    scope.querySelectorAll(SELECTORS.turn),
  );
}

function roleFor(
  element: Element,
): ConversationRole | null {
  const explicitRole =
    element.getAttribute("data-message-author-role") ??
    element.getAttribute("data-turn");

  if (
    explicitRole === "user" ||
    explicitRole === "assistant"
  ) {
    return explicitRole;
  }

  if (element.matches(SELECTORS.userBubble)) {
    return "user";
  }

  if (element.matches(SELECTORS.assistantUnit)) {
    return "assistant";
  }

  const turnRole = element
    .closest(SELECTORS.turn)
    ?.getAttribute("data-turn");

  return turnRole === "user" ||
    turnRole === "assistant"
    ? turnRole
    : null;
}

function messageContentRoot(
  element: Element,
): Element {
  // Keep the complete message instead of extracting
  // only a potentially incomplete inner content region.
  return element;
}

function sourceMessageId(
  element: Element,
): string | null {
  const directId =
    element.getAttribute("data-message-id");

  if (directId || element.id) {
    return directId || element.id;
  }

  const messageIdContainer = element.closest(
    "[data-chatgpt-search-message-ids]",
  );

  const searchMessageIds =
    messageIdContainer?.getAttribute(
      "data-chatgpt-search-message-ids",
    );

  if (searchMessageIds) {
    const uniqueIds = [
      ...new Set(
        searchMessageIds
          .trim()
          .split(/\s+/)
          .filter(Boolean),
      ),
    ];

    if (uniqueIds.length > 0) {
      return uniqueIds[0] ?? null;
    }
  }

  const turnKey = element
    .closest("[data-turn-key]")
    ?.getAttribute("data-turn-key");

  return (
    turnKey ||
    element.getAttribute("data-turn-id")
  );
}

function conversationIdFromUrl(
  url: URL,
): string {
  const parts = url.pathname
    .split("/")
    .filter(Boolean);

  const conversationIndex = parts.lastIndexOf("c");

  const conversationPart =
    conversationIndex >= 0
      ? parts[conversationIndex + 1]
      : undefined;

  if (conversationPart) {
    return conversationPart;
  }

  return `page_${url.pathname
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "") || "home"}`;
}

function conversationTitle(
  document: Document,
): string | null {
  const titleElement = document.querySelector(
    SELECTORS.conversationTitle,
  );

  const visibleTitle =
    titleElement?.textContent?.trim();

  if (
    visibleTitle &&
    visibleTitle.toLowerCase() !== "chatgpt"
  ) {
    return visibleTitle;
  }

  const pageTitle = document.title
    .trim()
    .replace(/\s*[|-]\s*chatgpt\s*$/i, "")
    .trim();

  return pageTitle &&
    pageTitle.toLowerCase() !== "chatgpt"
    ? pageTitle
    : null;
}

/** Wait for ChatGPT's virtualized timeline to render after a scroll. */
function waitForTimelineRender(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function findConversationScroller(document: Document): HTMLElement | null {
  const timeline = document.querySelector(SELECTORS.timeline);
  const main = document.querySelector("main");
  const candidates = new Set<HTMLElement>();

  // ChatGPT has changed the class names of its thread scroller more than once.
  // Prefer the thread scroller/timeline and then inspect their scrollable ancestors.
  const preferred = document.querySelectorAll<HTMLElement>(
    '[class*="thread-scroll-container"], [class*="scrollContainer"], [data-app-action-timeline-scroll]'
  );
  preferred.forEach((element) => candidates.add(element));

  let ancestor: Element | null = timeline;
  while (ancestor && ancestor !== document.body) {
    if (ancestor instanceof HTMLElement) candidates.add(ancestor);
    ancestor = ancestor.parentElement;
  }

  main?.querySelectorAll<HTMLElement>("*").forEach((element) => {
    if (element.scrollHeight > element.clientHeight + 80) {
      const overflowY = document.defaultView?.getComputedStyle(element).overflowY ?? "";
      if (overflowY === "auto" || overflowY === "scroll" || /scroll|thread/i.test(element.className.toString())) {
        candidates.add(element);
      }
    }
  });

  const scrollable = [...candidates].filter(
    (element) => element.scrollHeight > element.clientHeight + 80
  );

  // A named thread scroller is more reliable than a nested code/output scroller.
  scrollable.sort((a, b) => {
    const score = (element: HTMLElement) => {
      const className = element.className.toString();
      return (/thread-scroll-container/i.test(className) ? 1000000 : 0)
        + (element.hasAttribute("data-app-action-timeline-scroll") ? 500000 : 0)
        + element.scrollHeight;
    };
    return score(b) - score(a);
  });

  if (scrollable[0]) return scrollable[0];

  const pageScroller = document.scrollingElement;
  return pageScroller instanceof HTMLElement ? pageScroller : null;
}

function messageStableKey(message: ExtractedMessage): string {
  if (message.sourceId) return `${message.role}:id:${message.sourceId}`;
  return `${message.role}:content:${message.content}`;
}

function extractCurrentMessages(document: Document, baseUrl: string): ExtractedMessage[] {
  const elements = findMessageElements(document);
  const messages: ExtractedMessage[] = [];
  const sourceIdOccurrences = new Map<string, number>();

  for (const element of elements) {
    const role = roleFor(element);
    if (!role) continue;

    const contentRoot = messageContentRoot(element);
    const { content, contentType } = serializeMessage(contentRoot, baseUrl);
    if (!content.trim()) continue;

    const nativeId = sourceMessageId(element);
    let sourceId = nativeId;
    if (nativeId) {
      const count = sourceIdOccurrences.get(nativeId) ?? 0;
      sourceIdOccurrences.set(nativeId, count + 1);
      if (count > 0) sourceId = `${nativeId}_${count}`;
    }

    const timestampElement = element.querySelector(SELECTORS.timestamp);
    const timestamp = timestampElement?.getAttribute("datetime") ?? null;
    messages.push({ sourceId, role, content, timestamp, contentType });
  }

  return messages;
}

/**
 * Walk upward through ChatGPT's virtualized history. Each viewport is captured
 * before moving farther up, because older DOM nodes may be removed as new ones load.
 */
async function extractAllRenderedHistory(
  document: Document,
  baseUrl: string,
): Promise<{ messages: ExtractedMessage[]; reachedTop: boolean; scrolled: boolean }> {
  const scroller = findConversationScroller(document);
  const snapshots: ExtractedMessage[][] = [];
  const maxSteps = 100;
  let reachedTop = false;
  let scrolled = false;

  if (!scroller) {
    return { messages: extractCurrentMessages(document, baseUrl), reachedTop: false, scrolled: false };
  }

  const originalScrollTop = scroller.scrollTop;
  const originalBehavior = scroller.style.scrollBehavior;
  scroller.style.scrollBehavior = "auto";

  const capture = () => {
    const current = extractCurrentMessages(document, baseUrl);
    if (current.length) snapshots.unshift(current);
    return current.length;
  };

  try {
    // Start from the newest messages so the upward walk covers the full thread.
    scroller.scrollTop = scroller.scrollHeight;
    scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
    await waitForTimelineRender(250);
    capture();

    let stableTopPasses = 0;

    for (let step = 0; step < maxSteps; step += 1) {
      const distance = Math.max(350, Math.floor(scroller.clientHeight * 0.75));
      const before = scroller.scrollTop;
      const heightBefore = scroller.scrollHeight;
      const totalBefore = snapshots.reduce((sum, batch) => sum + batch.length, 0);
      scroller.scrollTop = Math.max(0, before - distance);
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      scrolled = scrolled || scroller.scrollTop !== before || before > 0;

      await waitForTimelineRender(280);
      capture();

      const atTop = scroller.scrollTop <= 2;
      const currentHeight = scroller.scrollHeight;
      const currentTotal = snapshots.reduce((sum, batch) => sum + batch.length, 0);

      if (atTop) {
        // Give the site time to request and insert the next older page of history.
        await waitForTimelineRender(650);
        capture();
        const heightAfterWait = scroller.scrollHeight;
        const totalAfterWait = snapshots.reduce((sum, batch) => sum + batch.length, 0);
        if (heightAfterWait === currentHeight && totalAfterWait === currentTotal) {
          stableTopPasses += 1;
        } else {
          stableTopPasses = 0;
        }
        if (stableTopPasses >= 3) {
          reachedTop = true;
          break;
        }
      } else {
        stableTopPasses = 0;
      }

      // If scrollTop cannot move away from the top, stop rather than looping indefinitely.
      if (
        before === scroller.scrollTop
        && currentHeight === heightBefore
        && currentTotal === totalBefore
        && !atTop
      ) {
        break;
      }
    }
  } finally {
    scroller.scrollTop = originalScrollTop;
    scroller.style.scrollBehavior = originalBehavior;
    scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
  }

  const merged: ExtractedMessage[] = [];
  const seen = new Set<string>();
  for (const batch of snapshots) {
    batch.forEach((message) => {
      const key = messageStableKey(message);
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(message);
    });
  }

  return {
    messages: merged.length ? merged : extractCurrentMessages(document, baseUrl),
    reachedTop,
    scrolled,
  };
}

export class ChatGptAdapter
  implements PlatformAdapter
{
  readonly platform = "chatgpt" as const;

  matches(url: URL): boolean {
    const hostname = url.hostname.toLowerCase();

    return (
      hostname === "chatgpt.com" ||
      hostname.endsWith(".chatgpt.com") ||
      hostname === "chat.openai.com"
    );
  }

  extract(
    document: Document,
    pageUrl: string,
  ): {
    conversation: ExtractedConversation;
    sourceUrl: string;
    warnings: string[];
  } {
    const url = new URL(pageUrl);
    const messages = extractCurrentMessages(document, url.href);
    const warnings: string[] = [
      "Only messages currently rendered on this page were extracted. Full conversation completeness could not be verified; older or virtualized messages may be missing.",
    ];
    if (messages.length === 0) {
      warnings.push(
        "No non-empty user or assistant messages were found. Confirm that a conversation is open and loaded.",
      );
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
    };
  }

  /** Full-history extraction used by the extension's asynchronous extraction flow. */
  async extractAsync(
    document: Document,
    pageUrl: string,
  ): Promise<{
    conversation: ExtractedConversation;
    sourceUrl: string;
    warnings: string[];
  }> {
    const url = new URL(pageUrl);
    const result = await extractAllRenderedHistory(document, url.href);
    const warnings: string[] = [];

    if (!result.scrolled) {
      warnings.push(
        "ChatGPT's scrollable conversation history could not be identified. Only messages currently rendered on the page may have been extracted.",
      );
    } else if (!result.reachedTop) {
      warnings.push(
        "History loading stopped before the top of the conversation was confirmed. Some older messages may be missing.",
      );
    }

    if (result.messages.length === 0) {
      warnings.push(
        "No non-empty user or assistant messages were found. Confirm that a conversation is open and loaded.",
      );
    }

    return {
      conversation: {
        platform: this.platform,
        conversationId: conversationIdFromUrl(url),
        title: conversationTitle(document),
        messages: result.messages,
      },
      sourceUrl: url.href,
      warnings,
    };
  }
}
