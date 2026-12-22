// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { serializeDiagnosticCsv, serializeDiagnosticJson } from "../../../../src/core/diagnostics/export-serialization";
import { inspectDomStructure } from "../../../../src/core/diagnostics/dom-inspector";
import { createDetailedClaudeDiagnosticReport } from "../../../../src/core/diagnostics/compact-report";
import { afterEach, vi } from "vitest";

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { field += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else field += character;
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === ",") { row.push(field); field = ""; }
    else if (character === "\r" && text[index + 1] === "\n") {
      row.push(field); rows.push(row); row = []; field = ""; index += 1;
    } else field += character;
  }
  if (quoted) throw new Error("Unclosed CSV quoted field.");
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

describe("diagnostic export serialization", () => {
  it("preserves nested objects and arrays as JSON in CSV cells", () => {
    const value = {
      candidateCounts: { user: 2, assistant: 1 },
      messageRoots: [{ role: "user", path: "main > article", nested: { count: 2 } }],
      roleCandidates: ["user", "assistant"],
      codeCounts: { pre: 1, code: 3 },
    };
    const rows = parseCsv(serializeDiagnosticCsv(value));
    const result = Object.fromEntries(rows[0]!.map((header, index) => [header, rows[1]![index]]));

    expect(JSON.parse(result.candidateCounts!)).toEqual(value.candidateCounts);
    expect(JSON.parse(result.messageRoots!)).toEqual(value.messageRoots);
    expect(JSON.parse(result.roleCandidates!)).toEqual(value.roleCandidates);
    expect(JSON.parse(result.codeCounts!)).toEqual(value.codeCounts);
    expect(serializeDiagnosticCsv(value)).not.toContain("[object Object]");
  });

  it("escapes commas, quotes, and newlines and preserves empty values", () => {
    const value = {
      comma: "one,two",
      quotation: 'say "hello"',
      newline: "line one\nline two",
      emptyString: "",
      nullValue: null,
      undefinedValue: undefined,
      emptyObject: {},
      emptyArray: [],
    };
    const rows = parseCsv(serializeDiagnosticCsv(value));
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual([
      "one,two", 'say "hello"', "line one\nline two", "", "null", "", "{}", "[]",
    ]);
  });

  it("emits valid readable JSON without changing nested report data", () => {
    const value = {
      messageRootCounts: { user: 3, assistant: 3 },
      completeness: { inspectorTruncated: false, roleCandidatesOmitted: 0 },
      conversationBoundaries: [{ tag: "main", path: "body > main" }],
    };
    const json = serializeDiagnosticJson(value);
    expect(json).toContain("\n  \"messageRootCounts\"");
    expect(JSON.parse(json)).toEqual(value);
    expect(json).not.toContain("[object Object]");
  });

  it("exports a generated sanitized Claude report with nested data intact in both formats", () => {
    vi.stubGlobal("window", { location: { hostname: "claude.ai", href: "https://claude.ai/chat/private-id" } });
    document.body.innerHTML = `
      <main data-testid="conversation">
        <div data-cds="user-message"><p>PRIVATE_CONVERSATION_TEXT</p></div>
        <div data-cds="assistant-response"><pre><code>PRIVATE_CODE_TEXT</code></pre></div>
      </main>`;
    const detailed = createDetailedClaudeDiagnosticReport(inspectDomStructure());
    const json = serializeDiagnosticJson(detailed.report);
    const csv = serializeDiagnosticCsv(detailed.report);
    const rows = parseCsv(csv);
    const csvFields = Object.fromEntries(rows[0]!.map((header, index) => [header, rows[1]![index]]));
    const restored = JSON.parse(json) as typeof detailed.report;

    expect(restored.messageRoots).toHaveLength(2);
    expect(restored.conversationBoundaries[0]?.messageGroupCount).toBe(2);
    expect(JSON.parse(csvFields.messageRoots!)).toHaveLength(2);
    expect(JSON.parse(csvFields.rootPatterns!)).toHaveLength(2);
    expect(JSON.parse(csvFields.codeCounts!)).toEqual({ pre: 1, code: 1 });
    expect(csv).not.toContain("[object Object]");
    expect(json).not.toContain("[object Object]");
    expect(json).not.toContain("PRIVATE_CONVERSATION_TEXT");
    expect(csv).not.toContain("PRIVATE_CONVERSATION_TEXT");
    expect(json).not.toContain("PRIVATE_CODE_TEXT");
    expect(csv).not.toContain("PRIVATE_CODE_TEXT");
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});
