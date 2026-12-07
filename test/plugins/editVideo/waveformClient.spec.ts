import { beforeEach, describe, expect, it, vi } from "vitest";
import { PEAKS_PER_SECOND, WAVEFORM_ROUTE } from "../../../plugins/editVideo/waveform";

const answers: (() => Promise<Response>)[] = [];
const asked: string[] = [];
vi.mock("../../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: (url: string) => {
    asked.push(url);
    const next = answers.shift();
    return next ? next() : Promise.reject(new Error("no answer queued"));
  },
}));
const { fetchWaveform } = await import("../../../plugins/editVideo/waveformClient");

const json = (status: number, body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
const waveform = { peaksPerSecond: PEAKS_PER_SECOND, peaks: [0, 100] };

beforeEach(() => {
  answers.length = 0;
  asked.length = 0;
});

describe("fetchWaveform", () => {
  it("asks for the video by its path", async () => {
    answers.push(json(200, waveform));
    await fetchWaveform("/v/a b.mp4");
    expect(asked).toEqual([`${WAVEFORM_ROUTE}?videoPath=%2Fv%2Fa+b.mp4`]);
  });

  it("takes a waveform", async () => {
    answers.push(json(200, waveform));
    expect(await fetchWaveform("/v/a.mp4")).toEqual({ state: "ready", waveform });
  });

  it("waits while the server is decoding", async () => {
    answers.push(json(202, { state: "working" }));
    expect(await fetchWaveform("/v/a.mp4")).toEqual({ state: "working" });
  });

  it.each([
    ["a refusal", json(400, { error: "no" })],
    ["no ffmpeg", json(503, { error: "this machine has no ffmpeg" })],
    ["a failed decode", json(422, { error: "no audio" })],
    ["something that is not a waveform", json(200, { peaksPerSecond: PEAKS_PER_SECOND, peaks: [500] })],
    ["a body that is not JSON", () => Promise.resolve(new Response("<html>", { status: 200 }))],
    ["no server", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("reads %s as no waveform", async (_name, answer) => {
    answers.push(answer);
    expect(await fetchWaveform("/v/a.mp4")).toEqual({ state: "none" });
  });
});
