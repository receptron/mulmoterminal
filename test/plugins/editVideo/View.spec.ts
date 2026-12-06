import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { reloadEditLevel } from "../../../plugins/editVideo/useEditLevel";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";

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
  // These cover the detailed level's controls; the simple level is the default and has its own spec.
  localStorage.setItem("editVideoLevel", "detailed");
  reloadEditLevel();
  sendTextMessage.mockClear();
  playSpy.mockClear();
  pauseSpy.mockClear();
  frames.length = 0;
  vi.mocked(grantedVideoUrl).mockReset().mockResolvedValue(GRANTED_URL);
  vi.mocked(client.autoEditStatus).mockReset().mockResolvedValue({ state: "none" });
  vi.mocked(client.startAutoEdit).mockReset().mockResolvedValue({ state: "queued" });
  vi.mocked(client.fixTranscriptLine).mockReset();
  vi.mocked(client.downloadModel).mockReset();
  vi.mocked(client.modelStatus).mockReset();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const sendTextMessage = vi.fn(() => true);

async function mountReady(extra: Record<string, unknown> = {}, viewState?: Record<string, unknown>) {
  const wrapper = mount(View, {
    props: { selectedResult: { ...resultFor(extra), ...(viewState ? { viewState } : {}) }, sendTextMessage },
    attachTo: document.body,
  });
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

  it("names the video by its file name in the toolbar, with the whole path as the tooltip", async () => {
    const { wrapper } = await mountReady();
    const title = wrapper.get('[data-testid="edit-video-title"]');
    expect(title.text()).toContain("talk.mp4");
    expect(title.text()).not.toContain("/v/");
    expect(title.attributes("title")).toBe("/v/talk.mp4");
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
    await wrapper.findAll('[data-testid="edit-video-text-jump"]')[0]?.trigger("click");
    await flushPromises();
    expect(element.currentTime).toBe(10);
    expect(wrapper.findAll('[data-testid="edit-video-text-item"]')[0]?.attributes("aria-current")).toBe("true");
    expect(element.playbackRate).toBe(1);
    expect(playSpy).toHaveBeenCalledTimes(1);
    await wrapper.get('[data-testid="edit-video-play"]').trigger("click");
    playSpy.mockClear();
    await wrapper.findAll('[data-testid="edit-video-text-jump"]')[1]?.trigger("click");
    await flushPromises();
    expect(element.currentTime).toBe(0);
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("says when the video cannot be loaded", async () => {
    vi.mocked(grantedVideoUrl).mockRejectedValue(new Error("file grant missing for /v/talk.mp4"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const wrapper = mount(View, { props: { selectedResult: resultFor(), sendTextMessage } });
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
    expect(mount(View, { props: { selectedResult, sendTextMessage } }).html()).toBe("<!--v-if-->");
  });
});

/** The edit the card last kept in viewState. */
const keptEdit = (wrapper: VueWrapper) => {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  return viewState && typeof viewState === "object" && "edit" in viewState ? viewState.edit : undefined;
};
const KEPT_TEXTS = [
  { text: "Welcome", start: 0, end: 3, position: "top" },
  { text: "<b>fast</b>", start: 10, end: 12, position: "bottom" },
];
const button = (wrapper: VueWrapper, name: string) => wrapper.get(`[data-testid="edit-video-${name}"]`);

describe("editing the clips", () => {
  // Every element is 200 px wide: the first clip's bar (10 s of source) is 0.05 s a pixel.
  beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 200, height: 40 }));
    Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  });
  afterEach(() => {
    vi.mocked(Element.prototype.getBoundingClientRect).mockRestore();
  });

  it("drags a clip's end to trim it, showing the frame there, and keeps it on release with the text untouched", async () => {
    const { wrapper, element } = await mountReady();
    await button(wrapper, "trim-end-0").trigger("pointerdown", { clientX: 200, pointerId: 1 });
    await button(wrapper, "trim-end-0").trigger("pointermove", { clientX: 100, pointerId: 1 });
    expect(element.currentTime).toBe(15);
    expect(wrapper.emitted("updateResult")).toBeUndefined();
    expect(timeLabel(wrapper)).toBe("0:05.0 of 0:07.0");
    await button(wrapper, "trim-end-0").trigger("pointerup", { pointerId: 1 });
    expect(keptEdit(wrapper)).toEqual({
      videoPath: "/v/talk.mp4",
      clips: [
        { start: 10, end: 15, speed: 1 },
        { start: 0, end: 4, speed: 2 },
      ],
      texts: KEPT_TEXTS,
    });
  });

  it("puts the clip back, and keeps that, when the browser cancels the drag", async () => {
    const { wrapper } = await mountReady();
    await button(wrapper, "trim-start-0").trigger("pointerdown", { clientX: 0, pointerId: 1 });
    await button(wrapper, "trim-start-0").trigger("pointermove", { clientX: 100, pointerId: 1 });
    expect(button(wrapper, "bar-0").attributes("aria-label")).toContain("0:15.0 to 0:20.0");
    await button(wrapper, "trim-start-0").trigger("pointercancel", { pointerId: 1 });
    expect(keptEdit(wrapper)).toMatchObject({
      clips: [
        { start: 10, end: 20 },
        { start: 0, end: 4 },
      ],
    });
    expect(button(wrapper, "bar-0").attributes("aria-label")).toContain("0:10.0 to 0:20.0");
  });

  it("keeps a drag whose capture is lost without a pointerup, and lets the next drag start", async () => {
    const { wrapper } = await mountReady();
    await button(wrapper, "trim-end-0").trigger("pointerdown", { clientX: 200, pointerId: 1 });
    await button(wrapper, "trim-end-0").trigger("pointermove", { clientX: 100, pointerId: 1 });
    await button(wrapper, "trim-end-0").trigger("lostpointercapture", { pointerId: 1 });
    expect(keptEdit(wrapper)).toMatchObject({ clips: [{ start: 10, end: 15 }, {}] });
    await button(wrapper, "trim-start-0").trigger("pointerdown", { clientX: 0, pointerId: 2 });
    await button(wrapper, "trim-start-0").trigger("pointermove", { clientX: 40, pointerId: 2 });
    await button(wrapper, "trim-start-0").trigger("pointerup", { pointerId: 2 });
    expect(keptEdit(wrapper)).toMatchObject({ clips: [{ start: 11, end: 15 }, {}] });
  });

  it("scales a drag by the clip's source seconds, whatever its speed", async () => {
    const { wrapper } = await mountReady();
    // The second clip is 4 s of source at 2x: across its 200 px bar, 0.02 s of source a pixel.
    await button(wrapper, "trim-end-1").trigger("pointerdown", { clientX: 200, pointerId: 1 });
    await button(wrapper, "trim-end-1").trigger("pointermove", { clientX: 100, pointerId: 1 });
    await button(wrapper, "trim-end-1").trigger("pointerup", { pointerId: 1 });
    expect(keptEdit(wrapper)).toMatchObject({
      clips: [
        { start: 10, end: 20 },
        { start: 0, end: 2, speed: 2 },
      ],
    });
  });

  it("lets one pointer own a drag: a second neither takes another handle nor moves this one", async () => {
    const { wrapper } = await mountReady();
    await button(wrapper, "trim-end-0").trigger("pointerdown", { clientX: 200, pointerId: 1 });
    await button(wrapper, "trim-start-1").trigger("pointerdown", { clientX: 0, pointerId: 2 });
    await button(wrapper, "trim-start-1").trigger("pointermove", { clientX: 150, pointerId: 2 });
    await button(wrapper, "trim-start-1").trigger("pointerup", { pointerId: 2 });
    expect(wrapper.emitted("updateResult")).toBeUndefined();
    expect(button(wrapper, "bar-0").attributes("aria-pressed")).toBe("true");
    expect(button(wrapper, "bar-1").attributes("aria-label")).toContain("0:00.0 to 0:04.0");
  });

  it("keeps a drag that is under way when the card goes away", async () => {
    const onUpdateResult = vi.fn();
    const wrapper = mount(View, { props: { selectedResult: resultFor(), sendTextMessage, onUpdateResult } });
    await flushPromises();
    await button(wrapper, "trim-end-0").trigger("pointerdown", { clientX: 200, pointerId: 1 });
    await button(wrapper, "trim-end-0").trigger("pointermove", { clientX: 180, pointerId: 1 });
    expect(onUpdateResult).not.toHaveBeenCalled();
    wrapper.unmount();
    expect(onUpdateResult).toHaveBeenCalledWith({
      viewState: {
        edit: expect.objectContaining({
          clips: [
            { start: 10, end: 19, speed: 1 },
            { start: 0, end: 4, speed: 2 },
          ],
        }),
      },
    });
  });

  it("trims from the keyboard on a focused handle: a tenth of a second, a second with Shift", async () => {
    const { wrapper } = await mountReady();
    await button(wrapper, "trim-start-0").trigger("keydown", { key: "ArrowLeft" });
    expect(keptEdit(wrapper)).toMatchObject({ clips: [{ start: 9.9, end: 20 }, {}] });
    await button(wrapper, "trim-end-1").trigger("keydown", { key: "ArrowLeft", shiftKey: true });
    expect(keptEdit(wrapper)).toMatchObject({ clips: [{ start: 9.9 }, { start: 0, end: 3 }] });
  });

  it("splits the clip under the play head, and refuses at a boundary", async () => {
    const { wrapper } = await mountReady();
    expect(button(wrapper, "split").attributes("disabled")).toBeDefined();
    await wrapper.get("#edit-video-time").setValue("5");
    await button(wrapper, "split").trigger("click");
    expect(keptEdit(wrapper)).toEqual({
      videoPath: "/v/talk.mp4",
      clips: [
        { start: 10, end: 15, speed: 1 },
        { start: 15, end: 20, speed: 1 },
        { start: 0, end: 4, speed: 2 },
      ],
      texts: KEPT_TEXTS,
    });
    expect(timeLabel(wrapper)).toBe("0:05.0 of 0:12.0");
    expect(button(wrapper, "split").attributes("disabled")).toBeDefined();
  });

  it("moves the picked clip earlier or later, by its buttons and by the arrow keys with focus following it", async () => {
    const { wrapper } = await mountReady();
    expect(button(wrapper, "move-earlier").attributes("disabled")).toBeDefined();
    await button(wrapper, "bar-1").trigger("click");
    expect(button(wrapper, "move-later").attributes("disabled")).toBeDefined();
    await button(wrapper, "move-earlier").trigger("click");
    expect(keptEdit(wrapper)).toMatchObject({
      clips: [
        { start: 0, end: 4, speed: 2 },
        { start: 10, end: 20 },
      ],
      texts: KEPT_TEXTS,
    });
    expect(button(wrapper, "bar-0").attributes("aria-pressed")).toBe("true");
    await button(wrapper, "bar-0").trigger("keydown", { key: "ArrowRight" });
    await flushPromises();
    expect(keptEdit(wrapper)).toMatchObject({ clips: [{ start: 10 }, { start: 0 }] });
    expect(document.activeElement).toBe(button(wrapper, "bar-1").element);
    await button(wrapper, "bar-1").trigger("keydown", { key: "ArrowRight" });
    expect(keptEdit(wrapper)).toMatchObject({ clips: [{ start: 10 }, { start: 0 }] });
  });

  it("deletes the picked clip, but never the last one", async () => {
    const { wrapper } = await mountReady();
    expect(button(wrapper, "delete").attributes("disabled")).toBeDefined();
    await button(wrapper, "bar-0").trigger("click");
    await button(wrapper, "delete").trigger("click");
    expect(keptEdit(wrapper)).toEqual({ videoPath: "/v/talk.mp4", clips: [{ start: 0, end: 4, speed: 2 }], texts: KEPT_TEXTS });
    expect(timeLabel(wrapper)).toBe("0:00.0 of 0:02.0");
    await button(wrapper, "bar-0").trigger("click");
    expect(button(wrapper, "delete").attributes("disabled")).toBeDefined();
  });

  it("sends the whole edit to the agent, and goes back to the agent's version", async () => {
    const { wrapper } = await mountReady();
    await button(wrapper, "bar-0").trigger("click");
    await button(wrapper, "delete").trigger("click");
    await button(wrapper, "send").trigger("click");
    expect(sendTextMessage).toHaveBeenCalledWith(expect.stringContaining('"clips":[{"start":0,"end":4,"speed":2}]'));
    expect(button(wrapper, "send").text()).toContain("Sent");
    await button(wrapper, "reset").trigger("click");
    expect(keptEdit(wrapper)).toMatchObject({
      clips: [
        { start: 10, end: 20 },
        { start: 0, end: 4 },
      ],
    });
    expect(button(wrapper, "send").text()).not.toContain("Sent");
  });

  it("shows the user's edit from viewState, playing it as it is", async () => {
    const viewState = { edit: { videoPath: "/v/talk.mp4", clips: [{ start: 2, end: 3, speed: 1 }], texts: [] } };
    const { wrapper, element } = await mountReady({}, viewState);
    expect(wrapper.findAll('[data-testid="edit-video-clip"]')).toHaveLength(1);
    expect(element.currentTime).toBe(2);
    expect(timeLabel(wrapper)).toBe("0:00.0 of 0:01.0");
    expect(wrapper.text()).toContain("Shorter");
  });
});

