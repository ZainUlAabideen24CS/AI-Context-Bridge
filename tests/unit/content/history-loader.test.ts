// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { findChatScroller, loadFullHistory } from "../../../src/content/history-loader";

function setup() {
  document.body.innerHTML = '<main><div id="scroller" style="overflow-y:auto"></div></main>';
  const el = document.getElementById("scroller") as HTMLElement;
  let height = 1000;
  let top = 800;
  Object.defineProperty(el, "clientHeight", { value: 200, configurable: true });
  Object.defineProperty(el, "scrollHeight", { get: () => height, configurable: true });
  Object.defineProperty(el, "scrollTop", { get: () => top, set: (value: number) => { top = value; }, configurable: true });
  return { el, grow: (by: number) => { height += by; }, top: () => top };
}

describe("loadFullHistory", () => {
  it("scrolls up until the height stops growing, then restores the position", async () => {
    const { el, grow, top } = setup();
    let calls = 0;
    const result = await loadFullHistory(document, {
      waitMs: 0,
      sleep: async () => { calls += 1; if (calls <= 3) grow(500); },
    });
    expect(findChatScroller(document)).toBe(el);
    expect(result.reachedTop).toBe(true);
    expect(result.warning).toBeNull();
    expect(top()).toBe(el.scrollHeight - el.clientHeight); // same distance from the bottom as before (0)
  });

  it("warns when the top cannot be confirmed within the round limit", async () => {
    const { grow } = setup();
    const result = await loadFullHistory(document, { maxRounds: 3, waitMs: 0, sleep: async () => grow(100) });
    expect(result.reachedTop).toBe(false);
    expect(result.warning).toMatch(/older messages may be missing/);
  });
});
