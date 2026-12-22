import type { SupportedPlatform } from "./platform";

export interface DiagnosticElement {
  order: number;
  tag: string;
  depth: number;
  candidateReasons: string[];
  attributeNames: string[];
  dataAttributes: Record<string, string>;
  ariaAttributes: Record<string, string>;
  safeAttributes: Record<string, string>;
  role: "user" | "assistant" | "unknown";
  parentTags: string[];
  childTags: string[];
  observedAttributeSelectors: string[];
  relevantClasses: string[];
  path?: string;
  roleReason?: string | null;
  roleConfidence?: "explicit" | "platform-signal" | "heuristic" | "unknown";
  interactive?: boolean;
  nearestMeaningfulAncestors?: DiagnosticNodeSummary[];
  descendantSignals?: DiagnosticNodeSummary[];
  nestedCandidateCount?: number;
  preCount?: number;
  codeCount?: number;
}

export interface DiagnosticNodeSummary {
  order: number;
  tag: string;
  path: string;
  role: "user" | "assistant" | "unknown";
  roleReason: string | null;
  roleConfidence: "explicit" | "platform-signal" | "heuristic" | "unknown";
  dataAttributes: Record<string, string>;
  ariaAttributes: Record<string, string>;
  relevantClasses: string[];
  childTags: string[];
}

export interface DiagnosticMessageGroup {
  order: number;
  role: "user" | "assistant";
  roleReason: string;
  confidence: "explicit" | "platform-signal" | "heuristic";
  container: DiagnosticElement;
  nestedCandidateCount: number;
  nestedCandidates: DiagnosticNodeSummary[];
  preCount: number;
  codeCount: number;
  codeElements: DiagnosticNodeSummary[];
}

export interface DiagnosticBoundary {
  tag: string;
  path: string;
  reason: string;
  messageGroupCount: number;
  dataAttributes: Record<string, string>;
  ariaAttributes: Record<string, string>;
  relevantClasses: string[];
}

export interface DomDiagnosticReport {
  platform: SupportedPlatform;
  hostname: string;
  pageUrl: string;
  documentRoot: string;
  inspectedAt: string;
  scannedElementCount: number;
  messageLikeCount: number;
  classifiedCounts: { user: number; assistant: number; unknown: number };
  elements: DiagnosticElement[];
  classifiedElements?: DiagnosticElement[];
  classifiedElementsTruncated?: boolean;
  messageGroups?: DiagnosticMessageGroup[];
  interactiveControlCount?: number;
  interactiveControlExamples?: DiagnosticNodeSummary[];
  conversationBoundaries?: DiagnosticBoundary[];
  codeBlockCount: number;
  codeElementCount: number;
  codeElements: DiagnosticElement[];
  deepseekStructure?: DeepSeekStructureDiagnostic;
  truncated: boolean;
  privacy: string;
  note: string;
}

export interface DeepSeekStructureNode {
  order: number;
  tag: string;
  path: string;
  /** Exact original classList tokens that passed the structural-token allowlist. */
  exactClassTokens: string[];
  redactedClassTokenCount: number;
  role: "user" | "assistant" | "unknown";
  roleReason: string | null;
  confidence: "explicit" | "platform-signal" | "heuristic" | "unknown";
  interactive: boolean;
  /** True when this element's subtree contains text nodes; text values are never read. */
  hasTextBearingDescendant: boolean;
  /** True when a non-whitespace text node exists; its value is never retained or reported. */
  hasMeaningfulTextBearingDescendant: boolean;
  structuralAttributes: Record<string, string>;
  parent: { tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; hasTextBearingDescendant: boolean; hasMeaningfulTextBearingDescendant: boolean; structuralAttributes: Record<string, string> } | null;
  ancestors: Array<{ tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; hasTextBearingDescendant: boolean; hasMeaningfulTextBearingDescendant: boolean; structuralAttributes: Record<string, string> }>;
  children: Array<{ tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; hasTextBearingDescendant: boolean; hasMeaningfulTextBearingDescendant: boolean; structuralAttributes: Record<string, string> }>;
  previousElementSibling: { tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; hasTextBearingDescendant: boolean; hasMeaningfulTextBearingDescendant: boolean; structuralAttributes: Record<string, string> } | null;
  nextElementSibling: { tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; hasTextBearingDescendant: boolean; hasMeaningfulTextBearingDescendant: boolean; structuralAttributes: Record<string, string> } | null;
  parentChildStructures: Array<{ order: number; tag: string; path: string; exactClassTokens: string[]; redactedClassTokenCount: number; structuralAttributes: Record<string, string>; hasMeaningfulTextBearingDescendant: boolean; containsAssistantContentRoot: boolean }>;
  nearbyNonMessageStructures: Array<{ order: number; relationship: "sibling-under-same-parent"; tag: string; path: string; exactClassTokens: string[]; redactedClassTokenCount: number; structuralAttributes: Record<string, string>; hasMeaningfulTextBearingDescendant: boolean; role: "user" | "assistant" | "unknown"; roleReason: string | null; userSpecificStructuralMarkers: Array<{ source: "class" | "role-attribute" | "data-testid" | "data-cds"; value: string }>; descendants: Array<{ tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; structuralAttributes: Record<string, string>; hasMeaningfulTextBearingDescendant: boolean }> }>;
  relevantDescendants: Array<{ order: number; tag: string; path: string; exactClassTokens: string[]; redactedClassTokenCount: number; structuralAttributes: Record<string, string>; hasTextBearingDescendant: boolean; hasMeaningfulTextBearingDescendant: boolean }>;
  userSpecificStructuralMarkers: Array<{ order: number; tag: string; path: string; source: "class" | "role-attribute" | "data-testid" | "data-cds"; value: string }>;
  containsAssistantContentRoot: boolean;
  containedAssistantRootOrders: number[];
  followingAssistantRootOrder: number | null;
}

