import type { Transcript, TranscriptSegment, TranscriptWord } from "mulmorecast";
import { MAX_TEXT_LENGTH } from "./edit.js";
import { joinsWithoutSpaces, lineSources, toLine, type LineSource } from "./transcript.js";

// A transcript line the user corrected, written back into the transcript's words. The words keep their own times where
// their text did not change; the changed middle becomes one word spanning the words it replaces, so the filler
// detection, which reads words, reads the correction. The line is found as `transcriptLines` listed it: its times and text.

/** A line's times come back from the card through JSON; they match the transcript's within this. */
const TIME_SLACK_S = 0.0005;
/** What a word typed by hand is given for the transcriber's confidence in it. */
const CORRECTED_PROBABILITY = 1;

export interface LineCorrection {
  start: number;
  end: number;
  /** The line's text as listed, which tells apart two lines at the same times. */
  was: string;
  text: string;
}

interface Kept {
  /** Words at the start whose text is unchanged. */
  head: number;
  /** Words at the end whose text is unchanged. */
  tail: number;
  /** What replaces the words between them. */
  middle: string;
}

const tokensOf = (text: string): string[] => text.split(/\s+/u).filter((token) => token !== "");
const startsWithTokens = (rest: readonly string[], piece: readonly string[]): boolean => piece.every((token, at) => rest[at] === token);
const endsWithTokens = (rest: readonly string[], piece: readonly string[]): boolean =>
  piece.every((token, at) => rest[rest.length - piece.length + at] === token);

/** The longest unchanged head and tail, when words are written apart: each word is matched as a run of typed tokens at
 *  either end, since a transcriber's word can hold a space. */
function keptBySpaces(words: readonly string[], text: string): Kept {
  const pieces = words.map(tokensOf);
  const head = pieces.reduce(
    (state, piece) =>
      state.done || !startsWithTokens(state.rest, piece)
        ? { ...state, done: true }
        : { done: false, count: state.count + 1, rest: state.rest.slice(piece.length) },
    {
      done: false,
      count: 0,
      rest: tokensOf(text),
    },
  );
  const tail = pieces
    .slice(head.count)
    .reduceRight(
      (state, piece) =>
        state.done || piece.length === 0 || !endsWithTokens(state.rest, piece)
          ? { ...state, done: true }
          : { done: false, count: state.count + 1, rest: state.rest.slice(0, -piece.length) },
      { done: false, count: 0, rest: head.rest },
    );
  return { head: head.count, tail: tail.count, middle: tail.rest.join(" ") };
}

/** The same, when words are written together: each word is matched as a run of characters at either end. */
function keptTogether(words: readonly string[], text: string): Kept {
  const head = words.reduce(
    (state, word) =>
      state.done || !state.rest.startsWith(word) ? { ...state, done: true } : { done: false, count: state.count + 1, rest: state.rest.slice(word.length) },
    {
      done: false,
      count: 0,
      rest: text,
    },
  );
  const remaining = words.slice(head.count);
  const tail = remaining.reduceRight(
    (state, word) =>
      state.done || word === "" || !state.rest.endsWith(word)
        ? { ...state, done: true }
        : { done: false, count: state.count + 1, rest: state.rest.slice(0, -word.length) },
    { done: false, count: 0, rest: head.rest },
  );
  return { head: head.count, tail: tail.count, middle: tail.rest.trim() === "" ? "" : tail.rest };
}

/** The words' text as the line spells it. Written together, a line is its words' text joined as it is, trimmed only at
 *  its two ends, so a space inside a word is part of the line; written apart, words are compared without spaces. */
const comparedTexts = (words: readonly TranscriptWord[], together: boolean): string[] => {
  if (!together) return words.map((word) => word.text.trim());
  const last = words.length - 1;
  return words.map((word, at) => {
    const start = at === 0 ? word.text.trimStart() : word.text;
    return at === last ? start.trimEnd() : start;
  });
};

/** The line's words with the correction in place: unchanged ones as they were, the rest as one word (none when the
 *  correction only removed words). */
function correctedWords(words: readonly TranscriptWord[], text: string, together: boolean): TranscriptWord[] {
  const texts = comparedTexts(words, together);
  const kept = together ? keptTogether(texts, text) : keptBySpaces(texts, text);
  const replaced = words.slice(kept.head, words.length - kept.tail);
  const before = words[kept.head - 1];
  const start = replaced[0]?.start_s ?? before?.end_s ?? words[0]?.start_s ?? 0;
  const end = replaced.at(-1)?.end_s ?? start;
  const middle = kept.middle === "" ? [] : [{ start_s: start, end_s: end, text: kept.middle, probability: CORRECTED_PROBABILITY }];
  return [...words.slice(0, kept.head), ...middle, ...words.slice(words.length - kept.tail)];
}

const segmentText = (words: readonly TranscriptWord[], together: boolean): string =>
  words
    .map((word) => word.text)
    .join(together ? "" : " ")
    .trim();

function correctedSegment(segment: TranscriptSegment, source: LineSource, text: string, together: boolean): TranscriptSegment {
  if (source.words === null) return { ...segment, text };
  const { first, end } = source.words;
  const words = [...segment.words.slice(0, first), ...correctedWords(segment.words.slice(first, end), text, together), ...segment.words.slice(end)];
  return { ...segment, words, text: segmentText(words, together) };
}

const sameTime = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_SLACK_S;

const isListedAs = (source: LineSource, line: LineCorrection): boolean =>
  toLine(source.span).some((listed) => sameTime(listed.start, line.start) && sameTime(listed.end, line.end) && listed.text === line.was);

/** The transcript with the line's text corrected, or null when no line is listed so, the text is empty or too long,
 *  or the line was longer than the card shows (a correction of the part shown would drop the rest). */
export function correctLine(transcript: Transcript, line: LineCorrection): Transcript | null {
  const text = line.text.trim();
  const source = lineSources(transcript).find((each) => isListedAs(each, line));
  const segment = source === undefined ? undefined : transcript.segments[source.segment];
  if (source === undefined || segment === undefined || text === "" || text.length > MAX_TEXT_LENGTH) return null;
  if (source.span.text.trim().length > MAX_TEXT_LENGTH) return null;
  const corrected = correctedSegment(segment, source, text, joinsWithoutSpaces(transcript.language));
  return { ...transcript, segments: transcript.segments.map((each, index) => (index === source.segment ? corrected : each)) };
}
