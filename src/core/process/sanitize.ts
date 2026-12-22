import type { UniversalConversation } from "../../shared/types/conversation";
import { SUMMARY_SECTIONS } from "../summarize/template";

/**
 * Cleans message text BEFORE classification so that things which are not part of the
 * conversation's real content never become "context items":
 *  - summaries that this extension generated earlier and the user pasted back into a chat,
 *  - interface labels copied from the page ("Claude responded:", "Used 2 tools"),
 *  - terminal/config noise (npm error dumps, package.json lines).
 * Quotes used for traceability are taken from the cleaned text, so every item stays verifiable.
 */

export interface SanitizeStats {
  summaryLines: number;
  interfaceLines: number;
  noiseLines: number;
}

const EXTRA_SUMMARY_TITLES = ["Conflicts and uncertainty", "Conversation Summary"];
const SUMMARY_TITLES = [...SUMMARY_SECTIONS.map((section) => section.title), ...EXTRA_SUMMARY_TITLES]
  .map((title) => title.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));

const CONTEXT_HEADER_RE = /^#{1,6}\s*Conversation Context\s*$/i;
const SUMMARY_HEADING_RE = new RegExp(`^#{1,6}\\s*(?:${SUMMARY_TITLES.join("|")})\\s*$`, "i");
const LABELED_ITEM_RE = /^\s*(?:[-*+]\s+)?(?:\*\*)?(?:User statement|Assistant statement|Assistant suggestion|Accepted|Unresolved|Superseded);\s*(?:high|medium|low) confidence(?:\*\*)?\s*[—–-]/i;
const OVERVIEW_BULLET_RE = /^\s*[-*+]\s+(?:\*\*)?(?:Conversation|Source platform|Messages processed|Processing notes|Goal|Follow-up requests|Latest state|Files mentioned)(?:\*\*)?:/i;
const SOURCES_LINE_RE = /^\s*Sources:\s*`?[\w-]+`?(?:\s*,\s*`?[\w-]+`?)*\s*$/;
const KNOWN_NOTE_RE = /^\s*(?:[-*+]\s+)?(?:Only messages currently rendered (?:in the \w+ transcript feed|on this page) were extracted|History loading stopped before the top of the conversation|Context classification is deterministic and rule-based|No context items matched the local classification rules)/i;

const HEADING_PREFIX_RE = /^#{1,6}\s*(?:(?:Claude|ChatGPT|Gemini|DeepSeek|Perplexity) (?:responded|said)|You said)\s*:|^(?:Claude responded|You said)\s*:/i;
const TOOL_STEP_RES: readonly RegExp[] = [
  /^(?:Used|Loaded) [^.!?]{1,60}\b(?:integration|connector|tools?|skills?)\b(?:,[^.!?]{0,40})?$/i,
  /^(?:Ran|Read|Searched|Viewed|Created|Edited|Shared|Fetched|Loaded) (?:\d+ |a |an )?(?:commands?|files?|tools?|web|pages?|skills?)\b(?:,[^.!?]{0,60})?$/i,
  /^(?:Make|Made) changes \(\w+\)$/i,
  /^[A-Za-z][\w ]{1,30}·[\w ]{2,20}$/,
];

const NPM_LINE_RE = /^npm (?:error|warn|ERR!)\b/i;

// Text pasted from a terminal or test runner. It says nothing about the conversation itself.
const TERMINAL_LINE_RES: readonly RegExp[] = [
  /^PS [A-Za-z]:\\[^>]*>/,                                   // PowerShell prompt, with or without a command
  /^[A-Za-z]:\\[^>]*>\s*\S/,                                  // cmd prompt
  /^\$ (?:npm|npx|git|node|pnpm|yarn|cd|ls)\b/,
  /^npm notice\b/i,
  /^> [\w@.-]+@[\d.]+ \w+/,                                  // "> pkg@0.1.0 test"
  /^> (?:vitest|vite|node|tsc)\b/,
  /^\*?\s*History restored\s*\*?$/i,
  /^warning: in the working copy of /i,
  /^(?:M|A|D|R|\?\?)\s+[\w@-]*[./\\][\w@./\\-]*$/,           // "git status --short" lines
  /^node\.exe\s*:/i,
  /^\+ (?:CategoryInfo|FullyQualifiedErrorId|& )/,
  /^At line:\d+/i,
  /\|\s*(?:Set-Content|Out-File)\b/,
  /^\(Get-Content /,
  /^[✓✗×✔❯]\s/,                                              // test runner result lines
  /^(?:FAIL|PASS|RUN)\s+(?:tests?\/|v\d)/,
  /^(?:[✓✗×✔❯]\s*)?(?:tests?|src)\/[\w./-]+\.tsx?\b/,                 // "tests/x.test.ts (11 tests) 258ms" even without the tick
  /^(?:stdout|stderr) \| /,
  /^\[AI Context Bridge\]/,
  /^(?:Test Files|Tests)\s+\d+/,
  /^(?:Start at|Duration)\s/,
  /^vite v\d/i,                                              // vite build output
  /^(?:\.\.\/)*dist\/\S+\s+[\d.]+\s*kB/,
  /^(?:transforming|rendering chunks|computing gzip size)\.{3}$/i,
];
const DEBUG_OBJECT_LINE_RE = /^\s{2,}[A-Za-z]\w*:\s*(?:'[^']*'|-?\d+|true|false|null),?$/;
// ChatGPT adds source links such as "(https://site/page?utm_source=chatgpt.com)" after its claims.
const CITATION_LINK_RE = /\[([^\]]+)\]\(https?:\/\/[^)\s]*utm_source=chatgpt\.com[^)\s]*\)/gi;
const CITATION_BARE_RE = /\s*\(?https?:\/\/[^\s)]*utm_source=chatgpt\.com[^\s)]*\)?/gi;

