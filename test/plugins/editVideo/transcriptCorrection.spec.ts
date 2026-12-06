import { describe, it, expect } from "vitest";
import type { Transcript, TranscriptWord } from "mulmorecast";
import { correctLine } from "../../../plugins/editVideo/transcriptCorrection";
import { lineSources, transcriptLines } from "../../../plugins/editVideo/transcript";

const word = (start_s: number, end_s: number, text: string): TranscriptWord => ({ start_s, end_s, text, probability: 0.9 });

const japanese: Transcript = {
  language: "ja",
  segments: [
    {
      start_s: 0,
      end_s: 6,
      text: "えー今日は晴れ。明日は雨。",
      words: [word(0, 1, "えー"), word(1, 2, "今日は"), word(2, 3, "晴れ。"), word(3, 4, "明日"), word(4, 5, "は"), word(5, 6, "雨。")],
    },
    { start_s: 7, end_s: 9, text: "おわり", words: [] },
  ],
};

const english: Transcript = {
  language: "en",
  segments: [
    { start_s: 0, end_s: 4, text: "um the whether is nice.", words: [word(0, 1, "um"), word(1, 2, "the"), word(2, 3, "whether"), word(3, 4, "is nice.")] },
  ],
};

const textsOf = (transcript: Transcript | null) => transcript?.segments.map((segment) => segment.words.map((each) => [each.start_s, each.end_s, each.text]));

