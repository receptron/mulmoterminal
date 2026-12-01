import { describe, it, expect } from "vitest";
import {
  isVideoEdit,
  MAX_TEXT_LENGTH,
  MAX_TEXTS,
  MAX_TIME_S,
  readVideoEdit,
  TEXT_POSITIONS,
  type TextPosition,
  type TimedText,
  type VideoEdit,
} from "../../../plugins/editVideo/edit";
import {
  addText,
  canAddText,
  DEFAULT_TEXT_LENGTH_S,
  MIN_TEXT_LENGTH_S,
  moveText,
  removeText,
  selectionAfterRemove,
  setTextEnd,
  setTextPosition,
  setTextStart,
  setTextWords,
  textTimeLimit,
} from "../../../plugins/editVideo/textEditing";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

function editOf(raw: Record<string, unknown>): VideoEdit {
  const read = readVideoEdit({ videoPath: "/v/talk.mp4", ...raw });
  if (!read.ok) throw new Error(read.message);
  return read.edit;
}

// 10 s, then 2 s at double speed: 12 s on the edited timeline.
const edit = editOf({
  clips: [
    { start: 10, end: 20 },
    { start: 0, end: 4, speed: 2 },
  ],
  texts: [
    { text: "Welcome", start: 0, end: 3, position: "top" },
    { text: "Thanks", start: 9, end: 12 },
  ],
});
/** The edit with only this text, which may lie past the edit's end as a clip edit can leave it. */
const withOnly = (text: TimedText): VideoEdit => ({ ...edit, texts: [text] });
const UNKNOWN_INDICES = [-1, 2, 99, 0.5, NaN, Infinity];
const NOT_TIMES = [NaN, Infinity, -Infinity];
const spans = (each: VideoEdit) => each.texts.map((text) => [text.start, text.end]);

describe("textTimeLimit and canAddText", () => {
  it("is the edit's length, and never past the reader's bound on a time", () => {
    expect(textTimeLimit(edit)).toBe(12);
    const long = editOf({ clips: [{ start: 0, end: MAX_TIME_S, speed: 0.25 }] });
    expect(textTimeLimit(long)).toBe(MAX_TIME_S);
  });

  it("allows adding until the reader's count of texts", () => {
    expect(canAddText(edit)).toBe(true);
    const full = editOf({ clips: [{ start: 0, end: 5 }], texts: Array.from({ length: MAX_TEXTS }, () => ({ text: "x", start: 0, end: 1 })) });
    expect(canAddText(full)).toBe(false);
  });
});

describe("addText", () => {
  it("adds a text of the default length at the play head, at the bottom, appended", () => {
    const added = addText(edit, 4.256, "  New  ");
    expect(added.index).toBe(2);
    expect(added.edit.texts[2]).toEqual({ text: "New", start: 4.26, end: 4.26 + DEFAULT_TEXT_LENGTH_S, position: "bottom" });
    expect(added.edit.texts.slice(0, 2)).toEqual(edit.texts);
    expect(isVideoEdit(added.edit)).toBe(true);
  });

  it("starts the text at the play head, cutting it short at the end rather than pulling its start back", () => {
    expect(addText(edit, 11, "End").edit.texts[2]).toMatchObject({ start: 11, end: 12 });
    expect(addText(edit, 12, "At the end").edit.texts[2]).toMatchObject({ start: 12 - MIN_TEXT_LENGTH_S, end: 12 });
    expect(addText(edit, 500, "Past").edit.texts[2]).toMatchObject({ start: 12 - MIN_TEXT_LENGTH_S, end: 12 });
    expect(addText(edit, -4, "Before").edit.texts[2]).toMatchObject({ start: 0, end: DEFAULT_TEXT_LENGTH_S });
  });

  it("starts at the play head on an edit a little longer than the default length", () => {
    const short = editOf({ clips: [{ start: 0, end: 3.5 }] });
    expect(addText(short, 2, "Here").edit.texts[0]).toMatchObject({ start: 2, end: 3.5 });
    expect(addText(short, 0.25, "Middle").edit.texts[0]).toMatchObject({ start: 0.25, end: 0.25 + DEFAULT_TEXT_LENGTH_S });
  });

  it("fits a text in an edit shorter than the default length", () => {
    const short = editOf({ clips: [{ start: 0, end: 1 }] });
    expect(addText(short, 0.5, "Short").edit.texts[0]).toMatchObject({ start: 0.5, end: 1 });
    const tiny = editOf({ clips: [{ start: 0, end: 0.05 }] });
    const inTiny = addText(tiny, 0, "Tiny").edit;
    expect(inTiny.texts[0]).toMatchObject({ start: 0, end: 0.05 });
    expect(isVideoEdit(inTiny)).toBe(true);
  });

  it("cuts long words to the reader's length", () => {
    const text = addText(edit, 0, "a".repeat(MAX_TEXT_LENGTH + 20)).edit.texts[2]?.text;
    expect(text).toHaveLength(MAX_TEXT_LENGTH);
  });

  it("adds nothing for empty words, a time that is not a number, or a full list", () => {
    ["", "   ", "\n\t"].forEach((words) => expect(addText(edit, 1, words)).toEqual({ edit, index: null }));
    NOT_TIMES.forEach((time) => expect(addText(edit, time, "x").edit).toBe(edit));
    const full = editOf({ clips: [{ start: 0, end: 5 }], texts: Array.from({ length: MAX_TEXTS }, () => ({ text: "x", start: 0, end: 1 })) });
    expect(addText(full, 1, "one more")).toEqual({ edit: full, index: null });
  });
});

