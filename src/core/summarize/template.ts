import type { ContextCategory, ContextItem } from "../process/types";

export interface SummarySectionDefinition {
  id: string;
  title: string;
  categories: readonly ContextCategory[];
}

/** The section order and names follow SRS FR-08. */
export const SUMMARY_SECTIONS: readonly SummarySectionDefinition[] = [
  { id: "overview", title: "Conversation Overview", categories: [] },
  { id: "background", title: "Project / Task Background", categories: ["project", "important_fact"] },
  { id: "requirements", title: "User Requirements", categories: ["requirement"] },
  { id: "technology", title: "Technology and Tools", categories: ["technology"] },
  { id: "decisions", title: "Important Decisions", categories: ["decision"] },
  { id: "completed", title: "Completed Work", categories: ["completed_work"] },
  { id: "progress", title: "Current Progress", categories: ["progress"] },
  { id: "problems", title: "Current Problems / Errors", categories: ["problem"] },
  { id: "references", title: "Important Code and References", categories: ["code_reference"] },
  { id: "pending", title: "Pending Tasks", categories: ["task"] },
  { id: "preferences", title: "User Working Preferences", categories: ["preference"] },
  { id: "next", title: "Immediate Next Steps", categories: ["next_step"] },
];

/** A section shows at most this many items; the rest stay in the structured context data. */
export const MAX_ITEMS_PER_SECTION = 20;

/** These sections describe the state right now, so their newest items matter more than older ones. */
const RECENT_FIRST_SECTIONS = new Set(["progress", "problems", "pending", "next"]);

function newestMessageIndex(item: ContextItem): number {
  return item.sourceRefs.reduce((newest, source) => Math.max(newest, source.messageIndex), -1);
}

const TIME_BUCKETS = 4;

/**
 * Highest priority first. Items with the same priority are taken in turns from different parts of
 * the conversation (newest part first), so a section shows work from the whole chat instead of only
 * the last few messages.
 */
function rankForSection(items: readonly ContextItem[], recentFirst = false): ContextItem[] {
  if (recentFirst) {
    return [...items].sort((left, right) =>
      newestMessageIndex(right) - newestMessageIndex(left) || right.priority - left.priority);
  }
  const newestOverall = items.reduce((newest, item) => Math.max(newest, newestMessageIndex(item)), 0);
  const bucketOf = (item: ContextItem) =>
    Math.min(TIME_BUCKETS - 1, Math.floor((newestMessageIndex(item) / (newestOverall + 1)) * TIME_BUCKETS));

  const tiers = new Map<number, ContextItem[]>();
  for (const item of items) tiers.set(item.priority, [...(tiers.get(item.priority) ?? []), item]);

  const ranked: ContextItem[] = [];
  for (const priority of [...tiers.keys()].sort((left, right) => right - left)) {
    const buckets: ContextItem[][] = Array.from({ length: TIME_BUCKETS }, () => []);
    for (const item of tiers.get(priority) ?? []) buckets[bucketOf(item)]?.push(item);
    // The newest part of the chat is read newest-first; the oldest part oldest-first, so the start of the work is kept too.
    buckets.forEach((bucket, index) => bucket.sort((left, right) =>
      index === 0 ? newestMessageIndex(left) - newestMessageIndex(right) : newestMessageIndex(right) - newestMessageIndex(left)));
    for (let round = 0; ranked.length < items.length; round += 1) {
      let added = false;
      for (let bucket = TIME_BUCKETS - 1; bucket >= 0; bucket -= 1) {
        const next = buckets[bucket]?.[round];
        if (next) {
          ranked.push(next);
          added = true;
        }
      }
      if (!added) break;
    }
  }
  return ranked;
}

function withoutHiddenProblems(items: readonly ContextItem[]): ContextItem[] {
  const hasUserReportedProblem = items.some((item) => item.category === "problem" && item.originRole === "user");
  return items.filter((item) =>
    item.category !== "problem" || !hasUserReportedProblem || item.originRole === "user",
  );
}

/** How many items each section leaves out because it is over the limit (only sections that omit some). */
export function omittedItemCounts(
  items: readonly ContextItem[],
  maxPerSection: number = MAX_ITEMS_PER_SECTION,
): Map<string, number> {
  const visible = withoutHiddenProblems(items);
  const counts = new Map<string, number>();
  for (const section of SUMMARY_SECTIONS) {
    const inSection = visible.filter((item) => section.categories.includes(item.category));
    if (inSection.length > maxPerSection) counts.set(section.id, inSection.length - maxPerSection);
  }
  return counts;
}

/**
 * Items shown in the rendered summary. Assistant problem items stay in the structured context but
 * are hidden whenever a user supplied the underlying report, and each section is limited to the
 * most important and most recent items so the summary stays short enough to reuse.
 */
export function visibleSummaryItems(
  items: readonly ContextItem[],
  maxPerSection: number = MAX_ITEMS_PER_SECTION,
): ContextItem[] {
  const visible = withoutHiddenProblems(items);
  const dropped = new Set<string>();
  for (const section of SUMMARY_SECTIONS) {
    const inSection = visible.filter((item) => section.categories.includes(item.category));
    if (inSection.length <= maxPerSection) continue;
    for (const item of rankForSection(inSection, RECENT_FIRST_SECTIONS.has(section.id)).slice(maxPerSection)) dropped.add(item.id);
  }
  return visible.filter((item) => !dropped.has(item.id));
}