export interface DeepSeekStructureDiagnostic {
  format: "deepseek-structure-diagnostic-v4";
  messageClassCandidateCount: number;
  assistantMarkerCandidateCount: number;
  dsMessageCandidateCount: number;
  dsMessageCandidates: DeepSeekStructureNode[];
  dsMessagePatterns: Array<{
    parent: { tag: string; exactClassTokens: string[]; redactedClassTokenCount: number } | null;
    parentChildStructures: Array<{ tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; containsAssistantContentRoot: boolean }>;
    directChildren: Array<{ tag: string; exactClassTokens: string[]; redactedClassTokenCount: number }>;
    relevantDescendants: Array<{ tag: string; exactClassTokens: string[]; redactedClassTokenCount: number; structuralAttributes: Record<string, string> }>;
    containsAssistantContentRoot: boolean;
    occurrences: number;
    candidateOrders: number[];
  }>;
  dsMessageComparison: {
    assistantRootWrapperCount: number;
    noAssistantRootWrapperCount: number;
    noAssistantRootWithUserMarkersCount: number;
    noAssistantRootWithoutUserMarkersCount: number;
    nearbyNonMessageStructureCount: number;
    note: string;
  };
  candidates: DeepSeekStructureNode[];
  omittedCandidateCount: number;
  privacyNote: string;
}

export interface CompactDiagnosticPattern {
  role: "user" | "assistant" | "pre" | "code" | "unknown" | "control";
  occurrences: number;
  structure: {
    tag: string;
    roleAttribute: string | null;
    roleReason?: string | null;
    confidence?: "explicit" | "platform-signal" | "heuristic" | "unknown";
    dataAttributes: Record<string, string>;
    ariaAttributes: Record<string, string>;
    relevantClasses: string[];
    parentTags: string[];
    childTags: string[];
    observedAttributeSelectors: string[];
    omittedAttributeCount: number;
    nestedCandidateCount?: number;
    preCount?: number;
    codeCount?: number;
    nearestMeaningfulAncestors?: DiagnosticNodeSummary[];
    descendantSignals?: DiagnosticNodeSummary[];
  };
  exampleOrders: number[];
  examplePaths?: string[];
}

export interface CompactDomDiagnosticReport {
  format: "compact-dom-diagnostic-v1";
  platform: SupportedPlatform;
  pageUrl: string;
  inspectedAt: string;
  scannedElementCount: number;
  candidateElementCounts: { user: number; assistant: number; unknown: number };
  candidateOrderLegend: "U=user, A=assistant; sequence follows observed DOM candidate order.";
  candidateOrderSequence: string;
  messageContainerCounts?: { user: number; assistant: number };
  messagePatterns: CompactDiagnosticPattern[];
  unclassifiedCandidatePatterns?: CompactDiagnosticPattern[];
  interactiveControls?: { count: number; examples: DiagnosticNodeSummary[] };
  conversationBoundaries?: DiagnosticBoundary[];
  codeStructure: {
    preCount: number;
    codeCount: number;
    patterns: CompactDiagnosticPattern[];
  };
  omittedPatternCounts: { messages: number; code: number };
  omittedOrderCount: number;
  truncated: boolean;
  truncationReasons: string[];
  privacyNote: string;
}