// A pasted requirements.txt / pip freeze: one package per line, often with ==version.
const PACKAGE_LINE_RE = /^[A-Za-z][\w.-]{1,40}(?:\[[\w,.-]+\])?(?:\s*(?:==|>=|<=|~=|!=)\s*[\w.*+-]+)?$/;
function packageListLines(lines: readonly string[]): Set<number> {
  const marked = new Set<number>();
  let fenced = false;
  let run: number[] = [];
  const flush = () => {
    const special = run.filter((index) => /[=<>~\[\]_-]/.test((lines[index] ?? "").trim())).length;
    if (run.length >= 8 || (run.length >= 5 && special >= 1)) run.forEach((index) => marked.add(index));
    run = [];
  };
  lines.forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      flush();
      return;
    }
    if (!fenced && PACKAGE_LINE_RE.test(line.trim())) run.push(index);
    else flush();
  });
  flush();
  return marked;
}

const DIFF_START_RE = /^diff --git /;
const DIFF_LINE_RE = /^(?:diff |index |--- |\+\+\+ |@@|[ +\-@\\])/;
const NPM_KEEP_LINES = 4;
const CONFIG_LINE_RE = /^"[^"]+"\s*:\s*(?:"[^"]*"|\[[^\]]*\]|true|false|-?\d+)\s*,?$/;
const BRACKET_ONLY_RE = /^[{}[\],]+$/;

