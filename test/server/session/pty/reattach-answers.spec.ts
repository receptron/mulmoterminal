// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createReattachAnswers } from "../../../../server/session/pty/reattach-answers.js";

describe("createReattachAnswers", () => {
  it("knows nothing outside a spawn", () => {
    expect(createReattachAnswers().known("a")).toBeUndefined();
  });

  it.each([true, false])("answers %s for that id during the spawn, and nothing for another id", (reattach) => {
    const answers = createReattachAnswers();
    const seen = answers.during("a", reattach, () => [answers.known("a"), answers.known("b")]);
    expect(seen).toEqual([reattach, undefined]);
  });

  it("returns what the spawn returned", () => {
    expect(createReattachAnswers().during("a", true, () => 42)).toBe(42);
  });

  it("forgets the answer once the spawn returns", () => {
    const answers = createReattachAnswers();
    answers.during("a", true, () => undefined);
    expect(answers.known("a")).toBeUndefined();
  });

  it("forgets the answer when the spawn throws, and rethrows", () => {
    const answers = createReattachAnswers();
    expect(() =>
      answers.during("a", false, () => {
        throw new Error("spawn refused");
      }),
    ).toThrow("spawn refused");
    expect(answers.known("a")).toBeUndefined();
  });

  it("restores the outer answer after a nested spawn of the same id", () => {
    const answers = createReattachAnswers();
    const seen = answers.during("a", true, () => {
      const inner = answers.during("a", false, () => answers.known("a"));
      return [inner, answers.known("a")];
    });
    expect(seen).toEqual([false, true]);
    expect(answers.known("a")).toBeUndefined();
  });

  it("keeps two ids' answers apart when one spawn runs inside another", () => {
    const answers = createReattachAnswers();
    const seen = answers.during("a", true, () => answers.during("b", false, () => [answers.known("a"), answers.known("b")]));
    expect(seen).toEqual([true, false]);
  });
});
