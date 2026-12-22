import type { ExtractedMessage } from "../core/normalize/types";
import type { AdapterExtractionResult } from "./adapters/platform-adapter";
import { findChatScroller } from "./history-loader";

/**
 * Some chat pages only keep the messages near the viewport in the DOM. Reading the page once
 * therefore returns just a window of the conversation. This walks the chat from top to bottom,
 * reads each window, and stitches the windows together using the messages they share.
 */

/**
 * Two reads of the same message can differ slightly (page labels, tool steps, a streaming tail).
 * Messages are therefore compared by role plus the first words of their cleaned text.
 */
// Kept local on purpose: the content script must stay a single classic file, so it cannot
// share modules with the popup (see scripts/build-extension.mjs).
const PAGE_LABEL_RES: readonly RegExp[] = [
  /^#{1,6}\s*(?:(?:Claude|ChatGPT|Gemini|DeepSeek|Perplexity) (?:responded|said)|You said)\s*:/i,
  /^(?:Claude responded|You said)\s*:/i,
  /^(?:Used|Loaded) [^.!?]{1,60}\b(?:integration|connector|tools?|skills?)\b(?:,[^.!?]{0,40})?$/i,
  /^(?:Ran|Read|Searched|Viewed|Created|Edited|Shared|Fetched|Loaded) (?:\d+ |a |an )?(?:commands?|files?|tools?|web|pages?|skills?)\b(?:,[^.!?]{0,60})?$/i,
  /^[A-Za-z][\w ]{1,30}·[\w ]{2,20}$/,
];

function withoutPageLabels(content: string): string {
  return content.split("\n").filter((line) => !PAGE_LABEL_RES.some((pattern) => pattern.test(line.trim()))).join("\n");
}

/** Pages that virtualize the chat keep off-screen messages as empty shells; those carry no information. */
export function hasText(message: ExtractedMessage): boolean {
  return withoutPageLabels(message.content).trim() !== "";
}

/** A message read near the edge of the screen can be only partly rendered, so keep the fuller copy. */
function fuller(existing: ExtractedMessage, candidate: ExtractedMessage): ExtractedMessage {
  return withoutPageLabels(candidate.content).trim().length > withoutPageLabels(existing.content).trim().length ? candidate : existing;
}

function keyOf(message: ExtractedMessage): string {
  const text = withoutPageLabels(message.content)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .slice(0, 80);
  return `${message.role}|${text}`;
}

/** Short stable tag for a message, so a trace can show which messages each read contained. */
function tagOf(message: ExtractedMessage | undefined): string {
  if (!message) return "-";
  let hash = 5381;
  for (const char of keyOf(message)) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  return hash.toString(36).slice(-3);
}

export type MergeKind = "empty" | "merged" | "gap";

/** Messages whose key is at least this long are identified reliably; short ones ("Continue") may repeat for real. */
const LONG_KEY = 40;

/**
 * Joins one read of the page ("window") into the messages collected so far.
 *
 * A window lists messages in chronological order, but it is not always one block: Claude keeps
 * the newest message in the page at every scroll position, so a window looks like
 * [messages near the viewport ... newest]. Each message is therefore placed by its position in
 * the window: a known message moves the cursor to where it already is, and an unknown message is
 * inserted right after the message that came before it in the window.
 */
