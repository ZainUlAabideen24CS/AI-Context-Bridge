// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const detection = {
  platform: "claude", supported: true, pageTitle: "Oracle payment", pageUrl: "https://claude.ai/chat/1",
  message: "Claude identified and ready for conversation extraction.",
};
const message = (index: number, role: "user" | "assistant", content: string) => ({
  conversation_id: "c1", message_id: `m${index}`, platform: "claude", role, content, timestamp: null, content_type: "text",
});
const extraction = {
  conversation: {
    conversation_id: "c1", platform: "claude", title: "Oracle payment with Naya Pay card",
    messages: [
      message(0, "user", "for oracle payment can i use naya pay card"),
      message(1, "assistant", "NayaPay Visa cards support online payments, but enable international transactions first."),
      message(2, "user", "is ka free trial to free nhi hota forever"),
      message(3, "assistant", "Free tier hamesha free hai, trial ke baad Always Free resources rehte hain."),
    ],
  },
  source_url: "https://claude.ai/chat/1", extracted_at: "2026-12-20T10:00:00.000Z", warnings: [],
  validation: { emptyMessageCount: 0, duplicateMessageCount: 0, warnings: [] },
};

let detectionPlatform = "claude";
let container: HTMLElement;
let root: Root;
let writeText: ReturnType<typeof vi.fn>;
let tabsCreate: ReturnType<typeof vi.fn>;

const button = (label: string): HTMLButtonElement => {
  const found = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.includes(label) || candidate.getAttribute("aria-label") === label);
  if (!found) throw new Error(`Button not found: ${label}`);
  return found as HTMLButtonElement;
};
const click = async (label: string) => { await act(async () => { button(label).click(); }); };
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); }); };

beforeEach(async () => {
  detectionPlatform = "claude";
  tabsCreate = vi.fn();
  writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { local: { get: async () => ({}), set: async () => undefined } },
    runtime: {
      sendMessage: vi.fn(async (request: { type: string }) => {
        if (request.type === "DETECT_ACTIVE_PLATFORM") return { ok: true, result: { ...detection, platform: detectionPlatform } };
        if (request.type === "EXTRACT_ACTIVE_CONVERSATION") return { ok: true, result: extraction };
        return { ok: false, error: "unexpected request" };
      }),
      connect: () => ({ onMessage: { addListener: () => undefined }, disconnect: () => undefined }),
    },
    tabs: { create: tabsCreate },
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const { default: App } = await import("../../../src/popup/App");
  await act(async () => { root.render(createElement(App)); });
  await flush();
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
});

describe("popup", () => {
  it("identifies the page when it opens and shows the current platform", () => {
    expect(container.textContent).toContain("Claude");
    expect(container.textContent).toContain("Claude identified and ready to extract.");
  });

  it("shows the ACB logo in the header", () => {
    const logo = container.querySelector("header img") as HTMLImageElement | null;
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute("alt")).toBe("AI Context Bridge logo");
    expect(logo?.getAttribute("src")).toMatch(/acb-logo/);
  });

  it("only offers the core job: extract, summarize, copy and save (no developer tools)", async () => {
    await click("Extract conversation");
    await flush();
    await click("Summarize");
    await flush();
    const text = container.textContent ?? "";
    expect(text).not.toContain("Developer tools");
    expect(text).not.toContain("Inspect");
    expect(text).not.toContain("diagnostic");
    for (const label of ["Extract conversation", "Summarize", "Copy summary", "Copy full chat", "Save locally"]) {
      expect(button(label)).toBeTruthy();
    }
  });

  it("offers extraction on Perplexity, Gemini and DeepSeek pages too", async () => {
    for (const platform of ["perplexity", "gemini", "deepseek", "chatgpt"]) {
      detectionPlatform = platform;
      await click("Check current page again");
      await flush();
      expect(button("Extract conversation")).toBeTruthy();
    }
  });

  it("has a close (cross) button at the top that closes the popup", async () => {
    const closeSpy = vi.spyOn(window, "close").mockImplementation(() => undefined);
    const close = button("Close");
    expect(close.closest("header")).not.toBeNull();
    await click("Close");
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("copies the full chat after extraction, with who said what", async () => {
    await click("Extract conversation");
    await flush();
    expect(container.textContent).toContain("4 messages extracted");
    await click("Copy full chat");
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = String(writeText.mock.calls[0]?.[0]);
    expect(copied).toContain("# Oracle payment with Naya Pay card");
    expect(copied).toContain("### You");
    expect(copied).toContain("### Claude");
    expect(copied).toContain("for oracle payment can i use naya pay card");
    expect(container.textContent).toContain("Full chat copied (4 messages)");
  });

  it("copies the summary and offers all five destinations including Perplexity and DeepSeek", async () => {
    await click("Extract conversation");
    await flush();
    await click("Summarize");
    await flush();

    const select = container.querySelector("select[aria-label='Destination platform']") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual(["ChatGPT", "Claude", "Gemini", "Perplexity", "DeepSeek"]);

    await click("Copy summary");
    expect(String(writeText.mock.calls.at(-1)?.[0])).toContain("# Conversation Context");

    await act(async () => {
      select.value = "deepseek";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click("Open");
    expect(tabsCreate).toHaveBeenCalledWith({ url: "https://chat.deepseek.com/" });
  });
});
