// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Transcript } from "mulmorecast";
import { burnAgain, captionFilesOf, captionsFor, type CaptionTools, type RenderedEdit } from "../../../../server/backends/media/editVideoCaptions";

const dir = path.join(path.sep, "v");
const edit: RenderedEdit = {
  sourcePath: path.join(dir, "talk.mp4"),
  editedPath: path.join(dir, "talk.edited.mp4"),
  segments: [{ source: { first: 30, last: 59 }, speed: 1, outputFrames: 30 }],
  frameRate: { numerator: 30, denominator: 1 },
};
const transcript: Transcript = {
  language: "en",
  segments: [
    { start_s: 0, end_s: 0.5, text: "gone", words: [{ start_s: 0, end_s: 0.5, text: "gone", probability: 1 }] },
    { start_s: 1.2, end_s: 1.6, text: "kept", words: [{ start_s: 1.2, end_s: 1.6, text: "kept", probability: 1 }] },
  ],
};
const made = { videoPath: path.join(dir, "talk.edited.captioned.mp4"), srtPath: path.join(dir, "talk.edited.srt") };

interface Recorded extends CaptionTools {
  read: string[];
  written: { path: string; transcript: Transcript }[];
  captioned: string[];
  removed: string[][];
}

function tools(overrides: Partial<CaptionTools> = {}): Recorded {
  const recorded: Recorded = {
    read: [],
    written: [],
    captioned: [],
    removed: [],
    missingCommands: () => [],
    readTranscript: (transcriptPath) => {
      recorded.read.push(transcriptPath);
      return Promise.resolve(transcript);
    },
    writeTranscript: (transcriptPath, written) => {
      recorded.written.push({ path: transcriptPath, transcript: written });
      return Promise.resolve();
    },
    removeFiles: (filePaths) => {
      recorded.removed.push([...filePaths]);
      return Promise.resolve();
    },
    makeCaptions: (videoPath) => {
      recorded.captioned.push(videoPath);
      return Promise.resolve(made);
    },
    ...overrides,
  };
  return recorded;
}

const live = () => new AbortController().signal;

