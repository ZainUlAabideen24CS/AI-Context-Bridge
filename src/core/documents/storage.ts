import type { SavedContextDocument } from "./types";

const STORAGE_KEY = "savedContextDocuments";

export interface DocumentStorage {
  list(): Promise<SavedContextDocument[]>;
  save(document: SavedContextDocument): Promise<void>;
  remove(id: string): Promise<void>;
}

export function createChromeDocumentStorage(area: Pick<chrome.storage.StorageArea, "get" | "set">): DocumentStorage {
  async function list(): Promise<SavedContextDocument[]> {
    const value = await area.get(STORAGE_KEY);
    const documents: unknown = value[STORAGE_KEY];
    return Array.isArray(documents) ? documents as SavedContextDocument[] : [];
  }
  return {
    list,
    async save(document) {
      const documents = await list();
      await area.set({ [STORAGE_KEY]: [document, ...documents.filter((entry) => entry.id !== document.id)] });
    },
    async remove(id) {
      const documents = await list();
      await area.set({ [STORAGE_KEY]: documents.filter((entry) => entry.id !== id) });
    },
  };
}
