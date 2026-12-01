import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";

vi.mock("../../../plugins/editVideo/videoSource", () => ({ grantedVideoUrl: vi.fn() }));
const { grantedVideoUrl } = await import("../../../plugins/editVideo/videoSource");
const View = (await import("../../../plugins/editVideo/View.vue")).default;

const GRANTED_URL = "http://localhost/api/files/granted/t/talk.mp4";
// Two parts of the source, the second at double speed: 10 s, then 2 s, on the edited timeline.
const args = {
  videoPath: "/v/talk.mp4",
  note: "Shorter",
  clips: [
    { start: 10, end: 20 },
    { start: 0, end: 4, speed: 2 },
  ],
  texts: [
    { text: "Welcome", start: 0, end: 3, position: "top" },
    { text: "<b>fast</b>", start: 10, end: 12 },
  ],
};

const resultFor = (extra: Record<string, unknown> = {}): ToolResultComplete => {
  const { data, message } = buildEditVideoResult({ ...args, ...extra });
  return { toolName: "editVideo", uuid: "u1", message, data };
};

/** jsdom has no media playback: the element's clock and speed are plain fields the test moves. */
function fakePlayback(element: HTMLVideoElement) {
  Object.defineProperty(element, "currentTime", { value: 0, writable: true });
  Object.defineProperty(element, "playbackRate", { value: 1, writable: true });
}

// For the whole file, not restored after each test: the auto-unmount that follows a test pauses the player too.
const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

