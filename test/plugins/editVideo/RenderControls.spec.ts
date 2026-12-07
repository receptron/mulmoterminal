import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import RenderButton from "../../../plugins/editVideo/RenderButton.vue";
import RenderNote from "../../../plugins/editVideo/RenderNote.vue";
import type { CaptionsOutcome, RenderStatus } from "../../../plugins/editVideo/renderStatus";
import type { NotRenderable, Renderable } from "../../../plugins/editVideo/renderable";

const clips = [{ start: 0, end: 1, speed: 1 }];
const captioned: CaptionsOutcome = { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" };
const rendered = (captions: CaptionsOutcome): RenderStatus => ({ state: "done", outputPath: "/v/talk.edited.mp4", clips, texts: [], captions });
const ok: Renderable = { ok: true, ranges: [{ start_s: 0, end_s: 1 }] };

describe("RenderButton", () => {
  it("renders when the edit can be and the video has loaded", async () => {
    const wrapper = mount(RenderButton, { props: { renderable: ok, ready: true, rendering: false } });
    const button = wrapper.get("button");
    expect(button.attributes("disabled")).toBeUndefined();
    expect(button.attributes("title")).toBe("Render this edit to a new video");
    await button.trigger("click");
    expect(wrapper.emitted("start")).toHaveLength(1);
  });

  const refusals: [NotRenderable, string][] = [
    ["speed", "another speed"],
    ["order", "video's order"],
    ["empty", "nothing to render"],
  ];
  it.each(refusals)("is off for an edit it cannot render (%s), saying why", (reason, words) => {
    const button = mount(RenderButton, { props: { renderable: { ok: false, reason }, ready: true, rendering: false } }).get("button");
    expect(button.attributes("disabled")).toBeDefined();
    expect(button.attributes("title")).toContain(words);
  });

  it("is off before the video loads and while a render runs", () => {
    expect(
      mount(RenderButton, { props: { renderable: ok, ready: false, rendering: false } })
        .get("button")
        .attributes("title"),
    ).toContain("not loaded");
    expect(
      mount(RenderButton, { props: { renderable: ok, ready: true, rendering: true } })
        .get("button")
        .attributes("disabled"),
    ).toBeDefined();
  });
});

const note = (status: RenderStatus | null, stale = false) => mount(RenderNote, { props: { status, stale } });

describe("RenderNote", () => {
  it("says nothing before a render", () => {
    expect(note(null).find('[data-testid="edit-video-render"]').exists()).toBe(false);
    expect(note({ state: "idle" }).find('[data-testid="edit-video-render"]').exists()).toBe(false);
  });

  it("shows a running render with a way to stop it", async () => {
    const wrapper = note({ state: "rendering", clips, texts: [], step: "video" });
    expect(wrapper.get('[data-testid="edit-video-render-message"]').text()).toContain("Rendering");
    await wrapper.get('[data-testid="edit-video-render-cancel"]').trigger("click");
    expect(wrapper.emitted("cancel")).toHaveLength(1);
  });

  it("shows the file it wrote, and copies its path", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const wrapper = note(rendered(captioned));
    expect(wrapper.get('[data-testid="edit-video-render-path"]').text()).toBe("/v/talk.edited.mp4");
    expect(wrapper.find('[data-testid="edit-video-render-stale"]').exists()).toBe(false);
    await wrapper.get('[data-testid="edit-video-render-copy"]').trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith("/v/talk.edited.mp4");
    expect(wrapper.get('[data-testid="edit-video-render-copy"]').attributes("title")).toBe("Copied");
  });

  it("says when the file is of an earlier edit", () => {
    expect(note(rendered(captioned), true).find('[data-testid="edit-video-render-stale"]').exists()).toBe(true);
  });

  it("says when it is writing the captions, still with a way to stop", () => {
    const wrapper = note({ state: "rendering", clips, texts: [], step: "captions" });
    expect(wrapper.get('[data-testid="edit-video-render-message"]').text()).toContain("captions");
    expect(wrapper.find('[data-testid="edit-video-render-cancel"]').exists()).toBe(true);
  });

  it("shows the captioned copy beside the video, with its own copy button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const wrapper = note(rendered(captioned));
    expect(wrapper.get('[data-testid="edit-video-render-captions-path"]').text()).toBe("/v/talk.edited.captioned.mp4");
    expect(wrapper.find('[data-testid="edit-video-render-captions-note"]').exists()).toBe(false);
    await wrapper.get('[data-testid="edit-video-render-captions-copy"]').trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith("/v/talk.edited.captioned.mp4");
  });

  const noCaptions: [CaptionsOutcome, string][] = [
    [{ state: "noTranscript" }, "no transcript"],
    [{ state: "unavailable", missing: ["claude"] }, "claude"],
    [{ state: "failed", error: "claude failed: rate limited" }, "rate limited"],
    [{ state: "cancelled" }, "without them"],
  ];
  it.each(noCaptions)("says why a rendered video has no captions: %o", (captions, words) => {
    const wrapper = note(rendered(captions));
    expect(wrapper.get('[data-testid="edit-video-render-path"]').text()).toBe("/v/talk.edited.mp4");
    expect(wrapper.get('[data-testid="edit-video-render-captions-note"]').text()).toContain(words);
    expect(wrapper.find('[data-testid="edit-video-render-captions-path"]').exists()).toBe(false);
  });

  const endings: [RenderStatus, string][] = [
    [{ state: "failed", error: "no audio track" }, "no audio track"],
    [{ state: "cancelled" }, "stopped"],
    [{ state: "unavailable", missing: ["ffprobe"] }, "ffprobe"],
  ];
  it.each(endings)("says why a render ended: %o", (status, words) => {
    expect(note(status).get('[data-testid="edit-video-render-message"]').text()).toContain(words);
  });
});
