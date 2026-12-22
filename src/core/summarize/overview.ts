import type { UniversalConversation } from "../../shared/types/conversation";

/** A short, readable summary of the conversation itself (not of classified sentences). */
export interface FollowUp {
  /** Position among the follow-up requests (1 = the first request after the goal). */
  number: number;
  text: string;
}

export interface ConversationOverview {
  goal: string | null;
  followUps: FollowUp[];
  omittedFollowUps: number;
  latestState: string | null;
  files: string[];
}

const MAX_REQUEST_CHARS = 140;
const MAX_STATE_CHARS = 420;
const MAX_FOLLOW_UPS = 40; // every request is one short line, so a long chat can still be followed from start to end
const KEEP_FIRST_FOLLOW_UPS = 5;
const MAX_FILES = 10;
const ATTACHED_LINE_RE = /^\[Attached:\s*(.+)\]$/i;
const FILE_RE = /(?<![\w./\\-])([\w][\w.-]{0,80}\.(?:docx?|pdf|xlsx?|pptx?|csv|zip|txt|md|json|png|jpe?g|webp|html?|tsx?|jsx?|py))\b/gi;

function plain(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|\d{1,2}[.)]\s+)/gm, "")
    .replace(/(?:\*{1,3}|`)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const lastSpace = slice.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice).trimEnd()}…`;
}

function contentLines(content: string): string[] {
  return plain(content).split("\n").map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && !ATTACHED_LINE_RE.test(line));
}

function leadSentences(content: string, maxChars: number, maxSentences: number): string {
  const lines = contentLines(content);
  const first = lines[0] ?? "";
  if (!first) return "";
  const sentences = first.split(/(?<=[.!?])\s+/u);
  const picked: string[] = [];
  for (const sentence of sentences.slice(0, maxSentences)) {
    if ([...picked, sentence].join(" ").length > maxChars && picked.length > 0) break;
    picked.push(sentence);
  }
  return cut(picked.join(" "), maxChars);
}

/**
 * Assistant messages copied from chat pages often start with a short "thinking" label
 * ("Checking which tests were lost") that is not part of the answer. Labels are short, have no
 * closing punctuation, and are often repeated, so they are skipped when picking the lead.
 */
function answerBlocks(content: string): string[] {
  const blocks = plain(content).split(/\n\s*\n/)
    .map((block) => block.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean))
    .map((lines) => lines.filter((line, index) => line !== lines[index - 1]).join(" "))
    .filter((block) => block && !ATTACHED_LINE_RE.test(block))
    .filter((block, index, all) => block !== all[index - 1]);
  const isLabel = (block: string) => block.length <= 100 && !/[.!?:)\]"”`]$/.test(block);
  // "Pehle files dekh leta hoon." / "Let me check ..." announces the next step; it is not the result.
  const isNarration = (block: string) => block.length <= 220
    && /(?:\b(?:kar raha hoon|kar rha hon|dekh raha hoon|dekh leta hoon|dekhta hoon|karta hoon|leta hoon|raha hoon|rha hon)\b[.!]?$|^(?:let me|i'll|i will|i'm going to|now i)\b)/i.test(block)
    || (block.length <= 120 && /^(?:running|checking|building|testing|adding|fixing|reading|writing|looking|updating|verifying|packaging|creating|installing|reviewing|searching)\b/i.test(block));
  const firstAnswer = blocks.findIndex((block, index) =>
    (!isLabel(block) && !isNarration(block)) || index === blocks.length - 1);
  return firstAnswer > 0 ? blocks.slice(firstAnswer) : blocks;
}

function leadOfAnswer(content: string, maxChars: number, maxSentences: number): string {
  const first = answerBlocks(content)[0] ?? "";
  if (!first) return "";
  const picked: string[] = [];
  for (const sentence of first.split(/(?<=[.!?])\s+/u).slice(0, maxSentences)) {
    if ([...picked, sentence].join(" ").length > maxChars && picked.length > 0) break;
    picked.push(sentence);
  }
  return cut(picked.join(" "), maxChars);
}