export function mergeMessageWindows(
  accumulated: readonly ExtractedMessage[],
  windowMessages: readonly ExtractedMessage[],
): { messages: ExtractedMessage[]; gap: boolean; kind: MergeKind; shared: number } {
  if (windowMessages.length === 0) return { messages: [...accumulated], gap: false, kind: "empty", shared: 0 };
  if (accumulated.length === 0) return { messages: [...windowMessages], gap: false, kind: "merged", shared: 0 };

  const result = [...accumulated];
  const keys = result.map(keyOf);

  // A long message that appears twice in one read is the same message, not two (the page can briefly render both).
  const seenInWindow = new Set<string>();
  const windowMessagesUnique = windowMessages.filter((message) => {
    const key = keyOf(message);
    if (key.length < LONG_KEY) return true;
    if (seenInWindow.has(key)) return false;
    seenInWindow.add(key);
    return true;
  });
  windowMessages = windowMessagesUnique;
  const windowKeys = windowMessages.map(keyOf);
  const newestKey = keys[keys.length - 1]; // the newest message may be pinned in every window
  let cursor: number | null = null;
  let sharedBeyondNewest = 0;
  let newestAt = -1; // where the previously newest message sits in this window

  for (let i = 0; i < windowMessages.length; i += 1) {
    const message = windowMessages[i] as ExtractedMessage;
    const key = windowKeys[i] as string;
    const known = keys.indexOf(key, cursor === null ? 0 : cursor + 1);
    if (known >= 0) {
      result[known] = fuller(result[known] as ExtractedMessage, message);
      cursor = known;
      if (key !== newestKey) sharedBeyondNewest += 1;
      else newestAt = i;
      continue;
    }
    // Already placed earlier than the cursor (windows can overlap out of order): keep one copy only.
    if (key.length >= LONG_KEY && keys.includes(key)) {
      const placed = keys.indexOf(key);
      result[placed] = fuller(result[placed] as ExtractedMessage, message);
      if (key !== newestKey) sharedBeyondNewest += 1;
      continue;
    }
    let position: number;
    if (cursor !== null) {
      position = cursor + 1;
    } else {
      // Nothing placed yet: go in front of the first known message that follows, otherwise at the end.
      const next = windowKeys.slice(i + 1).map((later) => keys.indexOf(later)).find((index) => index >= 0);
      position = next ?? result.length;
    }
    result.splice(position, 0, message);
    keys.splice(position, 0, key);
    cursor = position;
  }

  // Without any shared message the windows are not connected: messages between them were never in
  // the page. Sharing only the newest message counts as connected when the window continues after it
  // (a normal scroll step) and as a gap when it is just the pinned newest message at the end.
  const continuesAfterNewest = newestAt >= 0 && newestAt < windowMessages.length - 1;
  const gap = sharedBeyondNewest === 0 && !continuesAfterNewest && accumulated.length > 1;
  return { messages: result, gap, kind: gap ? "gap" : "merged", shared: sharedBeyondNewest + (continuesAfterNewest ? 1 : 0) };
}

