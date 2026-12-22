import type { UniversalMessage } from "../../shared/types/conversation";
import {
  ACCEPTANCE_PATTERN,
  CATEGORY_RULES,
  CORRECTION_PATTERN,
  DECISION_DOMAIN_RULES,
  FINALITY_PATTERN,
  HEDGING_PATTERN,
  INITIAL_PATTERN,
  SUGGESTION_PATTERN,
  TECHNOLOGY_ENTRIES,
} from "./rules";
import type { ContextCategory, ContextItem, ContextSourceReference, DecisionIntent } from "./types";

function hash(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36).padStart(7, "0");
}

function splitSentences(line: string): string[] {
  return line.split(/(?<=[.!?])\s+(?=[A-Z0-9“"'])/u).map((part) => part.trim()).filter(Boolean);
}

interface Statement {
  /** Text the category rules are matched against. */
  match: string;
  /** Text stored on the item. It is always an exact substring of the message content. */
  text: string;
}

const LIST_ITEM_RE = /^\s*(?:[-*+]|\d{1,2}[.)])\s+\S/;
const MAX_LIST_ITEMS = 8;

function headerHasCategory(header: string): boolean {
  return CATEGORY_RULES.some((rule) => rule.pattern.test(header));
}

function getStatements(content: string): { statements: Statement[]; codeBlocks: string[] } {
  const codeBlocks = [...content.matchAll(/```[^\n]*\n[\s\S]*?```/g)].map((match) => match[0]);
  const withoutCode = content.replace(/```[^\n]*\n[\s\S]*?```/g, " ");
  const lines = withoutCode.split(/\r?\n/);
  const statements: Statement[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index] ?? "";
    // Extracted rich-text often prefixes every line with a Markdown list marker.
    // Remove it before checking for timestamps and log levels.
    const line = rawLine.trim().replace(/^(?:[-*+]\s+|\d{1,2}[.)]\s+)/, "");
    const timestampedLog = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?\s+\[(info|debug|trace|warning|error)\]/i.test(line);
    // Informational telemetry is operational noise. Keep each warning/error log
    // intact so punctuation inside stack traces does not fragment it into false items.
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?\s+\[(?:info|debug|trace)\]/i.test(line)
      || /\breasoning summary item completed\b/i.test(line)
      // ChatGPT client registration telemetry is not conversation context.
      || /\/ces\/v\d+\/rgstr\b/i.test(line)) continue;
    const normalized = line.replace(/^\s{0,3}(?:[-*+]\s+|\d{1,2}[.)]\s+|#{1,6}\s+)/, "").trim();

    // "Pending tasks:" followed by a list: keep the list together with its heading
    // instead of producing an item that only contains the heading.
    if (!timestampedLog && normalized.endsWith(":") && rawLine.trim() === normalized && headerHasCategory(normalized)) {
      let next = index + 1;
      if ((lines[next] ?? "").trim() === "" && LIST_ITEM_RE.test(lines[next + 1] ?? "")) next += 1;
      let end = index;
      let count = 0;
      while (next < lines.length && count < MAX_LIST_ITEMS && LIST_ITEM_RE.test(lines[next] ?? "")) {
        end = next;
        next += 1;
        count += 1;
      }
      if (end > index) {
        const block = lines.slice(index, end + 1).join("\n").trim();
        if (content.includes(block)) {
          statements.push({ match: normalized, text: block });
          index = end;
          continue;
        }
      }
    }

    for (const sentence of timestampedLog ? [normalized] : splitSentences(normalized)) {
      if (sentence) statements.push({ match: sentence, text: sentence });
    }
  }
  return { statements, codeBlocks };
}

function statusFor(message: UniversalMessage, statement: string): ContextItem["status"] {
  if (message.role === "assistant") {
    return SUGGESTION_PATTERN.test(statement) ? "assistant_suggestion" : "assistant_assertion";
  }
  return HEDGING_PATTERN.test(statement) ? "unresolved" : "user_stated";
}

function decisionIntentFor(statement: string): DecisionIntent {
  if (INITIAL_PATTERN.test(statement)) return "initial";
  if (CORRECTION_PATTERN.test(statement)) return "correction";
  if (FINALITY_PATTERN.test(statement)) return "final";
  return "ordinary";
}

