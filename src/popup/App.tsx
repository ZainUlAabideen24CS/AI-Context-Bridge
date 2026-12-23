import type * as React from "react";
import { useEffect, useState } from "react";
import type { ConversationExtractionResult, ExtractionProgress, ExtractionProgressStage } from "../shared/types/conversation";
import type { ContextProcessResult } from "../core/process/types";
import { processConversation } from "../core/process/pipeline";
import type { RuntimeRequest, RuntimeResponse } from "../shared/types/messages";
import type { PlatformDetectionResult, DestinationPlatform, SupportedPlatform } from "../shared/types/platform";
import { PLATFORM_LABELS } from "../shared/types/platform";
import { DESTINATIONS, getDestination } from "../core/documents/destinations";
import logoUrl from "../assets/acb-logo.png";
import { copyMarkdown, copyText } from "../core/documents/clipboard";
import { formatConversationTranscript } from "../core/documents/transcript";
import { createChromeDocumentStorage } from "../core/documents/storage";
import { createGeneratedState, editDocument, regenerateDocument } from "../core/documents/edit-state";
import type { DocumentEditState, SavedContextDocument } from "../core/documents/types";

const documentStorage = createChromeDocumentStorage(chrome.storage.local);


/** Platforms the extension can read a conversation from. */
const EXTRACTABLE_PLATFORMS: readonly SupportedPlatform[] = ["chatgpt", "claude", "gemini", "deepseek", "perplexity"];

const btnBase = "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const btnPrimary = `${btnBase} bg-blue-600 text-white shadow-sm hover:bg-blue-700`;
const btnDark = `${btnBase} bg-slate-900 text-white shadow-sm hover:bg-slate-800`;
const btnSecondary = `${btnBase} border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50`;
const card = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";

