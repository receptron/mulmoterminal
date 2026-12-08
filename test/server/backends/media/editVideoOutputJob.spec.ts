// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createOutputJobs, type OutputJobTools } from "../../../../server/backends/media/editVideoOutputJob";
import type { RenderStatus } from "../../../../plugins/editVideo/renderStatus";

const VIDEO = "/v/talk.mp4";
const clips = [{ start: 0, end: 2, speed: 1 }];
const CAPTIONED: RenderStatus = {
  state: "done",
  outputPath: "/v/talk.edited.mp4",
  clips,
  texts: [],
  captions: { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" },
};
const WRITTEN = { textPath: "/v/talk.edited.youtube.md", text: "# title" };

interface Writes {
  signals: AbortSignal[];
  /** Ends the latest write. */
  finish: (outcome: typeof WRITTEN | Error) => void;
}

function tools(missing: string[] = []): OutputJobTools<typeof WRITTEN> & Writes {
  const waiting: { resolve: (written: typeof WRITTEN) => void; reject: (error: Error) => void }[] = [];
  const signals: AbortSignal[] = [];
  return {
    signals,
    missingCommands: () => missing,
    make: (_videoPath, signal) => {
      signals.push(signal);
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    },
    finish: (outcome) => {
      const next = waiting.pop();
      if (outcome instanceof Error) next?.reject(outcome);
      else next?.resolve(outcome);
    },
  };
}

describe("the output jobs (the publish text's, for one)", () => {
  it("are idle for a video nothing was asked of", () => {
    expect(createOutputJobs(tools(), () => CAPTIONED).status(VIDEO)).toEqual({ state: "idle" });
  });

  it.each<[string, RenderStatus, string]>([
    ["a render runs", { state: "rendering", clips, texts: [], step: "video" }, "rendering"],
    ["nothing was rendered here", { state: "idle" }, "noTranscript"],
    ["the render failed", { state: "failed", error: "x" }, "noTranscript"],
    ["the render has no captions", { ...CAPTIONED, captions: { state: "noTranscript" } }, "noTranscript"],
    ["the captions failed", { ...CAPTIONED, captions: { state: "failed", error: "x" } }, "noTranscript"],
  ])("refuse to start while %s, and write nothing", (_name, render, reason) => {
    const fake = tools();
    const jobs = createOutputJobs(fake, () => render);
    expect(jobs.start(VIDEO)).toEqual({ state: "blocked", reason });
    expect(fake.signals).toEqual([]);
    expect(jobs.status(VIDEO)).toEqual({ state: "idle" });
  });

  it("say what is missing rather than start without claude", () => {
    const fake = tools(["claude"]);
    expect(createOutputJobs(fake, () => CAPTIONED).start(VIDEO)).toEqual({ state: "unavailable", missing: ["claude"] });
    expect(fake.signals).toEqual([]);
  });

  it("ask what is missing for the run as asked", () => {
    const askedFor: (string | undefined)[] = [];
    const jobs = createOutputJobs<typeof WRITTEN, string>(
      {
        missingCommands: (asked) => {
          askedFor.push(asked);
          return asked === "needs claude" ? ["claude"] : [];
        },
        make: () => new Promise(() => undefined),
      },
      () => CAPTIONED,
    );
    expect(jobs.start(VIDEO, "needs claude")).toEqual({ state: "unavailable", missing: ["claude"] });
    expect(jobs.start(VIDEO, "drawn as it is")).toEqual({ state: "working", clips });
    expect(askedFor).toEqual(["needs claude", "drawn as it is"]);
  });

  it("write, and keep the text with the clips of the render it was written for", async () => {
    const fake = tools();
    const jobs = createOutputJobs(fake, () => CAPTIONED);
    expect(jobs.start(VIDEO)).toEqual({ state: "working", clips });
    expect(jobs.start(VIDEO)).toEqual({ state: "working", clips });
    expect(fake.signals).toHaveLength(1);
    fake.finish(WRITTEN);
    await jobs.idle();
    expect(jobs.status(VIDEO)).toEqual({ state: "done", ...WRITTEN, clips });
  });

  it("report a failure in brief", async () => {
    const fake = tools();
    const jobs = createOutputJobs(fake, () => CAPTIONED);
    jobs.start(VIDEO);
    fake.finish(new Error("the model answered no JSON"));
    await jobs.idle();
    expect(jobs.status(VIDEO)).toMatchObject({ state: "failed", error: expect.stringContaining("no JSON") });
  });

  it("stop on a cancel, and start again afterwards", async () => {
    const fake = tools();
    const jobs = createOutputJobs(fake, () => CAPTIONED);
    jobs.start(VIDEO);
    jobs.cancel(VIDEO);
    await jobs.idle();
    expect(fake.signals[0]?.aborted).toBe(true);
    expect(jobs.status(VIDEO)).toEqual({ state: "cancelled" });
    expect(jobs.start(VIDEO)).toEqual({ state: "working", clips });
    fake.finish(WRITTEN);
    await jobs.idle();
    expect(jobs.status(VIDEO).state).toBe("done");
  });

  it("keep an earlier text when a later start is refused", async () => {
    const fake = tools();
    const render: { now: RenderStatus } = { now: CAPTIONED };
    const jobs = createOutputJobs(fake, () => render.now);
    jobs.start(VIDEO);
    fake.finish(WRITTEN);
    await jobs.idle();
    render.now = { state: "rendering", clips, texts: [], step: "video" };
    expect(jobs.start(VIDEO)).toEqual({ state: "blocked", reason: "rendering" });
    expect(jobs.status(VIDEO)).toEqual({ state: "done", ...WRITTEN, clips });
  });

  it("cancel nothing for a video nothing was asked of", () => {
    expect(createOutputJobs(tools(), () => CAPTIONED).cancel(VIDEO)).toEqual({ state: "idle" });
  });

  it("stop a running job and resolve only once it has finished", async () => {
    const fake = tools();
    const jobs = createOutputJobs(fake, () => CAPTIONED);
    jobs.start(VIDEO);
    const order: string[] = [];
    const stopped = jobs.stop(VIDEO).then(() => order.push("stopped"));
    expect(fake.signals[0]?.aborted).toBe(true);
    await stopped;
    expect(order).toEqual(["stopped"]);
    expect(jobs.status(VIDEO)).toEqual({ state: "cancelled" });
  });

  it("stop at once for a video with nothing running, keeping a finished file", async () => {
    const fake = tools();
    const jobs = createOutputJobs(fake, () => CAPTIONED);
    await jobs.stop(VIDEO);
    jobs.start(VIDEO);
    fake.finish(WRITTEN);
    await jobs.idle();
    await jobs.stop(VIDEO);
    expect(jobs.status(VIDEO)).toEqual({ state: "done", ...WRITTEN, clips });
  });
});