function topicsForDecision(statement: string): { topicKey: string | null; valueKey: string | null }[] {
  const domain = DECISION_DOMAIN_RULES.find((rule) => rule.pattern.test(statement));
  const technologies = TECHNOLOGY_ENTRIES.filter((entry) => entry.pattern.test(statement));
  const candidates = domain
    ? technologies.filter((technology) => technology.topic === domain.topic)
    : technologies;
  const choices = candidates.map((technology) => ({
    topicKey: `choice:${domain?.topic ?? technology.topic}`,
    valueKey: technology.name.toLocaleLowerCase("en-US"),
  }));
  if (choices.length > 0) return [...new Map(choices.map((choice) => [`${choice.topicKey}\u0000${choice.valueKey}`, choice])).values()];
  return [{ topicKey: domain ? `choice:${domain.topic}` : null, valueKey: null }];
}

function sourceReference(message: UniversalMessage, messageIndex: number, quote: string): ContextSourceReference {
  return { messageId: message.message_id, role: message.role, messageIndex, quote };
}

function createItem(
  message: UniversalMessage,
  messageIndex: number,
  category: ContextCategory,
  text: string,
  confidence: ContextItem["confidence"],
  topicOverride?: { topicKey: string | null; valueKey: string | null },
): ContextItem {
  const status = statusFor(message, text);
  const topic = topicOverride ?? topicsForDecision(text)[0] ?? { topicKey: null, valueKey: null };
  const identity = [message.conversation_id, category, message.message_id, text, topic.topicKey ?? "", topic.valueKey ?? ""].join("\u0000");
  return {
    id: `ctx_${hash(identity)}`,
    category,
    text,
    textVariants: [text],
    confidence: HEDGING_PATTERN.test(text) ? "low" : confidence,
    status,
    resolution: "active",
    originRole: message.role,
    sourceRefs: [sourceReference(message, messageIndex, text)],
    priority: 0,
    topicKey: topic.topicKey,
    valueKey: category === "decision" ? topic.valueKey : null,
    decisionIntent: category === "decision" ? decisionIntentFor(text) : "ordinary",
  };
}

function classifyStatement(message: UniversalMessage, messageIndex: number, statement: Statement): ContextItem[] {
  const items: ContextItem[] = [];
  const seenCategories = new Set<ContextCategory>();
  const { match, text } = statement;

  // An assistant sentence that starts with "if/agar" describes a possibility, not a real problem.
  const hypothetical = message.role === "assistant" && /^\s*(?:agar|if|jab|when|in case|kya)\b/i.test(match);

  // Questions, step-by-step instructions and feature descriptions are not requirements, decisions or progress.
  const isQuestion = /\?\s*["”')\]]*$/.test(match);
  const asksInRomanUrdu = /\b(?:kia|kya|kyun|kyu|kaise|kese|kaun|kon|kahan|kidhr|btao|batao|bataen)\b/i.test(match);
  const isInstruction = message.role === "assistant"
    && (/\b(?:karein|karen|kijiye|kijye|dabayen|dabaein|chunein|daalein|likhein|kholen|kholein|chalayen|chalayein|dekhein)\b/i.test(match)
      || /^(?:select|choose|click|open|go to|enter|type|run|press|copy|paste|check|set|create|add)\b/i.test(match));
  const describesFeature = /^(?:change|view|set|select|click|open|choose|enter|create|add|show|see|check|go to|upload|download)\b/i.test(match);

  for (const rule of CATEGORY_RULES) {
    if (rule.userOnly && message.role !== "user") continue;
    if (rule.userOnly && (rule.category === "requirement" || rule.category === "preference") && (isQuestion || asksInRomanUrdu)) continue;
    if (message.role === "assistant" && isQuestion
      && ["next_step", "task", "completed_work", "decision", "requirement"].includes(rule.category)) continue;
    if (isInstruction && (rule.category === "decision" || rule.category === "completed_work")) continue;
    if (describesFeature && (rule.category === "completed_work" || rule.category === "task")) continue;
    if (rule.category === "problem" && hypothetical) continue;
    if (rule.pattern.test(match)) {
      if (rule.category === "decision") {
        for (const topic of topicsForDecision(match)) {
          items.push(createItem(message, messageIndex, rule.category, text, rule.confidence, topic));
        }
      } else {
        items.push(createItem(message, messageIndex, rule.category, text, rule.confidence));
      }
      seenCategories.add(rule.category);
    }
  }

  const technology = TECHNOLOGY_ENTRIES.some((entry) => entry.pattern.test(match));
  const mentionsTechnologyStack = /\b(?:technology stack|tech stack|frameworks? and tools|tools? include)\b/i.test(match);
  if ((technology || mentionsTechnologyStack) && !seenCategories.has("technology")) {
    items.push(createItem(message, messageIndex, "technology", text, technology ? "high" : "medium"));
  }

  // Explicit Markdown links and prose-introduced references are useful. Raw URLs
  // embedded in telemetry/query parameters are retained in problem text but are
  // not promoted to reusable code references.
  const links = [...match.matchAll(/\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g)]
    .filter((link) => !isTelemetryUrl(link[1] ?? ""));
  const contextualUrl = /\b(?:see|reference|docs?|documentation|source|link)\s*:?\s*https?:\/\/[^\s)]+/i.test(match)
    && !isTelemetryUrl(match);
  if ((links.length > 0 || contextualUrl) && !seenCategories.has("code_reference")) {
    items.push(createItem(message, messageIndex, "code_reference", text, "high"));
  }

  return items;
}

