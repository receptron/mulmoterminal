// The askUser tool's arguments and the message its answer becomes (#4229).
import { describe, expect, it } from "vitest";
import { ASK_LIMITS, askAnswerMessage, isAskedQuestion, parseAskRequest, readAskAnswer } from "../../common/askUser";

const ARGS = {
  decision: " Which side? ",
  background: "The button is new.",
  options: [
    { label: "Left", consequence: "Near the title" },
    { label: " Right ", consequence: "Near the end" },
  ],
  recommended: "Right",
  reason: "It is read first",
};
const parsed = parseAskRequest(ARGS);
if (typeof parsed === "string") throw new Error(parsed);
const question = { ...parsed, id: "q1", session: "s1", askedAtMs: 1, status: "open" as const, attempts: 0 };

describe("the arguments", () => {
  it("are read with the recommendation found among the options", () => {
    const figure = { mermaid: "graph LR; A-->B", caption: "A leads to B" };
    const read = {
      decision: "Which side?",
      background: "The button is new.",
      options: [
        { label: "Left", consequence: "Near the title" },
        { label: "Right", consequence: "Near the end" },
      ],
      recommended: 1,
      reason: "It is read first",
    };
    expect(parsed).toEqual({ ...read, figure: null });
    expect(parseAskRequest({ ...ARGS, figure })).toEqual({ ...read, figure });
  });
  it.each([
    ["no object", null, "takes"],
    ["no decision", { ...ARGS, decision: " " }, "`decision`"],
    ["a decision nothing of which can be typed", { ...ARGS, decision: "\u0007" }, "`decision`"],
    ["no background", { ...ARGS, background: undefined }, "`background`"],
    ["one option", { ...ARGS, options: ARGS.options.slice(0, 1) }, "options"],
    ["too many options", { ...ARGS, options: Array.from({ length: 7 }, (_, i) => ({ label: `${i}`, consequence: "x" })) }, "2 to 6 options"],
    ["an option that leads nowhere", { ...ARGS, options: [ARGS.options[0], { label: "Right" }] }, "`consequence`"],
    ["an option that is text", { ...ARGS, options: ["Left", "Right"] }, "{ label, consequence }"],
    ["two options of one label", { ...ARGS, options: [ARGS.options[0], { label: "Left ", consequence: "x" }] }, "same label"],
    [
      "two labels that are written as the same bytes",
      { ...ARGS, options: ["\ud800", "\ud801"].map((half) => ({ label: `Left${half}`, consequence: "x" })), recommended: "Left\ud800" },
      "same label",
    ],
    ["two labels the terminal cannot tell apart", { ...ARGS, options: [ARGS.options[0], { label: "Le\u0007ft", consequence: "x" }] }, "same label"],
    [
      "two labels that look the same",
      {
        ...ARGS,
        options: [
          { label: "To  the left", consequence: "x" },
          { label: "To the\nleft", consequence: "y" },
        ],
      },
      "same label",
    ],
    ["a recommendation that is no option", { ...ARGS, recommended: "Top" }, "`recommended`"],
    ["no reason", { ...ARGS, reason: "" }, "`reason`"],
    ["a figure without a drawing", { ...ARGS, figure: { caption: "A leads to B" } }, "`mermaid`"],
    ["a figure without words", { ...ARGS, figure: { mermaid: "graph LR" } }, "`caption`"],
    ["a background too long to read", { ...ARGS, background: "x".repeat(ASK_LIMITS.background + 1) }, "longer"],
  ])("are refused with what is wrong: %s", (_name, args, says) => {
    expect(parseAskRequest(args)).toContain(says);
  });
});

describe("a saved question", () => {
  it("is known by all of its parts", () => {
    expect(isAskedQuestion(JSON.parse(JSON.stringify(question)))).toBe(true);
    [
      { status: "new" },
      { recommended: 2 },
      { options: [] },
      { options: [question.options[0], { label: "Right" }] },
      { id: "" },
      { askedAtMs: null },
      { attempts: undefined },
      { figure: undefined },
      { figure: { mermaid: "graph LR" } },
      { conversation: "5" },
    ].forEach((part) => expect(isAskedQuestion({ ...question, ...part })).toBe(false));
  });
});

describe("an answer", () => {
  it("is one of the options or the user's words, never both or neither", () => {
    expect(readAskAnswer({ option: 1 }, question)).toEqual({ option: 1 });
    expect(readAskAnswer({ words: "The middle" }, question)).toEqual({ words: "The middle" });
    [
      {},
      null,
      { option: 2 },
      { option: "1" },
      { option: 0.5 },
      { words: " \u0007" },
      { option: 0, words: "x" },
      { option: 0, words: 42 },
      { option: 0, words: null },
      { words: "x".repeat(ASK_LIMITS.words + 1) },
    ].forEach((body) => expect(readAskAnswer(body, question)).toBeNull());
  });
  it("names the question it answers", () => {
    expect(askAnswerMessage(question, { option: 1 })).toBe('My answer to "Which side?": Right');
    expect(askAnswerMessage(question, { words: " a\nb " })).toBe('My answer to "Which side?", in my own words: a\nb');
  });
});
