import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";
import { reloadEditLevel } from "../../../plugins/editVideo/useEditLevel";
import { FRAME_S } from "../../../plugins/editVideo/useTransport";

vi.mock("../../../plugins/editVideo/videoSource", () => ({ grantedVideoUrl: vi.fn() }));
vi.mock("../../../plugins/editVideo/autoEditClient", () => ({
  startAutoEdit: vi.fn(),
  autoEditStatus: vi.fn(),
  fixTranscriptLine: vi.fn(),
  downloadModel: vi.fn(),
  modelStatus: vi.fn(),
}));
const { grantedVideoUrl } = await import("../../../plugins/editVideo/videoSource");
const client = await import("../../../plugins/editVideo/autoEditClient");
const View = (await import("../../../plugins/editVideo/View.vue")).default;

// Two parts of the source, the second at double speed: 10 s, then 2 s, on the edited timeline.
const args = {
  videoPath: "/v/talk.mp4",
  clips: [
    { start: 10, end: 20 },
    { start: 0, end: 4, speed: 2 },
  ],
  texts: [{ text: "Welcome", start: 0, end: 3 }],
};

const resultFor = (): ToolResultComplete => {
  const { data, message } = buildEditVideoResult(args);
  return { toolName: "editVideo", uuid: "u1", message, data };
};

const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
const frames: FrameRequestCallback[] = [];

