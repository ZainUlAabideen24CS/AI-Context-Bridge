// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { extractAcrossScroll, hasText, mergeMessageWindows } from "../../../src/content/collect-across-scroll";
import type { AdapterExtractionResult } from "../../../src/content/adapters/platform-adapter";
import type { ExtractedMessage } from "../../../src/core/normalize/types";

const msg = (n: number): ExtractedMessage => ({ role: n % 2 === 0 ? "user" : "assistant", content: `message ${n}` });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i));

describe("mergeMessageWindows", () => {
  it("appends only the new messages after the shared ones", () => {
    const { messages, gap } = mergeMessageWindows(range(0, 2), range(1, 4));
    expect(messages.map((m) => m.content)).toEqual(["message 0", "message 1", "message 2", "message 3", "message 4"]);
    expect(gap).toBe(false);
  });
  it("adds nothing when the window is already known", () => {
    expect(mergeMessageWindows(range(0, 4), range(2, 4)).messages).toHaveLength(5);
  });
  it("puts an unknown message in front of the known message that follows it in the window", () => {
    const fresh: ExtractedMessage = { role: "user", content: "something that was never read before" };
    const { messages, gap } = mergeMessageWindows(range(0, 3), [fresh, msg(3), msg(4)]);
    expect(messages.map((m) => m.content)).toEqual(["message 0", "message 1", "message 2", fresh.content, "message 3", "message 4"]);
    expect(gap).toBe(false);
  });
  it("inserts new messages between the windows' known messages when the newest message is pinned", () => {
    const acc = [msg(0), msg(1), msg(2), msg(9)]; // read at the top: first messages + pinned newest
    const { messages, gap } = mergeMessageWindows(acc, [msg(1), msg(2), msg(3), msg(4), msg(9)]);
    expect(messages.map((m) => m.content)).toEqual(["message 0", "message 1", "message 2", "message 3", "message 4", "message 9"]);
    expect(gap).toBe(false);
  });
  it("reports a gap when a window shares nothing except the pinned newest message", () => {
    const acc = [msg(0), msg(1), msg(2), msg(9)];
    const { messages, gap } = mergeMessageWindows(acc, [msg(6), msg(7), msg(9)]);
    expect(gap).toBe(true);
    expect(messages.map((m) => m.content)).toEqual(["message 0", "message 1", "message 2", "message 6", "message 7", "message 9"]);
  });
  it("treats a message as the same when only page labels or tool steps differ", () => {
    const withLabel: ExtractedMessage = { role: "assistant", content: "Used Claude Docs integration, read a file\n\nmessage 1" };
    const { messages } = mergeMessageWindows(range(0, 1), [withLabel, msg(2)]);
    expect(messages).toHaveLength(3);
  });
  it("reports a gap when windows share no message", () => {
    const { messages, gap } = mergeMessageWindows(range(0, 1), range(5, 6));
    expect(gap).toBe(true);
    expect(messages).toHaveLength(4);
  });
});

describe("extractAcrossScroll", () => {
  it("collects every message from a page that only keeps a few in the DOM", async () => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    let top = 900;
    Object.defineProperty(el, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: 1000, configurable: true });
    Object.defineProperty(el, "scrollTop", {
      get: () => top,
      set: (value: number) => { top = Math.max(0, Math.min(800, value)); },
      configurable: true,
    });
    const extract = (): AdapterExtractionResult => {
      const start = Math.floor(top / 100);
      return {
        conversation: { conversationId: "c", title: null, messages: range(start, Math.min(9, start + 2)) },
        sourceUrl: "https://claude.ai/chat/x",
        warnings: [],
      };
    };
    const collected = await extractAcrossScroll(document, extract, { waitMs: 0, sleep: async () => undefined });
    expect(collected.result.conversation.messages.map((m) => m.content)).toEqual(range(0, 9).map((m) => m.content));
    expect(collected.gaps).toBe(0);
    // A complete read only reports the short "Scroll read" line (no trace, no "may be missing" notice).
    expect(collected.result.warnings).toHaveLength(1);
    expect(collected.result.warnings[0]).toMatch(/^Scroll read: \d+ step\(s\);.*0 with no shared message/);
    expect(top).toBe(800); // back to the bottom where the user was
  });
});


