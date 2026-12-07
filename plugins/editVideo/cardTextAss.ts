import { TEXT_POSITIONS, type TextPosition, type TimedText } from "./edit.js";

// The card's text over the video as an ASS subtitle document, for ffmpeg's `ass` filter to burn into a render. It
// draws what the card's overlay draws: white words on a translucent black box, centred, 5% in from the top or bottom
// edge or in the middle, on the edited video's timeline. Pure.

export interface VideoSize {
  width: number;
  height: number;
}

/** The overlay's text height as a share of the picture's, and its margin from the edge (the card's `top-[5%]`). */
const FONT_SHARE = 0.05;
const MARGIN_SHARE = 0.05;
/** The box reaches this far around the words, as a share of the font size (the card's `px-2 py-0.5`). */
const BOX_PADDING_SHARE = 0.25;
const CENTISECONDS_PER_SECOND = 100;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
/** An invisible word joiner: after a backslash it keeps libass from reading `\N`, `\h` or `\{` as a code. */
const WORD_JOINER = "⁠";

/** ASS numpad alignment for each place the card offers. */
const ALIGNMENT: Record<TextPosition, number> = { top: 8, middle: 5, bottom: 2 };
const STYLE_NAME: Record<TextPosition, string> = { top: "Top", middle: "Middle", bottom: "Bottom" };

/** `&HAABBGGRR`: alpha 0 is opaque. White words; the box is black at 60% (the card's `bg-black/60`). */
const WHITE = "&H00FFFFFF";
const BOX = "&H66000000";

const pad = (value: number, width: number): string => String(value).padStart(width, "0");

/** Seconds as ASS's `H:MM:SS.cc`. */
export function assTime(seconds_s: number): string {
  const total_cs = Math.max(0, Math.round(seconds_s * CENTISECONDS_PER_SECOND));
  const wholeSeconds = Math.floor(total_cs / CENTISECONDS_PER_SECOND);
  const hours = Math.floor(wholeSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((wholeSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = wholeSeconds % SECONDS_PER_MINUTE;
  return `${hours}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(total_cs % CENTISECONDS_PER_SECOND, 2)}`;
}

/** Words shown exactly as typed. libass reads `{...}` as styling and `\N` as a line break, and has no backslash escape
 *  (`\\` shows two), so a backslash is followed by a word joiner instead; the card's own line breaks become `\N`. */
export function escapeAssText(words: string): string {
  return words.replace(/\r\n|[\r\n\\{}]/g, (found) => {
    if (found === "\\") return `\\${WORD_JOINER}`;
    if (found === "{" || found === "}") return `\\${found}`;
    return "\\N";
  });
}

function styleLine(position: TextPosition, size: VideoSize): string {
  const fontSize = Math.max(1, Math.round(size.height * FONT_SHARE));
  const boxPadding = Math.max(1, Math.round(fontSize * BOX_PADDING_SHARE));
  const marginX = Math.round(size.width * MARGIN_SHARE);
  const marginY = Math.round(size.height * MARGIN_SHARE);
  const fields = [STYLE_NAME[position], "sans-serif", fontSize, WHITE, WHITE, BOX, BOX, 0, 0, 0, 0, 100, 100, 0, 0, 3, boxPadding, 0];
  return `Style: ${[...fields, ALIGNMENT[position], marginX, marginX, marginY, 1].join(",")}`;
}

/** A text's span in whole centiseconds; rounding can close a very short one, which still shows for one centisecond. */
interface Span {
  text: TimedText;
  start_cs: number;
  end_cs: number;
}

function spanOf(text: TimedText): Span {
  const start_cs = Math.round(text.start * CENTISECONDS_PER_SECOND);
  return { text, start_cs, end_cs: Math.max(start_cs + 1, Math.round(text.end * CENTISECONDS_PER_SECOND)) };
}

/** One event per place per stretch in which the same texts are on screen, holding them in the card's order one per
 *  line: the card's overlay stacks them so, and libass's own collision handling drops a later event at the bottom. */
interface Stack {
  position: TextPosition;
  start_cs: number;
  end_cs: number;
  words: string;
}

function stacksAt(spans: readonly Span[], from_cs: number, to_cs: number): Stack[] {
  const shown = spans.filter((span) => span.start_cs <= from_cs && from_cs < span.end_cs);
  return TEXT_POSITIONS.flatMap((position) => {
    const here = shown.filter((span) => span.text.position === position);
    if (here.length === 0) return [];
    return [{ position, start_cs: from_cs, end_cs: to_cs, words: here.map((span) => escapeAssText(span.text.text)).join("\\N") }];
  });
}

/** Neighbouring stretches that show the same words in the same place become one event. */
function joinNeighbours(stacks: readonly Stack[]): Stack[] {
  const joined: Stack[] = [];
  const latest = new Map<TextPosition, Stack>();
  stacks.forEach((stack) => {
    const before = latest.get(stack.position);
    if (before && before.end_cs === stack.start_cs && before.words === stack.words) {
      before.end_cs = stack.end_cs;
      return;
    }
    const copy = { ...stack };
    joined.push(copy);
    latest.set(stack.position, copy);
  });
  return joined;
}

function stacksOf(texts: readonly TimedText[]): Stack[] {
  const spans = texts.map(spanOf);
  const edges = [...new Set(spans.flatMap((span) => [span.start_cs, span.end_cs]))].sort((a, b) => a - b);
  return joinNeighbours(edges.slice(0, -1).flatMap((from_cs, index) => stacksAt(spans, from_cs, edges[index + 1] ?? from_cs)));
}

function dialogueLine(stack: Stack): string {
  const times = [assTime(stack.start_cs / CENTISECONDS_PER_SECOND), assTime(stack.end_cs / CENTISECONDS_PER_SECOND)];
  return `Dialogue: 0,${times.join(",")},${STYLE_NAME[stack.position]},,0,0,0,,${stack.words}`;
}

/** The document for these texts over a video of this size; texts in the order the card lists them. */
export function cardTextAss(texts: readonly TimedText[], size: VideoSize): string {
  const lines = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${size.width}`,
    `PlayResY: ${size.height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    ...TEXT_POSITIONS.map((position) => styleLine(position, size)),
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...stacksOf(texts).map(dialogueLine),
  ];
  return `${lines.join("\n")}\n`;
}
