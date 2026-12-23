import type { RuntimeRequest, RuntimeResponse } from "../shared/types/messages";
import type { ExtractionProgress } from "../shared/types/conversation";
import { createExtractionDiagnostics } from "./extraction-diagnostics";
import { normalizeConversation } from "../core/normalize/normalize-conversation";
import { validateConversation } from "../core/validate/validate-conversation";
import { AdapterRegistry } from "./adapters/registry";
import { ChatGptAdapter } from "./adapters/chatgpt-adapter";
import { ClaudeAdapter } from "./adapters/claude-adapter";
import { DeepSeekAdapter } from "./adapters/deepseek-adapter";
import { GeminiAdapter } from "./adapters/gemini-adapter";
import { PerplexityAdapter } from "./adapters/perplexity-adapter";
import { extractAcrossScroll } from "./collect-across-scroll";
import { loadFullHistory } from "./history-loader";
import { detectPlatform } from "./platform-detection";

const adapterRegistry = new AdapterRegistry([new ChatGptAdapter(), new ClaudeAdapter(), new DeepSeekAdapter(), new GeminiAdapter(), new PerplexityAdapter()]);

const contentWindow = window as Window & { __aiContextBridgeInstalled?: boolean };

if (!contentWindow.__aiContextBridgeInstalled) {
  contentWindow.__aiContextBridgeInstalled = true;
  chrome.runtime.onMessage.addListener((message: RuntimeRequest, _sender, sendResponse: (response: RuntimeResponse) => void) => {
    if (message.type === "CONTENT_DETECT_PLATFORM") {
      try {
        sendResponse({
          ok: true,
          result: detectPlatform(window.location.href, document.title),
        });
      } catch {
        sendResponse({ ok: false, error: "Could not detect the platform on this page." });
      }
      return;
    }

    if (message.type !== "CONTENT_EXTRACT_CONVERSATION") return;

    const runExtraction = async (historyWarning: string | null): Promise<void> => {
      const detectedPlatform = detectPlatform(window.location.href, document.title).platform;
      let selectedAdapterName: string | null = null;
      try {
        const reportProgress = (stage: ExtractionProgress["stage"], progressMessage: string) => {
          const progress: ExtractionProgress = { requestId: message.requestId, stage, message: progressMessage };
          void chrome.runtime.sendMessage({ type: "EXTRACTION_PROGRESS", progress } satisfies RuntimeRequest).catch(() => undefined);
        };

        reportProgress("extracting", "Reading messages currently shown on the page...");
        const adapter = adapterRegistry.findByUrl(window.location.href);
        selectedAdapterName = adapter
          ? adapter.platform === "chatgpt" ? "ChatGptAdapter"
            : adapter.platform === "claude" ? "ClaudeAdapter"
              : adapter.platform === "deepseek" ? "DeepSeekAdapter"
                : adapter.platform === "gemini" ? "GeminiAdapter"
                  : adapter.platform === "perplexity" ? "PerplexityAdapter" : null
          : null;
        if (detectedPlatform === "gemini") {
          console.info("[AI Context Bridge][Gemini]", {
            stage: "adapter-selected",
            detectedPlatform,
            selectedAdapterName,
            extractionRequestReceived: true,
          });
        }
        if (!adapter) throw new Error("Conversation extraction is not implemented for this platform.");
        // Claude, ChatGPT and Perplexity may keep only the messages near the viewport in the page, so walk the whole chat.
        const pageUrl = window.location.href;
        const extracted = detectedPlatform === "claude" || detectedPlatform === "chatgpt" || detectedPlatform === "perplexity"
          ? (await extractAcrossScroll(document, () => adapter.extract(document, pageUrl))).result
          : adapter.extract(document, pageUrl);
        reportProgress("validating", "Checking messages and preparing the conversation data...");
        if (detectedPlatform === "gemini") {
          console.info("[AI Context Bridge][Gemini]", {
            stage: "before-normalization",
            messageCount: extracted.conversation.messages.length,
          });
        }

        const normalized = normalizeConversation(extracted.conversation);
        if (detectedPlatform === "gemini") {
          console.info("[AI Context Bridge][Gemini]", {
            stage: "after-normalization",
            messageCount: normalized.messages.length,
          });
        }
        const { conversation, validation } = validateConversation(normalized);
        if (detectedPlatform === "gemini") {
          console.info("[AI Context Bridge][Gemini]", {
            stage: "after-validation",
            messageCount: conversation.messages.length,
            emptyMessageCount: validation.emptyMessageCount,
          });
        }
        reportProgress("complete", "Extraction complete.");
        sendResponse({
          ok: true,
          result: {
            conversation,
            source_url: extracted.sourceUrl,
            extracted_at: new Date().toISOString(),
            warnings: [...extracted.warnings, ...(historyWarning ? [historyWarning] : [])],
            validation,
            ...(detectedPlatform === "claude" ? {
              diagnostics: createExtractionDiagnostics({
                detectedPlatform,
                selectedAdapter: selectedAdapterName,
                counters: extracted.diagnostics,
                adapterErrors: extracted.diagnostics?.extractionErrors,
                emptyMessagesRejectedByValidation: validation.emptyMessageCount,
              }),
            } : {}),
          },
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "An unexpected extraction error occurred.";
        if (detectedPlatform === "gemini") {
          console.warn("[AI Context Bridge][Gemini]", {
            stage: "extraction-error",
            selectedAdapterName,
            errorType: error instanceof Error ? error.name : "UnknownError",
          });
        }
        sendResponse({
          ok: false,
          error: `Could not extract this conversation. ${detail}`,
          ...(detectedPlatform === "claude" ? {
            diagnostics: createExtractionDiagnostics({
              detectedPlatform,
              selectedAdapter: selectedAdapterName,
              extractionErrors: [selectedAdapterName ? "adapter-extraction-failed" : "adapter-not-found"],
            }),
          } : {}),
        });
      }
    };

    // Scroll the chat to the top first (time-limited) so older messages are in the page, then extract.
    void loadFullHistory(document)
      .then((result) => runExtraction(result.warning))
      .catch(() => runExtraction(null));
    return true; // keep the message channel open for the async response

  });
}
