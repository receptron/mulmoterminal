// @vitest-environment node
import { describe, it, expect } from "vitest";
import type { Transcript } from "mulmorecast";
import { createAutoEditJobs, type AutoEditTools } from "../../../../server/backends/media/editVideoAutoEditJob";
import type { AutoEditStart } from "../../../../plugins/editVideo/autoEditStatus";

const TRANSCRIPT: Transcript = { language: "ja", segments: [{ start_s: 0, end_s: 2, text: "はい", words: [] }] };
const CUT = { clips: [{ start: 0, end: 2, speed: 1 }], sourceDuration_s: 3, fillerCuts: 1 };

interface Fake {
  tools: AutoEditTools;
  calls: string[];
}

function fake(overrides: Partial<AutoEditTools> = {}): Fake {
  const calls: string[] = [];
  const tools: AutoEditTools = {
    missingCommands: () => [],
    modelReady: () => true,
    existingTranscript: async () => null,
    transcribe: async (video, language) => {
      calls.push(`transcribe ${video} ${language}`);
      return `${video}.transcript.json`;
    },
    readTranscript: async (file) => {
      calls.push(`read ${file}`);
      return TRANSCRIPT;
    },
    autoCut: async (video, transcript) => {
      calls.push(`cut ${video} ${transcript === undefined ? "without" : "with"} transcript`);
      return CUT;
    },
    ...overrides,
  };
  return { tools, calls };
}

const request = (mode: AutoEditStart["mode"], videoPath = "/v/talk.mp4"): AutoEditStart => ({ videoPath, mode, language: "ja" });