const frames: FrameRequestCallback[] = [];
beforeEach(() => {
  playSpy.mockClear();
  pauseSpy.mockClear();
  frames.length = 0;
  vi.mocked(grantedVideoUrl).mockReset().mockResolvedValue(GRANTED_URL);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function mountReady(extra: Record<string, unknown> = {}) {
  const wrapper = mount(View, { props: { selectedResult: resultFor(extra) } });
  await flushPromises();
  const player = wrapper.get<HTMLVideoElement>('[data-testid="edit-video-player"]');
  fakePlayback(player.element);
  await player.trigger("loadedmetadata");
  return { wrapper, element: player.element };
}

/** The source has reached `time`; the card looks at it on its next timeupdate. */
async function sourceAt(wrapper: VueWrapper, element: HTMLVideoElement, time: number) {
  element.currentTime = time;
  await wrapper.get('[data-testid="edit-video-player"]').trigger("timeupdate");
}

const timeLabel = (wrapper: VueWrapper) => wrapper.get('[data-testid="edit-video-time-label"]').text();
const texts = (wrapper: VueWrapper, position: string) => wrapper.findAll(`[data-testid="edit-video-text-${position}"] span`).map((span) => span.text());

describe("editVideo card", () => {
  it("loads the video through the grant, and starts at the first clip with its text over it", async () => {
    const { wrapper, element } = await mountReady();
    expect(grantedVideoUrl).toHaveBeenCalledWith("/v/talk.mp4");
    expect(element.getAttribute("src")).toBe(GRANTED_URL);
    expect(element.currentTime).toBe(10);
    expect(wrapper.text()).toContain("Shorter");
    expect(timeLabel(wrapper)).toBe("0:00.0 of 0:12.0");
    expect(texts(wrapper, "top")).toEqual(["Welcome"]);
    expect(wrapper.findAll('[data-testid="edit-video-clip"]').map((row) => row.text())).toEqual(["10:10.0 to 0:20.0", "20:00.0 to 0:04.02x"]);
  });

  it("plays the edit: past a clip's end it jumps to the next clip at its speed, and stops after the last", async () => {
    const { wrapper, element } = await mountReady();
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    expect(playSpy).toHaveBeenCalled();
    await sourceAt(wrapper, element, 15);
    expect(timeLabel(wrapper)).toBe("0:05.0 of 0:12.0");
    await sourceAt(wrapper, element, 20.1);
    expect(element.currentTime).toBe(0);
    expect(element.playbackRate).toBe(2);
    expect(timeLabel(wrapper)).toBe("0:10.0 of 0:12.0");
    expect(texts(wrapper, "bottom")).toEqual(["<b>fast</b>"]);
    expect(wrapper.find('[data-testid="edit-video-text-bottom"] b').exists()).toBe(false);
    await sourceAt(wrapper, element, 4);
    expect(timeLabel(wrapper)).toBe("0:12.0 of 0:12.0");
    expect(pauseSpy).toHaveBeenCalled();
    expect(wrapper.get('[data-testid="edit-video-play"]').attributes("aria-label")).toBe("Play");
  });

  it("follows the source on animation frames too, not only on timeupdate", async () => {
    const { wrapper, element } = await mountReady();
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    element.currentTime = 20;
    frames.splice(0).forEach((callback) => callback(0));
    await flushPromises();
    expect(element.currentTime).toBe(0);
    expect(frames).toHaveLength(1);
  });

  it("goes on to the next clip when the source runs out before a clip's end", async () => {
    const { wrapper, element } = await mountReady();
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    playSpy.mockClear();
    await wrapper.get('[data-testid="edit-video-player"]').trigger("ended");
    await flushPromises();
    expect(element.currentTime).toBe(0);
    expect(playSpy).toHaveBeenCalled();
  });

  it("moves through the edit with the slider, and plays from the start once at the end", async () => {
    const { wrapper, element } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("11");
    expect(element.currentTime).toBe(2);
    expect(element.playbackRate).toBe(2);
    await wrapper.get("#edit-video-time").setValue("12");
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    expect(element.currentTime).toBe(10);
    expect(timeLabel(wrapper)).toBe("0:00.0 of 0:12.0");
  });

  it("plays from a row's time when a clip or text row is pressed", async () => {
    const { wrapper, element } = await mountReady();
    await wrapper.findAll('[data-testid="edit-video-clip"]')[1]?.trigger("click");
    await flushPromises();
    expect(element.currentTime).toBe(0);
    expect(element.playbackRate).toBe(2);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(wrapper.get('[data-testid="edit-video-play"]').attributes("aria-label")).toBe("Pause");
    await wrapper.findAll('[data-testid="edit-video-text-row"]')[0]?.trigger("click");
    await flushPromises();
    expect(element.currentTime).toBe(10);
    expect(element.playbackRate).toBe(1);
    expect(playSpy).toHaveBeenCalledTimes(1);
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    playSpy.mockClear();
    await wrapper.findAll('[data-testid="edit-video-text-row"]')[1]?.trigger("click");
    await flushPromises();
    expect(element.currentTime).toBe(0);
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("says when the video cannot be loaded", async () => {
    vi.mocked(grantedVideoUrl).mockRejectedValue(new Error("file grant missing for /v/talk.mp4"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const wrapper = mount(View, { props: { selectedResult: resultFor() } });
    await flushPromises();
    expect(wrapper.get('[data-testid="edit-video-failed"]').text()).toContain("/v/talk.mp4");
    expect(wrapper.find('[data-testid="edit-video-player"]').exists()).toBe(false);
  });

  it("says so, and stops, when the browser cannot play the granted video", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { wrapper } = await mountReady();
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    pauseSpy.mockClear();
    await wrapper.get('[data-testid="edit-video-player"]').trigger("error");
    expect(wrapper.get('[data-testid="edit-video-failed"]').text()).toContain("/v/talk.mp4");
    expect(wrapper.find('[data-testid="edit-video-player"]').exists()).toBe(false);
    expect(pauseSpy).toHaveBeenCalled();
  });

  it("draws nothing for data that is not an edit", () => {
    const selectedResult = { toolName: "editVideo", uuid: "u1", message: "", data: { videoPath: "/v/a.mp4", clips: [] } };
    expect(mount(View, { props: { selectedResult } }).html()).toBe("<!--v-if-->");
  });
});
