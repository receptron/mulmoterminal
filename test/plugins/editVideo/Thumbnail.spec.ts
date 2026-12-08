import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { RenderStatus } from "../../../plugins/editVideo/renderStatus";
import type { ThumbnailStatus } from "../../../plugins/editVideo/thumbnailStatus";

const statuses: ThumbnailStatus[] = [];
const calls: string[] = [];
const next = (call: string): Promise<ThumbnailStatus> => {
  calls.push(call);
  return Promise.resolve(statuses.shift() ?? { state: "idle" });
};
vi.mock("../../../plugins/editVideo/outputJobClients", () => ({
  thumbnailClient: {
    start: (videoPath: string, asked?: object) => next(`start ${videoPath} ${JSON.stringify(asked)}`),
    status: (videoPath: string) => next(`status ${videoPath}`),
    cancel: (videoPath: string) => next(`cancel ${videoPath}`),
  },
}));
const granted: string[] = [];
vi.mock("../../../plugins/editVideo/videoSource", () => ({
  grantedVideoUrl: (absPath: string) => {
    granted.push(absPath);
    return Promise.resolve(`/granted/${String(granted.length)}/thumbnail.jpg`);
  },
}));
const Thumbnail = (await import("../../../plugins/editVideo/Thumbnail.vue")).default;