export function sanitizeContent(content: string): { content: string; stats: SanitizeStats } {
  const stats: SanitizeStats = { summaryLines: 0, interfaceLines: 0, noiseLines: 0 };
  const output: string[] = [];
  let inFence = false;
  let inSummary = false;
  let inItem = false;
  let npmRun = 0;
  let inDiff = false;

  const sourceLines = content.split("\n");
  const packageLines = packageListLines(sourceLines);

  for (let index = 0; index < sourceLines.length; index += 1) {
    let line = sourceLines[index] ?? "";
    let trimmed = line.trim();

    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      output.push(line);
      continue;
    }
    if (inFence) {
      output.push(line);
      continue;
    }

    if (packageLines.has(index)) {
      stats.noiseLines += 1;
      continue;
    }

    // Source links added by ChatGPT: keep the link text, drop the tracking URL (and lines that only held a link).
    if (/utm_source=chatgpt\.com/i.test(line)) {
      const cleaned = line.replace(CITATION_LINK_RE, "$1").replace(CITATION_BARE_RE, "");
      if (cleaned.trim() === "") {
        stats.interfaceLines += 1;
        continue;
      }
      line = cleaned;
      trimmed = line.trim();
    }

    // 1. A summary generated earlier by this extension.
    const itemStart = LABELED_ITEM_RE.test(line) || OVERVIEW_BULLET_RE.test(line);
    if (CONTEXT_HEADER_RE.test(trimmed) || itemStart) {
      inSummary = true;
      inItem = itemStart;
      stats.summaryLines += 1;
      continue;
    }
    if (KNOWN_NOTE_RE.test(line)) {
      stats.summaryLines += 1;
      continue;
    }
    if (inSummary) {
      if (SOURCES_LINE_RE.test(line)) {
        stats.summaryLines += 1;
        inItem = false;
        continue;
      }
      if (trimmed === "") {
        inItem = false;
        output.push(line);
        continue;
      }
      if (SUMMARY_HEADING_RE.test(trimmed)) {
        stats.summaryLines += 1;
        inItem = false;
        continue;
      }
      if (/^\s*[-*+]\s/.test(line)) {
        stats.summaryLines += 1;
        inItem = true;
        continue;
      }
      if (inItem && /^\s{2,}\S/.test(line)) {
        stats.summaryLines += 1;
        continue;
      }
      inSummary = false;
      inItem = false;
    }

    // 1b. Terminal / test-runner output and git diffs pasted into the chat.
    if (DIFF_START_RE.test(line)) {
      inDiff = true;
      stats.noiseLines += 1;
      continue;
    }
    if (inDiff) {
      if (line !== "" && DIFF_LINE_RE.test(line)) {
        stats.noiseLines += 1;
        continue;
      }
      inDiff = false;
    }
    if (TERMINAL_LINE_RES.some((pattern) => pattern.test(trimmed)) || DEBUG_OBJECT_LINE_RE.test(line)) {
      stats.noiseLines += 1;
      continue;
    }

    // 2. Interface labels that are not part of the message itself.
    if (HEADING_PREFIX_RE.test(trimmed) || TOOL_STEP_RES.some((pattern) => pattern.test(trimmed))) {
      stats.interfaceLines += 1;
      continue;
    }

    // 3. Terminal / config noise. Keep the first few npm lines (they hold the real error).
    if (NPM_LINE_RE.test(trimmed)) {
      npmRun += 1;
      if (npmRun > NPM_KEEP_LINES) {
        stats.noiseLines += 1;
        continue;
      }
      output.push(line);
      continue;
    }
    if (trimmed !== "") npmRun = 0;
    if (CONFIG_LINE_RE.test(trimmed) || BRACKET_ONLY_RE.test(trimmed)) {
      stats.noiseLines += 1;
      continue;
    }

    output.push(line);
  }

  return { content: output.join("\n").replace(/\n{3,}/g, "\n\n").trim(), stats };
}

/**
 * Chat pages show a short "thinking" label above an assistant answer ("Adding terminal filters for
 * Vite build output"). It is one short line without closing punctuation, followed by the answer.
 */
function dropThinkingLabel(content: string): { content: string; removed: number } {
  const blocks = content.split(/\n\s*\n/);
  const first = (blocks[0] ?? "").trim();
  const isLabel = blocks.length > 1 && first !== "" && !first.includes("\n") && first.length <= 100
    && !/^[#>*\-`\d]/.test(first) && !/[.!?:)\]"”`]$/.test(first);
  return isLabel ? { content: blocks.slice(1).join("\n\n").trim(), removed: 1 } : { content, removed: 0 };
}

/**
 * Removes only page furniture (response headings such as "Claude responded:" and tool-step labels),
 * so a copied chat stays faithful to what was said. Code blocks are never touched.
 */
export function stripPageLabels(content: string): string {
  let inFence = false;
  const kept: string[] = [];
  for (const line of content.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      kept.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!inFence && (HEADING_PREFIX_RE.test(trimmed) || TOOL_STEP_RES.some((pattern) => pattern.test(trimmed)))) continue;
    kept.push(line);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export interface SanitizedConversation {
  conversation: UniversalConversation;
  warnings: string[];
}

export function sanitizeConversation(conversation: UniversalConversation): SanitizedConversation {
  const total: SanitizeStats = { summaryLines: 0, interfaceLines: 0, noiseLines: 0 };
  const messages = conversation.messages.map((message) => {
    const result = sanitizeContent(message.content);
    if (message.role === "assistant") {
      const labelled = dropThinkingLabel(result.content);
      result.content = labelled.content;
      result.stats.interfaceLines += labelled.removed;
    }
    total.summaryLines += result.stats.summaryLines;
    total.interfaceLines += result.stats.interfaceLines;
    total.noiseLines += result.stats.noiseLines;
    return result.content === message.content ? message : { ...message, content: result.content };
  });

  const warnings: string[] = [];
  if (total.summaryLines > 0) {
    warnings.push(`Ignored ${total.summaryLines} line(s) from a previously generated summary that was pasted into the conversation.`);
  }
  if (total.interfaceLines > 0) {
    warnings.push(`Removed ${total.interfaceLines} page label line(s) such as response headings or tool-step labels.`);
  }
  if (total.noiseLines > 0) {
    warnings.push(`Skipped ${total.noiseLines} terminal, test-runner or configuration output line(s).`);
  }
  return { conversation: { ...conversation, messages }, warnings };
}
