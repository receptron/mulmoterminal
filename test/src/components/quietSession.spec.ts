import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { hasGoneQuiet, type QuietFacts } from "../../../src/components/quietSession";
import QuietMark from "../../../src/components/QuietMark.vue";

const facts = (over: Partial<QuietFacts> = {}): QuietFacts => ({ status: "working", isAgent: true, isSilent: true, ...over });

describe("hasGoneQuiet", () => {
  it.each([
    ["a silent agent that says it is running", {}, true],
    ["one that has reported lately", { isSilent: false }, false],
    ["an open program, which never reports", { isAgent: false }, false],
    ["one waiting for the user", { status: "blocked" }, false],
    ["one that is done", { status: "done" }, false],
    ["an idle one", { status: "idle" }, false],
  ] as const)("%s", (_name, over, expected) => {
    expect(hasGoneQuiet(facts(over))).toBe(expected);
  });
});

describe("QuietMark", () => {
  it("says how long in words, hides the ligature, and does not move", () => {
    const w = mount(QuietMark);
    expect(w.attributes("role")).toBe("img");
    expect(w.attributes("aria-label")).toContain("10 minutes");
    expect(w.attributes("data-tip")).toBe(w.attributes("aria-label"));
    expect(w.get("span span").attributes("aria-hidden")).toBe("true");
    expect(w.html()).not.toContain("animate-");
  });
});
