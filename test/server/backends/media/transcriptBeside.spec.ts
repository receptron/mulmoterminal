// @vitest-environment node
import path from "node:path";
import { describe, it, expect } from "vitest";
import { buildOutputPaths } from "mulmorecast";
import { isFixableTranscript, transcriptBeside } from "../../../../plugins/editVideo/transcriptBeside";
import { seededRandom } from "../../../helpers/seededRandom";

const SEED = 20261206;
const CASES = 2000;
const PIECES = ["talk", "a.b", ".hidden", "x", "動画", "two words", "v1.2", "mp4", "a..b"];
const EXTENSIONS = ["", ".mp4", ".MOV", ".tar.gz", "."];

describe("transcriptBeside", () => {
  it("is where mulmorecast keeps the transcript, for generated video paths on this platform", () => {
    const { below, pick } = seededRandom(SEED);
    Array.from({ length: CASES }, () => {
      const dirs = Array.from({ length: 1 + below(3) }, () => pick(PIECES));
      return path.join(path.resolve(path.sep), ...dirs, `${pick(PIECES)}${pick(EXTENSIONS)}`);
    }).forEach((video) => {
      const expected = buildOutputPaths(video, path.dirname(video)).transcript;
      expect(transcriptBeside(video), video).toBe(expected);
    });
  });

  it("has no answer for a path with no folder or no name", () => {
    expect(transcriptBeside("talk.mp4")).toBeNull();
    expect(transcriptBeside("")).toBeNull();
  });
});

describe("isFixableTranscript", () => {
  it("is true only for the transcript beside the video", () => {
    expect(isFixableTranscript("/v/talk.mp4", "/v/talk.transcript.json")).toBe(true);
    expect(isFixableTranscript("/v/talk.mp4", "/elsewhere/talk.transcript.json")).toBe(false);
    expect(isFixableTranscript("/v/talk.mp4", "/v/other.transcript.json")).toBe(false);
    expect(isFixableTranscript(null, "/v/talk.transcript.json")).toBe(false);
    expect(isFixableTranscript("/v/talk.mp4", undefined)).toBe(false);
  });
});
