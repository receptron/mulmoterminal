import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref, type Ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import type { Clip } from "../../../plugins/editVideo/edit";
import type { OutputJobClient } from "../../../plugins/editVideo/outputJobClient";
import type { PublishTextStatus, PublishTextWritten } from "../../../plugins/editVideo/publishTextStatus";
import { type OutputJob, useOutputJob } from "../../../plugins/editVideo/useOutputJob";

const statuses: PublishTextStatus[] = [];
const calls: string[] = [];
const next = (call: string): Promise<PublishTextStatus> => {
  calls.push(call);
  return Promise.resolve(statuses.shift() ?? { state: "idle" });
};
const client: OutputJobClient<PublishTextWritten> = {
  start: (videoPath) => next(`start ${videoPath}`),
  status: (videoPath) => next(`status ${videoPath}`),
  cancel: (videoPath) => next(`cancel ${videoPath}`),
};

const clipsA: Clip[] = [{ start: 0, end: 2, speed: 1 }];
const clipsB: Clip[] = [{ start: 0, end: 3, speed: 1 }];
const done: PublishTextStatus = { state: "done", textPath: "/v/a.edited.youtube.md", text: "# t", clips: clipsA };

function host(clips: Ref<Clip[]>) {
  const seen: { text: OutputJob<PublishTextWritten> | null } = { text: null };
  mount(
    defineComponent({
      setup() {
        seen.text = useOutputJob(
          client,
          () => "/v/a.mp4",
          () => clips.value,
        );
        return () => h("div");
      },
    }),
  );
  return () => {
    if (!seen.text) throw new Error("not mounted");
    return seen.text;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  statuses.length = 0;
  calls.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useOutputJob", () => {
  it("follows writing it starts until the text is done, and does not start twice", async () => {
    const clips = ref(clipsA);
    const text = host(clips);
    await flushPromises();
    statuses.push({ state: "working", clips: clipsA });
    void text().start();
    await flushPromises();
    expect(text().working.value).toBe(true);
    void text().start();
    await flushPromises();
    statuses.push(done);
    await vi.advanceTimersByTimeAsync(2000);
    await flushPromises();
    expect(text().status.value).toEqual(done);
    expect(calls).toEqual(["status /v/a.mp4", "start /v/a.mp4", "status /v/a.mp4"]);
  });

  it("finds a text written before the card opened, and calls it stale once the edit changes", async () => {
    statuses.push(done);
    const clips = ref(clipsA);
    const text = host(clips);
    await flushPromises();
    expect(text().stale.value).toBe(false);
    clips.value = clipsB;
    expect(text().stale.value).toBe(true);
  });
});
