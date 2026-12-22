import type { ExtractionDiagnostics } from "../shared/types/conversation";
import type { SupportedPlatform } from "../shared/types/platform";

type DiagnosticCounters = Partial<Omit<ExtractionDiagnostics,
  "detectedPlatform" | "selectedAdapter" | "emptyMessagesRejectedByValidation" | "extractionErrors">>;

export function createExtractionDiagnostics(options: {
  detectedPlatform: SupportedPlatform | null;
  selectedAdapter: string | null;
  counters?: DiagnosticCounters;
  emptyMessagesRejectedByValidation?: number | null;
  adapterErrors?: string[];
  extractionErrors?: string[];
}): ExtractionDiagnostics {
  const counters = options.counters;
  return {
    detectedPlatform: options.detectedPlatform,
    selectedAdapter: options.selectedAdapter,
    transcriptContainerCount: counters?.transcriptContainerCount ?? null,
    userRootCandidateCount: counters?.userRootCandidateCount ?? null,
    assistantRootCandidateCount: counters?.assistantRootCandidateCount ?? null,
    selectedMessageRootCount: counters?.selectedMessageRootCount ?? null,
    userContentRegionCount: counters?.userContentRegionCount ?? null,
    assistantContentRegionCount: counters?.assistantContentRegionCount ?? null,
    nonEmptySerializedMessageCount: counters?.nonEmptySerializedMessageCount ?? null,
    emptyMessagesRejectedByValidation: options.emptyMessagesRejectedByValidation ?? null,
    // Callers pass only fixed diagnostic codes here, never exception messages.
    extractionErrors: [...(options.adapterErrors ?? []), ...(options.extractionErrors ?? [])],
  };
}
