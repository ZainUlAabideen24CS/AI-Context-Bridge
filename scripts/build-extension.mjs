import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const outputDirectory = resolve(projectRoot, "dist");

// Build the React popup with Vite's normal ESM output.
await build({ configFile: resolve(projectRoot, "vite.config.ts") });

// Chrome injects these entries as classic scripts. Build each entry separately
// so Rollup can inline every dependency instead of emitting shared ESM chunks.
const classicEntries = [
  {
    entry: resolve(projectRoot, "src/background/service-worker.ts"),
    name: "AIContextBridgeServiceWorker",
    output: "background/service-worker.js",
  },
  {
    entry: resolve(projectRoot, "src/content/content-script.ts"),
    name: "AIContextBridgeContentScript",
    output: "content/content-script.js",
  },
];

for (const { entry, name, output } of classicEntries) {
  await build({
    configFile: false,
    root: projectRoot,
    publicDir: false,
    logLevel: "warn",
    build: {
      outDir: outputDirectory,
      emptyOutDir: false,
      lib: {
        entry,
        name,
        formats: ["iife"],
        fileName: () => output,
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });
}

for (const output of classicEntries.map(({ output }) => output)) {
  const contents = await readFile(resolve(outputDirectory, output), "utf8");
  if (/\bimport\s*(?:[\w*{]|["'])/.test(contents)) {
    throw new Error(`Classic extension entry contains an import: dist/${output}`);
  }
}