describe("setTextWords", () => {
  it("changes the words, trimmed, keeping the time and position", () => {
    const changed = setTextWords(edit, 0, "  Hello\nthere ");
    expect(changed.texts[0]).toEqual({ text: "Hello\nthere", start: 0, end: 3, position: "top" });
    expect(changed.texts[1]).toBe(edit.texts[1]);
  });

  it("cuts to the reader's length, and trims again when the cut ends on a space", () => {
    const words = `${"a".repeat(MAX_TEXT_LENGTH - 1)} ${"b".repeat(10)}`;
    const changed = setTextWords(edit, 0, words);
    expect(changed.texts[0]?.text).toBe("a".repeat(MAX_TEXT_LENGTH - 1));
    expect(isVideoEdit(changed)).toBe(true);
  });

  it("refuses empty words and an unknown text", () => {
    ["", "  ", "\n"].forEach((words) => expect(setTextWords(edit, 0, words)).toBe(edit));
    UNKNOWN_INDICES.forEach((index) => expect(setTextWords(edit, index, "x"), `index ${index}`).toBe(edit));
  });
});

describe("setTextStart", () => {
  it("moves the start, snapped to a hundredth, keeping the end", () => {
    expect(setTextStart(edit, 1, 7.123).texts[1]).toMatchObject({ start: 7.12, end: 12 });
  });

  it("holds the start inside the edit and at least the minimum before the end", () => {
    expect(setTextStart(edit, 1, -3).texts[1]).toMatchObject({ start: 0, end: 12 });
    expect(setTextStart(edit, 0, 3).texts[0]).toMatchObject({ start: 3 - MIN_TEXT_LENGTH_S, end: 3 });
    expect(setTextStart(edit, 0, 50).texts[0]).toMatchObject({ start: 3 - MIN_TEXT_LENGTH_S, end: 3 });
  });

  it("brings an end left past a shortened edit back inside", () => {
    const stale = withOnly({ text: "Late", start: 2, end: 40, position: "bottom" });
    expect(setTextStart(stale, 0, 1).texts[0]).toMatchObject({ start: 1, end: 12 });
  });

  it("leaves the edit alone for a time that is not a number or an unknown text", () => {
    NOT_TIMES.forEach((time) => expect(setTextStart(edit, 0, time)).toBe(edit));
    UNKNOWN_INDICES.forEach((index) => expect(setTextStart(edit, index, 1)).toBe(edit));
  });
});

