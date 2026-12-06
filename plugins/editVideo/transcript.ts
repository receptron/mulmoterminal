import type { Transcript, TranscriptSegment, TranscriptWord } from "mulmorecast";
import { isRecord } from "../../common/isRecord.js";
import { MAX_TEXT_LENGTH, MAX_TIME_S, cutWords } from "./edit.js";

/** One line of what is said, in seconds of the source, as the card lists it beside the video. */
export interface TranscriptLine {
  start: number;
  end: number;
  text: string;
}

/** Hours of talk, a sentence a line; a bound on what one card carries in its data. */
export const MAX_TRANSCRIPT_LINES = 20_000;

// The languages whisper writes without spaces between words, as mulmorecast joins them.
const LANGUAGES_WITHOUT_SPACES: ReadonlySet<string> = new Set(["zh", "ja", "th", "lo", "my", "yue"]);

/** Whether the transcript's language writes its words together, with no space between them. */
export const joinsWithoutSpaces = (language: string): boolean => LANGUAGES_WITHOUT_SPACES.has(language);

const usableTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_TIME_S;

type Span = Pick<TranscriptSegment, "start_s" | "end_s" | "text">;

/** A span as the card lists it, or nothing when it has no text or no usable times. */
export const toLine = (span: Span): TranscriptLine[] => {
  const text = cutWords(span.text.trim());
  // A word DTW could not stretch ("はい。") starts where it ends; it is still said, so it is kept.
  const usable = text !== "" && usableTime(span.start_s) && usableTime(span.end_s) && span.end_s >= span.start_s;
  return usable ? [{ start: span.start_s, end: span.end_s, text }] : [];
};

const SENTENCE_END = /[。．.!?！？]$/u;
const CLAUSE_END = /[、，,]$/u;
/** Past this, a line also ends at a comma: spoken Japanese runs clauses on for half a minute before a full stop. */
const LONG_LINE_S = 8;

const endsLine = (line: readonly TranscriptWord[]): boolean => {
  const last = line.at(-1);
  if (last === undefined) return false;
  const long = last.end_s - (line[0]?.start_s ?? last.end_s) >= LONG_LINE_S;
  return SENTENCE_END.test(last.text) || (long && CLAUSE_END.test(last.text));
};

/** A run of words as one span: from the first's start to the last's end, the text joined as the transcript spells it. */
const spanOf = (words: readonly TranscriptWord[], language: string): Span => ({
  start_s: words[0]?.start_s ?? 0,
  end_s: words.at(-1)?.end_s ?? 0,
  text: words.map((word) => word.text).join(joinsWithoutSpaces(language) ? "" : " "),
});

/** Where a line comes from: a segment, and the run of its words, or all of a segment that has none. */
export interface LineSource {
  segment: number;
  /** The first word and one past the last; null for a segment without words. */
  words: { first: number; end: number } | null;
  span: Span;
}

/** A segment's words in runs, a sentence at a time (a clause at a time once a line runs long), as word indices. */
function runsOf(words: readonly TranscriptWord[]): { first: number; end: number }[] {
  return words.reduce<{ first: number; end: number }[]>((runs, _word, at) => {
    const last = runs.at(-1);
    if (last === undefined || endsLine(words.slice(last.first, last.end))) return [...runs, { first: at, end: at + 1 }];
    return [...runs.slice(0, -1), { first: last.first, end: at + 1 }];
  }, []);
}

/** Every line a segment gives, where it comes from: whisper.cpp writes segments of half a minute, too long to say what
 *  is being said at the play head, so a segment's words are split; a segment without words stays whole. */
const sourcesOf = (segment: TranscriptSegment, index: number, language: string): LineSource[] =>
  segment.words.length === 0
    ? [{ segment: index, words: null, span: segment }]
    : runsOf(segment.words).map((run) => ({ segment: index, words: run, span: spanOf(segment.words.slice(run.first, run.end), language) }));

/** Each line of the transcript with where it comes from, before any is dropped. */
export const lineSources = (transcript: Transcript): LineSource[] =>
  transcript.segments.flatMap((segment, index) => sourcesOf(segment, index, transcript.language));

/** The transcript as the card shows it: a sentence a line, with words, in range, the first MAX_TRANSCRIPT_LINES. */
export const transcriptLines = (transcript: Transcript): TranscriptLine[] =>
  lineSources(transcript)
    .flatMap((source) => toLine(source.span))
    .slice(0, MAX_TRANSCRIPT_LINES);

const isTranscriptLine = (value: unknown): value is TranscriptLine =>
  isRecord(value) &&
  usableTime(value.start) &&
  usableTime(value.end) &&
  value.end >= value.start &&
  typeof value.text === "string" &&
  value.text !== "" &&
  value.text.length <= MAX_TEXT_LENGTH &&
  Object.keys(value).length === 3;

/** Lines exactly as `transcriptLines` writes them. */
export const isTranscriptLines = (value: unknown): value is TranscriptLine[] =>
  Array.isArray(value) && value.length <= MAX_TRANSCRIPT_LINES && value.every(isTranscriptLine);
