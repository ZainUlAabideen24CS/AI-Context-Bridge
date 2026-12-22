import { describe, expect, it } from "vitest";
import { normalizeConversation } from "../../../../src/core/normalize/normalize-conversation";
import { processConversation } from "../../../../src/core/process/pipeline";
import { buildConversationOverview } from "../../../../src/core/summarize/overview";

const conv = normalizeConversation({
  conversationId: "o", title: null, platform: "claude",
  messages: [
    { role: "user", content: "[Attached: Word_test.pdf]\nIsi tarah ka paper bna ke do mujhy but is se different ho" },
    { role: "assistant", content: "Paper ready hai: Impact of Daily Physical Activity. Data sample hai." },
    { role: "user", content: "Word file do" },
    { role: "assistant", content: "Aap ki Word file Physical_Activity_Research_Paper.docx ready hai. Header aur footer bhi hain." },
  ],
});

describe("buildConversationOverview", () => {
  it("builds goal, follow-ups, latest state and files", () => {
    const overview = buildConversationOverview(conv);
    expect(overview.goal).toContain("Isi tarah ka paper");
    expect(overview.followUps).toEqual([{ number: 1, text: "Word file do" }]);
    expect(overview.latestState).toContain("Physical_Activity_Research_Paper.docx");
    expect(overview.files).toEqual(expect.arrayContaining(["Word_test.pdf", "Physical_Activity_Research_Paper.docx"]));
  });

  it("is rendered as a Conversation Summary section in the Markdown", () => {
    const { context, validation } = processConversation(conv);
    expect(validation.valid).toBe(true);
    expect(context.markdown).toContain("## Conversation Summary");
    expect(context.markdown).toContain("- **Goal:**");
    expect(context.markdown.indexOf("## Conversation Overview")).toBeLessThan(context.markdown.indexOf("## Conversation Summary"));
  });
});

describe("latest state", () => {
  it("skips a short thinking label and repeated label lines", () => {
    const labelled = normalizeConversation({
      conversationId: "l", title: null, platform: "claude",
      messages: [
        { role: "user", content: "Tests fail ho rahe hain" },
        { role: "assistant", content: "Checking which tests were lost in the file replacement\nChecking which tests were lost in the file replacement\n\nDo tests ab pass hain. Agla step Chrome mein test karna hai." },
      ],
    });
    expect(buildConversationOverview(labelled).latestState).toBe("Do tests ab pass hain. Agla step Chrome mein test karna hai.");
  });
});


describe("follow-up requests", () => {
  const long = normalizeConversation({
    conversationId: "f", title: null, platform: "claude",
    messages: [
      { role: "user", content: "Pehli request hai" },
      ...Array.from({ length: 50 }, (_, i) => ({ role: "user" as const, content: `Request number ${i + 1} yahan hai` })),
      { role: "user", content: "Extraction warnings\n* Scroll read: 51 steps\n* Scroll trace: 0@0\n* 1 exact duplicate message" },
    ],
  });

  it("keeps the real numbers when the middle of a long list is omitted", () => {
    const overview = buildConversationOverview(long);
    expect(overview.followUps.map((f) => f.number)).toEqual([1, 2, 3, 4, 5, ...Array.from({ length: 35 }, (_, i) => 17 + i)]);
    expect(overview.omittedFollowUps).toBe(11);
    const { context } = processConversation(long);
    expect(context.markdown).toContain("  1. Request number 1 yahan hai");
    expect(context.markdown).toContain("… 11 more request(s) omitted …");
    expect(context.markdown).toContain("  17. Request number 17 yahan hai");
  });

  it("shows a long paste with a short title as pasted text, not as a request", () => {
    expect(buildConversationOverview(long).followUps.at(-1)?.text).toBe("(pasted text) Extraction warnings");
  });
});

describe("section limit", () => {
  it("keeps long sections to the most important items, says how many were left out, and still validates", () => {
    const many = normalizeConversation({
      conversationId: "m", title: null, platform: "claude",
      messages: [
        ...Array.from({ length: 26 }, (_, i) => ({ role: "assistant" as const, content: `Fix number ${i + 1} ho gaya hai aur theek kaam kar raha hai.` })),
        { role: "user", content: "The project must support Urdu." },
      ],
    });
    const { context, validation } = processConversation(many);
    expect(validation.valid).toBe(true);
    const completed = context.markdown.split("## Completed Work")[1]?.split("\n## ")[0] ?? "";
    expect((completed.match(/Fix number/g) ?? []).length).toBe(20);
    expect(completed).toContain("6 more item(s) left out of this section");
    // Items come from the whole chat, not only the newest messages.
    expect(completed).toContain("Fix number 1 ");
    expect(completed).toContain("Fix number 26 ");
    // Everything is still kept in the structured data.
    expect(context.items.filter((item) => item.category === "completed_work").length).toBeGreaterThanOrEqual(26);
    expect(context.markdown).toContain("The project must support Urdu.");
  });
});


describe("latest state skips announcements", () => {
  it("uses the result paragraph, not the 'I am checking' sentence in front of it", () => {
    const c = normalizeConversation({
      conversationId: "n", title: null, platform: "claude",
      messages: [
        { role: "user", content: "Summary dekho" },
        { role: "assistant", content: "Pehle code dekh leta hoon.\n\nSummary ab theek hai. Sirf ek masla baqi hai." },
      ],
    });
    expect(buildConversationOverview(c).latestState).toBe("Summary ab theek hai. Sirf ek masla baqi hai.");
  });
});

describe("latest state when the last message is only a short fragment", () => {
  it("falls back to the newest assistant message that starts with a real sentence", () => {
    const c = normalizeConversation({
      conversationId: "t", title: null, platform: "chatgpt",
      messages: [
        { role: "user", content: "Supabase org kaise banate hain" },
        { role: "assistant", content: "Org ban gaya hai. Ab project create karo aur region choose karo." },
        { role: "user", content: "ab kia karo" },
        { role: "assistant", content: "ZainUlAabideen24CS's Org (FREE)" },
      ],
    });
    expect(buildConversationOverview(c).latestState).toBe("Org ban gaya hai. Ab project create karo aur region choose karo.");
  });
});

describe("latest state skips an English announcement", () => {
  it("uses the result, not 'Running the build and final packaging.'", () => {
    const c = normalizeConversation({
      conversationId: "e", title: null, platform: "claude",
      messages: [
        { role: "user", content: "start karo" },
        { role: "assistant", content: "Running the build and final packaging.\n\nFinal zip ready hai: 202 tests pass hain." },
      ],
    });
    expect(buildConversationOverview(c).latestState).toBe("Final zip ready hai: 202 tests pass hain.");
  });
});


describe("sections that describe the state right now", () => {
  it("keep the newest problems, not a spread over the whole chat", () => {
    const c = normalizeConversation({
      conversationId: "r", title: null, platform: "claude",
      messages: Array.from({ length: 25 }, (_, i) => ({ role: "assistant" as const, content: `Masla number ${i + 1} aa gaya hai yahan.` })),
    });
    const { context, validation } = processConversation(c);
    expect(validation.valid).toBe(true);
    const problems = context.markdown.split("## Current Problems / Errors")[1]?.split("\n## ")[0] ?? "";
    expect(problems).toContain("Masla number 25 ");
    expect(problems).toContain("Masla number 6 ");
    expect(problems).not.toContain("Masla number 5 ");
    expect(problems).toContain("5 more item(s) left out of this section");
  });
});