describe("pages that keep off-screen messages as empty shells", () => {
  it("ignores the empty shells and still collects every message", async () => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    let top = 900;
    Object.defineProperty(el, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: 1000, configurable: true });
    Object.defineProperty(el, "scrollTop", {
      get: () => top,
      set: (value: number) => { top = Math.max(0, Math.min(800, value)); },
      configurable: true,
    });
    const extract = (): AdapterExtractionResult => {
      const start = Math.floor(top / 100);
      // All 10 messages are in the page, but only the ones near the viewport have any text.
      const all = range(0, 9).map((m, i) => (i >= start && i <= start + 2 ? m : { ...m, content: "" }));
      return { conversation: { conversationId: "c", title: null, messages: all }, sourceUrl: "https://claude.ai/chat/x", warnings: [] };
    };
    const collected = await extractAcrossScroll(document, extract, { waitMs: 0, sleep: async () => undefined });
    expect(collected.result.conversation.messages.map((m) => m.content)).toEqual(range(0, 9).map((m) => m.content));
    expect(collected.result.warnings[0]).toMatch(/empty placeholder\(s\) ignored/);
  });

  it("keeps the fuller copy when a message was only partly rendered the first time", () => {
    const head = `message 1 ${"long answer ".repeat(10)}`; // longer than the 80 characters used for matching
    const partial: ExtractedMessage = { role: "assistant", content: head };
    const full: ExtractedMessage = { role: "assistant", content: `${head}and then the rest of the answer` };
    const { messages } = mergeMessageWindows([msg(0), partial], [full, msg(2)]);
    expect(messages.map((m) => m.content)).toEqual(["message 0", full.content, "message 2"]);
  });

  it("hasText is false for empty or label-only messages", () => {
    expect(hasText({ role: "user", content: "" })).toBe(false);
    expect(hasText({ role: "assistant", content: "Used 2 tools, read a file" })).toBe(false);
    expect(hasText({ role: "user", content: "hello" })).toBe(true);
  });
});


describe("pages that always keep the newest message in the DOM", () => {
  it("collects every message in order even though each read also contains the newest one", async () => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    let top = 900;
    Object.defineProperty(el, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: 1000, configurable: true });
    Object.defineProperty(el, "scrollTop", {
      get: () => top,
      set: (value: number) => { top = Math.max(0, Math.min(800, value)); },
      configurable: true,
    });
    const extract = (): AdapterExtractionResult => {
      const start = Math.floor(top / 100);
      const near = range(start, Math.min(9, start + 2));
      // Same shape as the real page: [messages near the viewport ... newest message].
      const shown = near.some((m) => m.content === "message 9") ? near : [...near, msg(9)];
      return { conversation: { conversationId: "c", title: null, messages: shown }, sourceUrl: "https://claude.ai/chat/x", warnings: [] };
    };
    const collected = await extractAcrossScroll(document, extract, { waitMs: 0, sleep: async () => undefined });
    expect(collected.result.conversation.messages.map((m) => m.content)).toEqual(range(0, 9).map((m) => m.content));
    expect(collected.gaps).toBe(0);
  });
});

describe("windows that grow from the top and trim later, with the newest message always present", () => {
  it("rebuilds all 60 messages in order, like the real Claude page", async () => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    let top = 5400;
    Object.defineProperty(el, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: 6000, configurable: true });
    Object.defineProperty(el, "scrollTop", {
      get: () => top,
      set: (value: number) => { top = Math.max(0, Math.min(5400, value)); },
      configurable: true,
    });
    const extract = (): AdapterExtractionResult => {
      const end = Math.min(58, 11 + 2 * Math.floor(top / 100));
      const start = end > 25 ? end - 17 : 0;
      const shown = end === 58 ? range(start, 59) : [...range(start, end), msg(59)];
      return { conversation: { conversationId: "c", title: null, messages: shown }, sourceUrl: "https://claude.ai/chat/x", warnings: [] };
    };
    const collected = await extractAcrossScroll(document, extract, { waitMs: 0, sleep: async () => undefined, stepRatio: 0.8 });
    expect(collected.result.conversation.messages.map((m) => m.content)).toEqual(range(0, 59).map((m) => m.content));
    expect(collected.gaps).toBe(0);
  });
});


