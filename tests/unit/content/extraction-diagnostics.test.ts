import { describe, expect, it } from "vitest";
import { createExtractionDiagnostics } from "../../../src/content/extraction-diagnostics";

describe("createExtractionDiagnostics", () => {
  it("combines structural counters with validation rejection counts", () => {
    const diagnostics = createExtractionDiagnostics({
      detectedPlatform: "claude",
      selectedAdapter: "ClaudeAdapter",
      counters: {
        transcriptContainerCount: 1,
        userRootCandidateCount: 6,
        assistantRootCandidateCount: 3,
        selectedMessageRootCount: 6,
        userContentRegionCount: 3,
        assistantContentRegionCount: 3,
        nonEmptySerializedMessageCount: 5,
      },
      emptyMessagesRejectedByValidation: 1,
      adapterErrors: ["recognized-content-region-missing"],
    });

    expect(diagnostics).toEqual({
      detectedPlatform: "claude",
      selectedAdapter: "ClaudeAdapter",
      transcriptContainerCount: 1,
      userRootCandidateCount: 6,
      assistantRootCandidateCount: 3,
      selectedMessageRootCount: 6,
      userContentRegionCount: 3,
      assistantContentRegionCount: 3,
      nonEmptySerializedMessageCount: 5,
      emptyMessagesRejectedByValidation: 1,
      extractionErrors: ["recognized-content-region-missing"],
    });
  });

  it("uses unavailable values for unobserved stages and accepts only supplied error codes", () => {
    const diagnostics = createExtractionDiagnostics({
      detectedPlatform: "claude",
      selectedAdapter: null,
      extractionErrors: ["adapter-not-found"],
    });

    expect(diagnostics.selectedAdapter).toBeNull();
    expect(diagnostics.transcriptContainerCount).toBeNull();
    expect(diagnostics.emptyMessagesRejectedByValidation).toBeNull();
    expect(diagnostics.extractionErrors).toEqual(["adapter-not-found"]);
    expect(JSON.stringify(diagnostics)).not.toMatch(/message body|outerHTML|conversation id|form value/i);
  });
});
