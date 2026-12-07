import type { FrameRange, FrameRate, Transcript, TranscriptSegment, TranscriptWord } from "mulmorecast";

// The source transcript on the edited video's clock, by mulmorecast's own rule (its remapTranscript, not exported:
// receptron/mulmorecast#101). A spec runs both over generated input. Pure.

interface Piece {
  sourceStart_s: number;
  sourceEnd_s: number;
  outputStart_s: number;
}

/** The kept ranges back to back: each starts on the edited video where the one before ended. */
function piecesOf(ranges: readonly FrameRange[], frameRate: FrameRate): Piece[] {
  const frame_s = frameRate.denominator / frameRate.numerator;
  return ranges.reduce<{ pieces: Piece[]; output_s: number }>(
    (state, range) => {
      const sourceStart_s = range.first * frame_s;
      const sourceEnd_s = (range.last + 1) * frame_s;
      return {
        pieces: [...state.pieces, { sourceStart_s, sourceEnd_s, outputStart_s: state.output_s }],
        output_s: state.output_s + sourceEnd_s - sourceStart_s,
      };
    },
    { pieces: [], output_s: 0 },
  ).pieces;
}

const pieceAt = (pieces: readonly Piece[], time_s: number): Piece | undefined =>
  pieces.find((piece) => time_s >= piece.sourceStart_s && time_s < piece.sourceEnd_s);
const toOutput = (piece: Piece, time_s: number): number =>
  piece.outputStart_s + Math.min(Math.max(time_s, piece.sourceStart_s), piece.sourceEnd_s) - piece.sourceStart_s;

const LATIN_OR_DIGIT = /[\p{Script=Latin}\p{Nd}]/u;
/** Japanese joins without spaces; two Latin words get one between them. */
const joinWords = (texts: readonly string[]): string =>
  texts.reduce(
    (joined, text) => (LATIN_OR_DIGIT.test(joined.at(-1) ?? "") && LATIN_OR_DIGIT.test(text.at(0) ?? "") ? `${joined} ${text}` : `${joined}${text}`),
    "",
  );

/** A word stays when its middle was kept; its edges are clamped to the piece it sits in. */
function remapWord(word: TranscriptWord, pieces: readonly Piece[]): TranscriptWord | undefined {
  const piece = pieceAt(pieces, (word.start_s + word.end_s) / 2);
  return piece === undefined ? undefined : { ...word, start_s: toOutput(piece, word.start_s), end_s: toOutput(piece, word.end_s) };
}

function remapSegment(segment: TranscriptSegment, pieces: readonly Piece[]): TranscriptSegment | undefined {
  if (segment.words.length === 0) {
    const piece = pieceAt(pieces, (segment.start_s + segment.end_s) / 2);
    return piece === undefined ? undefined : { ...segment, start_s: toOutput(piece, segment.start_s), end_s: toOutput(piece, segment.end_s) };
  }
  const words = segment.words.map((word) => remapWord(word, pieces)).filter((word): word is TranscriptWord => word !== undefined);
  const first = words[0];
  const last = words.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const text = words.length === segment.words.length ? segment.text : joinWords(words.map((word) => word.text));
  return { ...segment, start_s: first.start_s, end_s: last.end_s, text, words };
}

/** The transcript of the source moved onto the edited video's clock, without what was cut. */
export function remapTranscript(transcript: Transcript, ranges: readonly FrameRange[], frameRate: FrameRate): Transcript {
  const pieces = piecesOf(ranges, frameRate);
  return {
    ...transcript,
    segments: transcript.segments.map((segment) => remapSegment(segment, pieces)).filter((segment): segment is TranscriptSegment => segment !== undefined),
  };
}