describe("warnings after a complete read", () => {
  const page = (readAll: boolean) => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    let top = 800;
    Object.defineProperty(el, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: 1000, configurable: true });
    Object.defineProperty(el, "scrollTop", { get: () => top, set: (v: number) => { top = Math.max(0, Math.min(800, v)); }, configurable: true });
    return (): AdapterExtractionResult => {
      const start = Math.floor(top / 100);
      const near = range(start, Math.min(9, start + 2));
      // readAll=false simulates a page whose windows never connect (a gap).
      const shown = readAll ? near : near.map((m) => ({ ...m, content: `${m.content} #${start}` }));
      return {
        conversation: { conversationId: "c", title: null, messages: shown },
        sourceUrl: "https://claude.ai/chat/x",
        warnings: ["Only messages currently rendered in the Claude transcript feed were extracted. Full conversation completeness could not be verified."],
      };
    };
  };

  it("drops the generic 'only messages currently rendered' notice", async () => {
    const collected = await extractAcrossScroll(document, page(true), { waitMs: 0, sleep: async () => undefined });
    expect(collected.result.warnings.some((w) => /^Only messages currently rendered/.test(w))).toBe(false);
  });

  it("keeps the notice and adds the trace when windows could not be connected", async () => {
    const collected = await extractAcrossScroll(document, page(false), { waitMs: 0, sleep: async () => undefined });
    expect(collected.gaps).toBeGreaterThan(0);
    expect(collected.result.warnings.some((w) => /^Only messages currently rendered/.test(w))).toBe(true);
    expect(collected.result.warnings.some((w) => /^Scroll trace:/.test(w))).toBe(true);
  });
});

describe("very long chats", () => {
  const longPage = () => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    let top = 59400;
    Object.defineProperty(el, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: 60000, configurable: true });
    Object.defineProperty(el, "scrollTop", { get: () => top, set: (v: number) => { top = Math.max(0, Math.min(59400, v)); }, configurable: true });
    // 600 messages of 100px; the page keeps about 19 messages around the viewport plus the newest one.
    return (): AdapterExtractionResult => {
      const first = Math.max(0, Math.floor(top / 100) - 6);
      const last = Math.min(599, Math.floor((top + 600) / 100) + 6);
      const shown = last >= 599 ? range(first, 599) : [...range(first, last), msg(599)];
      return { conversation: { conversationId: "c", title: null, messages: shown }, sourceUrl: "https://claude.ai/chat/x", warnings: [] };
    };
  };

  it("reads a 600-message chat completely in far fewer steps than one screen at a time", async () => {
    const collected = await extractAcrossScroll(document, longPage(), { waitMs: 0, sleep: async () => undefined });
    expect(collected.result.conversation.messages.map((m) => m.content)).toEqual(range(0, 599).map((m) => m.content));
    expect(collected.gaps).toBe(0);
    expect(collected.steps).toBeLessThan(150); // one screen per step would need about 100 steps even for this small page
  });

  it("stops with a clear warning when the time budget runs out", async () => {
    const collected = await extractAcrossScroll(document, longPage(), { waitMs: 0, maxMillis: -1, sleep: async () => undefined });
    expect(collected.result.warnings.some((w) => /Scrolling stopped after/.test(w))).toBe(true);
  });
});

