import { describe, expect, it } from "vitest";
import { assTime, cardTextAss, escapeAssText } from "../../../plugins/editVideo/cardTextAss";
import type { TimedText } from "../../../plugins/editVideo/edit";

const WORD_JOINER = "⁠";
const FULL_HD = { width: 1920, height: 1080 };

const dialogues = (document: string): string[] => document.split("\n").filter((line) => line.startsWith("Dialogue: "));
const styles = (document: string): string[] => document.split("\n").filter((line) => line.startsWith("Style: "));
const text = (over: Partial<TimedText> = {}): TimedText => ({ text: "Hello", start: 1, end: 2, position: "bottom", ...over });

describe("assTime", () => {
  it.each([
    [0, "0:00:00.00"],
    [1.234, "0:00:01.23"],
    [1.235, "0:00:01.24"],
    [59.999, "0:01:00.00"],
    [61.5, "0:01:01.50"],
    [3600, "1:00:00.00"],
    [36000 + 59 * 60 + 59.99, "10:59:59.99"],
  ])("writes %s seconds as %s", (seconds, written) => {
    expect(assTime(seconds)).toBe(written);
  });

  it("never writes a negative time", () => {
    expect(assTime(-3)).toBe("0:00:00.00");
  });
});

describe("escapeAssText", () => {
  it.each(["Hello", "日本語のテスト", "a, b; c: d", "100% & <tags>", ""])("leaves %j as it is", (words) => {
    expect(escapeAssText(words)).toBe(words);
  });

  it("keeps braces from being read as styling", () => {
    expect(escapeAssText("{\\b1}bold")).toBe(`\\{\\${WORD_JOINER}b1\\}bold`);
    expect(escapeAssText("a}b{c")).toBe("a\\}b\\{c");
  });

  it("keeps a typed backslash code from being read as one", () => {
    expect(escapeAssText("a\\Nb")).toBe(`a\\${WORD_JOINER}Nb`);
    expect(escapeAssText("c\\hd")).toBe(`c\\${WORD_JOINER}hd`);
    expect(escapeAssText("e\\\\")).toBe(`e\\${WORD_JOINER}\\${WORD_JOINER}`);
    expect(escapeAssText("end\\")).toBe(`end\\${WORD_JOINER}`);
  });

  it("turns each of the card's line breaks into one ASS line break", () => {
    expect(escapeAssText("one\ntwo")).toBe("one\\Ntwo");
    expect(escapeAssText("one\r\ntwo")).toBe("one\\Ntwo");
    expect(escapeAssText("one\rtwo")).toBe("one\\Ntwo");
    expect(escapeAssText("one\n\ntwo")).toBe("one\\N\\Ntwo");
  });

  it("leaves no backslash that starts a code, whatever is typed", () => {
    const typed = "x\\N{y}\\h\n\\{z\\}\\";
    const escaped = escapeAssText(typed);
    const codes = [...escaped.matchAll(/\\(.)/gu)].map((match) => match[1]);
    expect(codes.every((code) => code === WORD_JOINER || code === "{" || code === "}" || code === "N")).toBe(true);
    expect(codes.filter((code) => code === "N")).toHaveLength(1);
  });
});

