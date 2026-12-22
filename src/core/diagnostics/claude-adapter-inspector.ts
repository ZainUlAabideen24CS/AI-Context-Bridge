import type { ClaudeAdapterStructureDiagnostic, ClaudeAdapterStructureNode } from "../../shared/types/diagnostics";

/** Self-contained and safe to pass to chrome.scripting.executeScript({ func }). */
export function inspectClaudeAdapterStructure(): ClaudeAdapterStructureDiagnostic {
  const selectors = {
    transcript: '[role="feed"]',
    userRoot: 'div[data-testid="user-message"]',
    assistantRoot: '[data-testid="assistant-message"]',
    assistantMarkdownProbe: ".markdown",
    composer: "[data-chat-input-container]",
  } as const;
  const maxUserCandidates = 40;
  const maxRelevantDescendantsPerAssistant = 48;
  const structuralTokens = new Set([
    "user", "assistant", "message", "body", "content", "turn", "response", "answer", "prompt", "query",
    "markdown", "prose", "conversation", "transcript", "feed", "chat", "container", "block", "code",
    "paragraph", "heading", "list", "item", "text", "root", "main", "thread", "human", "model",
    "user-message", "assistant-message", "user-message-body", "assistant-message-turn", "text-message-heading",
    "user-query-content", "assistant-message-main-content", "response-content", "markdown-block",
  ]);
  const structuralAttributeNames = [
    "role", "data-testid", "data-cds", "data-turn", "data-message-author-role",
    "aria-hidden", "aria-busy", "aria-live", "aria-expanded", "aria-selected",
  ];
  const acceptedRoles = new Set(["user", "assistant", "feed", "main", "article", "group", "region", "log", "list", "listitem", "presentation", "none"]);
  const safeStructuralValue = (name: string, value: string): string => {
    const normalized = value.trim().toLowerCase();
    if (name === "role" || name === "data-message-author-role" || name === "data-turn") {
      return acceptedRoles.has(normalized) ? normalized : "<redacted>";
    }
    if (name === "aria-hidden" || name === "aria-busy" || name === "aria-expanded" || name === "aria-selected") {
      return normalized === "true" || normalized === "false" ? normalized : "<redacted>";
    }
    if (name === "aria-live") return ["off", "polite", "assertive"].includes(normalized) ? normalized : "<redacted>";
    const tokens = normalized.split(/[^a-z]+/).filter((token) => structuralTokens.has(token));
    return tokens.length ? [...new Set(tokens)].join("-") : "<redacted>";
  };
  // Preserve exact classList tokens. Splitting on hyphens can misreport one
  // `user-message` class as separate `user` and `message` selector classes.
  const classesOf = (element: Element): string[] => [...new Set(
    Array.from(element.classList).filter((token) => structuralTokens.has(token)),
  )].slice(0, 12);
  const attributesOf = (element: Element): Record<string, string> => {
    const result: Record<string, string> = {};
    for (const name of structuralAttributeNames) {
      if (element.hasAttribute(name)) result[name] = safeStructuralValue(name, element.getAttribute(name) ?? "");
    }
    return result;
  };
  const matchesOf = (element: Element): string[] => Object.entries(selectors)
    .filter(([, selector]) => element.matches(selector))
    .map(([name]) => name);
  const relativePathOf = (element: Element, root: Element): string => {
    const parts: string[] = [];
    let current: Element | null = element;
    while (current && current !== root && parts.length < 8) {
      let index = 1;
      let previous = current.previousElementSibling;
      while (previous) {
        if (previous.tagName === current.tagName) index += 1;
        previous = previous.previousElementSibling;
      }
      parts.unshift(`${current.tagName.toLowerCase()}:nth-of-type(${index})`);
      current = current.parentElement;
    }
    return parts.join(" > ") || ". (root)";
  };
  const summarize = (element: Element, root: Element): ClaudeAdapterStructureNode => ({
    tag: element.tagName.toLowerCase(),
    relativePath: relativePathOf(element, root),
    classTokens: classesOf(element),
    structuralAttributes: attributesOf(element),
    selectorMatches: matchesOf(element),
  });
  const isInComposer = (element: Element): boolean => element.matches(selectors.composer) || element.closest(selectors.composer) !== null;
  const outermostMatches = (scope: Element, selector: string): Element[] => {
    const matches = Array.from(scope.querySelectorAll(selector)).filter((element) => !isInComposer(element));
    const matchSet = new Set(matches);
    return matches.filter((element) => {
      let parent = element.parentElement;
      while (parent && parent !== scope) {
        if (matchSet.has(parent)) return false;
        parent = parent.parentElement;
      }
      return true;
    });
  };
  const feeds = Array.from(document.querySelectorAll(selectors.transcript));
  const rankedFeeds = feeds.map((feed) => ({
    feed,
    count: outermostMatches(feed, selectors.userRoot).length + outermostMatches(feed, selectors.assistantRoot).length,
  })).sort((left, right) => right.count - left.count);
  let feed: Element | null = null;
  let feedSelectionStatus: ClaudeAdapterStructureDiagnostic["feedSelectionStatus"] = "missing";
  if (feeds.length === 1) {
    feed = feeds[0] ?? null;
    feedSelectionStatus = feed ? "selected" : "missing";
  } else if (feeds.length > 1 && rankedFeeds[0]?.count && rankedFeeds[1]?.count !== rankedFeeds[0].count) {
    feed = rankedFeeds[0]?.feed ?? null;
    feedSelectionStatus = feed ? "selected" : "ambiguous";
  } else if (feeds.length > 1) {
    feedSelectionStatus = "ambiguous";
  }

  const emptyResult = (userRootMatchCount: number, userStructuralCandidates: ClaudeAdapterStructureNode[], omittedUserStructuralCandidateCount: number, assistantRoots: ClaudeAdapterStructureDiagnostic["assistantRoots"], userRootElementMatchesCount = feed
    ? Array.from(feed.querySelectorAll("*")).filter((element) => element.matches(selectors.userRoot)).length
    : 0): ClaudeAdapterStructureDiagnostic => ({
    format: "claude-adapter-structure-v1",
    feedCount: feeds.length,
    selectedFeedCount: feed ? 1 : 0,
    feedSelectionStatus,
    userRootSelector: selectors.userRoot,
    userRootMatchCount,
    userRootElementMatchesCount,
    userRootSelectorCountDiscrepancy: userRootMatchCount - userRootElementMatchesCount,
    userStructuralCandidates,
    omittedUserStructuralCandidateCount,
    assistantRootSelector: selectors.assistantRoot,
    selectedAssistantRootCount: assistantRoots.length,
    assistantRoots,
    limits: { maxUserCandidates, maxRelevantDescendantsPerAssistant },
    privacyNote: "Structural metadata only. No page text, text nodes, HTML, URLs, hostnames, IDs, form values, or arbitrary attribute values are read or reported.",
  });
  if (!feed) return emptyResult(0, [], 0, []);

  const userMatches = feed.querySelectorAll(selectors.userRoot).length;
  const userElementMatches = Array.from(feed.querySelectorAll("*")).filter((element) => element.matches(selectors.userRoot)).length;
  const userCandidates = Array.from(feed.querySelectorAll("*"))
    .filter((element) => {
      if (isInComposer(element)) return false;
      const classes = classesOf(element);
      const dataTest = safeStructuralValue("data-testid", element.getAttribute("data-testid") ?? "");
      const dataCds = safeStructuralValue("data-cds", element.getAttribute("data-cds") ?? "");
      const structuralSignal = classes.some((token) => ["user", "message", "user-message", "user-message-body", "text-message-heading", "user-query-content"].includes(token))
        || dataTest.split("-").some((token) => token === "user" || token === "message")
        || dataCds.split("-").some((token) => token === "user" || token === "message");
      return structuralSignal;
    });
  const userStructuralCandidates = userCandidates.slice(0, maxUserCandidates).map((element) => summarize(element, feed!));

  const roots = [
    ...outermostMatches(feed, selectors.userRoot).map((element) => ({ element, role: "user" as const })),
    ...outermostMatches(feed, selectors.assistantRoot).map((element) => ({ element, role: "assistant" as const })),
  ];
  const rootSet = new Set(roots.map(({ element }) => element));
  const selectedRoots = roots.filter(({ element }) => {
    let parent = element.parentElement;
    while (parent && parent !== feed) {
      if (rootSet.has(parent)) return false;
      parent = parent.parentElement;
    }
    return true;
  });
  const assistantRoots = selectedRoots.filter(({ role }) => role === "assistant").map(({ element }) => {
    const rawMarkdown = Array.from(element.querySelectorAll(selectors.assistantMarkdownProbe));
    const markdownElementMatchesCount = Array.from(element.querySelectorAll("*")).filter((descendant) => descendant.matches(selectors.assistantMarkdownProbe)).length;
    const outermostMarkdown = outermostMatches(element, selectors.assistantMarkdownProbe);
    const rejectedByNestedAssistantFilter: ClaudeAdapterStructureDiagnostic["assistantRoots"][number]["rejectedByNestedAssistantFilter"] = [];
    const otherMarkdownExclusions: ClaudeAdapterStructureDiagnostic["assistantRoots"][number]["otherMarkdownExclusions"] = [];
    let retainedCount = 0;
    for (const markdown of rawMarkdown) {
      if (isInComposer(markdown)) {
        otherMarkdownExclusions.push({ element: summarize(markdown, element), reason: "Inside the excluded chat composer." });
        continue;
      }
      if (!outermostMarkdown.includes(markdown)) {
        otherMarkdownExclusions.push({ element: summarize(markdown, element), reason: "Nested under another .markdown match; existing outermostMatches keeps only the outermost selector match." });
        continue;
      }
      const nestedAssistant = markdown.closest(".assistant.message.assistant-message");
      if (nestedAssistant !== null && nestedAssistant !== element) {
        rejectedByNestedAssistantFilter.push({
          element: summarize(markdown, element),
          reason: "closest('.assistant.message.assistant-message') found a nested assistant wrapper that is not the selected root.",
        });
      } else {
        retainedCount += 1;
      }
    }
    const relevant = Array.from(element.querySelectorAll("*"))
      .filter((descendant) => {
        const tag = descendant.tagName.toLowerCase();
        return descendant.matches(selectors.userRoot)
          || descendant.matches(selectors.assistantRoot) || descendant.matches(selectors.assistantMarkdownProbe)
          || ["pre", "code", "p", "ul", "ol", "li", "blockquote", "a", "h1", "h2", "h3", "h4", "h5", "h6"].includes(tag)
          || classesOf(descendant).some((token) => ["user", "assistant", "message", "body", "content", "markdown", "markdown-block", "response", "answer"].includes(token));
      });
    return {
      root: summarize(element, element),
      rawMarkdownDescendantCount: rawMarkdown.length,
      markdownElementMatchesCount,
      markdownSelectorCountDiscrepancy: rawMarkdown.length - markdownElementMatchesCount,
      outermostMarkdownCandidateCount: outermostMarkdown.length,
      retainedAfterNestedAssistantFilterCount: retainedCount,
      rejectedByNestedAssistantFilterCount: rejectedByNestedAssistantFilter.length,
      rejectedByNestedAssistantFilter,
      otherMarkdownExclusions,
      relevantDescendants: relevant.slice(0, maxRelevantDescendantsPerAssistant).map((descendant) => summarize(descendant, element)),
      omittedRelevantDescendantCount: Math.max(0, relevant.length - maxRelevantDescendantsPerAssistant),
    };
  });

  return emptyResult(
    userMatches,
    userStructuralCandidates,
    Math.max(0, userCandidates.length - maxUserCandidates),
    assistantRoots,
    userElementMatches,
  );
}
