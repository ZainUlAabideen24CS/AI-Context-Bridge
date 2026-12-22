import type { SupportedPlatform } from "../../shared/types/platform";
import type { ExtractedConversation } from "../../core/normalize/types";
import type { ExtractionDiagnostics } from "../../shared/types/conversation";

export interface AdapterExtractionResult {
  conversation: ExtractedConversation;
  sourceUrl: string;
  warnings: string[];
  diagnostics?: Partial<ExtractionDiagnostics>;
}

export interface PlatformAdapter {
  readonly platform: SupportedPlatform;
  matches(url: URL): boolean;
  extract(document: Document, pageUrl: string): AdapterExtractionResult;
  /** Optional asynchronous extraction for platforms that must load virtualized history. */
  extractAsync?(document: Document, pageUrl: string): Promise<AdapterExtractionResult>;
}
