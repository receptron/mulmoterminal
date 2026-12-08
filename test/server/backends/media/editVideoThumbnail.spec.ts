// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const steps: string[] = [];
const toFix: { now: { catchLine: string; madeFrom: string; maxChars: number; path: string } | undefined } = { now: undefined };
vi.mock("mulmorecast", () => ({
  buildOutputPaths: (videoPath: string) => ({ video: videoPath.replace(/\.mp4$/u, ".edited.mp4") }),
  builtinToolkit: () => ({}),
  saveCatchLineFix: (target: { editedVideoPath: string }, fix: { madeFrom: string; catchLine: string }) => {
    steps.push(`save ${fix.catchLine} from ${fix.madeFrom} for ${target.editedVideoPath}`);
    return Promise.resolve({ path: "p", saved: "s" });
  },
  makeThumbnailFor: (request: { inputPath: string; regenerate?: boolean; faces?: string }) => {
    steps.push(`make ${request.inputPath} regenerate=${String(request.regenerate)} faces=${String(request.faces)}`);
    return Promise.resolve({ thumbnail: { catchLine: "drawn" }, thumbnailPath: "/v/talk.edited.thumbnail.jpg" });
  },
  readCatchLineToFix: () => Promise.resolve(toFix.now),
}));
const installed = { commands: ["claude", "ffmpeg", "ffprobe"] };
vi.mock("../../../../server/infra/process/has-binary", () => ({ hasBinary: (command: string) => installed.commands.includes(command) }));
const { THUMBNAIL_TOOLS } = await import("../../../../server/backends/media/editVideoThumbnail");

const signal = () => new AbortController().signal;

beforeEach(() => {
  steps.length = 0;
  installed.commands = ["claude", "ffmpeg", "ffprobe"];
  toFix.now = { catchLine: "drawn", madeFrom: "m2", maxChars: 20, path: "/v/talk.edited.thumbnail.json" };
});

describe("the thumbnail tool", () => {
  it("makes it with no face search and answers what it drew with what a fix needs", async () => {
    expect(await THUMBNAIL_TOOLS.make("/v/talk.mp4", signal())).toEqual({
      thumbnailPath: "/v/talk.edited.thumbnail.jpg",
      catchLine: "drawn",
      madeFrom: "m2",
      maxChars: 20,
    });
    expect(steps).toEqual(["make /v/talk.edited.mp4 regenerate=false faces=none"]);
  });

  it("saves a fixed line before it draws, so the drawing uses it", async () => {
    await THUMBNAIL_TOOLS.make("/v/talk.mp4", signal(), { catchLine: { madeFrom: "m1", catchLine: "直した" } });
    expect(steps).toEqual(["save 直した from m1 for /v/talk.edited.mp4", "make /v/talk.edited.mp4 regenerate=false faces=none"]);
  });

  it("asks for a new line when told to", async () => {
    await THUMBNAIL_TOOLS.make("/v/talk.mp4", signal(), { regenerate: true });
    expect(steps).toEqual(["make /v/talk.edited.mp4 regenerate=true faces=none"]);
  });

  it("does not draw once stopped after the save", async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(THUMBNAIL_TOOLS.make("/v/talk.mp4", abort.signal, { catchLine: { madeFrom: "m1", catchLine: "直した" } })).rejects.toThrow();
    expect(steps).toEqual(["save 直した from m1 for /v/talk.edited.mp4"]);
  });

  it("fails when mulmorecast kept no line beside the picture to fix", async () => {
    toFix.now = undefined;
    await expect(THUMBNAIL_TOOLS.make("/v/talk.mp4", signal())).rejects.toThrow(/no catch line/u);
  });

  it("needs claude to write a line, but not to draw a fixed one", () => {
    installed.commands = ["ffmpeg", "ffprobe"];
    expect(THUMBNAIL_TOOLS.missingCommands()).toEqual(["claude"]);
    expect(THUMBNAIL_TOOLS.missingCommands({})).toEqual(["claude"]);
    expect(THUMBNAIL_TOOLS.missingCommands({ regenerate: true })).toEqual(["claude"]);
    expect(THUMBNAIL_TOOLS.missingCommands({ catchLine: { madeFrom: "m1", catchLine: "直した" } })).toEqual([]);
    installed.commands = [];
    expect(THUMBNAIL_TOOLS.missingCommands({ catchLine: { madeFrom: "m1", catchLine: "直した" } })).toEqual(["ffmpeg", "ffprobe"]);
  });
});
