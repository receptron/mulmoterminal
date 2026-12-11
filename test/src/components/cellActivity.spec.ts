import { describe, it, expect } from "vitest";

import { applyActivityPush, cellHeaderText, cellHeaderTooltip, type CellActivityState } from "../../../src/components/cellActivity";

const shown: CellActivityState = {
  working: true,
  waiting: false,
  background: 0,
  event: "Stop",
  lastPrompt: "fix the login bug",
  aiTitle: "Login fix",
  memo: null,
};

describe("applyActivityPush", () => {
  it("takes the flags the push carries", () => {
    expect(applyActivityPush(shown, { working: false, waiting: true })).toMatchObject({ working: false, waiting: true });
  });

  // Absent means FALSE for the flags: a push that omits them is saying the session is not
  // doing that. Keep the previous value and a finished session goes on pulsing.
  it("treats an omitted flag as not-doing-that, not as no-news", () => {
    expect(applyActivityPush(shown, {})).toMatchObject({ working: false, waiting: false });
  });

  // The opposite for the text: absent means no news…
  it("keeps the prompt and title a push says nothing about", () => {
    expect(applyActivityPush(shown, {})).toMatchObject({ lastPrompt: "fix the login bug", aiTitle: "Login fix" });
  });

  // …and an explicit null means there is none now. Collapse the two and a cleared or
  // restarted session keeps displaying the conversation the user just ended.
  it("clears the prompt and title on an explicit null", () => {
    expect(applyActivityPush(shown, { lastPrompt: null, aiTitle: null })).toMatchObject({ lastPrompt: null, aiTitle: null });
  });

  it("clears one without disturbing the other", () => {
    expect(applyActivityPush(shown, { aiTitle: null })).toMatchObject({ lastPrompt: "fix the login bug", aiTitle: null });
  });

  // The memo follows the text rule, not the flag rule: a routine working/waiting push carries no
  // memo, and treating that as "there is none" would blank the note on the next keystroke.
  it("keeps the memo a push says nothing about, and erases it on an explicit null", () => {
    const noted = { ...shown, memo: "release check" };
    expect(applyActivityPush(noted, { working: true }).memo).toBe("release check");
    expect(applyActivityPush(noted, { memo: null }).memo).toBeNull();
    expect(applyActivityPush(noted, { memo: "now something else" }).memo).toBe("now something else");
  });

  it("keeps the event when the push omits it, and clears it on an explicit null", () => {
    expect(applyActivityPush(shown, {}).event).toBe("Stop");
    expect(applyActivityPush(shown, { event: null }).event).toBeNull();
  });

  it("does not mutate the state it was given", () => {
    applyActivityPush(shown, { working: false, lastPrompt: null });
    expect(shown).toEqual({
      working: true,
      waiting: false,
      background: 0,
      event: "Stop",
      lastPrompt: "fix the login bug",
      aiTitle: "Login fix",
      memo: null,
    });
  });
});

describe("applyActivityPush background", () => {
  it("takes the pushed count, and reads an absent or malformed one as none", () => {
    expect(applyActivityPush(shown, { background: 2 }).background).toBe(2);
    expect(applyActivityPush({ ...shown, background: 2 }, {}).background).toBe(0);
    expect(applyActivityPush(shown, { background: -1 }).background).toBe(0);
  });
});

describe("cellHeaderText", () => {
  it("shows the /rename name over our summary, and the memo over both", () => {
    expect(cellHeaderText(null, "Parser rewrite", "Login fix", "fix the login bug", "abcdef12")).toBe("Parser rewrite");
    expect(cellHeaderText("ship it", "Parser rewrite", "Login fix", "fix the login bug", "abcdef12")).toBe("ship it");
  });

  it("prefers our summary", () => {
    expect(cellHeaderText(null, null, "Login fix", "fix the login bug", "abcdef12-3456")).toBe("Login fix");
  });

  it("falls back to the last prompt", () => {
    expect(cellHeaderText(null, null, null, "fix the login bug", "abcdef12-3456")).toBe("fix the login bug");
  });

  // Enough of the id to tell two untitled cells apart.
  it("falls back to a short session id", () => {
    expect(cellHeaderText(null, null, null, null, "abcdef12-3456")).toBe("abcdef12");
  });

  it("says a session has not reported anything yet", () => {
    expect(cellHeaderText(null, null, null, null, null)).toBe("starting…");
  });

  // An empty title is nothing to show, not a value — `||`, not `??`.
  it("skips an empty title and an empty prompt", () => {
    expect(cellHeaderText(null, null, "", "fix the login bug", "abcdef12")).toBe("fix the login bug");
    expect(cellHeaderText(null, null, "", "", "abcdef12")).toBe("abcdef12");
  });

  // The memo is the only tier the USER wrote; everything below it is what the agent said. Same
  // precedence as the sidebar's sessionListTitle, so one session does not go by two names.
  it("prefers the user's memo over the summary and the prompt", () => {
    expect(cellHeaderText("release check", null, "Login fix", "fix the login bug", "abcdef12")).toBe("release check");
  });

  it("falls back to the summary when the memo is erased", () => {
    expect(cellHeaderText(null, null, "Login fix", "fix the login bug", "abcdef12")).toBe("Login fix");
    expect(cellHeaderText("", null, "Login fix", "fix the login bug", "abcdef12")).toBe("Login fix");
  });
});

describe("cellHeaderTooltip", () => {
  it("carries the title the header line displaced", () => {
    expect(cellHeaderTooltip("ship it", "Parser rewrite", "Login fix", "fix the login bug")).toBe("Parser rewrite");
    expect(cellHeaderTooltip("ship it", null, "Login fix", "fix the login bug")).toBe("Login fix");
    expect(cellHeaderTooltip(null, "Parser rewrite", "Login fix", "fix the login bug")).toBe("Login fix");
    expect(cellHeaderTooltip(null, "Parser rewrite", null, "fix the login bug")).toBe("fix the login bug");
  });

  it("is the raw prompt when nothing displaced anything, and empty when there is nothing", () => {
    expect(cellHeaderTooltip(null, null, "Login fix", "fix the login bug")).toBe("fix the login bug");
    expect(cellHeaderTooltip(null, null, null, null)).toBe("");
  });
});
