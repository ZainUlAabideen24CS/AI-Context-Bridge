// Adds the extension icons (public/icons/icon-*.png) to public/manifest.json without touching anything else.
// Usage:  node scripts/manifest-icons.mjs [path-to-manifest.json]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ICON_SIZES = [16, 32, 48, 128];
const iconMap = () => Object.fromEntries(ICON_SIZES.map((size) => [String(size), `icons/icon-${size}.png`]));

export function addIconsToManifest(manifest) {
  return {
    ...manifest,
    icons: iconMap(),
    action: { ...(manifest.action ?? {}), default_icon: iconMap() },
  };
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) {
  const manifestPath = resolve(process.argv[2] ?? join(dirname(thisFile), "..", "public", "manifest.json"));
  const current = JSON.parse(readFileSync(manifestPath, "utf8"));
  const updated = addIconsToManifest(current);
  const missing = ICON_SIZES.filter((size) => !existsSync(join(dirname(manifestPath), "icons", `icon-${size}.png`)));
  if (missing.length > 0) {
    console.warn(`Warning: icon file(s) not found next to the manifest: ${missing.map((size) => `icons/icon-${size}.png`).join(", ")}`);
  }
  if (JSON.stringify(current) === JSON.stringify(updated)) {
    console.log("manifest.json already has the icons. Nothing to change.");
  } else {
    writeFileSync(manifestPath, `${JSON.stringify(updated, null, 2)}\n`);
    console.log(`Icons added to ${manifestPath}`);
  }
}
