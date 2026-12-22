import type { MessageContentType } from "../../shared/types/conversation";
import type { ExtractedMessage } from "../../core/normalize/types";
import type { AdapterExtractionResult, PlatformAdapter } from "./platform-adapter";

// DeepSeek's shared message wrapper and assistant content marker were verified
// from the supplied DOM diagnostics. The user marker is a hashed class and is
// isolated here so it can be updated if DeepSeek changes its page structure.
const SELECTORS = {
  message: ".ds-message",
  userRoleMarker: "d29f3d7d",
  assistantContent: ".ds-markdown.ds-assistant-message-main-content",
  codeBlock: ".md-code-block",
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
    || element !== messageRoot && element.matches(SELECTORS.message);
}

function renderList(element: Element, baseUrl: string, messageRoot: Element, depth: number): string {
  const ordered = element.tagName === "OL";
  return Array.from(element.children)
    .filter((child) => child.tagName === "LI")
    .map((item, index) => {
      const nestedLists = Array.from(item.children).filter((child) => child.tagName === "UL" || child.tagName === "OL");
      const content = Array.from(item.childNodes)
        .filter((child) => !(child instanceof Element && (child.tagName === "UL" || child.tagName === "OL")))
        .map((child) => renderNode(child, baseUrl, messageRoot, depth + 1))
        .join("").trim();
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
  if (element.matches(SELECTORS.codeBlock)) return renderCodeBlock(element);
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
  const content = cleanBlock(Array.from(element.childNodes)
    .map((child) => renderNode(child, baseUrl, messageRoot)).join(""));
  const contentType = element.querySelector("pre, .md-code-block, h1, h2, h3, h4, h5, h6, ul, ol, a, blockquote")
    ? "rich_text"
    : "text";
  return { content, contentType };
}

function conversationIdFromUrl(url: URL): string {
  const parts = url.pathname.split("/").filter(Boolean);
  const chatIndex = parts.lastIndexOf("chat");
  const id = chatIndex >= 0 ? parts[chatIndex + 1] : undefined;
  return id || `page_${url.pathname.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "home"}`;
}

function conversationTitle(document: Document): string | null {
  const title = document.title.trim().replace(/\s*[|–—-]\s*DeepSeek\s*$/i, "").trim();
  return title && title.toLowerCase() !== "deepseek" ? title : null;
}

function isUserRoot(element: Element): boolean {
  return element.classList.contains(SELECTORS.userRoleMarker);
}

function isAssistantRoot(element: Element): boolean {
  return element.querySelector(SELECTORS.assistantContent) !== null;
}

function innermostByRole(elements: Element[], roles: Map<Element, "user" | "assistant">): Element[] {
  const matches = new Set(elements);
  return elements.filter((element) => {
    return !Array.from(matches).some((other) => other !== element
      && roles.get(other) === roles.get(element)
      && element.contains(other));
  });
}

export class DeepSeekAdapter implements PlatformAdapter {
  readonly platform = "deepseek" as const;

  matches(url: URL): boolean {
    return url.protocol === "https:" && url.hostname.toLowerCase() === "chat.deepseek.com";
  }

  extract(document: Document, pageUrl: string): AdapterExtractionResult {
    const url = new URL(pageUrl);
    const warnings = [
      "Only DeepSeek messages currently rendered in the page DOM were extracted. Virtualized or unloaded messages may be missing; full conversation completeness could not be verified.",
      "DeepSeek user-role detection relies on the observed d29f3d7d class marker, which may change when the website updates.",
    ];
    const allMessages = Array.from(document.querySelectorAll(SELECTORS.message))
      .filter((element) => element.isConnected && !element.closest("nav, aside, form, [contenteditable='true']"));
    const userCandidates = allMessages.filter(isUserRoot);
    const assistantCandidates = allMessages.filter(isAssistantRoot);
    const candidateRoles = new Map<Element, "user" | "assistant">();
    for (const element of userCandidates) candidateRoles.set(element, "user");
    for (const element of assistantCandidates) candidateRoles.set(element, "assistant");

    const roots = innermostByRole(Array.from(candidateRoles.keys()), candidateRoles)
      .map((element) => ({ element, role: candidateRoles.get(element)! }))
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
      const assistantContent = role === "assistant" ? element.querySelector(SELECTORS.assistantContent) : null;
      const contentRoot = assistantContent ?? element;
      if (role === "assistant") assistantContentRegionCount += assistantContent ? 1 : 0;
      else userContentRegionCount += 1;
      const serialized = serializeContent(contentRoot, url.href, element);
      if (serialized.content.trim()) nonEmptySerializedMessageCount += 1;
      else emptySerializedMessageCount += 1;

      const nativeId = element.getAttribute("data-message-id")?.trim() || null;
      const time = element.querySelector("time[datetime]")?.getAttribute("datetime") ?? null;
      const timestamp = time && !Number.isNaN(Date.parse(time)) ? new Date(time).toISOString() : null;
      messages.push({ sourceId: nativeId, role, content: serialized.content, timestamp, contentType: serialized.contentType });
    }

    if (userCandidates.length === 0) {
      warnings.push("No user messages matching the observed DeepSeek user class marker were found. The page structure may have changed or user messages may not be rendered.");
    }
    if (assistantCandidates.length === 0) {
      warnings.push("No assistant messages containing .ds-markdown.ds-assistant-message-main-content were found.");
    }
    if (emptySerializedMessageCount > 0) {
      warnings.push(`${emptySerializedMessageCount} DeepSeek message root${emptySerializedMessageCount === 1 ? " produced" : "s produced"} no serializable content; shared validation will remove empty messages.`);
    }
    if (roots.length === 0) warnings.push("No supported DeepSeek message roots were found in the current page DOM.");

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
        transcriptContainerCount: null,
        userRootCandidateCount: userCandidates.length,
        assistantRootCandidateCount: assistantCandidates.length,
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
