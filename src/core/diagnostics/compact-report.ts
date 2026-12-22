import type {
  ClaudeDiagnosticRoleCandidate,
  ClaudeDiagnosticRoot,
  ClaudeRootPattern,
  CompactDiagnosticPattern,
  CompactDomDiagnosticReport,
  DiagnosticElement,
  DiagnosticNodeSummary,
  DetailedClaudeDiagnosticReport,
  DomDiagnosticReport,
} from "../../shared/types/diagnostics";

export interface CompactDiagnosticResult {
  report: CompactDomDiagnosticReport;
  json: string;
  byteLength: number;
}

const DEFAULT_MAX_BYTES = 15 * 1024;
const MAX_ATTRIBUTE_VALUES_PER_GROUP = 16;
const MAX_CLASSES_PER_GROUP = 12;
const MAX_CHILD_TAGS_PER_GROUP = 16;

function sortedRecord(record: Record<string, string>, limit: number): { value: Record<string, string>; omitted: number } {
  const validAttributeName = (name: string) => name.length <= 80 && /^data-[a-z0-9:_-]+$/i.test(name)
    || name.length <= 80 && /^aria-[a-z0-9:_-]+$/i.test(name);
  const originalEntries = Object.entries(record);
  const entries = originalEntries
    .filter(([name, value]) => validAttributeName(name) && value.length <= 100)
    .sort(([left], [right]) => left.localeCompare(right));
  return {
    value: Object.fromEntries(entries.slice(0, limit)),
    omitted: Math.max(0, originalEntries.length - Math.min(entries.length, limit)),
  };
}

function compactStructure(element: DiagnosticElement): CompactDiagnosticPattern["structure"] {
  const data = sortedRecord(element.dataAttributes, MAX_ATTRIBUTE_VALUES_PER_GROUP);
  const aria = sortedRecord(element.ariaAttributes, MAX_ATTRIBUTE_VALUES_PER_GROUP);
  const classes = [...new Set(element.relevantClasses)].sort();
  const children = [...element.childTags];

  return {
    tag: element.tag.slice(0, 60),
    roleAttribute: element.safeAttributes.role ?? null,
    roleReason: element.roleReason ?? null,
    confidence: element.roleConfidence ?? "unknown",
    dataAttributes: data.value,
    ariaAttributes: aria.value,
    relevantClasses: classes.slice(0, MAX_CLASSES_PER_GROUP),
    parentTags: element.parentTags.slice(-5).map((tag) => tag.slice(0, 40)),
    childTags: children.slice(0, MAX_CHILD_TAGS_PER_GROUP).map((tag) => tag.slice(0, 40)),
    observedAttributeSelectors: [...new Set(element.observedAttributeSelectors)]
      .filter((selector) => /^\[(?:data|aria)-[a-z0-9:_-]{1,80}\]$/i.test(selector) || selector === "[role]")
      .sort()
      .slice(0, MAX_ATTRIBUTE_VALUES_PER_GROUP),
    omittedAttributeCount: data.omitted + aria.omitted
      + Math.max(0, classes.length - MAX_CLASSES_PER_GROUP)
      + Math.max(0, element.observedAttributeSelectors.length - MAX_ATTRIBUTE_VALUES_PER_GROUP)
      + Math.max(0, children.length - MAX_CHILD_TAGS_PER_GROUP),
    nestedCandidateCount: element.nestedCandidateCount ?? 0,
    preCount: element.preCount ?? 0,
    codeCount: element.codeCount ?? 0,
    nearestMeaningfulAncestors: element.nearestMeaningfulAncestors?.slice(0, 2),
    descendantSignals: element.descendantSignals?.slice(0, 3),
  };
}