export interface ClaudeRootPattern {
  role: "user" | "assistant";
  signature: string;
  occurrences: number;
  exampleOrders: number[];
  examplePaths: string[];
}

export interface ClaudeDiagnosticRoot {
  order: number;
  role: "user" | "assistant";
  roleReason: string;
  confidence: "explicit" | "platform-signal" | "heuristic";
  isNestedCandidate: false;
  container: DiagnosticElement;
  nestedCandidateCount: number;
  nestedCandidates: DiagnosticNodeSummary[];
  nestedCandidatesOmittedCount: number;
  preCount: number;
  codeCount: number;
  codeElements: DiagnosticNodeSummary[];
  codeElementsOmittedCount: number;
}

export interface ClaudeDiagnosticRoleCandidate {
  order: number;
  role: "user" | "assistant";
  roleReason: string | null;
  confidence: "explicit" | "platform-signal" | "heuristic" | "unknown";
  path: string | null;
  isNestedCandidate: boolean;
  rootMessageOrder: number | null;
  nestedCandidateCount: number;
  tag: string;
  dataAttributes: Record<string, string>;
  ariaAttributes: Record<string, string>;
  relevantClasses: string[];
  parentTags: string[];
  childTags: string[];
  nearestMeaningfulAncestors: DiagnosticNodeSummary[];
  descendantSignals: DiagnosticNodeSummary[];
}

export interface DetailedClaudeDiagnosticReport {
  format: "claude-dom-diagnostic-detail-v1";
  platform: "claude";
  pageUrl: string;
  inspectedAt: string;
  candidateCounts: { user: number; assistant: number; unknown: number };
  messageRootCounts: { user: number; assistant: number };
  domOrderLegend: "U=user, A=assistant; sequence is top-level message-group DOM order, not proof of full conversation completeness.";
  candidateOrderSequence: string;
  messageRoots: ClaudeDiagnosticRoot[];
  rootPatterns: ClaudeRootPattern[];
  roleCandidates: ClaudeDiagnosticRoleCandidate[];
  interactiveControls: { count: number; examples: DiagnosticNodeSummary[] };
  conversationBoundaries: DiagnosticBoundary[];
  codeCounts: { pre: number; code: number };
  completeness: {
    inspectorTruncated: boolean;
    roleCandidatesOmitted: number;
    note: string;
  };
  privacyNote: string;
}

export interface ClaudeAdapterStructureNode {
  tag: string;
  relativePath: string;
  classTokens: string[];
  structuralAttributes: Record<string, string>;
  selectorMatches: string[];
}

export interface ClaudeAssistantRootStructure {
  root: ClaudeAdapterStructureNode;
  rawMarkdownDescendantCount: number;
  markdownElementMatchesCount: number;
  markdownSelectorCountDiscrepancy: number;
  outermostMarkdownCandidateCount: number;
  retainedAfterNestedAssistantFilterCount: number;
  rejectedByNestedAssistantFilterCount: number;
  rejectedByNestedAssistantFilter: Array<{ element: ClaudeAdapterStructureNode; reason: string }>;
  otherMarkdownExclusions: Array<{ element: ClaudeAdapterStructureNode; reason: string }>;
  relevantDescendants: ClaudeAdapterStructureNode[];
  omittedRelevantDescendantCount: number;
}

export interface ClaudeAdapterStructureDiagnostic {
  format: "claude-adapter-structure-v1";
  feedCount: number;
  selectedFeedCount: number;
  feedSelectionStatus: "selected" | "missing" | "ambiguous";
  userRootSelector: 'div[data-testid="user-message"]';
  userRootMatchCount: number;
  userRootElementMatchesCount: number;
  userRootSelectorCountDiscrepancy: number;
  userStructuralCandidates: ClaudeAdapterStructureNode[];
  omittedUserStructuralCandidateCount: number;
  assistantRootSelector: '[data-testid="assistant-message"]';
  selectedAssistantRootCount: number;
  assistantRoots: ClaudeAssistantRootStructure[];
  limits: { maxUserCandidates: number; maxRelevantDescendantsPerAssistant: number };
  privacyNote: string;
}