describe("captionsFor", () => {
  it("moves the source transcript onto the edited clock beside the edited video, then captions that video", async () => {
    const recorded = tools();
    expect(await captionsFor(edit, live(), recorded)).toEqual({ state: "done", ...made });
    expect(recorded.read).toEqual([path.join(dir, "talk.transcript.json")]);
    expect(recorded.written.map((each) => each.path)).toEqual([path.join(dir, "talk.edited.transcript.json")]);
    const segments = recorded.written[0]?.transcript.segments ?? [];
    expect(segments.map((segment) => segment.text)).toEqual(["kept"]);
    expect(segments[0]?.start_s).toBeCloseTo(0.2, 9);
    expect(recorded.captioned).toEqual([edit.editedPath]);
  });

  it("times the words by the render's own frame rate", async () => {
    const recorded = tools();
    await captionsFor({ ...edit, frameRate: { numerator: 30000, denominator: 1001 } }, live(), recorded);
    // Frame 30 starts at 1.001 s at 29.97 fps, so the word at 1.2 s lands 0.199 s in, not 0.2.
    expect(recorded.written[0]?.transcript.segments[0]?.start_s).toBeCloseTo(0.199, 9);
  });

  it("moves it onto an edit that plays a part again, faster, before an earlier one", async () => {
    const recorded = tools();
    const retimed: RenderedEdit = {
      ...edit,
      segments: [
        { source: { first: 30, last: 59 }, speed: 2, outputFrames: 15 },
        { source: { first: 0, last: 29 }, speed: 1, outputFrames: 30 },
        { source: { first: 30, last: 59 }, speed: 1, outputFrames: 30 },
      ],
    };
    expect(await captionsFor(retimed, live(), recorded)).toEqual({ state: "done", ...made });
    const segments = recorded.written[0]?.transcript.segments ?? [];
    expect(segments.map((segment) => segment.text)).toEqual(["kept", "gone", "kept"]);
    expect(segments.map((segment) => [segment.start_s, segment.end_s])).toEqual([
      [expect.closeTo(0.1, 9), expect.closeTo(0.3, 9)],
      [expect.closeTo(0.5, 9), expect.closeTo(1, 9)],
      [expect.closeTo(1.7, 9), expect.closeTo(2.1, 9)],
    ]);
  });

  it("says what is missing without reading or writing when claude is not here", async () => {
    const recorded = tools({ missingCommands: () => ["claude"] });
    expect(await captionsFor(edit, live(), recorded)).toEqual({ state: "unavailable", missing: ["claude"] });
    expect([recorded.read, recorded.written, recorded.captioned]).toEqual([[], [], []]);
  });

  const captionFiles = ["talk.edited.transcript.json", "talk.edited.srt", "talk.edited.captioned.mp4"].map((name) => path.join(dir, name));

  it("names the files a caption run writes beside the edited video, keeping the words so a hand fix survives", () => {
    expect(captionFilesOf(edit.editedPath)).toEqual(captionFiles);
  });

  it("removes an earlier render's caption files first, whatever becomes of these captions", async () => {
    const cases: Partial<CaptionTools>[] = [{}, { missingCommands: () => ["claude"] }, { readTranscript: () => Promise.resolve(null) }];
    const removedFirst = await Promise.all(
      cases.map(async (override) => {
        const recorded = tools(override);
        await captionsFor(edit, live(), recorded);
        return recorded.removed;
      }),
    );
    expect(removedFirst).toEqual([[captionFiles], [captionFiles], [captionFiles]]);
  });

  it("removes what a failed or cancelled run half made", async () => {
    const abort = new AbortController();
    const cancelling = tools({
      makeCaptions: () => {
        abort.abort();
        return Promise.reject(new Error("ffmpeg failed: killed"));
      },
    });
    expect(await captionsFor(edit, abort.signal, cancelling)).toEqual({ state: "cancelled" });
    expect(cancelling.removed).toEqual([captionFiles, captionFiles]);
    const failing = tools({ makeCaptions: () => Promise.reject(new Error("claude failed: limit")) });
    expect(await captionsFor(edit, live(), failing)).toEqual({ state: "failed", error: "claude failed: limit" });
    expect(failing.removed).toEqual([captionFiles, captionFiles]);
  });

  it("fails without captioning when an earlier render's files cannot be removed, and keeps the first reason", async () => {
    const recorded = tools({ removeFiles: () => Promise.reject(new Error("EACCES: talk.edited.srt")) });
    expect(await captionsFor(edit, live(), recorded)).toEqual({ state: "failed", error: "EACCES: talk.edited.srt" });
    expect([recorded.read, recorded.captioned]).toEqual([[], []]);
  });

  it("says there is no transcript, and writes nothing", async () => {
    const recorded = tools({ readTranscript: () => Promise.resolve(null) });
    expect(await captionsFor(edit, live(), recorded)).toEqual({ state: "noTranscript" });
    expect([recorded.written, recorded.captioned]).toEqual([[], []]);
  });

  it("says why it failed, briefly, for an unreadable transcript or a failed caption run", async () => {
    const unreadable = await captionsFor(edit, live(), tools({ readTranscript: () => Promise.reject(new Error("could not read talk.transcript.json")) }));
    expect(unreadable).toEqual({ state: "failed", error: "could not read talk.transcript.json" });
    const failed = await captionsFor(edit, live(), tools({ makeCaptions: () => Promise.reject(new Error(`claude failed: ${"x".repeat(5000)}`)) }));
    expect(failed.state === "failed" && failed.error.length).toBeLessThan(1100);
  });

  it("says it was stopped, not that it failed, when cancelled while captioning", async () => {
    const abort = new AbortController();
    const outcome = await captionsFor(
      edit,
      abort.signal,
      tools({
        makeCaptions: () => {
          abort.abort();
          return Promise.reject(new Error("ffmpeg failed: killed"));
        },
      }),
    );
    expect(outcome).toEqual({ state: "cancelled" });
  });

  it("does not start captioning once cancelled", async () => {
    const abort = new AbortController();
    const recorded = tools({
      writeTranscript: () => {
        abort.abort();
        return Promise.resolve();
      },
    });
    expect(await captionsFor(edit, abort.signal, recorded)).toEqual({ state: "cancelled" });
    expect(recorded.captioned).toEqual([]);
  });
});

describe("burnAgain", () => {
  const burned = ["talk.edited.srt", "talk.edited.captioned.mp4"].map((name) => path.join(dir, name));

  it("burns the saved words again, removing only the srt and the copy first: never the words or the transcript", async () => {
    const recorded = tools();
    expect(await burnAgain(edit.editedPath, live(), recorded)).toEqual({ state: "done", ...made });
    expect(recorded.removed).toEqual([burned]);
    expect(recorded.captioned).toEqual([edit.editedPath]);
    expect([recorded.read, recorded.written]).toEqual([[], []]);
  });

  it("removes what a failed burn half made, saying why", async () => {
    const recorded = tools({ makeCaptions: () => Promise.reject(new Error("ffmpeg failed: no font")) });
    expect(await burnAgain(edit.editedPath, live(), recorded)).toEqual({ state: "failed", error: "ffmpeg failed: no font" });
    expect(recorded.removed).toEqual([burned, burned]);
  });

  it("does not burn once cancelled, and says it was stopped", async () => {
    const abort = new AbortController();
    abort.abort();
    const recorded = tools();
    expect(await burnAgain(edit.editedPath, abort.signal, recorded)).toEqual({ state: "cancelled" });
    expect(recorded.captioned).toEqual([]);
  });
});
