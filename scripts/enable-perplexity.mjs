// Turns on Perplexity extraction in two files that are edited in place (nothing else is touched):
//   src/background/service-worker.ts          -> adds "perplexity" to EXTRACTABLE_PLATFORMS
//   src/content/adapters/perplexity-adapter.ts -> removes the unused MESSAGE_SELECTOR constant (it broke `npm run typecheck`)
// Usage:  node scripts/enable-perplexity.mjs [project-root]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function enablePerplexityInServiceWorker(source) {
  const match = source.match(/const EXTRACTABLE_PLATFORMS = new Set\(\[([^\]]*)\]\)/);
  if (!match) return { source, status: "not-found" };
  if (/["']perplexity["']/.test(match[1])) return { source, status: "already" };
  const items = match[1].trim().replace(/,\s*$/, "");
  const updated = source.replace(match[0], `const EXTRACTABLE_PLATFORMS = new Set([${items}, "perplexity"])`);
  return { source: updated, status: "patched" };
}

export function removeUnusedMessageSelector(source) {
  const occurrences = source.match(/MESSAGE_SELECTOR/g) ?? [];
  if (occurrences.length === 0) return { source, status: "already" };
  if (occurrences.length > 1) return { source, status: "in-use" };
  return { source: source.replace(/^const MESSAGE_SELECTOR = .*\n/m, ""), status: "patched" };
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) {
  const root = resolve(process.argv[2] ?? join(dirname(thisFile), ".."));
  const jobs = [
    ["src/background/service-worker.ts", enablePerplexityInServiceWorker, "Perplexity added to the extractable platforms"],
    ["src/content/adapters/perplexity-adapter.ts", removeUnusedMessageSelector, "unused MESSAGE_SELECTOR removed"],
  ];
  for (const [relative, transform, doneText] of jobs) {
    const file = join(root, relative);
    if (!existsSync(file)) {
      console.warn(`Skipped ${relative}: file not found.`);
      continue;
    }
    const { source, status } = transform(readFileSync(file, "utf8"));
    if (status === "patched") {
      writeFileSync(file, source);
      console.log(`${relative}: ${doneText}.`);
    } else if (status === "already") {
      console.log(`${relative}: nothing to change (already done).`);
    } else {
      console.warn(`${relative}: could not patch automatically (${status}). Please send me this file.`);
    }
  }
}