const clips = [{ start: 0, end: 1, speed: 1 }];
const captioned: RenderStatus = {
  state: "done",
  outputPath: "/v/talk.edited.mp4",
  clips,
  texts: [],
  captions: { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" },
};
const done: ThumbnailStatus = {
  state: "done",
  thumbnailPath: "/v/talk.edited.thumbnail.jpg",
  catchLine: "仕様書は要らない",
  madeFrom: "m1",
  maxChars: 14,
  clips,
};

/** The card with the render given, once it has asked the server what was made for the video. */
async function shown(found: ThumbnailStatus, render: RenderStatus | null = captioned, renderStale = false) {
  statuses.push(found);
  const wrapper = mount(Thumbnail, { props: { videoPath: "/v/talk.mp4", clips, render, renderStale } });
  await flushPromises();
  return wrapper;
}
const testid = (name: string) => `[data-testid="edit-video-thumbnail${name}"]`;

beforeEach(() => {
  statuses.length = 0;
  calls.length = 0;
  granted.length = 0;
});

describe("Thumbnail", () => {
  it.each<[string, RenderStatus | null, boolean]>([
    ["nothing rendered", null, false],
    ["a render that runs", { state: "rendering", clips, texts: [], step: "captions" }, false],
    ["a render with no captions", { ...captioned, captions: { state: "noTranscript" } }, false],
    ["a render of an earlier edit", captioned, true],
  ])("is not there with %s and nothing made", async (_name, render, renderStale) => {
    expect((await shown({ state: "idle" }, render, renderStale)).find(testid("")).exists()).toBe(false);
  });

  it("offers the button for a captioned render of the card's edit, and starts making it", async () => {
    const wrapper = await shown({ state: "idle" });
    statuses.push({ state: "failed", error: "the model answered no JSON" });
    await wrapper.find(testid("-start")).trigger("click");
    await flushPromises();
    expect(calls).toEqual(["status /v/talk.mp4", "start /v/talk.mp4 {}"]);
    expect(wrapper.find(testid("-message")).text()).toContain("the model answered no JSON");
  });

  it("while making it, says so and offers Stop instead of the button", async () => {
    const wrapper = await shown({ state: "working", clips });
    expect(wrapper.find(testid("-start")).exists()).toBe(false);
    expect(wrapper.find(testid("-message")).exists()).toBe(true);
    statuses.push({ state: "cancelled" });
    await wrapper.find(testid("-cancel")).trigger("click");
    await flushPromises();
    expect(calls).toContain("cancel /v/talk.mp4");
  });

  it("shows the picture through a grant of its path, the catch line to fix and the path", async () => {
    const wrapper = await shown(done);
    expect(granted).toEqual(["/v/talk.edited.thumbnail.jpg"]);
    const image = wrapper.find(testid("-image"));
    expect(image.attributes("src")).toBe("/granted/1/thumbnail.jpg");
    expect(image.attributes("alt")).toContain("仕様書は要らない");
    const line = wrapper.find<HTMLInputElement>(testid("-fix-line"));
    expect(line.element.value).toBe("仕様書は要らない");
    expect(wrapper.find(testid("-fix")).text()).toContain("8/14");
    expect(wrapper.find(testid("-fix-save")).attributes("disabled")).toBeDefined();
    expect(wrapper.find(testid("-path")).text()).toBe("/v/talk.edited.thumbnail.jpg");
    expect(wrapper.find(testid("-stale")).exists()).toBe(false);
  });

  it("makes it again with a new line from Claude Code once one is made", async () => {
    const wrapper = await shown(done);
    statuses.push({ state: "working", clips });
    await wrapper.find(testid("-start")).trigger("click");
    await flushPromises();
    expect(calls).toEqual(["status /v/talk.mp4", 'start /v/talk.mp4 {"regenerate":true}']);
    expect(wrapper.find(testid("-message")).text()).toContain("Claude Code");
  });

  it("draws a fixed line, sent with what it was made from, and says it draws it without Claude Code", async () => {
    const wrapper = await shown(done);
    await wrapper.find(testid("-fix-line")).setValue("  要件定義が  すべて  ");
    statuses.push({ state: "working", clips });
    await wrapper.find(testid("-fix-save")).trigger("click");
    await flushPromises();
    expect(calls).toEqual(["status /v/talk.mp4", 'start /v/talk.mp4 {"catchLine":{"madeFrom":"m1","catchLine":"要件定義が すべて"}}']);
    expect(wrapper.find(testid("-message")).text()).not.toContain("Claude Code");
    expect(wrapper.find(testid("-fix")).exists()).toBe(false);
  });

  it.each([
    ["blank", "   "],
    ["the same line, spaced out", " 仕様書は要らない "],
    ["over the limit", "あ".repeat(15)],
  ])("does not offer to draw a line that is %s", async (_name, typed) => {
    const wrapper = await shown(done);
    await wrapper.find(testid("-fix-line")).setValue(typed);
    expect(wrapper.find(testid("-fix-save")).attributes("disabled")).toBeDefined();
  });

  it("counts a character outside the BMP as one, as mulmorecast does", async () => {
    const wrapper = await shown(done);
    await wrapper.find(testid("-fix-line")).setValue("𠮷".repeat(14));
    expect(wrapper.find(testid("-fix")).text()).toContain("14/14");
    expect(wrapper.find(testid("-fix-save")).attributes("disabled")).toBeUndefined();
  });

  it("asks for a fresh grant when it is made again, so the new picture is shown", async () => {
    const wrapper = await shown(done);
    statuses.push({ state: "working", clips }, { ...done, catchLine: "二度目" });
    vi.useFakeTimers();
    try {
      await wrapper.find(testid("-start")).trigger("click");
      await flushPromises();
      expect(wrapper.find(testid("-image")).exists()).toBe(false);
      await vi.advanceTimersByTimeAsync(2000);
      await flushPromises();
    } finally {
      vi.useRealTimers();
    }
    expect(granted).toEqual(["/v/talk.edited.thumbnail.jpg", "/v/talk.edited.thumbnail.jpg"]);
    expect(wrapper.find(testid("-image")).attributes("src")).toBe("/granted/2/thumbnail.jpg");
    expect(wrapper.find<HTMLInputElement>(testid("-fix-line")).element.value).toBe("二度目");
  });

  it("keeps a made thumbnail in view, said to be of an earlier edit, once the card's edit changed", async () => {
    const wrapper = await shown(done, captioned, true);
    await wrapper.setProps({ clips: [{ start: 0, end: 2, speed: 1 }] });
    expect(wrapper.find(testid("-catch")).exists()).toBe(true);
    expect(wrapper.find(testid("-fix")).exists()).toBe(false);
    expect(wrapper.find(testid("-stale")).exists()).toBe(true);
    expect(wrapper.find(testid("-start")).exists()).toBe(false);
  });

  it.each<ThumbnailStatus>([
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