describe("setTextEnd", () => {
  it("moves the end, snapped to a hundredth, keeping the start", () => {
    expect(setTextEnd(edit, 0, 5.555).texts[0]).toMatchObject({ start: 0, end: 5.56 });
  });

  it("holds the end inside the edit and at least the minimum after the start", () => {
    expect(setTextEnd(edit, 0, 99).texts[0]).toMatchObject({ start: 0, end: 12 });
    expect(setTextEnd(edit, 1, 9).texts[1]).toMatchObject({ start: 9, end: 9 + MIN_TEXT_LENGTH_S });
    expect(setTextEnd(edit, 1, -5).texts[1]).toMatchObject({ start: 9, end: 9 + MIN_TEXT_LENGTH_S });
  });

  it("pulls a start at the edit's end back so the text still has its minimum length", () => {
    const atEnd = withOnly({ text: "Late", start: 12, end: 15, position: "bottom" });
    expect(setTextEnd(atEnd, 0, 20).texts[0]).toMatchObject({ start: 12 - MIN_TEXT_LENGTH_S, end: 12 });
  });

  it("leaves the edit alone for a time that is not a number or an unknown text", () => {
    NOT_TIMES.forEach((time) => expect(setTextEnd(edit, 0, time)).toBe(edit));
    UNKNOWN_INDICES.forEach((index) => expect(setTextEnd(edit, index, 1)).toBe(edit));
  });
});

describe("moveText", () => {
  it("moves the whole text, keeping its length", () => {
    expect(spans(moveText(edit, 0, 4.444))).toEqual([
      [4.44, 7.44],
      [9, 12],
    ]);
  });

  it("holds the text inside the edit at either end", () => {
    expect(moveText(edit, 0, 20).texts[0]).toMatchObject({ start: 9, end: 12 });
    expect(moveText(edit, 1, -20).texts[1]).toMatchObject({ start: 0, end: 3 });
  });

  it("shortens a text longer than the edit to the edit", () => {
    const long = withOnly({ text: "Long", start: 0, end: 30, position: "bottom" });
    expect(moveText(long, 0, 5).texts[0]).toMatchObject({ start: 0, end: 12 });
  });

  it("leaves the edit alone for a time that is not a number or an unknown text", () => {
    NOT_TIMES.forEach((time) => expect(moveText(edit, 0, time)).toBe(edit));
    UNKNOWN_INDICES.forEach((index) => expect(moveText(edit, index, 1)).toBe(edit));
  });
});

describe("setTextPosition", () => {
  it("changes where the text sits, keeping the rest", () => {
    TEXT_POSITIONS.forEach((position) => expect(setTextPosition(edit, 0, position).texts[0]).toEqual({ ...edit.texts[0], position }));
  });

  it("refuses a position it does not know, and an unknown text", () => {
    const fromOutside: TextPosition[] = JSON.parse('["left", "", "TOP"]');
    fromOutside.forEach((position) => expect(setTextPosition(edit, 0, position)).toBe(edit));
    UNKNOWN_INDICES.forEach((index) => expect(setTextPosition(edit, index, "middle")).toBe(edit));
  });
});

describe("removeText", () => {
  it("removes the text, keeping the others in order", () => {
    expect(removeText(edit, 0).texts).toEqual([edit.texts[1]]);
    expect(removeText(removeText(edit, 1), 0).texts).toEqual([]);
  });

  it("leaves the edit alone for an unknown text", () => {
    UNKNOWN_INDICES.forEach((index) => expect(removeText(edit, index)).toBe(edit));
  });
});

describe("selectionAfterRemove", () => {
  it("clears the selection when its row goes, moves it up when a row above goes, and keeps it otherwise", () => {
    expect(selectionAfterRemove(2, 2)).toBeNull();
    expect(selectionAfterRemove(2, 0)).toBe(1);
    expect(selectionAfterRemove(2, 3)).toBe(2);
    expect(selectionAfterRemove(0, 0)).toBeNull();
  });

  it("keeps no selection as none", () => {
    expect(selectionAfterRemove(null, 0)).toBeNull();
  });
});

// Generated edits and changes: every result is a stored edit and the clips are never touched, whatever the
// numbers, so the card never holds what the agent's call could not have produced.
const SEED = 3716;
/** Room for the last bit of a subtraction, not a looser rule. */
const FLOAT_TOLERANCE = 1e-9;
const EDITS = 300;
const CHANGES_PER_EDIT = 12;
const MAX_GENERATED_CLIPS = 4;
const MAX_GENERATED_TEXTS = 4;
const SPEEDS = [0.25, 0.5, 1, 1.5, 4];
const AWKWARD_TIMES = [NaN, Infinity, -Infinity, -1, 0, -0, 1e-9, MAX_TIME_S, MAX_TIME_S * 2];
const AWKWARD_WORDS = ["", "  ", "x", " padded ", "line\nbreak", `${"a".repeat(MAX_TEXT_LENGTH - 1)} tail`, "w".repeat(MAX_TEXT_LENGTH * 2)];

