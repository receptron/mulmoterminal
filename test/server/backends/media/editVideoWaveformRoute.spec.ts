// @vitest-environment node
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, describe, expect, it } from "vitest";
import {
  createWaveforms,
  mountEditVideoWaveformRoute,
  waveformPathOf,
  type CacheWriter,
  type WaveformDecoder,
} from "../../../../server/backends/media/editVideoWaveform";
import { PEAKS_PER_SECOND, WAVEFORM_ROUTE } from "../../../../plugins/editVideo/waveform";
import { routeCall } from "../../../helpers/routeCall";

const dir = mkdtempSync(path.join(tmpdir(), "edit-video-waveform-"));
afterAll(() => {
  chmodSync(dir, 0o755);
  rmSync(dir, { recursive: true, force: true });
});

interface FakeDecoder extends WaveformDecoder {
  calls: string[];
  /** Finishes a decode still waiting (the longest-waiting by default), with these peaks or this error. */
  settle: (outcome: number[] | Error, which?: number) => Promise<void>;
}

function fakeDecoder(available = true): FakeDecoder {
  const waiting: { resolve: (peaks: number[]) => void; reject: (error: Error) => void }[] = [];
  const calls: string[] = [];
  return {
    calls,
    available: () => available,
    decode: (videoPath) => {
      calls.push(videoPath);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    settle: async (outcome, which = 0) => {
      const next = waiting.splice(which, 1)[0];
      if (outcome instanceof Error) next?.reject(outcome);
      else next?.resolve(outcome);
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
  };
}

function serve(decoder: WaveformDecoder) {
  const app = express();
  mountEditVideoWaveformRoute(app, decoder);
  const call = routeCall(app);
  return (videoPath: string) => call(`${WAVEFORM_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`);
}

const videoIn = (folder: string, name = "talk.mp4") => {
  mkdirSync(folder, { recursive: true });
  const video = path.join(folder, name);
  writeFileSync(video, "not really a video");
  return video;
};

describe("GET the waveform", () => {
  it("refuses a path that is not an absolute path to a file", async () => {
    const get = serve(fakeDecoder());
    expect((await get("talk.mp4")).status).toBe(400);
    expect((await get(path.join(dir, "missing.mp4"))).status).toBe(400);
    expect((await get(dir)).status).toBe(400);
    const notVideo = path.join(dir, "notes.txt");
    writeFileSync(notVideo, "a file that is not a video");
    expect((await get(notVideo)).status).toBe(400);
  });

  it("starts one decode, answers 202 while it runs, then the waveform, kept beside the video", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const video = videoIn(path.join(dir, "first"));
    expect((await get(video)).status).toBe(202);
    expect((await get(video)).body).toEqual({ state: "working" });
    expect(decoder.calls).toHaveLength(1);
    await decoder.settle([0, 40, 100]);
    const ready = await get(video);
    expect(ready.status).toBe(200);
    expect(ready.body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [0, 40, 100] });
    expect(JSON.parse(readFileSync(path.join(dir, "first", "talk.mp4.waveform.json"), "utf8")).peaks).toEqual([0, 40, 100]);
  });

  it("answers from the file beside the video without decoding, also on a server started later", async () => {
    const video = videoIn(path.join(dir, "cached"));
    const first = fakeDecoder();
    const getFirst = serve(first);
    await getFirst(video);
    await first.settle([7]);
    const later = fakeDecoder();
    expect((await serve(later)(video)).body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [7] });
    expect(later.calls).toEqual([]);
  });

  it("decodes again when the video changed since", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const video = videoIn(path.join(dir, "changed"));
    await get(video);
    await decoder.settle([1]);
    writeFileSync(video, "a different video, longer");
    utimesSync(video, new Date(), new Date(Date.now() + 5000));
    expect((await get(video)).status).toBe(202);
    await decoder.settle([2]);
    expect((await get(video)).body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [2] });
  });

  it("says a failed decode once, then tries again", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const video = videoIn(path.join(dir, "silent"));
    await get(video);
    await decoder.settle(new Error("Output file does not contain any stream"));
    const failed = await get(video);
    expect(failed.status).toBe(422);
    expect(failed.body.error).toContain("does not contain any stream");
    expect((await get(video)).status).toBe(202);
    expect(decoder.calls).toHaveLength(2);
  });

  it("forgets a failure once the video changes, and decodes the new one", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const video = videoIn(path.join(dir, "fixed"));
    await get(video);
    await decoder.settle(new Error("broken file"));
    writeFileSync(video, "the same video, repaired");
    expect((await get(video)).status).toBe(202);
    expect(decoder.calls).toHaveLength(2);
  });

  it("keeps the newer video's waveform when the decode of the older one finishes last", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const video = videoIn(path.join(dir, "raced"));
    await get(video);
    writeFileSync(video, "a different video, longer");
    expect((await get(video)).status).toBe(202);
    expect(decoder.calls).toHaveLength(2);
    await decoder.settle([2], 1);
    await decoder.settle([1], 0);
    expect((await get(video)).body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [2] });
    expect(JSON.parse(readFileSync(waveformPathOf(video), "utf8")).peaks).toEqual([2]);
  });

  it("lands the newer video's cache last, even when it is decoded while the older one is still being written", async () => {
    const decoder = fakeDecoder();
    const written: number[][] = [];
    const firstWrite: { release: () => void } = { release: () => undefined };
    const held = new Promise<void>((resolve) => (firstWrite.release = resolve));
    const write: CacheWriter = async (_videoPath, cache) => {
      if (written.length === 0 && cache.peaks[0] === 1) await held;
      written.push(cache.peaks);
    };
    const waveforms = createWaveforms(decoder, write);
    const video = realpathSync(videoIn(path.join(dir, "slowwrite")));
    await waveforms.answer(video);
    await decoder.settle([1]);
    writeFileSync(video, "a different video, longer");
    expect((await waveforms.answer(video)).status).toBe(202);
    await decoder.settle([2]);
    firstWrite.release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(written).toEqual([[1], [2]]);
  });

  it("keeps two videos of one name and different extensions apart, decoded at the same time", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const folder = path.join(dir, "stems");
    const mp4 = videoIn(folder, "clip.mp4");
    const mov = videoIn(folder, "clip.mov");
    const same = new Date("2026-01-01T00:00:00Z");
    [mp4, mov].forEach((video) => utimesSync(video, same, same));
    expect((await get(mp4)).status).toBe(202);
    expect((await get(mov)).status).toBe(202);
    await decoder.settle([4]);
    await decoder.settle([6]);
    expect((await get(mp4)).body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [4] });
    expect((await get(mov)).body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [6] });
    expect(decoder.calls).toHaveLength(2);
    expect([mp4, mov].map((video) => existsSync(waveformPathOf(video)))).toEqual([true, true]);
  });

  it("refuses a cache renamed to another video's name", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const folder = path.join(dir, "moved");
    const first = videoIn(folder, "one.mp4");
    const second = videoIn(folder, "two.mp4");
    const same = new Date("2026-01-01T00:00:00Z");
    [first, second].forEach((video) => utimesSync(video, same, same));
    await get(first);
    await decoder.settle([4]);
    writeFileSync(waveformPathOf(second), readFileSync(waveformPathOf(first)));
    expect((await get(second)).status).toBe(202);
  });

  it("keeps a video's waveform when its folder is moved, with no new decode", async () => {
    const decoder = fakeDecoder();
    const get = serve(decoder);
    const before = path.join(dir, "before-move");
    const video = videoIn(before);
    await get(video);
    await decoder.settle([8]);
    const after = path.join(dir, "after-move");
    renameSync(before, after);
    const answered = await get(path.join(after, "talk.mp4"));
    expect(answered.body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [8] });
    expect(decoder.calls).toHaveLength(1);
  });

  it("answers 503 without ffmpeg, and still serves a waveform already kept", async () => {
    const video = videoIn(path.join(dir, "noffmpeg"));
    const missing = await serve(fakeDecoder(false))(video);
    expect(missing.status).toBe(503);
    expect(missing.body.error).toContain("ffmpeg");
    const decoder = fakeDecoder();
    await serve(decoder)(video);
    await decoder.settle([3]);
    expect((await serve(fakeDecoder(false))(video)).status).toBe(200);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "keeps the waveform in memory when the folder cannot be written, and leaves nothing there",
    async () => {
      const decoder = fakeDecoder();
      const get = serve(decoder);
      const folder = path.join(dir, "readonly");
      const video = videoIn(folder);
      chmodSync(folder, 0o555);
      try {
        await get(video);
        await decoder.settle([9]);
        expect((await get(video)).body).toEqual({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [9] });
        expect(existsSync(waveformPathOf(video))).toBe(false);
      } finally {
        chmodSync(folder, 0o755);
      }
    },
  );

  it("names the file after the whole file name of the video, beside it", () => {
    expect(waveformPathOf(path.join("/v", "talk.final.mp4"))).toBe(path.join("/v", "talk.final.mp4.waveform.json"));
  });
});