describe("correctLine", () => {
  it("replaces only the changed words of a line written together, keeping the others' times", () => {
    const fixed = correctLine(japanese, { start: 0, end: 3, was: "えー今日は晴れ。", text: "えー今日は曇り。" });
    expect(textsOf(fixed)?.[0]).toEqual([
      [0, 1, "えー"],
      [1, 2, "今日は"],
      [2, 3, "曇り。"],
      [3, 4, "明日"],
      [4, 5, "は"],
      [5, 6, "雨。"],
    ]);
    expect(fixed?.segments[0]?.text).toBe("えー今日は曇り。明日は雨。");
  });

  it("keeps a word that is still at the end of the change, and replaces only what differs", () => {
    const fixed = correctLine(japanese, { start: 3, end: 6, was: "明日は雨。", text: "あさっては雨。" });
    expect(textsOf(fixed)?.[0]?.slice(3)).toEqual([
      [3, 4, "あさって"],
      [4, 5, "は"],
      [5, 6, "雨。"],
    ]);
  });

  it("joins several changed words into one spanning them", () => {
    const fixed = correctLine(japanese, { start: 3, end: 6, was: "明日は雨。", text: "昨日も雨。" });
    expect(textsOf(fixed)?.[0]?.slice(3)).toEqual([
      [3, 5, "昨日も"],
      [5, 6, "雨。"],
    ]);
  });

  it("drops words the correction removed, so a filler taken out is gone", () => {
    const fixed = correctLine(japanese, { start: 0, end: 3, was: "えー今日は晴れ。", text: "今日は晴れ。" });
    expect(textsOf(fixed)?.[0]?.slice(0, 2)).toEqual([
      [1, 2, "今日は"],
      [2, 3, "晴れ。"],
    ]);
  });

  it("puts a word added where nothing was as a moment at the word before it", () => {
    const fixed = correctLine(japanese, { start: 3, end: 6, was: "明日は雨。", text: "明日はきっと雨。" });
    expect(textsOf(fixed)?.[0]?.slice(3)).toEqual([
      [3, 4, "明日"],
      [4, 5, "は"],
      [5, 5, "きっと"],
      [5, 6, "雨。"],
    ]);
  });

  it("compares a word at a time where words are written apart", () => {
    const fixed = correctLine(english, { start: 0, end: 4, was: "um the whether is nice.", text: "um the weather is nice." });
    expect(textsOf(fixed)?.[0]).toEqual([
      [0, 1, "um"],
      [1, 2, "the"],
      [2, 3, "weather"],
      [3, 4, "is nice."],
    ]);
    expect(fixed?.segments[0]?.text).toBe("um the weather is nice.");
  });

  it("drops a word taken out where words are written apart", () => {
    expect(
      textsOf(correctLine(english, { start: 0, end: 4, was: "um the whether is nice.", text: "the whether is nice." }))?.[0]?.map((each) => each[2]),
    ).toEqual(["the", "whether", "is nice."]);
  });

  it("keeps a space a word carries in a line written together, and adds no word for a space typed", () => {
    const mixed: Transcript = { language: "zh", segments: [{ start_s: 0, end_s: 2, text: "Hello lead", words: [word(0, 1, "Hello"), word(1, 2, " lead")] }] };
    expect(correctLine(mixed, { start: 0, end: 2, was: "Hello lead", text: "Hello lead" })).toEqual(mixed);
    expect(textsOf(correctLine(mixed, { start: 0, end: 2, was: "Hello lead", text: "Hello  lead" }))?.[0]?.map((each) => each[2])).toEqual(["Hello", " lead"]);
  });

  it("replaces the text of a segment that has no words", () => {
    expect(correctLine(japanese, { start: 7, end: 9, was: "おわり", text: "終わり" })?.segments[1]).toEqual({
      start_s: 7,
      end_s: 9,
      text: "終わり",
      words: [],
    });
  });

  it("is what the card then lists for that line", () => {
    const fixed = correctLine(japanese, { start: 3, end: 6, was: "明日は雨。", text: "明後日は雨。" });
    expect(fixed && transcriptLines(fixed).map((line) => line.text)).toEqual(["えー今日は晴れ。", "明後日は雨。", "おわり"]);
  });

  it("changes nothing when the text is the same", () => {
    expect(correctLine(japanese, { start: 0, end: 3, was: "えー今日は晴れ。", text: "えー今日は晴れ。" })).toEqual(japanese);
  });

  it.each([
    ["times no line has", { start: 0.5, end: 3, was: "えー今日は晴れ。", text: "x" }],
    ["a text the line at those times does not have", { start: 0, end: 3, was: "明日は雨。", text: "x" }],
    ["an empty text", { start: 0, end: 3, was: "えー今日は晴れ。", text: "  " }],
    ["a text longer than a line", { start: 0, end: 3, was: "えー今日は晴れ。", text: "x".repeat(501) }],
    ["times that are not numbers", { start: Number.NaN, end: 3, was: "えー今日は晴れ。", text: "x" }],
  ])("refuses %s", (_name, line) => {
    expect(correctLine(japanese, line)).toBeNull();
  });

  it("refuses a line longer than the card shows, since a fix of the part shown would drop the rest", () => {
    const long: Transcript = { language: "ja", segments: [{ start_s: 0, end_s: 9, text: "", words: [word(0, 9, "あ".repeat(600))] }] };
    expect(correctLine(long, { start: 0, end: 9, was: "あ".repeat(600), text: "短く" })).toBeNull();
  });

  it("tells apart two lines that meet, by where the card's lines come from", () => {
    const meeting: Transcript = {
      language: "ja",
      segments: [{ start_s: 0, end_s: 2, text: "", words: [word(0, 1, "はい。"), word(1, 1, "はい。"), word(1, 2, "そう。")] }],
    };
    expect(lineSources(meeting).map((source) => source.words)).toEqual([
      { first: 0, end: 1 },
      { first: 1, end: 2 },
      { first: 2, end: 3 },
    ]);
    expect(textsOf(correctLine(meeting, { start: 1, end: 1, was: "はい。", text: "ええ。" }))?.[0]?.map((each) => each[2])).toEqual([
      "はい。",
      "ええ。",
      "そう。",
    ]);
  });

  it("tells apart two lines at the same instant by the text the card listed", () => {
    const instant: Transcript = {
      language: "ja",
      segments: [{ start_s: 0, end_s: 1, text: "", words: [word(0, 1, "はい。"), word(1, 1, "です。"), word(1, 1, "。")] }],
    };
    expect(textsOf(correctLine(instant, { start: 1, end: 1, was: "。", text: "ね。" }))?.[0]?.map((each) => each[2])).toEqual(["はい。", "です。", "ね", "。"]);
    expect(textsOf(correctLine(instant, { start: 1, end: 1, was: "です。", text: "ます。" }))?.[0]?.map((each) => each[2])).toEqual(["はい。", "ます。", "。"]);
  });
});

describe("lineSources", () => {
  it("is where every line the card lists comes from, in order", () => {
    expect(transcriptLines(japanese)).toEqual(
      lineSources(japanese).map((source) => ({ start: source.span.start_s, end: source.span.end_s, text: source.span.text })),
    );
  });
});
