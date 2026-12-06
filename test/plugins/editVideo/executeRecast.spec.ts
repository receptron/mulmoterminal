import { describe, it, expect, vi } from "vitest";
import type { Transcript } from "mulmorecast";
import { MAX_ERROR_TEXT_LENGTH, errorText, executeEditVideo, type RecastTools } from "../../../plugins/editVideo/execute";
import { isVideoEditData } from "../../../plugins/editVideo/editData";

const TRANSCRIPT: Transcript = { language: "ja", segments: [{ start_s: 1, end_s: 2, text: "えー、今日は", words: [] }] };
const CUT = {
  clips: [
    { start: 1, end: 2, speed: 1 },
    { start: 3, end: 5, speed: 1 },
  ],
  sourceDuration_s: 10,
  fillerCuts: 2,
};
const COMMAND = "'node' 'cli.js' transcribe '/v/talk.mp4' '/v'";

function toolsWith(overrides: Partial<RecastTools> = {}) {
  return {
    readTranscript: vi.fn(() => Promise.resolve(TRANSCRIPT)),
    autoCut: vi.fn(() => Promise.resolve(CUT)),
    transcribeCommand: vi.fn(() => COMMAND),
    ...overrides,
  } satisfies RecastTools;
}

const base = { videoPath: "/v/talk.mp4", clips: [{ start: 0, end: 9 }] };

describe("executeEditVideo", () => {
  it("is the plain card when neither a transcript nor an auto-cut is asked for, and says how to transcribe", async () => {
    const tools = toolsWith();
    const result = await executeEditVideo(base, tools);
    expect(result.data).toEqual({ videoPath: "/v/talk.mp4", clips: [{ start: 0, end: 9, speed: 1 }], texts: [] });
    expect(result.instructions).toContain(COMMAND);
    expect(tools.readTranscript).not.toHaveBeenCalled();
    expect(tools.autoCut).not.toHaveBeenCalled();
  });

  it("carries the transcript's lines and path to the card, and stops offering to transcribe", async () => {
    const tools = toolsWith();
    const result = await executeEditVideo({ ...base, transcriptPath: " /v/talk.transcript.json " }, tools);
    expect(tools.readTranscript).toHaveBeenCalledWith("/v/talk.transcript.json");
    expect(result.data).toMatchObject({ transcriptPath: "/v/talk.transcript.json", transcript: [{ start: 1, end: 2, text: "えー、今日は" }] });
    expect(result.jsonData).toEqual(result.data);
    expect(isVideoEditData(result.data)).toBe(true);
    expect(result.instructions).not.toContain(COMMAND);
  });

  it("replaces the clips with the auto-cut, made with the transcript, and says what it kept", async () => {
    const tools = toolsWith();
    const result = await executeEditVideo({ ...base, transcriptPath: "/v/talk.transcript.json", autoCut: true }, tools);
    expect(tools.autoCut).toHaveBeenCalledWith("/v/talk.mp4", TRANSCRIPT);
    expect(result.data?.clips).toEqual(CUT.clips);
    expect(result.message).toContain("Auto-cut by mulmorecast: 2 parts kept, 0:03.0 of 0:10.0, 2 filler words among the cuts.");
  });

  it("auto-cuts on silence alone with no transcript, and leaves out a filler count of zero", async () => {
    const tools = toolsWith({ autoCut: vi.fn(() => Promise.resolve({ ...CUT, fillerCuts: 0 })) });
    const result = await executeEditVideo({ videoPath: "/v/talk.mp4", autoCut: true }, tools);
    expect(tools.autoCut).toHaveBeenCalledWith("/v/talk.mp4", undefined);
    expect(result.data?.wholeVideo).toBeUndefined();
    expect(result.message).toContain("2 parts kept, 0:03.0 of 0:10.0.");
  });

  it("still draws the card from the call when the auto-cut or the transcript fails, and says why", async () => {
    const tools = toolsWith({
      readTranscript: vi.fn(() => Promise.reject(new Error("ENOENT"))),
      autoCut: vi.fn(() => Promise.reject(new Error("spawn ffmpeg ENOENT"))),
    });
    const result = await executeEditVideo({ ...base, transcriptPath: "/v/none.json", autoCut: true }, tools);
    expect(result.data?.clips).toEqual([{ start: 0, end: 9, speed: 1 }]);
    expect(result.data?.transcript).toBeUndefined();
    expect(result.data?.transcriptPath).toBeUndefined();
    expect(result.message).toContain("the transcript at /v/none.json could not be read: ENOENT");
    expect(result.message).toContain("the auto-cut failed, so the clips given are shown: spawn ffmpeg ENOENT");
  });

  it("bounds a failure's text, keeping what failed and why", async () => {
    const stderr = ["ffmpeg failed: ffmpeg -i talk.mp4", "banner ".repeat(100_000), "talk.mp4: Invalid data found"].join("\n");
    const result = await executeEditVideo({ ...base, autoCut: true }, toolsWith({ autoCut: vi.fn(() => Promise.reject(new Error(stderr))) }));
    expect(result.message.length).toBeLessThan(MAX_ERROR_TEXT_LENGTH * 2);
    expect(result.message).toContain("ffmpeg failed: ffmpeg -i talk.mp4");
    expect(result.message).toContain("talk.mp4: Invalid data found");
  });

  it.each([
    ["", ""],
    ["short", "short"],
    ["x".repeat(MAX_ERROR_TEXT_LENGTH), "x".repeat(MAX_ERROR_TEXT_LENGTH)],
  ])("leaves a failure's text of %# as it is", (text, expected) => {
    expect(errorText(new Error(text))).toBe(expected);
  });

  it.each([MAX_ERROR_TEXT_LENGTH + 1, MAX_ERROR_TEXT_LENGTH * 10])("cuts a text of %i characters to the bound exactly", (length) => {
    const text = `${"h".repeat(length - 1)}t`;
    const bounded = errorText(text);
    expect(bounded).toHaveLength(MAX_ERROR_TEXT_LENGTH);
    expect(bounded.startsWith("h")).toBe(true);
    expect(bounded.endsWith("t")).toBe(true);
    expect(bounded).toContain(" [...] ");
  });

  it.each([undefined, null, 42, { message: "not an Error" }])("says a non-Error rejection %j as text", (value) => {
    expect(typeof errorText(value)).toBe("string");
  });

  it.each([3, "talk.transcript.json", "x".repeat(5000)])("refuses a transcriptPath of %j without reading anything", async (transcriptPath) => {
    const tools = toolsWith();
    const result = await executeEditVideo({ ...base, transcriptPath }, tools);
    expect(tools.readTranscript).not.toHaveBeenCalled();
    expect(result.message).toContain("transcriptPath must be an absolute path");
  });

  it("does nothing with mulmorecast for a path that is not a video", async () => {
    const tools = toolsWith();
    const result = await executeEditVideo({ videoPath: "/v/notes.txt", autoCut: true, transcriptPath: "/v/t.json" }, tools);
    expect(result.data).toBeUndefined();
    expect(tools.autoCut).not.toHaveBeenCalled();
    expect(tools.readTranscript).not.toHaveBeenCalled();
  });

  it("only auto-cuts for autoCut: true", async () => {
    const tools = toolsWith();
    await executeEditVideo({ ...base, autoCut: "yes" }, tools);
    expect(tools.autoCut).not.toHaveBeenCalled();
  });
});