function isTelemetryUrl(value: string): boolean {
  return /(?:\/ces\/v\d+\/rgstr\b|\b(?:telemetry|analytics|tracking|beacon)\b)/i.test(value);
}

export function classifyMessage(message: UniversalMessage, messageIndex: number): ContextItem[] {
  const { statements, codeBlocks } = getStatements(message.content);
  const items = statements.flatMap((statement) => classifyStatement(message, messageIndex, statement));

  for (const block of codeBlocks) {
    items.push(createItem(message, messageIndex, "code_reference", block, "high"));
  }

  return items;
}

export function attachAcceptanceEvidence(
  items: readonly ContextItem[],
  messages: readonly UniversalMessage[],
  startIndex = 0,
): ContextItem[] {
  const indexedMessages = messages.map((message, index) => ({ message, messageIndex: startIndex + index }));
  const itemsByMessage = new Map<number, ContextItem[]>();
  for (const item of items) {
    const source = item.sourceRefs[0];
    if (!source) continue;
    const group = itemsByMessage.get(source.messageIndex) ?? [];
    group.push(item);
    itemsByMessage.set(source.messageIndex, group);
  }

  const result = new Map(items.map((item) => [item.id, { ...item, sourceRefs: [...item.sourceRefs] }]));
  let pendingSuggestions: ContextItem[] = [];

  for (const { message, messageIndex } of indexedMessages) {
    if (message.role === "assistant") {
      pendingSuggestions = (itemsByMessage.get(messageIndex) ?? [])
        .filter((item) => item.status === "assistant_suggestion");
      continue;
    }

    if (ACCEPTANCE_PATTERN.test(message.content) && pendingSuggestions.length > 0) {
      const distinctSuggestions = new Set(pendingSuggestions.map((suggestion) => suggestion.sourceRefs[0]?.quote));
      const decisions = pendingSuggestions.filter((suggestion) => suggestion.category === "decision" && suggestion.topicKey !== null && suggestion.valueKey !== null);
      const ambiguousTopic = decisions.some((suggestion) => decisions.some((other) =>
        other.id !== suggestion.id && suggestion.topicKey !== null &&
        other.topicKey === suggestion.topicKey && other.valueKey !== suggestion.valueKey,
      ));
      const acceptableSuggestions = distinctSuggestions.size === 1 && !ambiguousTopic ? pendingSuggestions : [];

      for (const suggestion of acceptableSuggestions) {
        const accepted = result.get(suggestion.id);
        if (!accepted) continue;
        accepted.status = "accepted";
        accepted.sourceRefs.push(sourceReference(message, messageIndex, message.content.trim()));
      }
    }
    pendingSuggestions = [];
  }

  return [...result.values()];
}

export function classifyMessages(messages: readonly UniversalMessage[], startIndex = 0): ContextItem[] {
  const indexedMessages = messages.map((message, index) => ({ message, messageIndex: startIndex + index }));
  const items = indexedMessages.flatMap(({ message, messageIndex }) => classifyMessage(message, messageIndex));
  return attachAcceptanceEvidence(items, messages, startIndex);
}