beforeEach(() => {
  localStorage.clear();
  reloadEditLevel();
  playSpy.mockClear();
  pauseSpy.mockClear();
  frames.length = 0;
  vi.mocked(grantedVideoUrl).mockReset().mockResolvedValue("http://localhost/api/files/granted/t/talk.mp4");
  vi.mocked(client.autoEditStatus).mockReset().mockResolvedValue({ state: "none" });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function mountReady() {
  const wrapper = mount(View, { props: { selectedResult: resultFor(), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
  await flushPromises();
  const player = wrapper.get<HTMLVideoElement>('[data-testid="edit-video-player"]');
  Object.defineProperty(player.element, "currentTime", { value: 0, writable: true });
  Object.defineProperty(player.element, "playbackRate", { value: 1, writable: true });
  await player.trigger("loadedmetadata");
  return { wrapper, element: player.element };
}

const has = (wrapper: VueWrapper, testid: string) => wrapper.find(`[data-testid="${testid}"]`).exists();
const timeLabel = (wrapper: VueWrapper) => wrapper.get('[data-testid="edit-video-time-label"]').text();
const press = (wrapper: VueWrapper, key: string, selector = '[data-testid="edit-video-card"]') => wrapper.get(selector).trigger("keydown", { key });
const playLabel = (wrapper: VueWrapper) => wrapper.get('[data-testid="edit-video-play"]').attributes("aria-label");
const DETAILED_ONLY = [
  "edit-video-split",
  "edit-video-delete",
  "edit-video-timeline",
  "edit-video-hint",
  "edit-video-clip",
  "edit-video-text-editor",
  "edit-video-marks",
];
const BOTH = [
  "edit-video-play",
  "edit-video-time-label",
  "edit-video-transcript",
  "edit-video-undo",
  "edit-video-reset",
  "edit-video-send",
  "edit-video-level",
];

describe("the card's two levels", () => {
  it("opens at the simple level: the preview, the transcript and finishing, without the editing tools", async () => {
    const { wrapper } = await mountReady();
    expect(DETAILED_ONLY.filter((testid) => has(wrapper, testid))).toEqual([]);
    expect(BOTH.filter((testid) => !has(wrapper, testid))).toEqual([]);
    expect(wrapper.get('[data-testid="edit-video-level"]').attributes("aria-pressed")).toBe("false");
  });

  it("shows every tool at the detailed level, remembers it for the next card, and goes back", async () => {
    const { wrapper } = await mountReady();
    await wrapper.get('[data-testid="edit-video-level"]').trigger("click");
    expect(DETAILED_ONLY.filter((testid) => !has(wrapper, testid))).toEqual([]);
    expect(localStorage.getItem("editVideoLevel")).toBe("detailed");
    reloadEditLevel();
    const next = await mountReady();
    expect(has(next.wrapper, "edit-video-timeline")).toBe(true);
    await next.wrapper.get('[data-testid="edit-video-level"]').trigger("click");
    expect(has(next.wrapper, "edit-video-timeline")).toBe(false);
    expect(localStorage.getItem("editVideoLevel")).toBe("simple");
  });

  it("reads anything but the detailed value as simple", async () => {
    localStorage.setItem("editVideoLevel", "everything");
    reloadEditLevel();
    const { wrapper } = await mountReady();
    expect(has(wrapper, "edit-video-timeline")).toBe(false);
  });
});

describe("the transport keys", () => {
  it("plays and pauses on Space, at both levels", async () => {
    const { wrapper } = await mountReady();
    await press(wrapper, " ");
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playLabel(wrapper)).toBe("Pause");
    await press(wrapper, " ");
    expect(playLabel(wrapper)).toBe("Play");
  });

  it("plays forward on L, faster on each press, at the clip's speed times the rate, and stops on K", async () => {
    const { wrapper, element } = await mountReady();
    await press(wrapper, "l");
    await flushPromises();
    expect(element.playbackRate).toBe(1);
    await press(wrapper, "l");
    expect(element.playbackRate).toBe(2);
    await press(wrapper, "l");
    expect(element.playbackRate).toBe(4);
    // Into the 2x clip: its speed times the rate.
    element.currentTime = 20;
    await wrapper.get('[data-testid="edit-video-player"]').trigger("timeupdate");
    expect(element.playbackRate).toBe(8);
    await press(wrapper, "k");
    expect(playLabel(wrapper)).toBe("Play");
    // Stopped, the next play is at normal speed again.
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    expect(element.playbackRate).toBe(2);
  });

  it("plays backward on J, moving the play head back on each frame, and stops at the start", async () => {
    const { wrapper, element } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("5");
    await press(wrapper, "j");
    expect(playLabel(wrapper)).toBe("Pause");
    frames.splice(0).forEach((callback) => callback(1000));
    frames.splice(0).forEach((callback) => callback(2000));
    await flushPromises();
    expect(timeLabel(wrapper)).toBe("0:04.0 of 0:12.0");
    expect(element.currentTime).toBe(14);
    // Twice as fast; the first frame after the press only starts the clock.
    await press(wrapper, "j");
    frames.splice(0).forEach((callback) => callback(3000));
    frames.splice(0).forEach((callback) => callback(3500));
    await flushPromises();
    expect(timeLabel(wrapper)).toBe("0:03.0 of 0:12.0");
    frames.splice(0).forEach((callback) => callback(5000));
    await flushPromises();
    expect(timeLabel(wrapper)).toBe("0:00.0 of 0:12.0");
    expect(playLabel(wrapper)).toBe("Play");
    expect(frames).toHaveLength(0);
  });

  it("stops going backward on K and on Space", async () => {
    const { wrapper } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("5");
    await press(wrapper, "j");
    await press(wrapper, "k");
    expect(playLabel(wrapper)).toBe("Play");
    await press(wrapper, "j");
    await press(wrapper, " ");
    expect(playLabel(wrapper)).toBe("Play");
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("steps one frame with the arrows, stopping play", async () => {
    const { wrapper, element } = await mountReady();
    await press(wrapper, "ArrowRight");
    expect(element.currentTime).toBeCloseTo(10 + FRAME_S, 6);
    await press(wrapper, "ArrowLeft");
    await press(wrapper, "ArrowLeft");
    expect(element.currentTime).toBe(10);
  });

  it("cuts the range marked with I and O on Delete, as one undo step, and clears the marks", async () => {
    const { wrapper } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("2");
    await press(wrapper, "i");
    await wrapper.get("#edit-video-time").setValue("5");
    await press(wrapper, "o");
    await press(wrapper, "Delete");
    expect(timeLabel(wrapper)).toBe("0:02.0 of 0:09.0");
    await press(wrapper, "Backspace");
    expect(timeLabel(wrapper)).toContain("of 0:09.0");
    await wrapper.get('[data-testid="edit-video-undo"]').trigger("click");
    expect(timeLabel(wrapper)).toContain("of 0:12.0");
  });

  it("marks and cuts from the buttons at the detailed level, which show the marked times", async () => {
    localStorage.setItem("editVideoLevel", "detailed");
    reloadEditLevel();
    const { wrapper } = await mountReady();
    expect(wrapper.get('[data-testid="edit-video-cut-marked"]').attributes("disabled")).toBeDefined();
    await wrapper.get("#edit-video-time").setValue("1");
    await wrapper.get('[data-testid="edit-video-mark-in"]').trigger("click");
    await wrapper.get("#edit-video-time").setValue("4");
    await wrapper.get('[data-testid="edit-video-mark-out"]').trigger("click");
    expect(wrapper.get('[data-testid="edit-video-marked"]').text()).toBe("In 0:01.0, out 0:04.0");
    await wrapper.get('[data-testid="edit-video-cut-marked"]').trigger("click");
    await flushPromises();
    expect(timeLabel(wrapper)).toBe("0:01.0 of 0:09.0");
    expect(wrapper.get('[data-testid="edit-video-marked"]').text()).toBe("In not set, out not set");
  });

  it("clears the marks when the clips change or undo steps, so Delete cannot cut a place that moved", async () => {
    localStorage.setItem("editVideoLevel", "detailed");
    reloadEditLevel();
    const { wrapper } = await mountReady();
    const marked = () => wrapper.get('[data-testid="edit-video-marked"]').text();
    const markOneToFour = async () => {
      await wrapper.get("#edit-video-time").setValue("1");
      await press(wrapper, "i");
      await wrapper.get("#edit-video-time").setValue("4");
      await press(wrapper, "o");
    };
    await markOneToFour();
    await wrapper.get('[data-testid="edit-video-split"]').trigger("click");
    expect(marked()).toBe("In not set, out not set");
    await press(wrapper, "Delete");
    expect(timeLabel(wrapper)).toContain("of 0:12.0");
    await markOneToFour();
    await wrapper.get('[data-testid="edit-video-undo"]').trigger("click");
    expect(marked()).toBe("In not set, out not set");
  });

  it("keeps the marks when only the text over the video changes", async () => {
    localStorage.setItem("editVideoLevel", "detailed");
    reloadEditLevel();
    const { wrapper } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("1");
    await press(wrapper, "i");
    await wrapper.get('[data-testid="edit-video-text-position"]').setValue("middle");
    expect(wrapper.get('[data-testid="edit-video-marked"]').text()).toBe("In 0:01.0, out not set");
  });

  it("leaves keys typed into a field alone", async () => {
    localStorage.setItem("editVideoLevel", "detailed");
    reloadEditLevel();
    const { wrapper } = await mountReady();
    const field = wrapper.find('[data-testid="edit-video-text-words"]');
    expect(field.exists()).toBe(true);
    await field.trigger("keydown", { key: " " });
    await field.trigger("keydown", { key: "l" });
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("leaves Space to a focused button", async () => {
    const { wrapper } = await mountReady();
    await press(wrapper, " ", '[data-testid="edit-video-send"]');
    expect(playSpy).not.toHaveBeenCalled();
  });
});
