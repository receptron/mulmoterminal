// @vitest-environment node
import { describe, expect, it } from "vitest";
// mulmorecast's remapTranscript, as the editVideo card relies on it to move the source transcript onto the edited video.
import { remapTranscript, type FrameRange, type FrameRate, type Transcript, type TranscriptSegment } from "mulmorecast";
import { seededRandom, type SeededRandom } from "../../../helpers/seededRandom";

const FPS_30: FrameRate = { numerator: 30, denominator: 1 };
const NTSC: FrameRate = { numerator: 30000, denominator: 1001 };

const segment = (start_s: number, end_s: number, words: [number, number, string][]): TranscriptSegment => ({
  start_s,
  end_s,
  text: words.map(([, , text]) => text).join(" "),
  words: words.map(([start, end, text]) => ({ start_s: start, end_s: end, text, probability: 1 })),
});

describe("remapTranscript", () => {
  it("drops the words whose middle was cut, and moves the rest onto the edited clock", () => {
    const transcript: Transcript = {
      language: "en",
      segments: [
        segment(0, 4, [
          [0, 1, "one"],
          [1.5, 2.5, "two"],
          [3, 4, "three"],
        ]),
      ],
    };
    const kept: FrameRange[] = [
      { first: 0, last: 29 },
      { first: 90, last: 119 },
    ];
    const edited = remapTranscript(transcript, kept, FPS_30);
    expect(edited.segments).toHaveLength(1);
    expect(edited.segments[0]?.text).toBe("one three");
    expect(edited.segments[0]?.words.map((word) => [word.start_s, word.end_s])).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it("drops a segment whose every word was cut", () => {
    const transcript: Transcript = { language: "ja", segments: [segment(5, 6, [[5, 6, "えー"]])] };
    expect(remapTranscript(transcript, [{ first: 0, last: 29 }], FPS_30).segments).toEqual([]);
  });

  it("joins Japanese words without spaces when some were cut", () => {
    const transcript: Transcript = {
      language: "ja",
      segments: [
        {
          start_s: 0,
          end_s: 3,
          text: "今日はえー晴れ",
          words: ["今日は", "えー", "晴れ"].map((text, index) => ({ start_s: index, end_s: index + 1, text, probability: 1 })),
        },
      ],
    };
    const kept: FrameRange[] = [
      { first: 0, last: 29 },
      { first: 60, last: 89 },
    ];
    expect(remapTranscript(transcript, kept, FPS_30).segments[0]?.text).toBe("今日は晴れ");
  });

  it("keeps exactly the words whose middle was kept, in order, inside the edited video", () => {
    const random = seededRandom(3891);
    const runs = 500;
    Array.from({ length: runs }).forEach(() => {
      const { transcript, ranges, frameRate } = generated(random);
      const edited = remapTranscript(transcript, ranges, frameRate);
      const words = edited.segments.flatMap((each) => each.words);
      expect(words.map((word) => word.text)).toEqual(keptWords(transcript, ranges, frameRate).map((word) => word.text));
      const total_s = keptSeconds(ranges, frameRate).reduce((sum, [start, end]) => sum + end - start, 0);
      words.forEach((word) => {
        expect(word.start_s).toBeGreaterThanOrEqual(-1e-9);
        expect(word.end_s).toBeLessThanOrEqual(total_s + 1e-9);
        expect(word.end_s).toBeGreaterThanOrEqual(word.start_s);
      });
      expect(words.map((word) => word.start_s)).toEqual([...words.map((word) => word.start_s)].sort((one, other) => one - other));
    });
  });
});

// The kept source time, in seconds, as an independent reading of the frame ranges.
const keptSeconds = (ranges: readonly FrameRange[], frameRate: FrameRate): [number, number][] =>
  ranges.map((range) => [(range.first * frameRate.denominator) / frameRate.numerator, ((range.last + 1) * frameRate.denominator) / frameRate.numerator]);

const keptWords = (transcript: Transcript, ranges: readonly FrameRange[], frameRate: FrameRate) => {
  const kept = keptSeconds(ranges, frameRate);
  const isKept = (time_s: number) => kept.some(([start, end]) => time_s >= start && time_s < end);
  return transcript.segments.flatMap((each) => each.words).filter((word) => isKept((word.start_s + word.end_s) / 2));
};

function generatedSegment(random: SeededRandom, index: number): TranscriptSegment {
  const start = index * 3 + random.fraction();
  const words: [number, number, string][] = Array.from({ length: 1 + random.below(5) }, (_, word) => [
    start + word * 0.4,
    start + word * 0.4 + 0.05 + random.fraction() * 0.3,
    random.pick([`w${word}`, `語${word}`]),
  ]);
  return segment(start, start + 2.5, words);
}

function generated(random: SeededRandom) {
  const frameRate = random.pick([FPS_30, NTSC]);
  const segments = Array.from({ length: 1 + random.below(6) }, (_, index) => generatedSegment(random, index));
  const ranges = Array.from({ length: 1 + random.below(4) }).reduce<FrameRange[]>((made) => {
    const from = (made.at(-1)?.last ?? -1) + 2 + random.below(40);
    return [...made, { first: from, last: from + random.below(90) }];
  }, []);
  return { transcript: { language: "en", segments }, ranges, frameRate };
}