export interface CollectOptions {
  maxSteps?: number;
  /** Stop scrolling after this many milliseconds (default 150 seconds). */
  maxMillis?: number;
  waitMs?: number;
  stepRatio?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface CollectResult {
  result: AdapterExtractionResult;
  steps: number;
  gaps: number;
}

export async function extractAcrossScroll(
  doc: Document,
  extract: () => AdapterExtractionResult,
  options: CollectOptions = {},
): Promise<CollectResult> {
  const maxSteps = options.maxSteps ?? 600;
  const maxMillis = options.maxMillis ?? 150_000;
  const startedAt = Date.now();
  const waitMs = options.waitMs ?? 300;
  const stepRatio = options.stepRatio ?? 0.8;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const scroller = findChatScroller(doc);
  if (!scroller) return { result: extract(), steps: 0, gaps: 0 };

  const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  let steps = 0;
  let gaps = 0;
  const counts: Record<MergeKind, number> = { empty: 0, merged: 0, gap: 0 };
  let smallest = Number.POSITIVE_INFINITY;
  let largest = 0;
  let emptyShells = 0;
  const trace: string[] = [];
  let reachedBottom = false;
  let timedOut = false;
  let retries = 0;
  let result: AdapterExtractionResult;
  let messages: ExtractedMessage[];
  const warnings = new Set<string>();

  try {
    scroller.scrollTop = 0;
    await sleep(waitMs);
    result = extract();
    const firstShown = result.conversation.messages;
    messages = firstShown.filter(hasText);
    emptyShells += firstShown.length - messages.length;
    smallest = largest = messages.length;
    trace.push(`0@${Math.round(scroller.scrollTop)}/${scroller.scrollHeight}:${messages.length}[${tagOf(messages[0])}..${tagOf(messages[messages.length - 1])}]=${messages.length}`);
    result.warnings.forEach((warning) => warnings.add(warning));

    // The step starts at one screen and adapts: it doubles while the reads overlap well, and when a
    // jump lands past what the page keeps in view it goes back and tries half of it. Long chats are
    // then read in a few dozen steps instead of hundreds.
    const minStep = Math.max(1, Math.floor(scroller.clientHeight * stepRatio * 0.5));
    let step = Math.max(1, Math.floor(scroller.clientHeight * stepRatio));
    // The step may grow to two screens at most. A page can keep an old and a new part of the chat in the DOM
    // at once; a jump larger than one of those parts would silently skip the messages in between.
    const maxStep = Math.max(step, scroller.clientHeight * 2);
    let limit = maxStep; // a step that failed once is not tried again straight away
    let successes = 0;

    while (steps < maxSteps) {
      if (Date.now() - startedAt > maxMillis) {
        timedOut = true;
        break;
      }
      const maxTop = scroller.scrollHeight - scroller.clientHeight;
      if (scroller.scrollTop >= maxTop - 2) {
        reachedBottom = true;
        break;
      }
      const before = scroller.scrollTop;
      scroller.scrollTop = Math.min(maxTop, before + step);
      steps += 1;
      await sleep(waitMs);
      if (scroller.scrollTop === before) {
        reachedBottom = true; // cannot scroll any further
        break;
      }
      const next = extract();
      const shown = next.conversation.messages.filter(hasText);
      emptyShells += next.conversation.messages.length - shown.length;
      const merged = mergeMessageWindows(messages, shown);
      if (merged.gap && step > minStep) {
        // Jumped too far: nothing in this read connects to what we have. Go back and take a smaller step.
        limit = Math.max(minStep, Math.floor(step * 0.75));
        step = Math.max(minStep, Math.floor(step / 2));
        scroller.scrollTop = before;
        retries += 1;
        continue;
      }
      messages = merged.messages;
      counts[merged.kind] += 1;
      trace.push(`${steps}@${Math.round(scroller.scrollTop)}/${scroller.scrollHeight}:${shown.length}[${tagOf(shown[0])}..${tagOf(shown[shown.length - 1])}]${merged.kind[0]}=${merged.messages.length}`);
      smallest = Math.min(smallest, shown.length);
      largest = Math.max(largest, shown.length);
      if (merged.gap) gaps += 1;
      successes += 1;
      if (successes % 10 === 0) limit = Math.min(maxStep, Math.ceil(limit * 1.25)); // the page may keep more in view later
      if (merged.shared >= 4) step = Math.min(limit, step * 2);
      result = next;
      next.warnings.forEach((warning) => warnings.add(warning));
    }
  } finally {
    scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - distanceFromBottom);
  }

  // Shows how the page behaved while scrolling, so a bad merge can be diagnosed from the summary alone.
  if (steps > 0) {
    warnings.add(`Scroll read: ${steps} step(s); each read showed ${smallest}-${largest} message(s) with text (${emptyShells} empty placeholder(s) ignored in total); ${counts.merged} merged using shared messages, ${counts.gap} with no shared message, ${counts.empty} empty${retries > 0 ? `, ${retries} jump(s) retried with a smaller step` : ""}.`);
  }
  // Compact per-step trace: step@scrollTop/scrollHeight:messages[first..last tag]kind=total. Kinds: m=merged g=gap e=empty.
  if (timedOut) warnings.add(`Scrolling stopped after ${Math.round(maxMillis / 1000)} seconds; later messages may be missing.`);
  const incomplete = gaps > 0 || !reachedBottom;
  if (trace.length > 1 && incomplete) {
    const shownTrace = trace.length > 16 ? [...trace.slice(0, 12), "…", ...trace.slice(-4)] : trace;
    warnings.add(`Scroll trace: ${shownTrace.join(" | ")}`);
  }
  if (!incomplete) {
    for (const warning of [...warnings]) {
      if (/^Only messages currently rendered (?:in the \w+ transcript feed|on this page) were extracted/i.test(warning)) warnings.delete(warning);
    }
  }
  if (gaps > 0) warnings.add(`${gaps} part(s) of the conversation could not be read while scrolling; some messages may be missing.`);
  if (!reachedBottom) warnings.add("Scrolling stopped before the end of the conversation; later messages may be missing.");
  return { result: { ...result, conversation: { ...result.conversation, messages }, warnings: [...warnings] }, steps, gaps };
}
