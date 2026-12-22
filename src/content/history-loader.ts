/**
 * Chat pages only keep the newest messages in the DOM until you scroll up. Before extraction we
 * scroll the chat to the top (best effort, time-limited) so older messages are loaded too, then
 * put the scroll position back where the user left it.
 */

export interface LoadHistoryOptions {
  maxRounds?: number;
  waitMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface LoadHistoryResult {
  rounds: number;
  reachedTop: boolean;
  /** Set when the top could not be confirmed, so the summary can warn about missing messages. */
  warning: string | null;
}

function isScrollable(element: Element, view: Window): boolean {
  const overflowY = view.getComputedStyle(element).overflowY;
  return (overflowY === "auto" || overflowY === "scroll") && element.scrollHeight > element.clientHeight + 1;
}

/** The chat scroller is the largest vertically scrollable element on the page. */
export function findChatScroller(doc: Document): HTMLElement | null {
  const view = doc.defaultView;
  if (!view) return null;
  let best: HTMLElement | null = null;
  for (const element of Array.from(doc.querySelectorAll<HTMLElement>("main, main *, [role=\"feed\"], [role=\"feed\"] *, div"))) {
    if (!isScrollable(element, view)) continue;
    if (!best || element.scrollHeight > best.scrollHeight) best = element;
  }
  return best;
}

export async function loadFullHistory(doc: Document, options: LoadHistoryOptions = {}): Promise<LoadHistoryResult> {
  const maxRounds = options.maxRounds ?? 15;
  const waitMs = options.waitMs ?? 600;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const scroller = findChatScroller(doc);
  if (!scroller) return { rounds: 0, reachedTop: false, warning: null };

  const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  let lastHeight = -1;
  let stableRounds = 0;
  let rounds = 0;
  let reachedTop = false;

  try {
    while (rounds < maxRounds) {
      rounds += 1;
      scroller.scrollTop = 0;
      await sleep(waitMs);
      const height = scroller.scrollHeight;
      stableRounds = height === lastHeight && scroller.scrollTop <= 1 ? stableRounds + 1 : 0;
      lastHeight = height;
      if (stableRounds >= 2) {
        reachedTop = true;
        break;
      }
    }
  } finally {
    scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - distanceFromBottom);
  }

  return {
    rounds,
    reachedTop,
    warning: reachedTop ? null : "The top of the conversation could not be confirmed after scrolling; some older messages may be missing.",
  };
}
