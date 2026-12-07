import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { PublishTextStatus } from "../../../plugins/editVideo/publishTextStatus";
import type { RenderStatus } from "../../../plugins/editVideo/renderStatus";

const statuses: PublishTextStatus[] = [];
const calls: string[] = [];
const next = (call: string) => {
  calls.push(call);
  return Promise.resolve(statuses.shift() ?? { state: "idle" });
};
vi.mock("../../../plugins/editVideo/publishTextClient", () => ({
  startPublishText: (videoPath: string) => next(`start ${videoPath}`),
  publishTextStatus: (videoPath: string) => next(`status ${videoPath}`),
  cancelPublishText: (videoPath: string) => next(`cancel ${videoPath}`),
}));
const PublishText = (await import("../../../plugins/editVideo/PublishText.vue")).default;

const clips = [{ start: 0, end: 1, speed: 1 }];
const captioned: RenderStatus = {
  state: "done",
  outputPath: "/v/talk.edited.mp4",
  clips,
  texts: [],
  captions: { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" },
};
const done: PublishTextStatus = { state: "done", textPath: "/v/talk.edited.youtube.md", text: "## タイトル案\n- one", clips };

/** The card with the render given, once it has asked the server what was written for the video. */
async function shown(found: PublishTextStatus, render: RenderStatus | null = captioned, renderStale = false) {
  statuses.push(found);
  const wrapper = mount(PublishText, { props: { videoPath: "/v/talk.mp4", clips, render, renderStale } });
  await flushPromises();
  return wrapper;
}
const testid = (name: string) => `[data-testid="edit-video-publish${name}"]`;

beforeEach(() => {
  statuses.length = 0;
  calls.length = 0;
});

describe("PublishText", () => {
  it.each<[string, RenderStatus | null, boolean]>([
    ["nothing rendered", null, false],
    ["a render that runs", { state: "rendering", clips, texts: [], step: "captions" }, false],
    ["a render with no captions", { ...captioned, captions: { state: "noTranscript" } }, false],
    ["a render of an earlier edit", captioned, true],
  ])("is not there with %s and nothing written", async (_name, render, renderStale) => {
    expect((await shown({ state: "idle" }, render, renderStale)).find(testid("")).exists()).toBe(false);
  });

  it("offers the button for a captioned render of the card's edit, and starts writing", async () => {
    const wrapper = await shown({ state: "idle" });
    statuses.push({ state: "failed", error: "the model answered no JSON" });
    await wrapper.find(testid("-start")).trigger("click");
    await flushPromises();
    expect(calls).toEqual(["status /v/talk.mp4", "start /v/talk.mp4"]);
    expect(wrapper.find(testid("-message")).text()).toContain("the model answered no JSON");
  });

  it("while writing, says so and offers Stop instead of the button", async () => {
    const wrapper = await shown({ state: "writing", clips });
    expect(wrapper.find(testid("-start")).exists()).toBe(false);
    expect(wrapper.find(testid("-message")).exists()).toBe(true);
    statuses.push({ state: "cancelled" });
    await wrapper.find(testid("-cancel")).trigger("click");
    await flushPromises();
    expect(calls).toContain("cancel /v/talk.mp4");
  });

  it("shows the written text and its path, and offers writing it again", async () => {
    const wrapper = await shown(done);
    expect(wrapper.find<HTMLTextAreaElement>(testid("-text")).element.value).toBe(done.text);
    expect(wrapper.find(testid("-path")).text()).toBe("/v/talk.edited.youtube.md");
    expect(wrapper.find(testid("-stale")).exists()).toBe(false);
    expect(wrapper.find(testid("-start")).exists()).toBe(true);
  });

  it("keeps a written text in view, said to be of an earlier edit, once the card's edit changed", async () => {
    const wrapper = await shown(done, captioned, true);
    await wrapper.setProps({ clips: [{ start: 0, end: 2, speed: 1 }] });
    expect(wrapper.find(testid("-text")).exists()).toBe(true);
    expect(wrapper.find(testid("-stale")).exists()).toBe(true);
    expect(wrapper.find(testid("-start")).exists()).toBe(false);
  });

  it.each<PublishTextStatus>([
    { state: "failed", error: "the model answered no JSON" },
    { state: "unavailable", missing: ["claude"] },
    { state: "blocked", reason: "rendering" },
    { state: "blocked", reason: "noTranscript" },
    { state: "cancelled" },
  ])("says why for %j, even with no button", async (status) => {
    const message = (await shown(status, null)).find(testid("-message"));
    expect(message.exists()).toBe(true);
    expect(message.text()).not.toContain("editVideo.");
  });
});
