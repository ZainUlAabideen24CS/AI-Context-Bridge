import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts", "enable-perplexity.mjs");

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "acb-perplexity-"));
  for (const [relative, content] of Object.entries(files)) {
    const path = join(root, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return root;
}
const run = (root: string) => execFileSync(process.execPath, [script, root], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const read = (root: string, relative: string) => readFileSync(join(root, relative), "utf8");

describe("enable-perplexity script", () => {
  it("adds perplexity to the extractable platforms and removes the unused selector, keeping everything else", () => {
    const root = project({
      "src/background/service-worker.ts": 'const A = 1;\nconst EXTRACTABLE_PLATFORMS = new Set(["chatgpt", "claude", "deepseek", "gemini"]);\nconst B = 2;\n',
      "src/content/adapters/perplexity-adapter.ts": 'const X = 1;\nconst MESSAGE_SELECTOR = `${a}, ${b}`;\nexport const Y = 2;\n',
    });
    run(root);
    expect(read(root, "src/background/service-worker.ts")).toBe('const A = 1;\nconst EXTRACTABLE_PLATFORMS = new Set(["chatgpt", "claude", "deepseek", "gemini", "perplexity"]);\nconst B = 2;\n');
    expect(read(root, "src/content/adapters/perplexity-adapter.ts")).toBe("const X = 1;\nexport const Y = 2;\n");
  });

  it("is safe to run twice and leaves a used selector alone", () => {
    const root = project({
      "src/background/service-worker.ts": 'const EXTRACTABLE_PLATFORMS = new Set(["chatgpt", "perplexity"]);\n',
      "src/content/adapters/perplexity-adapter.ts": "const MESSAGE_SELECTOR = 'x';\nconst y = document.querySelector(MESSAGE_SELECTOR);\n",
    });
    const before = [read(root, "src/background/service-worker.ts"), read(root, "src/content/adapters/perplexity-adapter.ts")];
    const output = run(root);
    expect(output).toContain("already done");
    expect([read(root, "src/background/service-worker.ts"), read(root, "src/content/adapters/perplexity-adapter.ts")]).toEqual(before);
  });
});
