import { describe, it, expect } from "vitest";
import type { Transcript, TranscriptWord } from "mulmorecast";
import { lineSources, transcriptLines } from "../../../plugins/editVideo/transcript";
import { correctLine } from "../../../plugins/editVideo/transcriptCorrection";
import { seededRandom } from "../../helpers/seededRandom";

// Generated transcripts, shaped like whisper's at its worst: words with no time, words that run backwards, empty words,
// punctuation alone, several languages. Fixed, like the other generated suites here, so a failure runs again as it was.
const SEED = 20261206;
const CASES = 2000;
const TOKENS = ["a", "はい。", "えー、", "そう", "です。", "Hello", "world.", "so,", "um", "!", "、", "。", "x?", "", " lead"];

function generator(seed: number) {
  const { fraction: random, below, pick } = seededRandom(seed);
  return (): Transcript => {
    const clock = { at: random() * 5 };
    const word = (): TranscriptWord => {
      const start = clock.at - (random() < 0.1 ? 0.5 : 0);
      clock.at += random() < 0.15 ? 0 : random() * 3;
      return { start_s: random() < 0.03 ? Number.NaN : start, end_s: clock.at, text: pick(TOKENS), probability: random() };
    };
    const segments = Array.from({ length: below(6) }, () => {
      const words = Array.from({ length: below(12) }, word);
      const start_s = words[0]?.start_s ?? clock.at;
      const end_s = words.at(-1)?.end_s ?? clock.at + 1;
      clock.at = end_s + random();
      return { start_s, end_s, text: words.map((each) => each.text).join("") || pick(TOKENS), words };
    });
    return { language: pick(["ja", "en", "zh", "fr"]), segments };
  };
}

const transcripts = (() => {
  const next = generator(SEED);
  return Array.from({ length: CASES }, next);
})();

/** Where each line the card lists is among lineSources, or -1. */
const sourceIndexes = (transcript: Transcript): number[] => {
  const sources = lineSources(transcript);
  return transcriptLines(transcript).map((line) => sources.findIndex((source) => source.span.start_s === line.start && source.span.end_s === line.end));
};

const listedTexts = (transcript: Transcript): string[] => transcriptLines(transcript).map((line) => line.text.trim());

/** Each line "corrected" to its own text: the lines the card then lists, for every line the correction accepted. */
const selfCorrections = (transcript: Transcript): string[][] =>
  transcriptLines(transcript)
    .filter((line) => line.text.trim() !== "")
    .flatMap((line) => {
      const corrected = correctLine(transcript, { ...line, was: line.text });
      return corrected === null ? [] : [listedTexts(corrected)];
    });

describe(`transcript lines over generated transcripts (seed ${SEED})`, () => {
  it("lists only lines lineSources can find again by their times, in its order", () => {
    transcripts.forEach((transcript) => {
      const found = sourceIndexes(transcript);
      expect(found.every((index) => index >= 0)).toBe(true);
      expect(found).toEqual([...found].sort((a, b) => a - b));
    });
  });

  it("leaves every line as it was when a line is 'corrected' to its own text", () => {
    transcripts.forEach((transcript) => {
      const lines = listedTexts(transcript);
      selfCorrections(transcript).forEach((after) => expect(after).toEqual(lines));
    });
  });
});