describe("cardTextAss", () => {
  it("sizes the script to the video", () => {
    const document = cardTextAss([], FULL_HD);
    expect(document).toContain("PlayResX: 1920\nPlayResY: 1080\n");
    expect(dialogues(document)).toEqual([]);
  });

  it("has one style per place, aligned top, middle and bottom, 5% in from the edge", () => {
    const [top, middle, bottom] = styles(cardTextAss([], FULL_HD)).map((line) => line.slice("Style: ".length).split(","));
    expect([top?.[0], middle?.[0], bottom?.[0]]).toEqual(["Top", "Middle", "Bottom"]);
    expect([top?.[18], middle?.[18], bottom?.[18]]).toEqual(["8", "5", "2"]);
    // font, size, box style, margins left / right / vertical
    expect([bottom?.[1], bottom?.[2], bottom?.[15], bottom?.[19], bottom?.[20], bottom?.[21]]).toEqual(["sans-serif", "54", "3", "96", "96", "54"]);
  });

  it("scales the text with a portrait video's height", () => {
    const bottom = styles(cardTextAss([], { width: 1080, height: 1920 }))[2]?.split(",");
    expect([bottom?.[2], bottom?.[19], bottom?.[21]]).toEqual(["96", "54", "96"]);
  });

  it("keeps a size for the smallest video", () => {
    const bottom = styles(cardTextAss([], { width: 1, height: 1 }))[2]?.split(",");
    expect([bottom?.[2], bottom?.[16]]).toEqual(["1", "1"]);
  });

  it("writes each text at its times and place, in the card's order, escaped", () => {
    const document = cardTextAss([text({ text: "{x}\nline", start: 0.5, end: 2.25, position: "top" }), text({ text: "下の文字", start: 3, end: 4 })], FULL_HD);
    expect(dialogues(document)).toEqual([
      "Dialogue: 0,0:00:00.50,0:00:02.25,Top,,0,0,0,,\\{x\\}\\Nline",
      "Dialogue: 0,0:00:03.00,0:00:04.00,Bottom,,0,0,0,,下の文字",
    ]);
  });

  it("shows a span that rounds to nothing for one centisecond rather than dropping it", () => {
    expect(dialogues(cardTextAss([text({ start: 1.001, end: 1.004 })], FULL_HD))).toEqual(["Dialogue: 0,0:00:01.00,0:00:01.01,Bottom,,0,0,0,,Hello"]);
  });

  it("keeps a comma in the words, which only the last field may hold", () => {
    const line = dialogues(cardTextAss([text({ text: "a, b, c" })], FULL_HD))[0] ?? "";
    expect(line.split(",").slice(9).join(",")).toBe("a, b, c");
  });

  it("stacks texts that share a place, in the card's order, for as long as they share it", () => {
    const document = cardTextAss(
      [text({ text: "first", start: 0, end: 3 }), text({ text: "second", start: 1, end: 2 }), text({ text: "up", start: 0, end: 3, position: "top" })],
      FULL_HD,
    );
    expect(dialogues(document)).toEqual([
      "Dialogue: 0,0:00:00.00,0:00:03.00,Top,,0,0,0,,up",
      "Dialogue: 0,0:00:00.00,0:00:01.00,Bottom,,0,0,0,,first",
      "Dialogue: 0,0:00:01.00,0:00:02.00,Bottom,,0,0,0,,first\\Nsecond",
      "Dialogue: 0,0:00:02.00,0:00:03.00,Bottom,,0,0,0,,first",
    ]);
  });

  it("keeps the card's order when the later text starts first", () => {
    const document = cardTextAss([text({ text: "listed first", start: 1, end: 2 }), text({ text: "starts first", start: 0, end: 2 })], FULL_HD);
    expect(dialogues(document)).toEqual([
      "Dialogue: 0,0:00:00.00,0:00:01.00,Bottom,,0,0,0,,starts first",
      "Dialogue: 0,0:00:01.00,0:00:02.00,Bottom,,0,0,0,,listed first\\Nstarts first",
    ]);
  });

  it("shows a text that follows another without a gap as its own event, and nothing in a gap", () => {
    const document = cardTextAss(
      [text({ text: "a", start: 0, end: 1 }), text({ text: "b", start: 1, end: 2 }), text({ text: "c", start: 3, end: 4 })],
      FULL_HD,
    );
    expect(dialogues(document)).toEqual([
      "Dialogue: 0,0:00:00.00,0:00:01.00,Bottom,,0,0,0,,a",
      "Dialogue: 0,0:00:01.00,0:00:02.00,Bottom,,0,0,0,,b",
      "Dialogue: 0,0:00:03.00,0:00:04.00,Bottom,,0,0,0,,c",
    ]);
  });

  it("shows the same words twice at once when the card lists them twice", () => {
    expect(dialogues(cardTextAss([text({ text: "x" }), text({ text: "x" })], FULL_HD))).toEqual(["Dialogue: 0,0:00:01.00,0:00:02.00,Bottom,,0,0,0,,x\\Nx"]);
  });

  it("ends with a newline", () => {
    expect(cardTextAss([text()], FULL_HD).endsWith("\n")).toBe(true);
  });
});
