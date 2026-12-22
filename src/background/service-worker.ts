import type { RuntimeRequest, RuntimeResponse } from "../shared/types/messages";
import type { PlatformDetectionResult } from "../shared/types/platform";
import type { ExtractionProgress } from "../shared/types/conversation";
import type { DomDiagnosticReport } from "../shared/types/diagnostics";
import { platformForHostname } from "../shared/platform-matching";
import { inspectDomStructure } from "../core/diagnostics/dom-inspector";
import { inspectClaudeAdapterStructure } from "../core/diagnostics/claude-adapter-inspector";

const EXTRACTABLE_PLATFORMS = new Set(["chatgpt", "claude", "deepseek", "gemini","perplexity"]);
const DIAGNOSTIC_PLATFORMS = new Set(["claude", "gemini", "deepseek", "perplexity"]);
const popupPorts = new Set<chrome.runtime.Port>();

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "popup") return;
  popupPorts.add(port);
  port.onDisconnect.addListener(() => popupPorts.delete(port));
});

function broadcastProgress(progress: ExtractionProgress): void {
  for (const port of popupPorts) {
    try {
      port.postMessage({ type: "EXTRACTION_PROGRESS", progress });
    } catch {
      popupPorts.delete(port);
    }
  }
}

function isExtractableUrl(url: string | undefined): boolean {
  if (!url) return false;

  try {
    const hostname = new URL(url).hostname.toLowerCase();
    const platform = platformForHostname(hostname);
    return platform !== null && EXTRACTABLE_PLATFORMS.has(platform);
  } catch {
    return false;
  }
}

async function detectActivePlatform(): Promise<RuntimeResponse> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id === undefined || !tab.url) {
      return { ok: false, error: "Could not access the active browser tab." };
    }

    const platform = platformForHostname(new URL(tab.url).hostname);
    if (!platform) {
      const result: PlatformDetectionResult = {
        platform: null,
        supported: false,
        pageTitle: tab.title ?? "",
        pageUrl: tab.url,
        message: "This page is not one of the supported AI platforms.",
      };
      return { ok: true, result };
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content/content-script.js"],
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The page blocked script injection.";
      return { ok: false, error: `Could not connect to this page. ${detail}` };
    }

    const response = await chrome.tabs.sendMessage(tab.id, {
      type: "CONTENT_DETECT_PLATFORM",
    } satisfies RuntimeRequest) as RuntimeResponse | undefined;

    if (!response) return { ok: false, error: "The page did not respond. Please try again." };
    return response;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "An unexpected extension error occurred.";
    return { ok: false, error: detail };
  }
}

async function diagnoseActivePage(): Promise<RuntimeResponse> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id === undefined || !tab.url) {
      return { ok: false, error: "Could not access the active browser tab." };
    }

    const pageUrl = new URL(tab.url);
    const platform = platformForHostname(pageUrl.hostname);
    if (pageUrl.protocol !== "https:" || !platform || !DIAGNOSTIC_PLATFORMS.has(platform)) {
      return { ok: false, error: "DOM diagnostics are available only on Claude, Gemini, DeepSeek, and Perplexity pages." };
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: inspectDomStructure,
    });
    const diagnostic = results[0]?.result as DomDiagnosticReport | undefined;
    if (!diagnostic) {
      return { ok: false, error: "The page did not return a diagnostic report. Reload it and try again." };
    }
    return { ok: true, diagnostic };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "The page could not be inspected.";
    return { ok: false, error: `DOM inspection failed. ${detail}` };
  }
}

async function diagnoseClaudeAdapterStructurePage(): Promise<RuntimeResponse> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id === undefined || !tab.url) return { ok: false, error: "Could not access the active browser tab." };
    let hostname: string;
    try { hostname = new URL(tab.url).hostname.toLowerCase(); }
    catch { return { ok: false, error: "The active page address could not be checked." }; }
    if (platformForHostname(hostname) !== "claude") {
      return { ok: false, error: "This structural report is available only on Claude pages." };
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: inspectClaudeAdapterStructure,
    });
    const report = results[0]?.result;
    if (!report) return { ok: false, error: "Claude returned no structural diagnostic. Reload the page and try again." };
    return { ok: true, claudeStructureDiagnostic: report };
  } catch {
    // Avoid surfacing exception details that could contain page or URL information.
    return { ok: false, error: "Claude structural inspection failed. Reload the page and try again." };
  }
}

async function extractActiveConversation(requestId: string): Promise<RuntimeResponse> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id === undefined || !tab.url) {
      return { ok: false, error: "Could not access the active browser tab." };
    }
    if (!isExtractableUrl(tab.url)) {
      return { ok: false, error: "Open a ChatGPT, Claude, Gemini, or DeepSeek conversation before extracting messages." };
    }

    const platform = platformForHostname(new URL(tab.url).hostname);
    broadcastProgress({ requestId, stage: "connecting", message: `Connecting to ${platform ?? "the AI"} conversation...` });
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content/content-script.js"],
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The page blocked script injection.";
      return { ok: false, error: `Could not connect to the AI conversation page. ${detail}` };
    }

    const response = await chrome.tabs.sendMessage(tab.id, {
      type: "CONTENT_EXTRACT_CONVERSATION",
      requestId,
    } satisfies RuntimeRequest) as RuntimeResponse | undefined;
    if (!response) return { ok: false, error: "The AI conversation page did not respond. Reload the page and try again." };
    return response;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "An unexpected extension error occurred.";
    return { ok: false, error: `Could not extract the conversation. ${detail}` };
  }
}

chrome.runtime.onMessage.addListener((message: RuntimeRequest, _sender, sendResponse: (response: RuntimeResponse) => void) => {
  if (message.type === "EXTRACTION_PROGRESS") {
    broadcastProgress(message.progress);
    return;
  }

  if (message.type === "DETECT_ACTIVE_PLATFORM") {
    void detectActivePlatform().then(sendResponse).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : "Could not detect the current platform.";
      sendResponse({ ok: false, error: detail });
    });
    return true;
  }

  if (message.type === "DIAGNOSE_ACTIVE_PLATFORM") {
    void diagnoseActivePage().then(sendResponse).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : "Could not inspect the active page.";
      sendResponse({ ok: false, error: detail });
    });
    return true;
  }

  if (message.type === "DIAGNOSE_CLAUDE_ADAPTER_STRUCTURE") {
    void diagnoseClaudeAdapterStructurePage().then(sendResponse).catch(() => {
      sendResponse({ ok: false, error: "Claude structural inspection failed. Reload the page and try again." });
    });
    return true;
  }

  if (message.type === "EXTRACT_ACTIVE_CONVERSATION") {
    void extractActiveConversation(message.requestId).then(sendResponse).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : "Could not extract the current conversation.";
      sendResponse({ ok: false, error: detail });
    });
    return true;
  }

  return;
});
