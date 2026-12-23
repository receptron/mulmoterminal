// The askUser tool's arguments and the message its answer becomes (#4229).
import { describe, expect, it } from "vitest";
import { ASK_FAILURES, ASK_LIMITS, askAnswerMessage, isAskedQuestion, isAskFailure, parseAskRequest, readAskAnswer } from "../../common/askUser";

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

  const figure = { mermaid: "graph LR", caption: "A leads to B" };
  const optionWith = (part: object) => ({ options: [ARGS.options[1], { label: "Left", consequence: "x", ...part }] });
  const WITH: [string, number, (text: unknown) => object][] = [
    ["decision", 300, (decision) => ({ decision })],
    ["background", 3000, (background) => ({ background })],
    ["label", 120, (label) => optionWith({ label })],
    ["consequence", 600, (consequence) => optionWith({ consequence })],
    ["reason", 1000, (reason) => ({ reason })],
    ["mermaid", 6000, (mermaid) => ({ figure: { ...figure, mermaid } })],
    ["caption", 600, (caption) => ({ figure: { ...figure, caption } })],
  ];
  it.each(WITH)("take a %s of its longest, without the space around it, and nothing longer, blank or no text", (name, longest, part) => {
    const read = (text: unknown) => parseAskRequest({ ...ARGS, ...part(text) });
    const text = "x".repeat(longest);
    expect(JSON.stringify(read(` ${text}\n`))).toContain(`"${text}"`);
    expect(read(`${text}x`)).toBe(`askUser: \`${name}\` is longer than ${longest} characters. Say it more briefly.`);
    [" \n ", undefined, null, 5, ["x"]].forEach((none) => expect(read(none)).toBe(`askUser needs a non-empty \`${name}\`.`));
  });
  it("keep the lines of what is only read, and make one of what is typed back", () => {
    const read = parseAskRequest({ ...ARGS, decision: "Which\n side?", background: "One.\n\nTwo.", reason: "a\nb", ...optionWith({ consequence: "c\nd" }) });
    expect(read).toMatchObject({ decision: "Which side?", background: "One.\n\nTwo.", reason: "a\nb", options: [{}, { consequence: "c\nd" }] });
  });
  it.each([
    [1, false],
    [2, true],
    [6, true],
    [7, false],
  ])("of %i options are taken: %s", (count, isTaken) => {
    const options = Array.from({ length: count }, (_, i) => ({ label: `${i}`, consequence: "x" }));
    const read = parseAskRequest({ ...ARGS, options, recommended: "0" });
    expect(typeof read === "string" ? read : read.recommended).toBe(isTaken ? 0 : "askUser needs 2 to 6 options.");
  });
  it.each([undefined, null, "Left", { length: 2 }])("whose options are %j are refused", (options) => {
    expect(parseAskRequest({ ...ARGS, options })).toBe("askUser needs 2 to 6 options.");
  });
  it.each(["graph LR", 5, []])("whose figure is %j are refused", (none) => {
    expect(parseAskRequest({ ...ARGS, figure: none })).toBe("askUser: `figure` is { mermaid, caption }.");
  });
  it("need no figure", () => expect(parseAskRequest({ ...ARGS, figure: null })).toEqual(parsed));
});

describe("why an answer did not go", () => {
  it("is one of the reasons known", () => {
    expect(ASK_FAILURES.every(isAskFailure)).toBe(true);
    ["", "sent", null, undefined, 0].forEach((other) => expect(isAskFailure(other)).toBe(false));
  });
});

describe("a saved question", () => {
  it("is known by all of its parts", () => {
    expect(isAskedQuestion(JSON.parse(JSON.stringify(question)))).toBe(true);
    const whole = [{ figure: { mermaid: "graph LR", caption: "x" } }, { conversation: 5 }, { recommended: 0 }, { status: "sending" }, { attempts: 3 }];
    whole.forEach((part) => expect(isAskedQuestion({ ...question, ...part })).toBe(true));
    [null, "q1", []].forEach((other) => expect(isAskedQuestion(other)).toBe(false));
    const texts = ["id", "session", "decision", "background", "reason"].flatMap((name) => ["", 5, undefined].map((none) => ({ [name]: none })));
    [
      ...texts,
      { options: undefined },
      { options: question.options.slice(0, 1), recommended: 0 },
      { options: [question.options[0], { consequence: "x" }] },
      { options: [question.options[0], "Right"] },
      { recommended: "1" },
      { recommended: -1 },
      { attempts: 0.5 },
      { askedAtMs: "1" },
      { figure: "graph LR" },
      { figure: { caption: "x" } },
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
    expect(readAskAnswer({ option: 0 }, question)).toEqual({ option: 0 });
    const longest = "x".repeat(8000);
    expect(readAskAnswer({ words: longest }, question)).toEqual({ words: longest });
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
      { words: `${longest}x` },
    ].forEach((body) => expect(readAskAnswer(body, question)).toBeNull());
  });
  it("names the question it answers", () => {
    expect([0, 1].map((option) => askAnswerMessage(question, { option }))).toEqual(['My answer to "Which side?": Left', 'My answer to "Which side?": Right']);
    expect(askAnswerMessage({ ...question, decision: "Which way?" }, { option: 0 })).toBe('My answer to "Which way?": Left');
    expect(askAnswerMessage(question, { words: " a\nb " })).toBe('My answer to "Which side?", in my own words: a\nb');
  });
});
