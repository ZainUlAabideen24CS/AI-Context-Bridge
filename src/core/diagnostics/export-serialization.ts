/** Serialize diagnostic payloads without implicitly coercing nested values to [object Object]. */
export function serializeDiagnosticJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function csvValue(value: unknown): string {
  if (value === undefined) return "";
  if (value === null) return "null";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function escapeCsvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Writes a one-record CSV. Nested objects/arrays stay as JSON in their respective cells. */
export function serializeDiagnosticCsv(value: object): string {
  const entries = Object.entries(value);
  const headers = entries.map(([key]) => key);
  const fields = entries.map(([, fieldValue]) => csvValue(fieldValue));
  return `${[headers, fields].map((row) => row.map(escapeCsvField).join(",")).join("\r\n")}\r\n`;
}
