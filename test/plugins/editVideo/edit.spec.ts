import { describe, it, expect } from "vitest";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";
import {
  isVideoEdit,
  MAX_CLIPS,
  MAX_SPEED,
  MAX_TEXT_LENGTH,
  MAX_TEXTS,
  MAX_TIME_S,
  MIN_SPEED,
  readVideoEdit,
  settledWholeVideo,
  WHOLE_VIDEO_CLIP,
  withWholeVideo,
  TEXT_POSITIONS,
  type VideoEditRead,
} from "../../../plugins/editVideo/edit";

const SAMPLES = 300;
/** Text whose cut to the limit ends on a space (its 500th character), and one whose cut ends in a run of them. */
const SPACE_AT_CUT = `${"a".repeat(MAX_TEXT_LENGTH - 1)} ${"b".repeat(50)}`;
const SPACES_AT_CUT = `${"a".repeat(MAX_TEXT_LENGTH - 3)}   \n\t  ${"b".repeat(5)}`;
const PATH = "/v/talk.mp4";

function anyValue(random: SeededRandom, sensible: unknown): unknown {
  return random.pick([sensible, sensible, sensible, undefined, null, "x", -5, 1e7, Number.NaN, Infinity, 0, 0.5, true, [], {}]);
}

/** Text about as long as the limit, with spaces or a line break where the cut may fall. */
function textNearLimit(random: SeededRandom): string {
  const gap = random.pick([" ", "   ", "\n", " \t", "b"]);
  return `${"a".repeat(MAX_TEXT_LENGTH - 1 - random.below(4))}${gap}${"b".repeat(random.below(6))}`;
}

function generatedArguments(seed: number): unknown {
  const random = seededRandom(seed);
  const time = () => anyValue(random, random.below(600) / 4);
  return {
    videoPath: random.pick([PATH, PATH, PATH, "talk.mp4", "/v/a.png", "", 3]),
    clips: Array.from({ length: random.below(6) }, () =>
      random.below(10) === 0 ? "clip" : { start: time(), end: time(), speed: anyValue(random, random.pick([0.5, 1, 2])) },
    ),
    texts: Array.from({ length: random.below(5) }, () => ({
      text: random.below(2) === 0 ? textNearLimit(random) : anyValue(random, random.pick(["Hello", "  Title  ", "", "a".repeat(MAX_TEXT_LENGTH + 3)])),
      start: time(),
      end: time(),
      position: random.pick([...TEXT_POSITIONS, "left", undefined]),
    })),
    note: anyValue(random, "plan"),
  };
}

const editOf = (read: VideoEditRead) => {
  if (!read.ok) throw new Error(`expected an edit, got: ${read.message}`);
  return read;
};

describe("readVideoEdit", () => {
  it("fills in a clip's speed and a text's position", () => {
    const { edit, problems } = editOf(readVideoEdit({ videoPath: ` ${PATH} `, clips: [{ start: 1, end: 3 }], texts: [{ text: " Hi ", start: 0, end: 1 }] }));
    expect(edit).toEqual({ videoPath: PATH, clips: [{ start: 1, end: 3, speed: 1 }], texts: [{ text: "Hi", start: 0, end: 1, position: "bottom" }] });
    expect(problems).toEqual([]);
  });

  it("clamps times and speeds into their ranges", () => {
    const { edit } = editOf(
      readVideoEdit({
        videoPath: PATH,
        clips: [
          { start: -3, end: 1e9, speed: 99 },
          { start: 2, end: 4, speed: 0.01 },
        ],
      }),
    );
    expect(edit.clips).toEqual([
      { start: 0, end: MAX_TIME_S, speed: MAX_SPEED },
      { start: 2, end: 4, speed: MIN_SPEED },
    ]);
  });

  it("drops a clip or text that ends before it starts, has no numbers or no words, and names each by its place", () => {
    const { edit, problems } = editOf(
      readVideoEdit({
        videoPath: PATH,
        clips: [{ start: 5, end: 5 }, { start: "1", end: 2 }, "x", { start: 0, end: 2 }],
        texts: [
          { text: "", start: 0, end: 1 },
          { text: "ok", start: 3, end: 1 },
          { text: "kept", start: 0, end: 1, position: "left" },
        ],
      }),
    );
    expect(edit.clips).toEqual([{ start: 0, end: 2, speed: 1 }]);
    expect(edit.texts).toEqual([{ text: "kept", start: 0, end: 1, position: "bottom" }]);
    expect(problems).toEqual([
      "clip 1 dropped: it ends at 5 s, not after its start at 5 s",
      "clip 2 dropped: start and end must be numbers of seconds",
      "clip 3 dropped: not an object",
      "text 1 dropped: it has no text",
      "text 2 dropped: it ends at 1 s, not after its start at 3 s",
    ]);
  });

  it("keeps the first clips and texts up to their limits, and cuts a long text, saying so", () => {
    const clip = { start: 0, end: 1 };
    const text = { text: "t", start: 0, end: 1 };
    const { edit, problems } = editOf(
      readVideoEdit({
        videoPath: PATH,
        clips: Array.from({ length: MAX_CLIPS + 2 }, () => clip),
        texts: [{ ...text, text: "a".repeat(MAX_TEXT_LENGTH + 1) }, ...Array.from({ length: MAX_TEXTS + 1 }, () => text)],
      }),
    );
    expect(edit.clips).toHaveLength(MAX_CLIPS);
    expect(edit.texts).toHaveLength(MAX_TEXTS);
    expect(edit.texts[0]?.text).toHaveLength(MAX_TEXT_LENGTH);
    expect(problems).toEqual([
      `only the first ${MAX_CLIPS} clips are kept`,
      `only the first ${MAX_TEXTS} texts are kept`,
      `text 1 cut to ${MAX_TEXT_LENGTH} characters`,
    ]);
  });

  it.each([undefined, null, "x", {}, { videoPath: "talk.mp4" }, { videoPath: "/v/a.png" }])("refuses %j for its path", (args) => {
    const read = readVideoEdit(args);
    expect(read.ok).toBe(false);
    expect(read.ok ? "" : read.message).toMatch(/videoPath|video the Canvas can play/);
  });

  it("refuses an edit with no clip it can play, and says why", () => {
    const read = readVideoEdit({ videoPath: PATH, clips: [{ start: 2, end: 1 }] });
    expect(read).toEqual({
      ok: false,
      message:
        "No usable clip (clip 1 dropped: it ends at 1 s, not after its start at 2 s). Give at least one {start, end} in seconds of the source, or leave clips out for the whole video.",
    });
  });

  it("writes an edit it reads back unchanged, for any input", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seed).forEach((seed) => {
      const read = readVideoEdit(generatedArguments(seed));
      if (!read.ok) return;
      expect(isVideoEdit(read.edit), `seed ${seed}`).toBe(true);
      read.edit.clips.forEach((clip) => expect(clip.end > clip.start && clip.speed >= MIN_SPEED && clip.speed <= MAX_SPEED, `seed ${seed}`).toBe(true));
      read.edit.texts.forEach((text) => expect(text.end > text.start && text.text.length <= MAX_TEXT_LENGTH, `seed ${seed}`).toBe(true));
    });
  });
});