function collectFiles(conversation: UniversalConversation): string[] {
  const files = new Map<string, string>();
  for (const message of conversation.messages) {
    for (const line of message.content.split("\n")) {
      const attached = line.trim().match(ATTACHED_LINE_RE);
      if (attached?.[1]) {
        for (const name of attached[1].split(/\s*,\s*/)) {
          const clean = name.trim();
          if (clean) files.set(clean.toLowerCase(), clean);
        }
      }
    }
    for (const match of message.content.matchAll(FILE_RE)) {
      const name = match[1];
      if (name) files.set(name.toLowerCase(), files.get(name.toLowerCase()) ?? name);
    }
  }
  return [...files.values()].slice(0, MAX_FILES);
}

/**
 * A long paste with a short title line ("Extraction warnings" followed by its output) is not a request.
 * Show it as pasted text instead of presenting its first line as something the user asked for.
 */
function requestText(content: string): string {
  const lines = contentLines(content);
  const first = lines[0] ?? "";
  const looksLikePaste = lines.length >= 3 && first.length > 0 && first.length <= 40 && !/[.!?:]$/.test(first);
  return looksLikePaste ? `(pasted text) ${first}` : leadSentences(content, MAX_REQUEST_CHARS, 1);
}

export function buildConversationOverview(conversation: UniversalConversation): ConversationOverview {
  const requests = conversation.messages
    .filter((message) => message.role === "user")
    .map((message) => requestText(message.content))
    .filter((request) => request.length >= 5);

  // The newest assistant message whose opening is a real sentence. A last message that is only a
  // short UI fragment (a name, a button label) says nothing about the state of the work.
  const assistantLeads = [...conversation.messages].reverse()
    .filter((message) => message.role === "assistant" && contentLines(message.content).join(" ").length >= 20)
    .map((message) => leadOfAnswer(message.content, MAX_STATE_CHARS, 2))
    .filter((lead) => lead !== "");
  const latestState = assistantLeads.find((lead) => lead.length >= 25 && /[.!?:]/.test(lead)) ?? assistantLeads[0] ?? null;
  const followUps: FollowUp[] = requests.slice(1).map((text, index) => ({ number: index + 1, text }));
  const kept = followUps.length > MAX_FOLLOW_UPS
    ? [...followUps.slice(0, KEEP_FIRST_FOLLOW_UPS), ...followUps.slice(-(MAX_FOLLOW_UPS - KEEP_FIRST_FOLLOW_UPS))]
    : followUps;

  return {
    goal: requests[0] ?? null,
    followUps: kept,
    omittedFollowUps: followUps.length - kept.length,
    latestState,
    files: collectFiles(conversation),
  };
}

export function hasOverviewContent(overview: ConversationOverview | null | undefined): overview is ConversationOverview {
  return Boolean(overview && (overview.goal || overview.latestState || overview.files.length > 0));
}

export function renderConversationSummary(overview: ConversationOverview): string {
  const lines: string[] = [];
  if (overview.goal) lines.push(`- **Goal:** ${overview.goal}`);
  if (overview.followUps.length > 0) {
    lines.push("- **Follow-up requests:**");
    let previous = 0;
    for (const followUp of overview.followUps) {
      const skipped = followUp.number - previous - 1;
      if (skipped > 0) lines.push(`  - … ${skipped} more request(s) omitted …`);
      lines.push(`  ${followUp.number}. ${followUp.text}`);
      previous = followUp.number;
    }
  }
  if (overview.latestState) lines.push(`- **Latest state:** ${overview.latestState}`);
  if (overview.files.length > 0) lines.push(`- **Files mentioned:** ${overview.files.map((file) => `\`${file}\``).join(", ")}`);
  return lines.join("\n");
}