function groupElements(
  elements: DiagnosticElement[],
  role: CompactDiagnosticPattern["role"],
): CompactDiagnosticPattern[] {
  const groups = new Map<string, { structure: CompactDiagnosticPattern["structure"]; orders: number[]; paths: string[] }>();
  for (const element of elements) {
    const structure = compactStructure(element);
    const signature = JSON.stringify(structure);
    const existing = groups.get(signature);
    if (existing) { existing.orders.push(element.order); if (element.path) existing.paths.push(element.path); }
    else groups.set(signature, { structure, orders: [element.order], paths: element.path ? [element.path] : [] });
  }

  return [...groups.values()]
    .map(({ structure, orders, paths }) => ({
      role,
      occurrences: orders.length,
      structure,
      exampleOrders: orders.slice(0, 3),
      examplePaths: paths.slice(0, 3),
    }))
    .sort((left, right) => right.occurrences - left.occurrences || left.structure.tag.localeCompare(right.structure.tag));
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function toNodeSummary(element: DiagnosticElement): DiagnosticNodeSummary {
  return {
    order: element.order,
    tag: element.tag,
    path: element.path ?? "<path-unavailable>",
    role: element.role,
    roleReason: element.roleReason ?? null,
    roleConfidence: element.roleConfidence ?? "unknown",
    dataAttributes: element.dataAttributes,
    ariaAttributes: element.ariaAttributes,
    relevantClasses: element.relevantClasses,
    childTags: element.childTags.slice(0, 20),
  };
}

/** Detailed Claude-only structure report; intentionally not constrained by the compact 15 KB budget. */
export function createDetailedClaudeDiagnosticReport(source: DomDiagnosticReport): {
  report: DetailedClaudeDiagnosticReport;
  json: string;
  byteLength: number;
} {
  if (source.platform !== "claude") throw new Error("Detailed Claude diagnostics are only available on Claude pages.");

  const groups = [...(source.messageGroups ?? [])].sort((a, b) => a.order - b.order);
  const rootsByOrder = new Map(groups.map((group) => [group.order, group]));
  const candidateElements = new Map<number, DiagnosticElement>();
  for (const element of source.classifiedElements ?? source.elements) {
    if (element.role === "user" || element.role === "assistant") candidateElements.set(element.order, element);
  }
  for (const group of groups) candidateElements.set(group.order, group.container);

  const roleCandidates: ClaudeDiagnosticRoleCandidate[] = [...candidateElements.values()]
    .sort((a, b) => a.order - b.order)
    .map((element) => {
      const sameRoleAncestor = element.nearestMeaningfulAncestors?.find((ancestor) => ancestor.role === element.role);
      const rootMessageOrder = sameRoleAncestor && rootsByOrder.has(sameRoleAncestor.order)
        ? sameRoleAncestor.order
        : rootsByOrder.has(element.order) ? element.order : null;
      return {
        order: element.order,
        role: element.role as "user" | "assistant",
        roleReason: element.roleReason ?? null,
        confidence: element.roleConfidence ?? "unknown",
        path: element.path ?? null,
        isNestedCandidate: rootMessageOrder !== null && rootMessageOrder !== element.order,
        rootMessageOrder,
        nestedCandidateCount: element.nestedCandidateCount ?? 0,
        tag: element.tag,
        dataAttributes: element.dataAttributes,
        ariaAttributes: element.ariaAttributes,
        relevantClasses: element.relevantClasses,
        parentTags: element.parentTags,
        childTags: element.childTags,
        nearestMeaningfulAncestors: element.nearestMeaningfulAncestors ?? [],
        descendantSignals: element.descendantSignals ?? [],
      };
    });

  const messageRoots: ClaudeDiagnosticRoot[] = groups.map((group) => {
    const nestedByOrder = new Map<number, DiagnosticNodeSummary>();
    for (const candidate of roleCandidates) {
      if (candidate.rootMessageOrder === group.order && candidate.order !== group.order) {
        const sourceElement = candidateElements.get(candidate.order);
        if (sourceElement) nestedByOrder.set(candidate.order, toNodeSummary(sourceElement));
      }
    }
    for (const candidate of group.nestedCandidates) nestedByOrder.set(candidate.order, candidate);
    const nestedCandidates = [...nestedByOrder.values()].sort((a, b) => a.order - b.order);
    const candidatePaths = new Set(nestedCandidates.map((candidate) => candidate.path));
    const sourceDescendants = source.elements.filter((element) => element.path?.startsWith(`${group.container.path} > `));
    for (const descendant of sourceDescendants) {
      if (candidatePaths.has(descendant.path ?? "")) continue;
      if (nestedCandidates.length < group.nestedCandidateCount) nestedCandidates.push(toNodeSummary(descendant));
    }
    nestedCandidates.sort((a, b) => a.order - b.order);
    const representativeNested = nestedCandidates;
    return {
      order: group.order,
      role: group.role,
      roleReason: group.roleReason,
      confidence: group.confidence,
      isNestedCandidate: false,
      container: group.container,
      nestedCandidateCount: group.nestedCandidateCount,
      nestedCandidates: representativeNested,
      nestedCandidatesOmittedCount: Math.max(0, group.nestedCandidateCount - representativeNested.length),
      preCount: group.preCount,
      codeCount: group.codeCount,
      codeElements: group.codeElements,
      codeElementsOmittedCount: Math.max(0, group.preCount + group.codeCount - group.codeElements.length),
    };
  });

  const patternMap = new Map<string, { role: "user" | "assistant"; signature: string; orders: number[]; paths: string[] }>();
  for (const group of groups) {
    const structuralShape = {
      tag: group.container.tag,
      role: group.role,
      roleReason: group.roleReason,
      confidence: group.confidence,
      dataAttributes: group.container.dataAttributes,
      ariaAttributes: group.container.ariaAttributes,
      relevantClasses: group.container.relevantClasses,
      parentTags: group.container.parentTags,
      childTags: group.container.childTags,
      preCount: group.preCount,
      codeCount: group.codeCount,
    };
    const signature = JSON.stringify(structuralShape);
    const pattern = patternMap.get(signature);
    if (pattern) { pattern.orders.push(group.order); if (group.container.path) pattern.paths.push(group.container.path); }
    else patternMap.set(signature, { role: group.role, signature, orders: [group.order], paths: group.container.path ? [group.container.path] : [] });
  }
  const rootPatterns: ClaudeRootPattern[] = [...patternMap.values()].map((pattern) => ({
    role: pattern.role,
    signature: pattern.signature,
    occurrences: pattern.orders.length,
    exampleOrders: pattern.orders,
    examplePaths: pattern.paths,
  }));

  const roleCandidateCount = roleCandidates.length;
  const reportedRoleCount = source.classifiedCounts.user + source.classifiedCounts.assistant;
  const report: DetailedClaudeDiagnosticReport = {
    format: "claude-dom-diagnostic-detail-v1",
    platform: "claude",
    pageUrl: source.pageUrl,
    inspectedAt: source.inspectedAt,
    candidateCounts: source.classifiedCounts,
    messageRootCounts: {
      user: groups.filter((group) => group.role === "user").length,
      assistant: groups.filter((group) => group.role === "assistant").length,
    },
    domOrderLegend: "U=user, A=assistant; sequence is top-level message-group DOM order, not proof of full conversation completeness.",
    candidateOrderSequence: groups.map((group) => group.role === "user" ? "U" : "A").join(""),
    messageRoots,
    rootPatterns,
    roleCandidates,
    interactiveControls: {
      count: source.interactiveControlCount ?? 0,
      examples: source.interactiveControlExamples ?? [],
    },
    conversationBoundaries: source.conversationBoundaries ?? [],
    codeCounts: { pre: source.codeBlockCount, code: source.codeElementCount },
    completeness: {
      inspectorTruncated: source.truncated,
      roleCandidatesOmitted: Math.max(0, reportedRoleCount - roleCandidateCount),
      note: source.classifiedElementsTruncated
        ? "The inspector capped role-classified candidates; counts show how many role candidates are omitted."
        : source.truncated
          ? "The general/unknown candidate list was capped. Role-classified candidates and message roots are reported separately."
        : "DOM order reflects the currently rendered page and does not prove that older or virtualized messages were loaded.",
    },
    privacyNote: "Structural metadata only. No conversation text, message bodies, form values, raw HTML, or unsanitized attribute values are included.",
  };
  const json = JSON.stringify(report, null, 2);
  return { report, json, byteLength: byteLength(json) };
}

/** Builds a deduplicated, bounded, privacy-safe JSON representation of a DOM report. */
export function createCompactDiagnosticReport(
  source: DomDiagnosticReport,
  maxBytes = DEFAULT_MAX_BYTES,
): CompactDiagnosticResult {
  const safeMaxBytes = Math.max(1024, Math.floor(maxBytes));
  const messageElements = source.elements.filter((element) => element.role === "user" || element.role === "assistant");
  const roots = source.messageGroups?.map((group) => ({ ...group.container, preCount: group.preCount, codeCount: group.codeCount }))
    ?? messageElements;
  const userGroups = groupElements(roots.filter((element) => element.role === "user"), "user");
  const assistantGroups = groupElements(roots.filter((element) => element.role === "assistant"), "assistant");
  const codeGroups = groupElements(source.codeElements.filter((element) => element.tag === "code"), "code");
  const preGroups = groupElements(source.codeElements.filter((element) => element.tag === "pre"), "pre");
  const candidateSequence = (source.messageGroups?.length ? source.messageGroups : messageElements)
    .slice()
    .sort((left, right) => left.order - right.order)
    .map((element) => element.role === "user" ? "U" : "A")
    .join("");

  let patternLimit = Math.max(userGroups.length, assistantGroups.length, preGroups.length, codeGroups.length);
  let examplesLimit = 3;
  let orderLimit = 1200;
  let report: CompactDomDiagnosticReport;
  let json: string;
  let size: number;

  const makeReport = (): CompactDomDiagnosticReport => {
    const keptUserGroups = userGroups.slice(0, patternLimit);
    const keptAssistantGroups = assistantGroups.slice(0, patternLimit);
    const keptPreGroups = preGroups.slice(0, patternLimit);
    const keptCodeGroups = codeGroups.slice(0, patternLimit);
    const keptMessageGroups = [...keptUserGroups, ...keptAssistantGroups];
    const keptCodePatterns = [...keptPreGroups, ...keptCodeGroups];
    const shownOrder = candidateSequence.slice(0, orderLimit);
    const omittedOrderCount = Math.max(0, candidateSequence.length - shownOrder.length);
    const omittedMessagePatterns = Math.max(0, userGroups.length - keptUserGroups.length)
      + Math.max(0, assistantGroups.length - keptAssistantGroups.length);
    const omittedCodePatterns = Math.max(0, preGroups.length - keptPreGroups.length)
      + Math.max(0, codeGroups.length - keptCodeGroups.length);
    const reasons: string[] = [];
    if (source.truncated) reasons.push("The full DOM inspector capped raw elements; some candidate or code nodes may be absent.");
    if (omittedMessagePatterns > 0) reasons.push(`${omittedMessagePatterns} message structure patterns omitted to fit the compact report.`);
    if (omittedCodePatterns > 0) reasons.push(`${omittedCodePatterns} code structure patterns omitted to fit the compact report.`);
    if (omittedOrderCount > 0) reasons.push(`${omittedOrderCount} candidate order markers omitted from the end of the sequence.`);
    if (keptMessageGroups.some((group) => group.structure.omittedAttributeCount > 0)
      || keptCodeGroups.some((group) => group.structure.omittedAttributeCount > 0)) {
      reasons.push("Some lower-priority structural attributes or child tags were omitted from pattern descriptions.");
    }

    return {
      format: "compact-dom-diagnostic-v1",
      platform: source.platform,
      pageUrl: source.pageUrl,
      inspectedAt: source.inspectedAt,
      scannedElementCount: source.scannedElementCount,
      candidateElementCounts: {
        user: source.classifiedCounts.user,
        assistant: source.classifiedCounts.assistant,
        unknown: source.classifiedCounts.unknown,
      },
      candidateOrderLegend: "U=user, A=assistant; sequence follows observed DOM candidate order.",
      candidateOrderSequence: shownOrder,
      messageContainerCounts: source.messageGroups ? {
        user: source.messageGroups.filter((group) => group.role === "user").length,
        assistant: source.messageGroups.filter((group) => group.role === "assistant").length,
      } : undefined,
      messagePatterns: keptMessageGroups.map((group) => ({ ...group, exampleOrders: group.exampleOrders.slice(0, examplesLimit) })),
      unclassifiedCandidatePatterns: groupElements(source.elements.filter((element) => element.role === "unknown"), "unknown").slice(0, patternLimit),
      interactiveControls: source.interactiveControlCount === undefined ? undefined : {
        count: source.interactiveControlCount,
        examples: source.interactiveControlExamples?.slice(0, 3) ?? [],
      },
      conversationBoundaries: source.conversationBoundaries?.slice(0, 8),
      codeStructure: {
        preCount: source.codeBlockCount,
        codeCount: source.codeElementCount,
        patterns: keptCodePatterns.map((group) => ({ ...group, exampleOrders: group.exampleOrders.slice(0, examplesLimit) })),
      },
      omittedPatternCounts: { messages: omittedMessagePatterns, code: omittedCodePatterns },
      omittedOrderCount,
      truncated: source.truncated || reasons.length > 0,
      truncationReasons: reasons,
      privacyNote: "No conversation text, message bodies, form values, raw HTML, or unsanitized attribute values are included.",
    };
  };

  while (true) {
    report = makeReport();
    json = JSON.stringify(report, null, 2);
    size = byteLength(json);
    if (size <= safeMaxBytes) break;

    if (examplesLimit > 1) {
      examplesLimit -= 1;
      continue;
    }
    if (orderLimit > 100) {
      orderLimit = Math.floor(orderLimit / 2);
      continue;
    }
    if (patternLimit > 1) {
      patternLimit = Math.max(1, Math.floor(patternLimit / 2));
      continue;
    }

    // Extremely small caller-supplied limits still get a valid compact report.
    patternLimit = 0;
    orderLimit = 0;
    report = makeReport();
    json = JSON.stringify(report);
    size = byteLength(json);
    break;
  }

  return { report, json, byteLength: size };
}