/** A time near this edit's scale most of the time, and an awkward one otherwise. */
const timeFor = (random: SeededRandom, limit: number): number => (random.below(4) === 0 ? random.pick(AWKWARD_TIMES) : (random.fraction() * 1.4 - 0.2) * limit);

function generatedEdit(random: SeededRandom): VideoEdit {
  const clips = Array.from({ length: 1 + random.below(MAX_GENERATED_CLIPS) }, () => {
    const start = random.fraction() * 100;
    return { start, end: start + 0.01 + random.fraction() * 30, speed: random.pick(SPEEDS) };
  });
  const texts = Array.from({ length: random.below(MAX_GENERATED_TEXTS + 1) }, (_none, at) => {
    const start = random.fraction() * 40;
    return { text: `text ${at}`, start, end: start + 0.01 + random.fraction() * 10, position: random.pick(TEXT_POSITIONS) };
  });
  return editOf({ clips, texts });
}

type Change = (edit: VideoEdit, random: SeededRandom) => VideoEdit;
const indexFor = (each: VideoEdit, random: SeededRandom): number => random.below(each.texts.length + 2) - 1;
const CHANGES: Change[] = [
  (each, random) => addText(each, timeFor(random, textTimeLimit(each)), random.pick(AWKWARD_WORDS)).edit,
  (each, random) => setTextWords(each, indexFor(each, random), random.pick(AWKWARD_WORDS)),
  (each, random) => setTextStart(each, indexFor(each, random), timeFor(random, textTimeLimit(each))),
  (each, random) => setTextEnd(each, indexFor(each, random), timeFor(random, textTimeLimit(each))),
  (each, random) => moveText(each, indexFor(each, random), timeFor(random, textTimeLimit(each))),
  (each, random) => setTextPosition(each, indexFor(each, random), random.pick(TEXT_POSITIONS)),
  (each, random) => removeText(each, indexFor(each, random)),
];

describe("every change, on generated edits", () => {
  it(`gives a stored edit and leaves the clips as they were (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: EDITS }).forEach((_none, run) => {
      const start = generatedEdit(random);
      const clips = structuredClone(start.clips);
      Array.from({ length: CHANGES_PER_EDIT }).reduce<VideoEdit>((current, _step, step) => {
        const next = random.pick(CHANGES)(current, random);
        expect(isVideoEdit(next), `seed ${SEED}, edit ${run}, change ${step}: ${JSON.stringify(next.texts)}`).toBe(true);
        expect(next.clips).toEqual(clips);
        return next;
      }, start);
    });
  });

  it(`puts every text it times inside the edit, at least the minimum long (seed ${SEED})`, () => {
    const random = seededRandom(SEED + 1);
    Array.from({ length: EDITS }).forEach((_none, run) => {
      const start = generatedEdit(random);
      const limit = textTimeLimit(start);
      const index = random.below(Math.max(1, start.texts.length));
      const time = timeFor(random, limit);
      const added = addText(start, time, "added");
      const timed = [
        added.edit.texts[added.index ?? -1],
        setTextStart(start, index, time).texts[index],
        setTextEnd(start, index, time).texts[index],
        moveText(start, index, time).texts[index],
      ];
      timed.forEach((text, kind) => {
        if (!text || !Number.isFinite(time)) return;
        const where = `seed ${SEED + 1}, edit ${run}, change ${kind}: ${JSON.stringify(text)} in ${limit}`;
        expect(text.start, where).toBeGreaterThanOrEqual(0);
        expect(text.end, where).toBeLessThanOrEqual(limit);
        expect(text.end - text.start, where).toBeGreaterThanOrEqual(Math.min(MIN_TEXT_LENGTH_S, limit) - FLOAT_TOLERANCE);
      });
    });
  });
});
