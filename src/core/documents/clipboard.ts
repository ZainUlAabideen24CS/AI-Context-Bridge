export async function copyMarkdown(markdown: string, clipboard: Pick<Clipboard, "writeText"> = navigator.clipboard): Promise<void> {
  if (!markdown.trim()) throw new Error("There is no context document to copy.");
  try {
    await clipboard.writeText(markdown);
  } catch {
    throw new Error("Could not copy the context. Check clipboard access and try again.");
  }
}

/** Copies any text (for example the full chat). The caller supplies the message shown when there is nothing to copy. */
export async function copyText(text: string, emptyMessage: string, clipboard: Pick<Clipboard, "writeText"> = navigator.clipboard): Promise<void> {
  if (!text.trim()) throw new Error(emptyMessage);
  try {
    await clipboard.writeText(text);
  } catch {
    throw new Error("Could not copy to the clipboard. Check clipboard access and try again.");
  }
}