type IconProps = { className?: string };
const svg = (className: string | undefined, children: React.ReactNode) => (
  <svg className={className ?? "h-4 w-4"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const IconClose = ({ className }: IconProps) => svg(className, <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>);
const IconCopy = ({ className }: IconProps) => svg(className, <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>);
const IconChat = ({ className }: IconProps) => svg(className, <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />);
const IconExternal = ({ className }: IconProps) => svg(className, <><path d="M15 3h6v6" /><path d="M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></>);
const IconRefresh = ({ className }: IconProps) => svg(className, <><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" /></>);
const IconCheck = ({ className }: IconProps) => svg(className, <path d="M20 6 9 17l-5-5" />);
const IconSave = ({ className }: IconProps) => svg(className, <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><path d="M17 21v-8H7v8" /><path d="M7 3v5h8" /></>);
const IconSpark = ({ className }: IconProps) => svg(className, <><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 17v4" /><path d="M17 19h4" /></>);
const Spinner = () => (
  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
    <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
  </svg>
);

function Steps({ current }: { current: number }) {
  const labels = ["Detect", "Extract", "Summarize"];
  return (
    <ol className="flex items-center" aria-label="Progress">
      {labels.map((label, index) => {
        const number = index + 1;
        const done = current > number;
        const active = current === number;
        return (
          <li key={label} className="flex flex-1 items-center last:flex-none">
            <span className="flex items-center gap-2">
              <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-emerald-500 text-white" : active ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-500"}`}>
                {done ? <IconCheck className="h-3.5 w-3.5" /> : number}
              </span>
              <span className={`text-xs font-semibold ${active ? "text-slate-900" : done ? "text-emerald-700" : "text-slate-400"}`}>{label}</span>
            </span>
            {number < labels.length && <span className={`mx-2 h-px flex-1 ${done ? "bg-emerald-300" : "bg-slate-200"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

type ExtractionState =
  | { status: "idle" }
  | { status: "loading"; stage: ExtractionProgressStage; message: string }
  | { status: "success"; result: ConversationExtractionResult }
  | { status: "error"; message: string };

export default function App() {
  const [detection, setDetection] = useState<PlatformDetectionResult | null>(null);
  const [detectionError, setDetectionError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [extraction, setExtraction] = useState<ExtractionState>({ status: "idle" });
  const [contextResult, setContextResult] = useState<ContextProcessResult | null>(null);
  const [processingContext, setProcessingContext] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [documentState, setDocumentState] = useState<DocumentEditState | null>(null);
  const [destination, setDestination] = useState<DestinationPlatform>("chatgpt");
  const [workflowMessage, setWorkflowMessage] = useState<string | null>(null);
  const [savedDocuments, setSavedDocuments] = useState<SavedContextDocument[]>([]);
  const [documentMeta, setDocumentMeta] = useState<{ id: string; title: string; sourcePlatform: string; createdAt: string } | null>(null);

  useEffect(() => {
    // Identify the page as soon as the popup opens, so the next step is ready without an extra click.
    void checkCurrentPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void documentStorage.list().then(setSavedDocuments).catch(() => setWorkflowMessage("Could not load saved documents from Chrome storage."));
  }, []);

  async function checkCurrentPage() {
    setChecking(true);
    setDetectionError(null);
    setDetection(null);
    setExtraction({ status: "idle" });
    setContextResult(null);
    setContextError(null);

    try {
      const request: RuntimeRequest = { type: "DETECT_ACTIVE_PLATFORM" };
      let timeoutId: number | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error("Platform identification timed out. Please try again.")), 10_000);
      });
      let response: RuntimeResponse;
      try {
        response = await Promise.race([
          chrome.runtime.sendMessage(request) as Promise<RuntimeResponse>,
          timeout,
        ]);
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      }
      if (!response.ok) {
        setDetectionError(response.error);
        return;
      }
      if (!("result" in response)) {
        setDetectionError("The extension returned an unexpected response. Please try again.");
        return;
      }
      if (!("supported" in response.result)) {
        setDetectionError("The extension received an unexpected response while checking this page.");
        return;
      }
      setDetection(response.result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not communicate with the extension.";
      setDetectionError(message);
    } finally {
      setChecking(false);
    }
  }

  async function extractConversation() {
    const requestId = crypto.randomUUID();
    setContextResult(null);
    setContextError(null);
    setExtraction({ status: "loading", stage: "connecting", message: `Connecting to ${detection?.platform ? PLATFORM_LABELS[detection.platform] : "the conversation page"}…` });

    let port: chrome.runtime.Port | null = null;
    try {
      port = chrome.runtime.connect({ name: "popup" });
      port.onMessage.addListener((rawMessage: unknown) => {
        if (typeof rawMessage !== "object" || rawMessage === null) return;
        const message = rawMessage as { type?: string; progress?: ExtractionProgress };
        if (message.type === "EXTRACTION_PROGRESS" && message.progress?.requestId === requestId) {
          setExtraction((current) => current.status === "loading"
            ? { status: "loading", stage: message.progress!.stage, message: message.progress!.message }
            : current);
        }
      });

      const request: RuntimeRequest = { type: "EXTRACT_ACTIVE_CONVERSATION", requestId };
      const response = await chrome.runtime.sendMessage(request) as RuntimeResponse;
      if (!response.ok) {
        setExtraction({ status: "error", message: response.error });
        return;
      }
      if (!("result" in response)) {
        setExtraction({ status: "error", message: "The extension returned an unexpected response. Please try again." });
        return;
      }
      if (!("conversation" in response.result)) {
        setExtraction({ status: "error", message: "The extension received an unexpected extraction response." });
        return;
      }
      setExtraction({ status: "success", result: response.result });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not extract this conversation.";
      setExtraction({ status: "error", message });
    } finally {
      port?.disconnect();
    }
  }

  async function generateContext() {
    if (extraction.status !== "success") return;
    setProcessingContext(true);
    setContextError(null);
    setContextResult(null);

    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const processed = processConversation(extraction.result.conversation, {
        extractionWarnings: [...extraction.result.warnings, ...extraction.result.validation.warnings],
      });
      setContextResult(processed);
      setDocumentState(createGeneratedState(processed.context.markdown));
      setDocumentMeta({
        id: processed.context.conversationId,
        title: processed.context.title ?? "Untitled context",
        sourcePlatform: processed.context.platform,
        createdAt: new Date().toISOString(),
      });
      if (!processed.validation.valid) setContextError(processed.validation.errors.join(" "));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not process this conversation locally.";
      setContextError(message);
    } finally {
      setProcessingContext(false);
    }
  }

  async function saveDocument() {
    if (!documentMeta || !documentState) return;
    try {
      const now = new Date().toISOString();
      const saved: SavedContextDocument = {
        id: documentMeta.id,
        conversationId: documentMeta.id,
        title: documentMeta.title,
        sourcePlatform: documentMeta.sourcePlatform,
        createdAt: documentMeta.createdAt,
        updatedAt: now,
        markdown: documentState.markdown,
      };
      await documentStorage.save(saved);
      setSavedDocuments(await documentStorage.list());
      setWorkflowMessage("Context document saved locally.");
    } catch {
      setWorkflowMessage("Could not save the document. Chrome storage may be unavailable or full.");
    }
  }

  function regenerate() {
    if (!contextResult || !documentState) return;
    const confirmOverwrite = !documentState.dirty || window.confirm("Regenerate the document? This will replace your manual edits.");
    if (!confirmOverwrite) return;
    setDocumentState(regenerateDocument(documentState, contextResult.context.markdown, true));
    setWorkflowMessage("Document regenerated from the current processed context.");
  }

  async function copyDocument() {
    if (!documentState) return;
    try {
      await copyMarkdown(documentState.markdown);
      setWorkflowMessage("Summary copied. Paste it into the new chat.");
    } catch (error) {
      setWorkflowMessage(error instanceof Error ? error.message : "Could not copy Markdown.");
    }
  }

  async function copyChat() {
    if (extraction.status !== "success") return;
    try {
      const text = formatConversationTranscript(extraction.result.conversation);
      await copyText(text, "There is no conversation to copy.");
      setWorkflowMessage(`Full chat copied (${extraction.result.conversation.messages.length} messages). Paste it into the new chat.`);
    } catch (error) {
      setWorkflowMessage(error instanceof Error ? error.message : "Could not copy the chat.");
    }
  }

  function closePopup() {
    window.close();
  }

  function openDestination() {
    try {
      const target = getDestination(destination);
      void chrome.tabs.create({ url: target.url });
      setWorkflowMessage(target.label + " opened in a new tab. Paste your copied summary or chat there.");
    } catch {
      setWorkflowMessage("Could not open the selected destination.");
    }
  }

  const result = extraction.status === "success" ? extraction.result : null;
  const previewMessages = result?.conversation.messages ?? [];

  async function loadDocument(saved: SavedContextDocument) {
    setDocumentState(createGeneratedState(saved.markdown));
    setDocumentMeta({ id: saved.id, title: saved.title, sourcePlatform: saved.sourcePlatform, createdAt: saved.createdAt });
    setContextError(null);
    setWorkflowMessage("Loaded saved context document.");
  }

  const canExtract = Boolean(detection?.supported && EXTRACTABLE_PLATFORMS.includes(detection.platform as SupportedPlatform));
  const currentStep = documentState ? 4 : result ? 3 : detection?.supported ? 2 : 1;
  const platformName = detection?.platform ? PLATFORM_LABELS[detection.platform] : null;
  // Some platforms still carry an old "not implemented yet" message although extraction works for them.
  const pageMessage = canExtract && platformName ? `${platformName} identified and ready to extract.` : detection?.message;
  const warningsList = result ? [...result.warnings, ...result.validation.warnings] : [];

  return (
    <div className="flex h-[580px] w-[400px] flex-col bg-slate-50 text-slate-900">
      <header className="relative shrink-0 bg-gradient-to-br from-[#0a1630] via-[#0c2047] to-[#123465] px-5 pb-4 pt-4 text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={logoUrl}
              alt="AI Context Bridge logo"
              width={46}
              height={46}
              className="h-[46px] w-[46px] rounded-xl shadow-lg shadow-black/40 ring-1 ring-white/10"
            />
            <div>
              <h1 className="text-[17px] font-semibold leading-tight tracking-tight">AI Context Bridge</h1>
              <p className="mt-0.5 text-xs text-sky-200/80">Carry any chat to another AI, privately</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePopup}
            aria-label="Close"
            title="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-sky-100/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            <IconClose className="h-5 w-5" />
          </button>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-cyan-400 via-blue-500 to-orange-400" aria-hidden="true" />
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <div className={card}>
          <Steps current={currentStep} />
        </div>

        {workflowMessage && (
          <p role="status" className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">{workflowMessage}</p>
        )}

        <section className={card} aria-live="polite" aria-label="Current page">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${detection?.supported ? "bg-emerald-500" : detectionError ? "bg-rose-500" : "bg-slate-300"}`} />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Current page</p>
                <p className="truncate text-sm font-semibold text-slate-900">
                  {checking ? "Checking…" : platformName ?? (detection ? "Unsupported page" : "Not checked")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void checkCurrentPage()}
              disabled={checking || extraction.status === "loading" || processingContext}
              aria-label="Check current page again"
              title="Check again"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
            >
              <IconRefresh className={checking ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            </button>
          </div>
          <p className={`mt-2 text-xs ${detectionError ? "text-rose-700" : "text-slate-600"}`}>
            {detectionError ?? pageMessage ?? "Open a chat on ChatGPT, Claude, Gemini, Perplexity or DeepSeek, then use this popup."}
          </p>
          {canExtract && (
            <button
              type="button"
              onClick={() => void extractConversation()}
              disabled={extraction.status === "loading" || processingContext}
              className={`${btnPrimary} mt-3 w-full`}
            >
              {extraction.status === "loading" ? <><Spinner /> Reading chat…</> : <><IconChat /> Extract conversation</>}
            </button>
          )}
        </section>

        {extraction.status === "loading" && (
          <div className="rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-900" role="status">
            <p className="font-semibold">{extraction.message}</p>
            <p className="mt-1 text-blue-700">Long chats are scrolled automatically and can take a minute. Please keep this popup open.</p>
          </div>
        )}

        {extraction.status === "error" && (
          <p className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800" role="alert">{extraction.message}</p>
        )}

        {result && (
          <section className={card} aria-live="polite" aria-label="Extracted conversation">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">{result.conversation.title ?? "Untitled conversation"}</h2>
                <p className="mt-0.5 text-xs text-slate-500">{result.conversation.messages.length} messages extracted</p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${result.conversation.messages.length > 0 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
                {result.conversation.messages.length > 0 ? "Ready" : "No messages"}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void generateContext()}
                disabled={processingContext || result.conversation.messages.length === 0}
                className={btnDark}
              >
                {processingContext ? <><Spinner /> Working…</> : <><IconSpark /> Summarize</>}
              </button>
              <button
                type="button"
                onClick={() => void copyChat()}
                disabled={result.conversation.messages.length === 0}
                className={btnSecondary}
              >
                <IconCopy /> Copy full chat
              </button>
            </div>

            <details className="group mt-3 rounded-xl bg-slate-50 px-3 py-2">
              <summary className="cursor-pointer select-none text-xs font-semibold text-slate-600">Preview messages</summary>
              <div className="mt-2 max-h-44 space-y-3 overflow-y-auto">
                {previewMessages.map((message) => (
                  <article key={message.message_id}>
                    <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-blue-700">{message.role === "user" ? "You" : platformName ?? "Assistant"}</p>
                    <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700">{message.content}</div>
                  </article>
                ))}
                {result.conversation.messages.length === 0 && <p className="text-xs text-slate-500">No non-empty messages were found.</p>}
              </div>
            </details>

            {warningsList.length > 0 && (
              <details className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                <summary className="cursor-pointer select-none text-xs font-semibold text-amber-900">Extraction notes ({warningsList.length})</summary>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-amber-900">
                  {warningsList.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}
                </ul>
              </details>
            )}
          </section>
        )}

        {contextError && <p className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800" role="alert">{contextError}</p>}

        {documentState && (
          <section className={card} aria-live="polite" aria-label="Context summary">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{documentState.dirty ? "Edited summary" : "Context summary"}</h2>
              {contextResult && (
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${contextResult.validation.valid ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                  {contextResult.validation.valid ? "Validated" : "Review needed"}
                </span>
              )}
            </div>
            {contextResult?.context.conflicts.some((conflict) => conflict.status === "unresolved") && (
              <p className="mt-2 text-xs text-amber-800">Unresolved decisions are included for your review.</p>
            )}
            {documentState.dirty && <p className="mt-2 text-xs text-amber-800">Manual edits are present. Regenerating will replace them.</p>}
            <label htmlFor="context-markdown" className="sr-only">Context summary (Markdown)</label>
            <textarea
              id="context-markdown"
              value={documentState.markdown}
              onChange={(event) => setDocumentState((current) => current ? editDocument(current, event.target.value) : current)}
              className="mt-3 h-56 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-700 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => void copyDocument()} className={btnPrimary}><IconCopy /> Copy summary</button>
              <button type="button" onClick={() => void copyChat()} className={btnSecondary}><IconCopy /> Copy full chat</button>
              <button type="button" onClick={regenerate} className={btnSecondary}><IconRefresh /> Regenerate</button>
              <button type="button" onClick={() => void saveDocument()} className={btnSecondary}><IconSave /> Save locally</button>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <label htmlFor="destination-platform" className="text-xs font-semibold text-slate-700">Continue in another AI</label>
              <div className="mt-2 flex gap-2">
                <select
                  id="destination-platform"
                  aria-label="Destination platform"
                  value={destination}
                  onChange={(event) => setDestination(event.target.value as DestinationPlatform)}
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  {DESTINATIONS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                </select>
                <button type="button" onClick={openDestination} className={`${btnPrimary} shrink-0 px-3`}>
                  Open <IconExternal />
                </button>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">Opens in a new tab. Paste your copied summary or full chat there.</p>
            </div>
          </section>
        )}

        {savedDocuments.length > 0 && (
          <section className={card}>
            <label className="block text-xs font-semibold text-slate-700">
              Saved summaries
              <select
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                defaultValue=""
                onChange={(event) => {
                  const saved = savedDocuments.find((entry) => entry.id === event.target.value);
                  if (saved) void loadDocument(saved);
                }}
              >
                <option value="" disabled>Choose a saved summary</option>
                {savedDocuments.map((entry) => <option key={entry.id} value={entry.id}>{entry.title} · {new Date(entry.updatedAt).toLocaleDateString()}</option>)}
              </select>
            </label>
          </section>
        )}
      </div>

      <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-2 text-center text-[11px] text-slate-500">
        Everything runs locally in your browser. Nothing is uploaded.
      </footer>
    </div>
  );
}