describe("editing the text", () => {
  const row = (wrapper: VueWrapper, index: number) => wrapper.findAll('[data-testid="edit-video-text-item"]')[index];
  const control = (wrapper: VueWrapper, index: number, name: string) => row(wrapper, index)?.get(`[data-testid="edit-video-text-${name}"]`);
  const keptTexts = (wrapper: VueWrapper) => {
    const kept = keptEdit(wrapper);
    return kept && typeof kept === "object" && "texts" in kept ? kept.texts : undefined;
  };

  it("changes the words, keeps them in viewState, and draws them over the picture", async () => {
    const { wrapper } = await mountReady();
    await control(wrapper, 0, "words")?.setValue("  Hello  ");
    expect(keptTexts(wrapper)).toEqual([{ ...KEPT_TEXTS[0], text: "Hello" }, KEPT_TEXTS[1]]);
    expect(texts(wrapper, "top")).toEqual(["Hello"]);
  });

  it("keeps nothing for words emptied out", async () => {
    const { wrapper } = await mountReady();
    await control(wrapper, 0, "words")?.setValue("   ");
    expect(wrapper.emitted("updateResult")).toBeUndefined();
  });

  it("retimes a text's start and end, held inside the edit", async () => {
    const { wrapper } = await mountReady();
    await control(wrapper, 1, "start")?.setValue("8");
    await control(wrapper, 0, "end")?.setValue("20");
    expect(keptTexts(wrapper)).toEqual([
      { ...KEPT_TEXTS[0], end: 12 },
      { ...KEPT_TEXTS[1], start: 8 },
    ]);
  });

  it("moves a whole text to start at the play head, keeping its length", async () => {
    const { wrapper } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("5");
    await control(wrapper, 0, "move")?.trigger("click");
    expect(keptTexts(wrapper)).toEqual([{ ...KEPT_TEXTS[0], start: 5, end: 8 }, KEPT_TEXTS[1]]);
    expect(texts(wrapper, "top")).toEqual(["Welcome"]);
  });

  it("changes where a text sits", async () => {
    const { wrapper } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("11");
    await control(wrapper, 1, "position")?.setValue("middle");
    expect(keptTexts(wrapper)).toEqual([KEPT_TEXTS[0], { ...KEPT_TEXTS[1], position: "middle" }]);
    expect(texts(wrapper, "middle")).toEqual(["<b>fast</b>"]);
    expect(texts(wrapper, "bottom")).toEqual([]);
  });

  it("deletes a text, moving the selection with the rows, and clearing it when the selected one goes", async () => {
    const { wrapper } = await mountReady();
    await control(wrapper, 1, "start")?.trigger("focusin");
    expect(row(wrapper, 1)?.attributes("aria-current")).toBe("true");
    await control(wrapper, 0, "remove")?.trigger("click");
    expect(keptTexts(wrapper)).toEqual([KEPT_TEXTS[1]]);
    expect(row(wrapper, 0)?.attributes("aria-current")).toBe("true");
    await control(wrapper, 0, "remove")?.trigger("click");
    expect(keptTexts(wrapper)).toEqual([]);
    await button(wrapper, "add-text").trigger("click");
    expect(row(wrapper, 0)?.attributes("aria-current")).toBe("true");
  });

  it("adds a text at the play head, selected, at the bottom", async () => {
    const { wrapper } = await mountReady();
    await wrapper.get("#edit-video-time").setValue("4");
    await button(wrapper, "add-text").trigger("click");
    expect(keptTexts(wrapper)).toEqual([...KEPT_TEXTS, { text: "New text", start: 4, end: 7, position: "bottom" }]);
    expect(row(wrapper, 2)?.attributes("aria-current")).toBe("true");
    expect(texts(wrapper, "bottom")).toEqual(["New text"]);
  });

  it("shows the user's text from viewState when the card comes back", async () => {
    const edited = { ...agentArgsEdit(), texts: [{ text: "Mine", start: 1, end: 2, position: "middle" }] };
    const { wrapper } = await mountReady({}, { edit: edited });
    expect(wrapper.findAll('[data-testid="edit-video-text-item"]')).toHaveLength(1);
    expect(control(wrapper, 0, "words")?.element).toHaveProperty("value", "Mine");
  });

  it("sends the text back with the clips, and goes back to the agent's text on reset", async () => {
    const { wrapper } = await mountReady();
    await control(wrapper, 0, "words")?.setValue("Hello");
    await control(wrapper, 0, "start")?.trigger("focusin");
    await button(wrapper, "send").trigger("click");
    expect(sendTextMessage).toHaveBeenCalledWith(expect.stringContaining('"texts":[{"text":"Hello","start":0,"end":3,"position":"top"}'));
    expect(button(wrapper, "send").text()).toContain("Sent");
    await control(wrapper, 1, "position")?.setValue("top");
    expect(button(wrapper, "send").text()).not.toContain("Sent");
    await button(wrapper, "reset").trigger("click");
    expect(keptTexts(wrapper)).toEqual(KEPT_TEXTS);
    expect(row(wrapper, 0)?.attributes("aria-current")).toBeUndefined();
  });

  it("does not start the edit over when Play is pressed on a text past its end, and still restarts from the Play button", async () => {
    const { wrapper, element } = await mountReady();
    await button(wrapper, "bar-0").trigger("click");
    await button(wrapper, "delete").trigger("click");
    await wrapper.get("#edit-video-time").setValue("1");
    playSpy.mockClear();
    await control(wrapper, 1, "jump")?.trigger("click");
    await flushPromises();
    expect(playSpy).not.toHaveBeenCalled();
    expect(element.currentTime).toBe(4);
    expect(timeLabel(wrapper)).toBe("0:02.0 of 0:02.0");
    expect(row(wrapper, 1)?.attributes("aria-current")).toBe("true");
    await button(wrapper, "play").trigger("click");
    await flushPromises();
    expect(element.currentTime).toBe(0);
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("leaves a text past the edit's end when a clip goes, and says it is not seen until it is moved back", async () => {
    const { wrapper } = await mountReady();
    expect(wrapper.find('[data-testid="edit-video-text-after-end"]').exists()).toBe(false);
    await button(wrapper, "bar-0").trigger("click");
    await button(wrapper, "delete").trigger("click");
    expect(keptTexts(wrapper)).toEqual(KEPT_TEXTS);
    expect(row(wrapper, 0)?.find('[data-testid="edit-video-text-after-end"]').exists()).toBe(false);
    expect(row(wrapper, 1)?.find('[data-testid="edit-video-text-after-end"]').exists()).toBe(true);
    await control(wrapper, 1, "move")?.trigger("click");
    expect(keptTexts(wrapper)).toEqual([KEPT_TEXTS[0], { ...KEPT_TEXTS[1], start: 0, end: 2 }]);
    expect(wrapper.find('[data-testid="edit-video-text-after-end"]').exists()).toBe(false);
  });
});

/** The agent's edit of `args`, as the card stores it. */
function agentArgsEdit() {
  return {
    videoPath: args.videoPath,
    clips: [
      { start: 10, end: 20, speed: 1 },
      { start: 0, end: 4, speed: 2 },
    ],
    texts: KEPT_TEXTS,
  };
}

describe("the transcript beside the video", () => {
  // Source lines: 10-13 s plays from the edit's start, where the card opens, 5-8 s is cut, 2-3 s plays at 0:11 (the double-speed clip).
  const lines = [
    { start: 10, end: 13, text: "今日は晴れ" },
    { start: 5, end: 8, text: "えー" },
    { start: 2, end: 3, text: "速いところ" },
  ];

  async function mountWithTranscript() {
    const result = resultFor();
    const selectedResult = { ...result, data: { ...(result.data ?? {}), transcriptPath: "/v/talk.transcript.json", transcript: lines } };
    const wrapper = mount(View, { props: { selectedResult, sendTextMessage }, attachTo: document.body });
    await flushPromises();
    const player = wrapper.get<HTMLVideoElement>('[data-testid="edit-video-player"]');
    fakePlayback(player.element);
    await player.trigger("loadedmetadata");
    return { wrapper, element: player.element };
  }

  const rows = (wrapper: VueWrapper) => wrapper.findAll('[data-testid="edit-video-transcript-line"]');

  it("lists each line with its time in the video, and marks the ones the edit cuts", async () => {
    const { wrapper } = await mountWithTranscript();
    expect(rows(wrapper).map((row) => row.text())).toEqual(["0:10.0今日は晴れ", "0:05.0えー", "0:02.0速いところ"]);
    expect(rows(wrapper).map((row) => row.attributes("data-cut"))).toEqual(["false", "true", "false"]);
    expect(rows(wrapper)[1]?.attributes("disabled")).toBeDefined();
    expect(wrapper.find('[data-testid="edit-video-transcribe"]').exists()).toBe(false);
  });

  it("marks the line being played, and plays from a line where the edit has it", async () => {
    const { wrapper, element } = await mountWithTranscript();
    expect(rows(wrapper)[0]?.classes()).toContain("bg-[var(--ek-bg-selected)]");
    await rows(wrapper)[2]?.trigger("click");
    expect(timeLabel(wrapper)).toBe("0:11.0 of 0:12.0");
    expect(element.currentTime).toBe(2);
    expect(rows(wrapper).map((row) => row.classes().includes("bg-[var(--ek-bg-selected)]"))).toEqual([false, false, true]);
  });

  it("cuts again from the transcript it has, on the server, without asking the agent", async () => {
    const { wrapper } = await mountWithTranscript();
    await wrapper.get('[data-testid="edit-video-auto-cut"]').trigger("click");
    expect(client.startAutoEdit).toHaveBeenCalledWith("/v/talk.mp4", "cut");
    expect(sendTextMessage).not.toHaveBeenCalled();
  });

  it("with no transcript, starts the transcription and the cut", async () => {
    const { wrapper } = await mountReady();
    expect(rows(wrapper)).toHaveLength(0);
    expect(client.startAutoEdit).not.toHaveBeenCalled();
    await wrapper.get('[data-testid="edit-video-transcribe"]').trigger("click");
    expect(client.startAutoEdit).toHaveBeenCalledWith("/v/talk.mp4", "full");
  });

  it("cuts the part a line covers, and puts it back", async () => {
    const { wrapper } = await mountWithTranscript();
    await wrapper.findAll('[data-testid="edit-video-transcript-cut"]')[0]?.trigger("click");
    expect(rows(wrapper).map((row) => row.attributes("data-cut"))).toEqual(["true", "true", "false"]);
    expect(timeLabel(wrapper)).toMatch(/of 0:09\.0$/u);
    await wrapper.findAll('[data-testid="edit-video-transcript-restore"]')[0]?.trigger("click");
    expect(rows(wrapper).map((row) => row.attributes("data-cut"))).toEqual(["false", "true", "false"]);
    expect(timeLabel(wrapper)).toMatch(/of 0:12\.0$/u);
  });

  it("fixes a line's text through the server and lists the transcript it answers", async () => {
    const fixed = [{ start: 10, end: 13, text: "今日は晴れです" }, ...lines.slice(1)];
    vi.mocked(client.fixTranscriptLine).mockResolvedValue({ ok: true, transcriptPath: "/v/talk.transcript.json", transcript: fixed });
    const { wrapper } = await mountWithTranscript();
    await wrapper.findAll('[data-testid="edit-video-transcript-fix"]')[0]?.trigger("click");
    await wrapper.get('[data-testid="edit-video-transcript-input"]').setValue("今日は晴れです");
    await wrapper.get('[data-testid="edit-video-transcript-save"]').trigger("submit");
    await flushPromises();
    expect(client.fixTranscriptLine).toHaveBeenCalledWith({
      videoPath: "/v/talk.mp4",
      transcriptPath: "/v/talk.transcript.json",
      start: 10,
      end: 13,
      was: "今日は晴れ",
      text: "今日は晴れです",
    });
    expect(rows(wrapper)[0]?.text()).toBe("0:10.0今日は晴れです");
    const kept = wrapper.emitted("updateResult")?.at(-1)?.[0];
    expect(kept).toMatchObject({ viewState: { transcript: { transcriptPath: "/v/talk.transcript.json", transcript: fixed } } });
  });

  it("says why a fix was not saved", async () => {
    vi.mocked(client.fixTranscriptLine).mockResolvedValue({ ok: false, error: "no line" });
    const { wrapper } = await mountWithTranscript();
    await wrapper.findAll('[data-testid="edit-video-transcript-fix"]')[0]?.trigger("click");
    await wrapper.get('[data-testid="edit-video-transcript-input"]').setValue("別の文");
    await wrapper.get('[data-testid="edit-video-transcript-save"]').trigger("submit");
    await flushPromises();
    expect(wrapper.text()).toContain("no line");
    expect(rows(wrapper)[0]?.text()).toBe("0:10.0今日は晴れ");
  });
});