describe("an automatic edit job", () => {
  it("transcribes, then cuts with the transcript, and brings the clips and the lines", async () => {
    const { tools, calls } = fake();
    const jobs = createAutoEditJobs(tools);
    expect(await jobs.start(request("full"))).toEqual({ state: "queued" });
    await jobs.idle();
    expect(calls).toEqual(["transcribe /v/talk.mp4 ja", "read /v/talk.mp4.transcript.json", "cut /v/talk.mp4 with transcript"]);
    expect(jobs.status("/v/talk.mp4")).toEqual({
      state: "done",
      result: { ...CUT, transcriptPath: "/v/talk.mp4.transcript.json", transcript: [{ start: 0, end: 2, text: "はい" }] },
    });
  });

  it("uses the transcript already beside the video instead of transcribing again", async () => {
    const { tools, calls } = fake({ existingTranscript: async () => "/v/old.transcript.json", modelReady: () => false });
    const jobs = createAutoEditJobs(tools);
    expect(await jobs.start(request("full"))).toEqual({ state: "queued" });
    await jobs.idle();
    expect(calls).toEqual(["read /v/old.transcript.json", "cut /v/talk.mp4 with transcript"]);
  });

  it("needs only what cutting needs when the video is already transcribed, so a machine without the transcriber still cuts", async () => {
    const missingByMode = { full: ["whisper-cli"], cut: [] };
    const { tools, calls } = fake({ existingTranscript: async () => "/v/old.transcript.json", missingCommands: (mode) => missingByMode[mode] });
    const jobs = createAutoEditJobs(tools);
    expect(await jobs.start(request("full"))).toEqual({ state: "queued" });
    await jobs.idle();
    expect(calls).toEqual(["read /v/old.transcript.json", "cut /v/talk.mp4 with transcript"]);
  });

  it("still asks for the transcriber when there is no transcript to use", async () => {
    const missingByMode = { full: ["whisper-cli"], cut: [] };
    const { tools, calls } = fake({ missingCommands: (mode) => missingByMode[mode] });
    expect(await createAutoEditJobs(tools).start(request("full"))).toEqual({ state: "unavailable", missing: ["whisper-cli"] });
    expect(calls).toEqual([]);
  });

  it("only cuts in cut mode, without a transcript when there is none", async () => {
    const { tools, calls } = fake({ modelReady: () => false });
    const jobs = createAutoEditJobs(tools);
    await jobs.start(request("cut"));
    await jobs.idle();
    expect(calls).toEqual(["cut /v/talk.mp4 without transcript"]);
    expect(jobs.status("/v/talk.mp4")).toEqual({ state: "done", result: CUT });
  });

  it("says which step is running", async () => {
    const steps: string[] = [];
    const jobs = createAutoEditJobs(
      fake({
        transcribe: async (video) => {
          steps.push(JSON.stringify(jobs.status(video)));
          return "/v/t.transcript.json";
        },
        autoCut: async (video) => {
          steps.push(JSON.stringify(jobs.status(video)));
          return CUT;
        },
      }).tools,
    );
    await jobs.start(request("full"));
    await jobs.idle();
    expect(steps).toEqual(['{"state":"running","step":"transcribing"}', '{"state":"running","step":"cutting"}']);
  });

  it("refuses to start without the commands, naming them, and queues nothing", async () => {
    const { tools, calls } = fake({ missingCommands: () => ["ffmpeg", "whisper-cli"] });
    const jobs = createAutoEditJobs(tools);
    expect(await jobs.start(request("full"))).toEqual({ state: "unavailable", missing: ["ffmpeg", "whisper-cli"] });
    await jobs.idle();
    expect(calls).toEqual([]);
    expect(jobs.status("/v/talk.mp4")).toEqual({ state: "none" });
  });

  it("asks for the model before transcribing, and never downloads it itself", async () => {
    const { tools, calls } = fake({ modelReady: () => false });
    const jobs = createAutoEditJobs(tools);
    expect(await jobs.start(request("full"))).toEqual({ state: "needsModel" });
    await jobs.idle();
    expect(calls).toEqual([]);
  });

  it("answers the job already running for the same video instead of starting a second", async () => {
    const { tools, calls } = fake();
    const jobs = createAutoEditJobs(tools);
    const [first, second] = await Promise.all([jobs.start(request("full")), jobs.start(request("cut"))]);
    expect([first, second]).toEqual([{ state: "queued" }, { state: "queued" }]);
    await jobs.idle();
    expect(calls.filter((call) => call.startsWith("cut"))).toHaveLength(1);
  });

  it("runs jobs for two videos one after the other", async () => {
    const order: string[] = [];
    const jobs = createAutoEditJobs(
      fake({
        transcribe: async (video) => {
          order.push(`start ${video}`);
          await new Promise((resolve) => setTimeout(resolve, 5));
          order.push(`end ${video}`);
          return `${video}.transcript.json`;
        },
      }).tools,
    );
    await jobs.start(request("full", "/v/a.mp4"));
    await jobs.start(request("full", "/v/b.mp4"));
    expect(jobs.status("/v/b.mp4")).toEqual({ state: "queued" });
    await jobs.idle();
    expect(order).toEqual(["start /v/a.mp4", "end /v/a.mp4", "start /v/b.mp4", "end /v/b.mp4"]);
  });

  it("records a failure, cut short, and lets the next job run", async () => {
    const { tools } = fake({
      transcribe: async (video) => {
        if (video === "/v/a.mp4") throw new Error(`whisper failed: ${"x".repeat(2000)}`);
        return `${video}.transcript.json`;
      },
    });
    const jobs = createAutoEditJobs(tools);
    await jobs.start(request("full", "/v/a.mp4"));
    await jobs.start(request("full", "/v/b.mp4"));
    await jobs.idle();
    const failed = jobs.status("/v/a.mp4");
    expect(failed.state).toBe("failed");
    expect(failed.state === "failed" && failed.error.startsWith("whisper failed: ")).toBe(true);
    expect(failed.state === "failed" && failed.error.length).toBeLessThan(1100);
    expect(jobs.status("/v/b.mp4").state).toBe("done");
  });

  it("starts again once a job is over", async () => {
    const { tools, calls } = fake();
    const jobs = createAutoEditJobs(tools);
    await jobs.start(request("cut"));
    await jobs.idle();
    await jobs.start(request("cut"));
    await jobs.idle();
    expect(calls).toHaveLength(2);
  });
});
