// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createRenderGate } from "../../../../server/backends/media/editVideoRenderGate";
import type { RenderJobs, RenderRequest } from "../../../../server/backends/media/editVideoRenderJob";
import type { RenderStatus } from "../../../../plugins/editVideo/renderStatus";

const VIDEO = "/v/talk.mp4";
const clips = [{ start: 0, end: 2, speed: 1 }];
const REQUEST: RenderRequest = { videoPath: VIDEO, clips, texts: [], segments: [{ start_s: 0, end_s: 2, speed: 1 }] };
const RENDERING: RenderStatus = { state: "rendering", clips, texts: [], step: "video" };

function renderJobs(order: string[], started: RenderRequest[] = []): RenderJobs {
  const now: { status: RenderStatus } = { status: { state: "idle" } };
  return {
    start: (request) => {
      order.push("render");
      started.push(request);
      now.status = RENDERING;
      return now.status;
    },
    status: () => now.status,
    cancel: () => {
      order.push("cancel render");
      return now.status;
    },
    fixCaptions: () => Promise.reject(new Error("not used")),
    idle: () => Promise.resolve(),
  };
}

/** An output job whose stop resolves when `release` is called. */
function slowOutput(order: string[], name: string) {
  const held: { release: () => void } = { release: () => undefined };
  return {
    stop: () => {
      order.push(`stop ${name}`);
      return new Promise<void>((resolve) => {
        held.release = () => {
          order.push(`stopped ${name}`);
          resolve();
        };
      });
    },
    release: () => held.release(),
  };
}

describe("the render gate", () => {
  it("starts the render only once every output job of the video has stopped", async () => {
    const order: string[] = [];
    const gate = createRenderGate(renderJobs(order));
    const publish = slowOutput(order, "publish");
    const thumbnail = slowOutput(order, "thumbnail");
    const started = gate.start(REQUEST, [publish, thumbnail]);
    await Promise.resolve();
    expect(order).toEqual(["stop publish", "stop thumbnail"]);
    publish.release();
    await Promise.resolve();
    expect(order).not.toContain("render");
    thumbnail.release();
    expect(await started).toEqual(RENDERING);
    expect(order).toEqual(["stop publish", "stop thumbnail", "stopped publish", "stopped thumbnail", "render"]);
  });

  it("counts as rendering while it waits, so an output job is refused meanwhile", async () => {
    const order: string[] = [];
    const gate = createRenderGate(renderJobs(order));
    const output = slowOutput(order, "publish");
    expect(gate.status(VIDEO)).toEqual({ state: "idle" });
    const started = gate.start(REQUEST, [output]);
    expect(gate.status(VIDEO)).toEqual(RENDERING);
    expect(gate.status("/v/other.mp4")).toEqual({ state: "idle" });
    output.release();
    await started;
    expect(gate.status(VIDEO)).toEqual(RENDERING);
  });

  it("answers a second start while the first waits with the waiting status, starting one render", async () => {
    const order: string[] = [];
    const gate = createRenderGate(renderJobs(order));
    const output = slowOutput(order, "publish");
    const first = gate.start(REQUEST, [output]);
    expect(await gate.start(REQUEST, [output])).toEqual(RENDERING);
    output.release();
    await first;
    expect(order.filter((step) => step === "render")).toHaveLength(1);
  });

  it("stops waiting and lets the next start try again when a stop fails", async () => {
    const order: string[] = [];
    const gate = createRenderGate(renderJobs(order));
    await expect(gate.start(REQUEST, [{ stop: () => Promise.reject(new Error("broken")) }])).rejects.toThrow("broken");
    expect(gate.status(VIDEO)).toEqual({ state: "idle" });
    expect(await gate.start(REQUEST, [])).toEqual(RENDERING);
  });

  it("never starts a render cancelled while it waits, and leaves the last render's status", async () => {
    const order: string[] = [];
    const gate = createRenderGate(renderJobs(order));
    const output = slowOutput(order, "publish");
    const started = gate.start(REQUEST, [output]);
    expect(gate.cancel(VIDEO)).toEqual(RENDERING);
    output.release();
    expect(await started).toEqual({ state: "idle" });
    expect(order).toEqual(["stop publish", "stopped publish"]);
    expect(gate.status(VIDEO)).toEqual({ state: "idle" });
  });

  it("passes a cancel with nothing waiting to the render", () => {
    const order: string[] = [];
    createRenderGate(renderJobs(order)).cancel(VIDEO);
    expect(order).toEqual(["cancel render"]);
  });

  it("starts a render asked for after a cancel during the wait, once the wait ends, and only that one", async () => {
    const order: string[] = [];
    const started: RenderRequest[] = [];
    const gate = createRenderGate(renderJobs(order, started));
    const output = slowOutput(order, "publish");
    const first = gate.start(REQUEST, [output]);
    gate.cancel(VIDEO);
    const longer = [{ start: 0, end: 5, speed: 1 }];
    const again: RenderRequest = { ...REQUEST, clips: longer, segments: [{ start_s: 0, end_s: 5, speed: 1 }] };
    expect(await gate.start(again, [output])).toEqual({ ...RENDERING, clips: longer });
    expect(gate.status(VIDEO)).toEqual({ ...RENDERING, clips: longer });
    output.release();
    expect(await first).toEqual(RENDERING);
    expect(started).toEqual([again]);
    expect(order).toEqual(["stop publish", "stopped publish", "render"]);
  });
});
