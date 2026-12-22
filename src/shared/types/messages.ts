import type { PlatformDetectionResult } from "./platform";
import type { ConversationExtractionResult, ExtractionDiagnostics, ExtractionProgress } from "./conversation";
import type { ClaudeAdapterStructureDiagnostic, DomDiagnosticReport } from "./diagnostics";

export type RuntimeRequest =
  | { type: "DETECT_ACTIVE_PLATFORM" }
  | { type: "CONTENT_DETECT_PLATFORM" }
  | { type: "EXTRACT_ACTIVE_CONVERSATION"; requestId: string }
  | { type: "DIAGNOSE_ACTIVE_PLATFORM" }
  | { type: "DIAGNOSE_CLAUDE_ADAPTER_STRUCTURE" }
  | { type: "CONTENT_EXTRACT_CONVERSATION"; requestId: string }
  | { type: "EXTRACTION_PROGRESS"; progress: ExtractionProgress };

export type RuntimeResponse =
  | { ok: true; result: PlatformDetectionResult }
  | { ok: true; result: ConversationExtractionResult }
  | { ok: true; diagnostic: DomDiagnosticReport }
  | { ok: true; claudeStructureDiagnostic: ClaudeAdapterStructureDiagnostic }
  | { ok: false; error: string; diagnostics?: ExtractionDiagnostics };
