import { describe, expect, it } from "vitest";
import type { DiagnosticElement, DomDiagnosticReport } from "../../../../src/shared/types/diagnostics";
import { createCompactDiagnosticReport, createDetailedClaudeDiagnosticReport } from "../../../../src/core/diagnostics/compact-report";

function element(overrides: Partial<DiagnosticElement> = {}): DiagnosticElement {
  return {
    order: 0,
    tag: "article",
    depth: 4,
    candidateReasons: ["role=article"],
    attributeNames: ["data-message-author-role", "data-testid"],
    dataAttributes: { "data-message-author-role": "user", "data-testid": "message" },
    ariaAttributes: { "aria-label": "<role-label:user>" },
    safeAttributes: { role: "article" },
    role: "user",
    parentTags: ["html", "body", "main", "section"],
    childTags: ["div", "p"],
    observedAttributeSelectors: ["[data-message-author-role]", "[data-testid]"],
    relevantClasses: ["user-message"],
    ...overrides,
  };
}

function report(elements: DiagnosticElement[], codeElements: DiagnosticElement[] = []): DomDiagnosticReport {
  return {
    platform: "claude",
    hostname: "claude.ai",
    pageUrl: "https://claude.ai/chat/%3Credacted%3E",
    documentRoot: "html",
    inspectedAt: "2026-11-27T00:00:00.000Z",
    scannedElementCount: 1000,
    messageLikeCount: elements.length,
    classifiedCounts: {
      user: elements.filter((item) => item.role === "user").length,
      assistant: elements.filter((item) => item.role === "assistant").length,
      unknown: elements.filter((item) => item.role === "unknown").length,
    },
    elements,
    codeBlockCount: codeElements.filter((item) => item.tag === "pre").length,
    codeElementCount: codeElements.filter((item) => item.tag === "code").length,
    codeElements,
    truncated: false,
    privacy: "Structural metadata only.",
    note: "Heuristic candidates from rendered DOM.",
  };
}