describe("ChatGPT wording of the generic notice", () => {
  it("is dropped after a complete read", async () => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    let top = 800;
    Object.defineProperty(el, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: 1000, configurable: true });
    Object.defineProperty(el, "scrollTop", { get: () => top, set: (v: number) => { top = Math.max(0, Math.min(800, v)); }, configurable: true });
    const extract = (): AdapterExtractionResult => ({
      conversation: { conversationId: "c", title: null, messages: range(Math.floor(top / 100), Math.min(9, Math.floor(top / 100) + 2)) },
      sourceUrl: "https://chatgpt.com/c/x",
      warnings: ["Only messages currently rendered on this page were extracted. Full conversation completeness could not be verified."],
    });
    const collected = await extractAcrossScroll(document, extract, { waitMs: 0, sleep: async () => undefined });
    expect(collected.result.warnings.some((w) => /^Only messages currently rendered/.test(w))).toBe(false);
  });
});

describe("no duplicate copies of a long message", () => {
  const long = (n: number): ExtractedMessage => ({ role: n % 2 === 0 ? "user" : "assistant", content: `A long message number ${n}. ${"Some details that make this message clearly unique. ".repeat(3)}` });

  it("keeps one copy when a read lists the same long message twice", () => {
    const { messages } = mergeMessageWindows([long(0), long(1)], [long(1), long(2), long(2), long(3)]);
    expect(messages.map((m) => m.content)).toEqual([long(0), long(1), long(2), long(3)].map((m) => m.content));
  });

  it("keeps one copy when a known long message shows up in front of the cursor", () => {
    // The read lists message 5 first, then message 1 again (out of order), then new message 6.
    const acc = [long(0), long(1), long(5)];
    const { messages } = mergeMessageWindows(acc, [long(5), long(1), long(6)]);
    expect(messages.filter((m) => m.content === long(1).content)).toHaveLength(1);
    expect(messages.filter((m) => m.content === long(5).content)).toHaveLength(1);
    expect(messages.some((m) => m.content === long(6).content)).toBe(true);
  });

  it("still allows a short message such as 'Continue' to repeat", () => {
    const cont: ExtractedMessage = { role: "user", content: "Continue" };
    const { messages } = mergeMessageWindows([long(0), cont, long(1)], [long(1), cont, long(2)]);
    expect(messages.filter((m) => m.content === "Continue")).toHaveLength(2);
  });
});

describe("a page that keeps the previously rendered region as well as the new one", () => {
  it("collects every message exactly once", async () => {
    document.body.innerHTML = '<main><div id="s" style="overflow-y:auto"></div></main>';
    const el = document.getElementById("s") as HTMLElement;
    const total = 400;
    const max = total * 100 - 600;
    let top = max;
    Object.defineProperty(el, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(el, "scrollHeight", { value: total * 100, configurable: true });
    Object.defineProperty(el, "scrollTop", { get: () => top, set: (v: number) => { top = Math.max(0, Math.min(max, v)); }, configurable: true });
    const longMsg = (n: number): ExtractedMessage => ({ role: n % 2 === 0 ? "user" : "assistant", content: `Message ${n}. ${"Words that keep each message distinct and long enough to be recognised. ".repeat(2)}` });
    let previous: number[] = [];
    const extract = (): AdapterExtractionResult => {
      const first = Math.max(0, Math.floor(top / 100) - 5);
      const last = Math.min(total - 1, Math.floor((top + 600) / 100) + 5);
      const now = Array.from({ length: last - first + 1 }, (_, i) => first + i);
      // The page has not cleaned up yet: it still renders the region of the previous read as well.
      const rendered = [...new Set([...previous, ...now])].sort((a, b) => a - b);
      previous = now;
      const ids = rendered.includes(total - 1) ? rendered : [...rendered, total - 1];
      return { conversation: { conversationId: "c", title: null, messages: ids.map(longMsg) }, sourceUrl: "https://claude.ai/chat/x", warnings: [] };
    };
    const collected = await extractAcrossScroll(document, extract, { waitMs: 0, sleep: async () => undefined });
    const contents = collected.result.conversation.messages.map((m) => m.content);
    expect(new Set(contents).size).toBe(contents.length); // no copies
    expect(contents).toEqual(Array.from({ length: total }, (_, i) => longMsg(i).content));
  });
});
