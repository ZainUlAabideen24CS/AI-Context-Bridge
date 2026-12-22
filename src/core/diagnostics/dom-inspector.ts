import type { SupportedPlatform } from "../../shared/types/platform";
import type { DeepSeekStructureDiagnostic, DeepSeekStructureNode, DiagnosticBoundary, DiagnosticElement, DiagnosticMessageGroup, DiagnosticNodeSummary, DomDiagnosticReport } from "../../shared/types/diagnostics";

/** Self-contained for chrome.scripting.executeScript({ func }); never reads page text or form values. */
export function inspectDomStructure(): DomDiagnosticReport {
  const host = window.location.hostname.toLowerCase().replace(/\.$/, "");
  const platforms: Record<string, SupportedPlatform> = {
    "claude.ai": "claude", "gemini.google.com": "gemini", "chat.deepseek.com": "deepseek",
    "perplexity.ai": "perplexity", "www.perplexity.ai": "perplexity",
  };
  const platform = platforms[host];
  if (!platform) throw new Error("Unsupported diagnostic hostname.");

  const url = new URL(window.location.href);
  url.search = ""; url.hash = "";
  const route = url.pathname.split("/").filter(Boolean);
  const safeRoutes = new Set(["chat", "app", "search", "c", "conversation"]);
  const pageUrl = `${url.origin}${route.length ? `/${safeRoutes.has(route[0]!.toLowerCase()) ? route[0] : "%3Credacted%3E"}${route.length > 1 ? "/%3Credacted%3E" : ""}` : "/"}`;

  const all = Array.from(document.querySelectorAll("*"));
  const words = new Set("message messages conversation chat turn assistant user prompt response answer feed thread markdown prose content code block container body list item group article root main transcript reply question human model query response-element user-query user-container user-query-content infinite-scroller".split(" "));
  const languageNames = new Set("text plain plaintext javascript js jsx typescript ts tsx python py html css json bash sh shell sql java c cpp csharp cs go rust ruby php xml yaml yml markdown md diff dockerfile".split(" "));
  const safeTokens = (value: string): string[] => value
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .split(/[-_\s]+/).map((v) => v.toLowerCase()).filter((v) => words.has(v));
  const classesOf = (el: Element): string[] => [...new Set((el.getAttribute("class") ?? "").split(/\s+/).flatMap((token) => {
    const language = /^language-([a-z0-9+#.-]{1,20})$/i.exec(token)?.[1]?.toLowerCase();
    if (language && languageNames.has(language)) return [`language-${language}`];
    const parts = safeTokens(token);
    return parts.length > 1 ? [...parts, parts.join("-")] : parts;
  }))].slice(0, 16);
  const isInteractive = (el: Element): boolean => /^(button|input|select|textarea|option|summary)$/.test(el.tagName.toLowerCase())
    || el.getAttribute("role")?.toLowerCase() === "button" || (el.tagName.toLowerCase() === "a" && el.hasAttribute("href"));
  type Classification = { role: DiagnosticElement["role"]; reason: string | null; confidence: NonNullable<DiagnosticElement["roleConfidence"]> };
  const classify = (el: Element): Classification => {
    const role = (el.getAttribute("role") ?? "").toLowerCase();
    if (role === "user" || role === "assistant") return { role, reason: `Explicit role attribute role=${role}`, confidence: "explicit" };
    for (const name of ["data-message-author-role", "data-role", "data-turn"]) {
      const value = (el.getAttribute(name) ?? "").toLowerCase();
      if (value === "user" || value === "assistant") return { role: value, reason: `Explicit ${name}=${value}`, confidence: "explicit" };
    }
    const label = (el.getAttribute("aria-label") ?? "").trim().toLowerCase();
    if (/^(user|you said|your message)\b/.test(label)) return { role: "user", reason: "aria-label begins with a user-message phrase (label value redacted)", confidence: "heuristic" };
    if (/^(assistant|response|answer|model|.* responded)\b/.test(label)) return { role: "assistant", reason: "aria-label begins with an assistant-response phrase (label value redacted)", confidence: "heuristic" };

    const tag = el.tagName.toLowerCase();
    const dataTest = safeTokens(el.getAttribute("data-testid") ?? "");
    const dataCds = safeTokens(el.getAttribute("data-cds") ?? "");
    const classes = classesOf(el);
    const signals = [...dataTest, ...dataCds, ...classes];
    if (platform === "gemini") {
      if (tag === "user-query" || signals.includes("user-query") || signals.includes("user-query-content") || signals.includes("user-container")) return { role: "user", reason: "Gemini structural marker: user-query/user-query-content/user-container", confidence: "platform-signal" };
      if (tag === "response-element") return { role: "assistant", reason: "Gemini custom element tag: response-element", confidence: "platform-signal" };
    }
    if (platform === "deepseek" && classes.includes("assistant-message-main-content")) return { role: "assistant", reason: "DeepSeek class marker: assistant-message-main-content", confidence: "platform-signal" };
    if (platform === "claude") {
      if (!isInteractive(el) && signals.includes("user")) return { role: "user", reason: "Claude data-testid/data-cds/class semantic token: user", confidence: "platform-signal" };
      if (!isInteractive(el) && signals.includes("assistant")) return { role: "assistant", reason: "Claude data-testid/data-cds/class semantic token: assistant", confidence: "platform-signal" };
    }
    if (platform === "perplexity" && !isInteractive(el) && classes.includes("prose")) return { role: "assistant", reason: "Perplexity prose class; heuristic response-content signal", confidence: "heuristic" };
    if (signals.includes("user") && !isInteractive(el)) return { role: "user", reason: "Semantic user token in structural attribute/class", confidence: "heuristic" };
    if (signals.some((v) => ["assistant", "response", "answer", "markdown"].includes(v)) && !isInteractive(el)) return { role: "assistant", reason: "Semantic response token in structural attribute/class", confidence: "heuristic" };
    return { role: "unknown", reason: null, confidence: "unknown" };
  };
  const structuralValue = (name: string, raw: string): string => {
    const value = raw.trim().toLowerCase();
    if (["role", "data-message-author-role", "data-role", "data-turn"].includes(name)) return /^(article|feed|group|list|listitem|main|region|log|presentation|none|user|assistant)$/.test(value) ? value : "<redacted>";
    if (name === "data-testid" || name === "data-cds") {
      const tokens = safeTokens(value).slice(0, 8);
      return tokens.length ? tokens.join("-") : "<redacted>";
    }
    if (name === "class") {
      const count = classesOf({ getAttribute: (n: string) => n === "class" ? raw : null } as Element).length;
      return `<${count} relevant class tokens>`;
    }
    if (name === "aria-label") {
      if (/^(user|you said|your message)\b/.test(value)) return "<role-label:user>";
      if (/^(assistant|response|answer|model|.* responded)\b/.test(value)) return "<role-label:assistant>";
      return "<redacted-label>";
    }
    if (name === "data-message-id" || name === "data-conversation-id") return "<redacted>";
    if (/^aria-(hidden|busy|expanded|selected|atomic)$/.test(name)) return /^(true|false)$/.test(value) ? value : "<redacted>";
    if (name === "aria-live") return /^(off|polite|assertive)$/.test(value) ? value : "<redacted>";
    if (name === "aria-current") return /^(page|step|location|date|time|true|false)$/.test(value) ? value : "<redacted>";
    return "<redacted>";
  };
  const pathOf = (el: Element): string => {
    const parts: string[] = []; let current: Element | null = el;
    while (current && parts.length < 10) {
      const tag = current.tagName.toLowerCase();
      let index = 1; let sibling = current.previousElementSibling;
      while (sibling) { if (sibling.tagName === current.tagName) index++; sibling = sibling.previousElementSibling; }
      parts.unshift(`${tag}:nth-of-type(${index})`); current = current.parentElement;
    }
    return parts.join(" > ");
  };
  const summarize = (el: Element, order: number, reasons: string[] = []): DiagnosticElement => {
    const classification = classify(el);
    const attributeNames = Array.from(el.attributes).map((a) => a.name.toLowerCase()).filter((n) => n.startsWith("data-") || n.startsWith("aria-") || n === "role" || n === "class").sort();
    const dataAttributes: Record<string, string> = {}; const ariaAttributes: Record<string, string> = {}; const safeAttributes: Record<string, string> = {};
    for (const name of attributeNames) {
      const value = structuralValue(name, el.getAttribute(name) ?? ""); safeAttributes[name] = value;
      if (name.startsWith("data-")) dataAttributes[name] = value;
      if (name.startsWith("aria-")) ariaAttributes[name] = value;
    }
    const ancestors: string[] = []; let parent = el.parentElement; let depth = 0;
    while (parent) { depth++; if (ancestors.length < 5) ancestors.unshift(parent.tagName.toLowerCase()); parent = parent.parentElement; }
    return {
      order, tag: el.tagName.toLowerCase(), depth, candidateReasons: reasons, attributeNames,
      dataAttributes, ariaAttributes, safeAttributes, role: classification.role, roleReason: classification.reason,
      roleConfidence: classification.confidence, interactive: isInteractive(el), path: pathOf(el), parentTags: ancestors,
      childTags: Array.from(el.children).slice(0, 30).map((c) => c.tagName.toLowerCase()),
      observedAttributeSelectors: attributeNames.map((n) => `[${n}]`), relevantClasses: classesOf(el),
    };
  };

  const makeDeepSeekStructure = (): DeepSeekStructureDiagnostic => {
    const safeClassWords = new Set("user assistant message turn answer response prompt query markdown prose content code block list item group article root main transcript reply question human model container body heading paragraph deepseek ds chat text wrapper inner outer".split(" "));
    const exactSafeClasses = (element: Element): { tokens: string[]; redacted: number } => {
      const tokens = Array.from(element.classList);
      const safe = tokens.filter((token) => {
        if (!/^[a-z][a-z0-9]*(?:[-_][a-z][a-z0-9]*)*$/i.test(token)) return false;
        return token.toLowerCase().split(/[-_]+/).every((part) => safeClassWords.has(part));
      });
      return { tokens: safe, redacted: Math.max(0, tokens.length - safe.length) };
    };
    const allowedStructuralAttributes = [
      "role", "data-message-author-role", "data-role", "data-turn", "data-testid", "data-cds",
      "aria-label", "aria-roledescription", "aria-level", "aria-posinset", "aria-setsize",
    ];
    const safeStructuralAttributes = (element: Element): Record<string, string> => {
      const attributes: Record<string, string> = {};
      for (const name of allowedStructuralAttributes) {
        if (element.hasAttribute(name)) attributes[name] = structuralValue(name, element.getAttribute(name) ?? "");
      }
      return attributes;
    };
    // Only detect whether text nodes exist. Never access nodeValue, textContent, or innerText.
    const hasTextBearingDescendant = (element: Element): boolean => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      return walker.nextNode() !== null;
    };
    // Inspect text-node whitespace transiently to flag meaningful content; never retain or serialize values.
    const hasMeaningfulTextBearingDescendant = (element: Element): boolean => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        if ((node.nodeValue ?? "").trim().length > 0) return true;
        node = walker.nextNode();
      }
      return false;
    };
    const hierarchyNode = (element: Element) => {
      const classes = exactSafeClasses(element);
      return {
        tag: element.tagName.toLowerCase(), exactClassTokens: classes.tokens,
        redactedClassTokenCount: classes.redacted, hasTextBearingDescendant: hasTextBearingDescendant(element),
        hasMeaningfulTextBearingDescendant: hasMeaningfulTextBearingDescendant(element),
        structuralAttributes: safeStructuralAttributes(element),
      };
    };
    const userMarkersWithin = (root: Element): DeepSeekStructureNode["userSpecificStructuralMarkers"] => {
      const markers: DeepSeekStructureNode["userSpecificStructuralMarkers"] = [];
      for (const markerElement of [root, ...Array.from(root.querySelectorAll("*"))]) {
        const markerOrder = all.indexOf(markerElement);
        const markerPath = pathOf(markerElement);
        for (const token of exactSafeClasses(markerElement).tokens) {
          if (token.toLowerCase().split(/[-_]+/).includes("user")) {
            markers.push({ order: markerOrder, tag: markerElement.tagName.toLowerCase(), path: markerPath, source: "class", value: token });
          }
        }
        const safeAttributes = safeStructuralAttributes(markerElement);
        for (const name of ["role", "data-message-author-role", "data-role", "data-turn"] as const) {
          if (safeAttributes[name] === "user") {
            markers.push({ order: markerOrder, tag: markerElement.tagName.toLowerCase(), path: markerPath, source: "role-attribute", value: name });
          }
        }
        for (const name of ["data-testid", "data-cds"] as const) {
          const safeValue = safeAttributes[name];
          if (safeValue && safeValue !== "<redacted>" && safeValue.split(/[-_\s]+/).includes("user")) {
            markers.push({ order: markerOrder, tag: markerElement.tagName.toLowerCase(), path: markerPath, source: name, value: safeValue });
          }
        }
        if (markers.length >= 24) break;
      }
      return markers;
    };
    const assistantRoots = all.map((element, order) => ({ element, order, classification: classify(element) }))
      .filter((candidate) => candidate.classification.reason === "DeepSeek class marker: assistant-message-main-content");
    const candidates = all.map((element, order) => ({ element, order, classification: classify(element) }))
      .filter(({ element, classification }) => {
        const classes = classesOf(element);
        const rawRoleSignal = ["role", "data-message-author-role", "data-role", "data-turn"].some((name) => {
          const value = (element.getAttribute(name) ?? "").trim().toLowerCase();
          return value === "user" || value === "assistant";
        });
        const dataSignal = [element.getAttribute("data-testid") ?? "", element.getAttribute("data-cds") ?? ""]
          .some((value) => safeTokens(value).some((token) => ["message", "user", "assistant", "turn", "response"].includes(token)));
        return classes.includes("message") || classification.reason === "DeepSeek class marker: assistant-message-main-content"
          || rawRoleSignal || dataSignal;
      });
    const relevantTagNames = new Set(["article", "blockquote", "code", "h1", "h2", "h3", "h4", "h5", "h6", "li", "ol", "p", "pre", "ul"]);
    const maxCandidates = 120;
    const maxAncestors = 5;
    const maxChildren = 12;
    const maxDescendants = 32;
    const prioritizedCandidates = [
      ...candidates.filter(({ element }) => element.classList.contains("ds-message")),
      ...candidates.filter(({ classification }) => classification.reason === "DeepSeek class marker: assistant-message-main-content"),
      ...candidates.filter(({ element, classification }) => !element.classList.contains("ds-message")
        && classification.reason !== "DeepSeek class marker: assistant-message-main-content"),
    ];
    const selected = prioritizedCandidates.slice(0, maxCandidates).map(({ element, order, classification }): DeepSeekStructureNode => {
      const classes = exactSafeClasses(element);
      const parent = element.parentElement;
      const ancestors: Element[] = [];
      let ancestor = parent;
      while (ancestor && ancestors.length < maxAncestors) { ancestors.unshift(ancestor); ancestor = ancestor.parentElement; }
      const descendantElements = Array.from(element.querySelectorAll("*"));
      const relevantDescendants = descendantElements
        .map((descendant) => ({ descendant, summary: classify(descendant), classTokens: classesOf(descendant) }))
        .filter(({ descendant, summary, classTokens }) => summary.role !== "unknown"
          || relevantTagNames.has(descendant.tagName.toLowerCase())
          || classTokens.some((token) => ["message", "user", "assistant", "content", "markdown", "code", "block"].includes(token)
            || token.includes("message"))
          || hasTextBearingDescendant(descendant))
        .slice(0, element.classList.contains("ds-message") ? maxDescendants : 10)
        .map(({ descendant }) => {
          const childClasses = exactSafeClasses(descendant);
          return {
            order: all.indexOf(descendant),
            tag: descendant.tagName.toLowerCase(),
            path: pathOf(descendant),
            exactClassTokens: childClasses.tokens,
            redactedClassTokenCount: childClasses.redacted,
            structuralAttributes: safeStructuralAttributes(descendant),
            hasTextBearingDescendant: hasTextBearingDescendant(descendant),
            hasMeaningfulTextBearingDescendant: hasMeaningfulTextBearingDescendant(descendant),
          };
        });
      const containedAssistantRootOrders = assistantRoots
        .filter((root) => root.element !== element && element.contains(root.element))
        .map((root) => root.order);
      const followingAssistantRootOrder = assistantRoots
        .filter((root) => root.element !== element && Boolean(element.compareDocumentPosition(root.element) & Node.DOCUMENT_POSITION_FOLLOWING))
        .sort((left, right) => left.order - right.order)[0]?.order ?? null;
      const parentChildStructures = parent ? Array.from(parent.children).slice(0, 30).map((child) => {
        const childClasses = exactSafeClasses(child);
        return {
          order: all.indexOf(child), tag: child.tagName.toLowerCase(), path: pathOf(child),
          exactClassTokens: childClasses.tokens, redactedClassTokenCount: childClasses.redacted,
          structuralAttributes: safeStructuralAttributes(child),
          hasMeaningfulTextBearingDescendant: hasMeaningfulTextBearingDescendant(child),
          containsAssistantContentRoot: assistantRoots.some((root) => child === root.element || child.contains(root.element)),
        };
      }) : [];
      const nearbyNonMessageStructures = element.classList.contains("ds-message") && containedAssistantRootOrders.length === 0 && parent
        ? Array.from(parent.children)
          .filter((sibling) => sibling !== element && !sibling.classList.contains("ds-message") && !isInteractive(sibling)
            && !["nav", "aside", "form", "input", "textarea", "select", "button"].includes(sibling.tagName.toLowerCase()))
          .filter((sibling) => hasMeaningfulTextBearingDescendant(sibling) || userMarkersWithin(sibling).length > 0)
          .slice(0, 8)
          .map((sibling) => {
            const siblingClass = exactSafeClasses(sibling);
            const siblingClassification = classify(sibling);
            const descendants = Array.from(sibling.querySelectorAll("*"))
              .filter((descendant) => hasMeaningfulTextBearingDescendant(descendant)
                || userMarkersWithin(descendant).length > 0
                || ["article", "blockquote", "p", "pre", "ul", "ol", "li"].includes(descendant.tagName.toLowerCase()))
              .slice(0, 16)
              .map((descendant) => {
                const descendantClasses = exactSafeClasses(descendant);
                return {
                  tag: descendant.tagName.toLowerCase(), exactClassTokens: descendantClasses.tokens,
                  redactedClassTokenCount: descendantClasses.redacted,
                  structuralAttributes: safeStructuralAttributes(descendant),
                  hasMeaningfulTextBearingDescendant: hasMeaningfulTextBearingDescendant(descendant),
                };
              });
            return {
              order: all.indexOf(sibling), relationship: "sibling-under-same-parent" as const,
              tag: sibling.tagName.toLowerCase(), path: pathOf(sibling), exactClassTokens: siblingClass.tokens,
              redactedClassTokenCount: siblingClass.redacted, structuralAttributes: safeStructuralAttributes(sibling),
              hasMeaningfulTextBearingDescendant: hasMeaningfulTextBearingDescendant(sibling),
              role: siblingClassification.confidence === "explicit" ? siblingClassification.role : "unknown" as const,
              roleReason: siblingClassification.confidence === "explicit" ? siblingClassification.reason : null,
              userSpecificStructuralMarkers: userMarkersWithin(sibling).map(({ source, value }) => ({ source, value })),
              descendants,
            };
          })
        : [];
      const reportedClassification = classification.role === "user" && classification.confidence !== "explicit"
        ? { role: "unknown" as const, reason: null, confidence: "unknown" as const }
        : classification;
      return {
        order,
        tag: element.tagName.toLowerCase(),
        path: pathOf(element),
        exactClassTokens: classes.tokens,
        redactedClassTokenCount: classes.redacted,
        role: reportedClassification.role,
        roleReason: reportedClassification.reason,
        confidence: reportedClassification.confidence,
        interactive: isInteractive(element),
        hasTextBearingDescendant: hasTextBearingDescendant(element),
        hasMeaningfulTextBearingDescendant: hasMeaningfulTextBearingDescendant(element),
        structuralAttributes: safeStructuralAttributes(element),
        parent: parent ? hierarchyNode(parent) : null,
        ancestors: ancestors.map(hierarchyNode),
        children: Array.from(element.children).slice(0, maxChildren).map(hierarchyNode),
        previousElementSibling: element.previousElementSibling ? hierarchyNode(element.previousElementSibling) : null,
        nextElementSibling: element.nextElementSibling ? hierarchyNode(element.nextElementSibling) : null,
        parentChildStructures,
        nearbyNonMessageStructures,
        relevantDescendants,
        userSpecificStructuralMarkers: userMarkersWithin(element),
        containsAssistantContentRoot: containedAssistantRootOrders.length > 0,
        containedAssistantRootOrders,
        followingAssistantRootOrder,
      };
    });
    const dsMessageCandidates = selected.filter((candidate) => candidate.exactClassTokens.includes("ds-message"));
    const dsMessagePatternMap = new Map<string, DeepSeekStructureDiagnostic["dsMessagePatterns"][number]>();
    for (const candidate of dsMessageCandidates) {
      const pattern = {
        parent: candidate.parent ? {
          tag: candidate.parent.tag,
          exactClassTokens: candidate.parent.exactClassTokens,
          redactedClassTokenCount: candidate.parent.redactedClassTokenCount,
        } : null,
        parentChildStructures: candidate.parentChildStructures.map(({ tag, exactClassTokens, redactedClassTokenCount, containsAssistantContentRoot }) => ({
          tag, exactClassTokens, redactedClassTokenCount, containsAssistantContentRoot,
        })),
        directChildren: candidate.children.map(({ tag, exactClassTokens, redactedClassTokenCount }) => ({ tag, exactClassTokens, redactedClassTokenCount })),
        relevantDescendants: candidate.relevantDescendants.map(({ tag, exactClassTokens, redactedClassTokenCount, structuralAttributes }) => ({ tag, exactClassTokens, redactedClassTokenCount, structuralAttributes })),
        containsAssistantContentRoot: candidate.containsAssistantContentRoot,
      };
      const key = JSON.stringify(pattern);
      const existing = dsMessagePatternMap.get(key);
      if (existing) {
        existing.occurrences++;
        existing.candidateOrders.push(candidate.order);
      } else {
        dsMessagePatternMap.set(key, { ...pattern, occurrences: 1, candidateOrders: [candidate.order] });
      }
    }
    return {
      format: "deepseek-structure-diagnostic-v4",
      messageClassCandidateCount: candidates.filter(({ element }) => classesOf(element).includes("message")).length,
      assistantMarkerCandidateCount: assistantRoots.length,
      dsMessageCandidateCount: dsMessageCandidates.length,
      dsMessageCandidates,
      dsMessagePatterns: [...dsMessagePatternMap.values()],
      dsMessageComparison: {
        assistantRootWrapperCount: dsMessageCandidates.filter((candidate) => candidate.containsAssistantContentRoot).length,
        noAssistantRootWrapperCount: dsMessageCandidates.filter((candidate) => !candidate.containsAssistantContentRoot).length,
        noAssistantRootWithUserMarkersCount: dsMessageCandidates.filter((candidate) => !candidate.containsAssistantContentRoot && candidate.userSpecificStructuralMarkers.length > 0).length,
        noAssistantRootWithoutUserMarkersCount: dsMessageCandidates.filter((candidate) => !candidate.containsAssistantContentRoot && candidate.userSpecificStructuralMarkers.length === 0).length,
        nearbyNonMessageStructureCount: dsMessageCandidates.reduce((count, candidate) => count + candidate.nearbyNonMessageStructures.length, 0),
        note: "Structural grouping only. Only explicit role attributes classify a user role in this DeepSeek report. Absence of an assistant root or user marker does not establish that a candidate is a user message.",
      },
      candidates: selected,
      omittedCandidateCount: Math.max(0, candidates.length - selected.length),
      privacyNote: "Structural metadata only. Exact class tokens are allowlisted; other class values are redacted. Non-whitespace text-node presence is checked transiently; text values are never retained or reported. No HTML, URLs, IDs, form values, or message content are included.",
    };
  };

  const candidates: Array<{ el: Element; summary: DiagnosticElement }> = [];
  const controls: DiagnosticNodeSummary[] = [];
  all.forEach((el, order) => {
    const c = classify(el); const tag = el.tagName.toLowerCase();
    const attrSignals = [el.getAttribute("data-testid") ?? "", el.getAttribute("data-cds") ?? "", el.getAttribute("aria-label") ?? ""].some((v) => /message|conversation|chat|turn|assistant|user|prompt|response|answer|feed|thread|query|infinite-scroller/i.test(v));
    const classSignals = classesOf(el).length > 0;
    const explicit = c.confidence === "explicit";
    const customSignal = tag.includes("-") && /message|query|response|turn/i.test(tag);
    const candidate = explicit || attrSignals || classSignals || customSignal || tag === "article";
    if (!candidate) return;
    const summary = summarize(el, order, [
      ...(explicit ? ["explicit speaker role attribute"] : []), ...(attrSignals ? ["semantic data/aria attribute marker"] : []),
      ...(classSignals ? ["safe semantic class token"] : []), ...(customSignal ? ["message-like custom element tag"] : []), ...(tag === "article" ? ["article element"] : []),
    ]);
    if (summary.interactive) {
      if (controls.length < 5) controls.push({ order, tag, path: summary.path!, role: c.role, roleReason: c.reason, roleConfidence: c.confidence, dataAttributes: summary.dataAttributes, ariaAttributes: summary.ariaAttributes, relevantClasses: summary.relevantClasses, childTags: summary.childTags });
    }
    candidates.push({ el, summary });
  });

  const meaningful = candidates.filter(({ summary }) => !summary.interactive);
  const nodeSummary = (el: Element, index: number): DiagnosticNodeSummary => {
    const s = summarize(el, index);
    return { order: index, tag: s.tag, path: s.path!, role: s.role, roleReason: s.roleReason ?? null, roleConfidence: s.roleConfidence!, dataAttributes: s.dataAttributes, ariaAttributes: s.ariaAttributes, relevantClasses: s.relevantClasses, childTags: s.childTags.slice(0, 12) };
  };
  for (const item of meaningful) {
    item.summary.nearestMeaningfulAncestors = meaningful.filter((p) => p.el !== item.el && p.el.contains(item.el))
      .sort((a, b) => b.summary.depth - a.summary.depth).slice(0, 2).map((p) => nodeSummary(p.el, p.summary.order));
    item.summary.descendantSignals = meaningful.filter((d) => d.el !== item.el && item.el.contains(d.el)).slice(0, 3).map((d) => nodeSummary(d.el, d.summary.order));
    item.summary.nestedCandidateCount = meaningful.filter((d) => d.el !== item.el && item.el.contains(d.el)).length;
  }
  const topLevel = meaningful.filter(({ el, summary }) => (summary.role === "user" || summary.role === "assistant")
    && !meaningful.some((p) => p.el !== el && p.el.contains(el) && p.summary.role === summary.role));
  const codeNodes = all.map((el, order) => ({ el, order })).filter(({ el }) => ["pre", "code"].includes(el.tagName.toLowerCase()));
  const messageGroups: DiagnosticMessageGroup[] = topLevel.map(({ el, summary }) => {
    const descendants = meaningful.filter((d) => d.el !== el && el.contains(d.el));
    const codeWithin = codeNodes.filter((c) => c.el === el || el.contains(c.el));
    return {
      order: summary.order, role: summary.role as "user" | "assistant", roleReason: summary.roleReason ?? "No explicit role reason recorded", confidence: summary.roleConfidence as "explicit" | "platform-signal" | "heuristic",
      container: summary, nestedCandidateCount: descendants.length,
      nestedCandidates: descendants.slice(0, 3).map((d) => nodeSummary(d.el, d.summary.order)),
      preCount: codeWithin.filter((c) => c.el.tagName.toLowerCase() === "pre").length,
      codeCount: codeWithin.filter((c) => c.el.tagName.toLowerCase() === "code").length,
      codeElements: codeWithin.slice(0, 3).map((c) => nodeSummary(c.el, c.order)),
    };
  });
  const boundaries: DiagnosticBoundary[] = all.flatMap((el) => {
    const tag = el.tagName.toLowerCase(); const role = (el.getAttribute("role") ?? "").toLowerCase(); const classes = classesOf(el);
    const isBoundary = tag === "main" || role === "feed" || role === "log" || classes.includes("infinite-scroller") || (el.getAttribute("data-testid") ?? "").toLowerCase().includes("conversation");
    if (!isBoundary) return [];
    const relevantGroups = messageGroups.filter((g) => {
      const candidate = candidates.find((c) => c.summary.order === g.order);
      return candidate !== undefined && el.contains(candidate.el);
    });
    const s = summarize(el, all.indexOf(el));
    const result: DiagnosticBoundary = { tag, path: s.path!, reason: tag === "main" ? "main landmark" : role ? `role=${role}` : "conversation/feed structural marker", messageGroupCount: relevantGroups.length, dataAttributes: s.dataAttributes, ariaAttributes: s.ariaAttributes, relevantClasses: s.relevantClasses };
    return [result];
  }).slice(0, 12);
  const codeElements = codeNodes.map(({ el, order }) => summarize(el, order, [el.tagName.toLowerCase() === "pre" ? "preformatted code container" : "code element"]));
  const counts = { user: 0, assistant: 0, unknown: 0 };
  for (const { summary } of meaningful) counts[summary.role]++;
  const max = 250;
  return {
    platform, hostname: host, pageUrl, documentRoot: document.documentElement.tagName.toLowerCase(), inspectedAt: new Date().toISOString(),
    scannedElementCount: all.length, messageLikeCount: meaningful.length, classifiedCounts: counts,
    elements: meaningful.slice(0, max).map((x) => x.summary), messageGroups,
    classifiedElements: meaningful.filter(({ summary }) => summary.role !== "unknown").slice(0, max).map((x) => x.summary),
    classifiedElementsTruncated: meaningful.filter(({ summary }) => summary.role !== "unknown").length > max,
    interactiveControlCount: candidates.filter((c) => c.summary.interactive).length, interactiveControlExamples: controls,
    conversationBoundaries: boundaries, codeBlockCount: codeNodes.filter((c) => c.el.tagName.toLowerCase() === "pre").length,
    codeElementCount: codeNodes.filter((c) => c.el.tagName.toLowerCase() === "code").length, codeElements: codeElements.slice(0, max),
    truncated: meaningful.length > max || codeElements.length > max,
    ...(platform === "deepseek" ? { deepseekStructure: makeDeepSeekStructure() } : {}),
    privacy: "Structural metadata only. No text nodes, message bodies, form values, raw HTML, or unsanitized attribute values were collected.",
    note: "Candidates are heuristic DOM observations, not verified selectors. Role reasons and confidence distinguish observed signals from inference; virtualized/unloaded messages are unavailable.",
  };
}