describe("a text cut to the limit", () => {
  it("reads to a document the stored-format guard accepts when the cut ends on spaces", () => {
    [SPACE_AT_CUT, SPACES_AT_CUT].forEach((text) => {
      const { edit, problems } = editOf(readVideoEdit({ videoPath: PATH, clips: [{ start: 0, end: 1 }], texts: [{ text, start: 0, end: 1 }] }));
      expect(edit.texts[0]?.text).toBe("a".repeat(text === SPACE_AT_CUT ? MAX_TEXT_LENGTH - 1 : MAX_TEXT_LENGTH - 3));
      expect(problems).toEqual([`text 1 cut to ${MAX_TEXT_LENGTH} characters`]);
      expect(isVideoEdit(edit)).toBe(true);
    });
  });
});

describe("isVideoEdit", () => {
  it("accepts only an edit as the reader writes it", () => {
    const stored = { videoPath: PATH, clips: [{ start: 0, end: 1, speed: 1 }], texts: [] };
    expect(isVideoEdit(stored)).toBe(true);
    expect(isVideoEdit({ ...stored, clips: [{ start: 0, end: 1 }] })).toBe(false);
    expect(isVideoEdit({ ...stored, clips: [] })).toBe(false);
    expect(isVideoEdit({ ...stored, extra: 1 })).toBe(false);
    expect(isVideoEdit([stored])).toBe(false);
  });
});

// #3840: leaving clips out asks for the whole video; the server stands one clip in for it, and the
// card gives that clip the length its player reads.
describe("the whole video", () => {
  const PATH_W = "/v/talk.mp4";

  it("reads a call without clips as the whole video, and only that call", () => {
    expect(readVideoEdit({ videoPath: PATH_W })).toEqual({ ok: true, edit: { videoPath: PATH_W, clips: [WHOLE_VIDEO_CLIP], texts: [] }, problems: [] });
    expect(readVideoEdit({ videoPath: PATH_W, clips: [] }).ok).toBe(false);
    expect(readVideoEdit({ videoPath: PATH_W, clips: null }).ok).toBe(false);
  });

  it("stands in a clip a stored edit reads back unchanged", () => {
    expect(WHOLE_VIDEO_CLIP).toEqual({ start: 0, end: MAX_TIME_S, speed: 1 });
    expect(isVideoEdit({ videoPath: PATH_W, clips: [WHOLE_VIDEO_CLIP], texts: [] })).toBe(true);
  });

  const edit = { videoPath: PATH_W, clips: [WHOLE_VIDEO_CLIP], texts: [{ text: "Hi", start: 0, end: 1, position: "bottom" as const }] };

  it("gives the one clip the length the player read, keeping the texts", () => {
    expect(withWholeVideo(edit, 42.5)).toEqual({ ...edit, clips: [{ start: 0, end: 42.5, speed: 1 }] });
  });

  it("holds a length past the limit at the limit", () => {
    expect(withWholeVideo(edit, MAX_TIME_S * 2)?.clips).toEqual([WHOLE_VIDEO_CLIP]);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("answers null for %s, which is no length", (duration_s) => {
    expect(withWholeVideo(edit, duration_s)).toBeNull();
  });

  it("settles only the stand-in, keeping the texts", () => {
    expect(settledWholeVideo(edit, 42.5)).toEqual({ ...edit, clips: [{ start: 0, end: 42.5, speed: 1 }] });
  });

  it.each([
    ["already measured", [{ start: 0, end: 42.5, speed: 1 }]],
    ["the user's own clip", [{ start: 5, end: 9, speed: 1 }]],
    ["the stand-in at another speed", [{ ...WHOLE_VIDEO_CLIP, speed: 2 }]],
    ["the stand-in split in two", [WHOLE_VIDEO_CLIP, WHOLE_VIDEO_CLIP]],
  ])("leaves clips that are not the stand-in: %s", (_name, clips) => {
    expect(settledWholeVideo({ ...edit, clips }, 42.5)).toBeNull();
  });

  it("settles nothing without a length", () => {
    expect(settledWholeVideo(edit, Number.NaN)).toBeNull();
  });
});
