import { describe, expect, it } from "vitest";
import { copyMarkdown, copyText } from "../../../../src/core/documents/clipboard";
import { DESTINATIONS, getDestination } from "../../../../src/core/documents/destinations";
import { createGeneratedState, editDocument, regenerateDocument } from "../../../../src/core/documents/edit-state";
import { createChromeDocumentStorage } from "../../../../src/core/documents/storage";
import type { SavedContextDocument } from "../../../../src/core/documents/types";

describe("document workflow modules", () => {
  it("preserves edits until regeneration is explicitly confirmed", () => {
    const generated = createGeneratedState("# generated");
    const edited = editDocument(generated, "# my edit");
    expect(edited.dirty).toBe(true);
    expect(regenerateDocument(edited, "# regenerated", false)).toBe(edited);
    expect(regenerateDocument(edited, "# regenerated", true)).toEqual({
      kind: "generated", markdown: "# regenerated", dirty: false,
    });
  });

  it("provides reusable ChatGPT, Claude, Gemini, Perplexity and DeepSeek destinations", () => {
    expect(DESTINATIONS.map((destination) => destination.id)).toEqual(["chatgpt", "claude", "gemini", "perplexity", "deepseek"]);
    expect(getDestination("claude").url).toBe("https://claude.ai/new");
    expect(getDestination("perplexity").url).toBe("https://www.perplexity.ai/");
    expect(getDestination("deepseek").url).toBe("https://chat.deepseek.com/");
  });

  it("copies the provided final Markdown and reports clipboard errors", async () => {
    let copied = "";
    await copyMarkdown("# final", { writeText: async (text) => { copied = text; } });
    expect(copied).toBe("# final");
    await expect(copyMarkdown(" ", { writeText: async () => undefined })).rejects.toThrow("no context");
    await expect(copyMarkdown("# x", { writeText: async () => { throw new Error("denied"); } })).rejects.toThrow("clipboard access");
  });

  it("copies any text with a caller-supplied message when empty", async () => {
    let copied = "";
    await copyText("hello chat", "nothing", { writeText: async (text) => { copied = text; } });
    expect(copied).toBe("hello chat");
    await expect(copyText("  ", "There is no conversation to copy.", { writeText: async () => undefined })).rejects.toThrow("no conversation");
    await expect(copyText("x", "n", { writeText: async () => { throw new Error("denied"); } })).rejects.toThrow("clipboard");
  });

  it("saves, replaces, lists, and removes documents through Chrome storage", async () => {
    let store: Record<string, unknown> = {};
    const fakeArea = {
      get: async (key: string) => ({ [key]: store[key] }),
      set: async (values: Record<string, unknown>) => { store = { ...store, ...values }; },
    } as unknown as Pick<chrome.storage.StorageArea, "get" | "set">;
    const storage = createChromeDocumentStorage(fakeArea);
    const document: SavedContextDocument = {
      id: "conversation-1", conversationId: "conversation-1", title: "Project",
      sourcePlatform: "chatgpt", createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z", markdown: "# Context",
    };
    await storage.save(document);
    expect(await storage.list()).toEqual([document]);
    await storage.save({ ...document, markdown: "# Edited" });
    expect((await storage.list())[0]?.markdown).toBe("# Edited");
    await storage.remove(document.id);
    expect(await storage.list()).toEqual([]);
  });
});
