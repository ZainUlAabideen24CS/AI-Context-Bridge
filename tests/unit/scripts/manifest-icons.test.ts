import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts", "manifest-icons.mjs");
const run = (manifestPath: string) => execFileSync(process.execPath, [script, manifestPath], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

describe("manifest icon script", () => {
  it("adds the icons and the toolbar icon but keeps every other setting", () => {
    const dir = mkdtempSync(join(tmpdir(), "acb-manifest-"));
    const path = join(dir, "manifest.json");
    writeFileSync(path, JSON.stringify({
      manifest_version: 3, name: "AI Context Bridge", version: "0.1.0",
      permissions: ["activeTab", "scripting"], host_permissions: ["https://claude.ai/*"],
      action: { default_title: "AI Context Bridge", default_popup: "index.html" },
    }));
    run(path);
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    expect(manifest.icons).toEqual({ "16": "icons/icon-16.png", "32": "icons/icon-32.png", "48": "icons/icon-48.png", "128": "icons/icon-128.png" });
    expect(manifest.action.default_icon).toEqual(manifest.icons);
    expect(manifest.action.default_popup).toBe("index.html");
    expect(manifest.action.default_title).toBe("AI Context Bridge");
    expect(manifest.permissions).toEqual(["activeTab", "scripting"]);
    expect(manifest.host_permissions).toEqual(["https://claude.ai/*"]);
  });

  it("can be run again without changing anything", () => {
    const dir = mkdtempSync(join(tmpdir(), "acb-manifest-"));
    const path = join(dir, "manifest.json");
    writeFileSync(path, JSON.stringify({ manifest_version: 3, name: "X", version: "1", action: { default_popup: "index.html" } }));
    run(path);
    const first = readFileSync(path, "utf8");
    expect(run(path)).toContain("already has the icons");
    expect(readFileSync(path, "utf8")).toBe(first);
  });
});