describe("createCompactDiagnosticReport", () => {
  it("groups identical structures and keeps at most three representative orders", () => {
    const elements = [
      ...Array.from({ length: 6 }, (_, order) => element({ order })),
      ...Array.from({ length: 5 }, (_, index) => element({
        order: index + 6,
        role: "assistant",
        tag: "div",
        dataAttributes: { "data-turn": "assistant", "data-testid": "response" },
        ariaAttributes: {},
        relevantClasses: ["assistant-response"],
      })),
      element({ order: 11, dataAttributes: { "data-message-author-role": "user", "data-testid": "message-variant" } }),
    ];

    const result = createCompactDiagnosticReport(report(elements));

    expect(result.report.messagePatterns).toHaveLength(3);
    expect(result.report.messagePatterns.map((group) => group.occurrences).sort((a, b) => b - a)).toEqual([6, 5, 1]);
    expect(result.report.messagePatterns.every((group) => group.exampleOrders.length <= 3)).toBe(true);
    expect(result.report.candidateOrderSequence).toBe("UUUUUUAAAAAU");
  });

  it("preserves useful data, aria, class, hierarchy, order, and pre/code structure", () => {
    const user = element({ order: 12 });
    const assistant = element({
      order: 20,
      role: "assistant",
      tag: "div",
      dataAttributes: { "data-turn": "assistant" },
      ariaAttributes: { "aria-busy": "false" },
      relevantClasses: ["assistant-response"],
      parentTags: ["html", "body", "main"],
      childTags: ["pre"],
    });
    const pre = element({ order: 21, tag: "pre", role: "unknown", dataAttributes: {}, ariaAttributes: {}, relevantClasses: ["code-block"] });
    const code = element({ order: 22, tag: "code", role: "unknown", dataAttributes: {}, ariaAttributes: {}, relevantClasses: ["language-ts"] });

    const compact = createCompactDiagnosticReport(report([user, assistant], [pre, code])).report;

    expect(compact.pageUrl).toBe("https://claude.ai/chat/%3Credacted%3E");
    expect(compact.messagePatterns.find((group) => group.role === "user")?.structure.dataAttributes["data-testid"]).toBe("message");
    expect(compact.messagePatterns.find((group) => group.role === "user")?.structure.roleAttribute).toBe("article");
    expect(compact.messagePatterns.find((group) => group.role === "assistant")?.structure.ariaAttributes["aria-busy"]).toBe("false");
    expect(compact.messagePatterns.find((group) => group.role === "assistant")?.structure.parentTags).toEqual(["html", "body", "main"]);
    expect(compact.codeStructure.preCount).toBe(1);
    expect(compact.codeStructure.codeCount).toBe(1);
    expect(compact.codeStructure.patterns.map((group) => group.role)).toContain("pre");
    expect(compact.codeStructure.patterns.map((group) => group.role)).toContain("code");
  });

  it("keeps the JSON within the requested byte limit and records omitted patterns", () => {
    const elements = Array.from({ length: 250 }, (_, order) => element({
      order,
      dataAttributes: { "data-testid": `message-pattern-${order}`, [`data-shape-${order}`]: "<redacted>" },
    }));
    const result = createCompactDiagnosticReport(report(elements), 4 * 1024);

    expect(result.byteLength).toBeLessThanOrEqual(4 * 1024);
    expect(new TextEncoder().encode(result.json).length).toBe(result.byteLength);
    expect(result.report.truncated).toBe(true);
    expect(result.report.omittedPatternCounts.messages).toBeGreaterThan(0);
    expect(result.report.truncationReasons.length).toBeGreaterThan(0);

    const defaultLimitResult = createCompactDiagnosticReport(report(elements));
    expect(defaultLimitResult.byteLength).toBeLessThanOrEqual(15 * 1024);
  });

  it("compacts top-level message groups with role evidence, paths, boundaries, and code relationships", () => {
    const user = element({ order: 5, path: "main:nth-of-type(1) > user-query:nth-of-type(1)", roleReason: "Gemini user-query marker", roleConfidence: "platform-signal", nestedCandidateCount: 2 });
    const assistant = element({ order: 9, role: "assistant", tag: "response-element", path: "main:nth-of-type(1) > response-element:nth-of-type(1)", roleReason: "Gemini custom element tag: response-element", roleConfidence: "platform-signal", preCount: 1, codeCount: 2 });
    const source = report([user, assistant]);
    source.messageGroups = [
      { order: 5, role: "user", roleReason: "Gemini user-query marker", confidence: "platform-signal", container: user, nestedCandidateCount: 2, nestedCandidates: [], preCount: 0, codeCount: 0, codeElements: [] },
      { order: 9, role: "assistant", roleReason: "Gemini response-element tag", confidence: "platform-signal", container: assistant, nestedCandidateCount: 1, nestedCandidates: [], preCount: 1, codeCount: 2, codeElements: [] },
    ];
    source.interactiveControlCount = 1;
    source.interactiveControlExamples = [{ order: 6, tag: "button", path: "main > button", role: "unknown", roleReason: null, roleConfidence: "unknown", dataAttributes: { "data-testid": "user" }, ariaAttributes: {}, relevantClasses: [], childTags: [] }];
    source.conversationBoundaries = [{ tag: "main", path: "html > body > main", reason: "main landmark", messageGroupCount: 2, dataAttributes: {}, ariaAttributes: {}, relevantClasses: [] }];

    const compact = createCompactDiagnosticReport(source).report;
    expect(compact.messageContainerCounts).toEqual({ user: 1, assistant: 1 });
    expect(compact.candidateOrderSequence).toBe("UA");
    expect(compact.messagePatterns.find((pattern) => pattern.role === "assistant")?.structure.roleReason).toContain("Gemini");
    expect(compact.messagePatterns.find((pattern) => pattern.role === "user")?.examplePaths?.[0]).toContain("user-query");
    expect(compact.messagePatterns.find((pattern) => pattern.role === "assistant")?.structure.codeCount).toBe(2);
    expect(compact.interactiveControls?.count).toBe(1);
    expect(compact.conversationBoundaries?.[0]?.messageGroupCount).toBe(2);
  });

  it("keeps every Claude root and ordering evidence in detailed mode when compact patterns exceed the byte budget", () => {
    const source = report([]);
    const rootGroups = Array.from({ length: 10 }, (_, index) => {
      const role: "user" | "assistant" = index % 2 === 0 ? "user" : "assistant";
      const container = element({
        order: index * 10,
        role,
        tag: role === "user" ? "div" : "section",
        path: `main:nth-of-type(1) > ${role}-message:nth-of-type(${index + 1})`,
        roleReason: `Claude data-cds ${role} marker`,
        roleConfidence: "platform-signal",
        dataAttributes: { "data-cds": `${role}-message-${index}` },
        relevantClasses: [`${role}-message`, `wrapper-${index}`],
        childTags: ["div", "p", "pre"],
      });
      return {
        order: container.order,
        role,
        roleReason: container.roleReason!,
        confidence: "platform-signal" as const,
        container,
        nestedCandidateCount: 2,
        nestedCandidates: [{
          order: container.order + 1,
          tag: "div",
          path: `${container.path} > div:nth-of-type(1)`,
          role,
          roleReason: `Claude nested ${role} marker`,
          roleConfidence: "platform-signal" as const,
          dataAttributes: {},
          ariaAttributes: {},
          relevantClasses: [`${role}-content`],
          childTags: ["p"],
        }],
        preCount: index === 1 ? 1 : 0,
        codeCount: index === 1 ? 1 : 0,
        codeElements: [],
      };
    });
    source.messageGroups = rootGroups;
    source.classifiedCounts = { user: 21, assistant: 11, unknown: 353 };
    source.elements = [
      ...rootGroups.map((group) => group.container),
      ...Array.from({ length: 22 }, (_, index) => {
        const role: "user" | "assistant" = index < 16 ? "user" : "assistant";
        const roleRoots = rootGroups.filter((group) => group.role === role);
        const parentGroup = roleRoots[index % roleRoots.length]!;
        return element({
        order: 101 + index,
        role,
        tag: "div",
        path: `${parentGroup.container.path} > span:nth-of-type(${index + 1})`,
        roleReason: "Nested role marker",
        roleConfidence: "platform-signal",
        nearestMeaningfulAncestors: [{
          order: parentGroup.order,
          tag: parentGroup.container.tag,
          path: parentGroup.container.path!,
          role: parentGroup.role,
          roleReason: parentGroup.roleReason,
          roleConfidence: "platform-signal",
          dataAttributes: {}, ariaAttributes: {}, relevantClasses: [], childTags: [],
        }],
      });
      }),
    ];

    const compact = createCompactDiagnosticReport(source, 1024).report;
    const detailed = createDetailedClaudeDiagnosticReport(source);

    expect(compact.messagePatterns).toHaveLength(0);
    expect(compact.candidateOrderSequence).toBe("");
    expect(detailed.report.messageRoots).toHaveLength(10);
    expect(detailed.report.messageRootCounts).toEqual({ user: 5, assistant: 5 });
    expect(detailed.report.candidateOrderSequence).toBe("UAUAUAUAUA");
    expect(detailed.report.rootPatterns.length).toBeGreaterThan(1);
    expect(detailed.report.messageRoots.every((root) => root.container.path?.includes("nth-of-type"))).toBe(true);
    expect(detailed.report.roleCandidates.filter((candidate) => candidate.isNestedCandidate).length).toBeGreaterThan(0);
    expect(detailed.report.completeness.roleCandidatesOmitted).toBe(0);
    expect(detailed.json).not.toContain("SECRET");
  });

  it("rejects detailed Claude output for other platforms", () => {
    const source = report([]);
    source.platform = "gemini";
    expect(() => createDetailedClaudeDiagnosticReport(source)).toThrow("only available on Claude pages");
  });
});
