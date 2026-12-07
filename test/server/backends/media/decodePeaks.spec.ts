// @vitest-environment node
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { decodePeaks, type LaunchDecoder } from "../../../../server/backends/media/editVideoWaveform";

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly killed: NodeJS.Signals[] = [];
  kill(signal: NodeJS.Signals): boolean {
    this.killed.push(signal);
    return true;
  }
}

function fakeFfmpeg() {
  const child = new FakeChild();
  const started: string[][] = [];
  const launch: LaunchDecoder = (command, args) => {
    started.push([command, ...args]);
    return child;
  };
  return { child, launch, started };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const fullScale = Buffer.from([0xff, 0x7f]);

describe("decodePeaks", () => {
  it("asks ffmpeg for the audio alone, mono, as raw samples on stdout, with the video as one argument", async () => {
    const { child, launch, started } = fakeFfmpeg();
    const decoding = decodePeaks("/usr/bin/ffmpeg", "/v/a -b.mp4", launch);
    child.emit("close", 0, null);
    await decoding;
    expect(started[0]).toEqual(["/usr/bin/ffmpeg", "-nostdin", "-v", "error", "-i", "/v/a -b.mp4", "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"]);
  });

  it("gives the peaks of what came out once ffmpeg exits cleanly", async () => {
    const { child, launch } = fakeFfmpeg();
    const decoding = decodePeaks("ffmpeg", "/v/a.mp4", launch);
    child.stdout.write(fullScale);
    await flush();
    child.emit("close", 0, null);
    expect(await decoding).toEqual([100]);
  });

  it("fails with ffmpeg's own message when it exits with an error", async () => {
    const { child, launch } = fakeFfmpeg();
    const decoding = decodePeaks("ffmpeg", "/v/a.mp4", launch);
    child.stderr.write("Output file does not contain any stream\n");
    await flush();
    child.emit("close", 234, null);
    await expect(decoding).rejects.toThrow(/exit 234.*does not contain any stream/u);
  });

  it.each(["stdout", "stderr"] as const)("fails, and stops ffmpeg, when its %s pipe breaks", async (pipe) => {
    const { child, launch } = fakeFfmpeg();
    const decoding = decodePeaks("ffmpeg", "/v/a.mp4", launch);
    child[pipe].emit("error", new Error("EPIPE"));
    await expect(decoding).rejects.toThrow("EPIPE");
    child.emit("close", null, "SIGKILL");
    expect(child.killed).toEqual(["SIGKILL"]);
  });

  it("fails when ffmpeg cannot be started, and settles once whatever follows", async () => {
    const { child, launch } = fakeFfmpeg();
    const decoding = decodePeaks("ffmpeg", "/v/a.mp4", launch);
    child.emit("error", new Error("spawn EACCES"));
    child.emit("close", 0, null);
    await expect(decoding).rejects.toThrow("spawn EACCES");
  });
});
