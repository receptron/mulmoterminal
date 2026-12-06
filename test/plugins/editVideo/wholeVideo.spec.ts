import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { reloadEditLevel } from "../../../plugins/editVideo/useEditLevel";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";
import { isRecord } from "../../../common/isRecord";
import { WHOLE_VIDEO_CLIP } from "../../../plugins/editVideo/edit";

// A call without clips asks for the whole video (#3840). The server cannot read its length, so the card
// settles the one clip once the player has, keeps it, and rewrites every undo step to it: the user made none of it.

vi.mock("../../../plugins/editVideo/videoSource", () => ({ grantedVideoUrl: vi.fn() }));
const { grantedVideoUrl } = await import("../../../plugins/editVideo/videoSource");
const View = (await import("../../../plugins/editVideo/View.vue")).default;

vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

beforeEach(() => {
  // These cover the detailed level's controls; the simple level is the default and has its own spec.
  localStorage.setItem("editVideoLevel", "detailed");
  reloadEditLevel();
  vi.mocked(grantedVideoUrl).mockReset().mockResolvedValue("http://localhost/v.mp4");
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function result(args: Record<string, unknown>): ToolResultComplete {
  const { data, message } = buildEditVideoResult({ videoPath: "/v/talk.mp4", ...args });
  return { toolName: "editVideo", uuid: "u1", message, data };
}

/** Mounts the card and has the player report `duration_s` (jsdom's own is NaN, as for a file not yet read). */
async function mountWith(args: Record<string, unknown>, duration_s: number, viewState?: Record<string, unknown>) {
  const selectedResult = { ...result(args), ...(viewState ? { viewState } : {}) };
  const wrapper = mount(View, { props: { selectedResult, sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
  await flushPromises();
  const player = wrapper.get<HTMLVideoElement>('[data-testid="edit-video-player"]');
  Object.defineProperty(player.element, "currentTime", { value: 0, writable: true });
  Object.defineProperty(player.element, "playbackRate", { value: 1, writable: true });
  Object.defineProperty(player.element, "duration", { value: duration_s });
  await player.trigger("loadedmetadata");
  return wrapper;
}

const clipRows = (wrapper: VueWrapper) => wrapper.findAll('[data-testid="edit-video-clip"]').map((row) => row.text());
const timeLabel = (wrapper: VueWrapper) => wrapper.get('[data-testid="edit-video-time-label"]').text();

/** The clips of the edit the card last kept, or undefined when it kept none. */
function keptClips(wrapper: VueWrapper): unknown {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = isRecord(update) ? update.viewState : undefined;
  const edit = isRecord(viewState) ? viewState.edit : undefined;
  return isRecord(edit) ? edit.clips : undefined;
}

describe("editVideo — the whole video", () => {
  it("gives the one clip the length the player read, and keeps it", async () => {
    const wrapper = await mountWith({}, 42.5);
    expect(clipRows(wrapper)).toEqual(["10:00.0 to 0:42.5"]);
    expect(timeLabel(wrapper)).toBe("0:00.0 of 0:42.5");
    expect(keptClips(wrapper)).toEqual([{ start: 0, end: 42.5, speed: 1 }]);
  });

  it("starts undo there: nothing to undo straight after, and an undone edit goes back to it, not to the stand-in", async () => {
    const wrapper = await mountWith({}, 42.5);
    expect(wrapper.get('[data-testid="edit-video-undo"]').attributes("disabled")).toBeDefined();
    await wrapper.get('[data-testid="edit-video-add-text"]').trigger("click");
    await wrapper.get('[data-testid="edit-video-undo"]').trigger("click");
    expect(keptClips(wrapper)).toEqual([{ start: 0, end: 42.5, speed: 1 }]);
    expect(clipRows(wrapper)).toEqual(["10:00.0 to 0:42.5"]);
  });

  it("goes back to the measured whole video, not the stand-in, on Back to the agent's version", async () => {
    const wrapper = await mountWith({}, 42.5);
    await wrapper.get('[data-testid="edit-video-reset"]').trigger("click");
    expect(keptClips(wrapper)).toEqual([{ start: 0, end: 42.5, speed: 1 }]);
  });

  it("keeps text added while the video loaded, and still gives the clip its length", async () => {
    const wrapper = mount(View, { props: { selectedResult: result({}), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
    await flushPromises();
    await wrapper.get('[data-testid="edit-video-add-text"]').trigger("click");
    const player = wrapper.get<HTMLVideoElement>('[data-testid="edit-video-player"]');
    Object.defineProperty(player.element, "currentTime", { value: 0, writable: true });
    Object.defineProperty(player.element, "duration", { value: 42.5 });
    await player.trigger("loadedmetadata");
    expect(keptClips(wrapper)).toEqual([{ start: 0, end: 42.5, speed: 1 }]);
    expect(wrapper.findAll('[data-testid="edit-video-text-item"]')).toHaveLength(1);
  });

  it("keeps text added while the video loaded undoable, around the measured clip", async () => {
    const wrapper = mount(View, { props: { selectedResult: result({}), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
    await flushPromises();
    await wrapper.get('[data-testid="edit-video-add-text"]').trigger("click");
    const player = wrapper.get<HTMLVideoElement>('[data-testid="edit-video-player"]');
    Object.defineProperty(player.element, "currentTime", { value: 0, writable: true });
    Object.defineProperty(player.element, "duration", { value: 42.5 });
    await player.trigger("loadedmetadata");
    const texts = () => wrapper.findAll('[data-testid="edit-video-text-item"]');
    await wrapper.get('[data-testid="edit-video-undo"]').trigger("click");
    expect(texts()).toHaveLength(0);
    expect(keptClips(wrapper)).toEqual([{ start: 0, end: 42.5, speed: 1 }]);
    await wrapper.get('[data-testid="edit-video-redo"]').trigger("click");
    expect(texts()).toHaveLength(1);
    expect(keptClips(wrapper)).toEqual([{ start: 0, end: 42.5, speed: 1 }]);
  });

  // Nobody can choose the stand-in (it runs a day, longer than any video), so a card that kept it while
  // the video was loading and is drawn again still gets the length — and keeps the text kept with it.
  it("settles a stand-in kept while the video loaded, keeping what was kept with it", async () => {
    const kept = { videoPath: "/v/talk.mp4", clips: [WHOLE_VIDEO_CLIP], texts: [{ text: "Hi", start: 0, end: 2, position: "bottom" }] };
    const wrapper = await mountWith({}, 42.5, { edit: kept });
    expect(keptClips(wrapper)).toEqual([{ start: 0, end: 42.5, speed: 1 }]);
    expect(wrapper.findAll('[data-testid="edit-video-text-item"]')).toHaveLength(1);
  });

  it("leaves an edit the user already kept as it is", async () => {
    const own = { videoPath: "/v/talk.mp4", clips: [{ start: 5, end: 9, speed: 1 }], texts: [] };
    const wrapper = await mountWith({}, 42.5, { edit: own });
    expect(clipRows(wrapper)).toEqual(["10:05.0 to 0:09.0"]);
    expect(wrapper.emitted("updateResult")).toBeUndefined();
  });

  it("keeps the stand-in when the player reads no length", async () => {
    const wrapper = await mountWith({}, Number.NaN);
    expect(clipRows(wrapper)).toEqual(["10:00.0 to 24:00:00.0"]);
    expect(wrapper.emitted("updateResult")).toBeUndefined();
  });

  it("does nothing of the kind for an edit with its own clips (control)", async () => {
    const wrapper = await mountWith({ clips: [{ start: 2, end: 6 }] }, 42.5);
    expect(clipRows(wrapper)).toEqual(["10:02.0 to 0:06.0"]);
    expect(wrapper.emitted("updateResult")).toBeUndefined();
  });
});
