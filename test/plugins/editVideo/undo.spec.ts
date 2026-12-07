import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { reloadEditLevel } from "../../../plugins/editVideo/useEditLevel";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";

vi.mock("../../../plugins/editVideo/videoSource", () => ({ grantedVideoUrl: vi.fn() }));
const { grantedVideoUrl } = await import("../../../plugins/editVideo/videoSource");
const View = (await import("../../../plugins/editVideo/View.vue")).default;

vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

const args = {
  videoPath: "/v/talk.mp4",
  clips: [
    { start: 10, end: 20 },
    { start: 0, end: 4 },
  ],
};

function result(): ToolResultComplete {
  const { data, message } = buildEditVideoResult(args);
  return { toolName: "editVideo", uuid: "u1", message, data };
}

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

async function mountReady() {
  const wrapper = mount(View, { props: { selectedResult: result(), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
  await flushPromises();
  const player = wrapper.get<HTMLVideoElement>('[data-testid="edit-video-player"]');
  Object.defineProperty(player.element, "currentTime", { value: 0, writable: true });
  Object.defineProperty(player.element, "playbackRate", { value: 1, writable: true });
  await player.trigger("loadedmetadata");
  return wrapper;
}
type Card = Awaited<ReturnType<typeof mountReady>>;

/** How many clips the edit the card last kept has. */
function keptClips(wrapper: Card): number | undefined {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  const edit = viewState && typeof viewState === "object" && "edit" in viewState ? viewState.edit : undefined;
  return edit && typeof edit === "object" && "clips" in edit && Array.isArray(edit.clips) ? edit.clips.length : undefined;
}

describe("editVideo undo and redo", () => {
  it("undoes a deleted clip by the button and redoes it by the keys", async () => {
    const wrapper = await mountReady();
    expect(wrapper.get('[data-testid="edit-video-undo"]').attributes("disabled")).toBeDefined();
    await wrapper.get('[data-testid="edit-video-bar-1"]').trigger("click");
    await wrapper.get('[data-testid="edit-video-delete"]').trigger("click");
    expect(keptClips(wrapper)).toBe(1);
    await wrapper.get('[data-testid="edit-video-undo"]').trigger("click");
    expect(keptClips(wrapper)).toBe(2);
    expect(wrapper.findAll('[data-testid^="edit-video-bar-"]')).toHaveLength(2);
    await wrapper.get('[data-testid="edit-video-card"]').trigger("keydown", { key: "Z", metaKey: true, shiftKey: true });
    expect(keptClips(wrapper)).toBe(1);
  });

  it("clears the clip selection on a step, since the clip may be gone", async () => {
    const wrapper = await mountReady();
    await wrapper.get('[data-testid="edit-video-bar-1"]').trigger("click");
    await wrapper.get('[data-testid="edit-video-delete"]').trigger("click");
    await wrapper.get('[data-testid="edit-video-undo"]').trigger("click");
    expect(wrapper.get('[data-testid="edit-video-delete"]').attributes("disabled")).toBeDefined();
  });
});
