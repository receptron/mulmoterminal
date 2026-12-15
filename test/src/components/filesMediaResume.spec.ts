import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import FilesMediaView from "../../../src/components/FilesMediaView.vue";

// #4059. A rewritten video or sound picks up where it was: the pane swaps `src` for the new version,
// and a browser would otherwise start it over, paused.

interface FakePlayback {
  currentTime: number;
  paused: boolean;
  duration: number;
  plays: number;
}

/** jsdom plays nothing, so the element's clock and play state are stood in for. */
function fakePlayback(element: HTMLMediaElement, state: FakePlayback): void {
  Object.defineProperty(element, "currentTime", { get: () => state.currentTime, set: (v: number) => (state.currentTime = v), configurable: true });
  Object.defineProperty(element, "paused", { get: () => state.paused, configurable: true });
  Object.defineProperty(element, "duration", { get: () => state.duration, configurable: true });
  element.play = async () => {
    state.plays += 1;
    state.paused = false;
  };
}

async function swap(kind: "video" | "audio", from: string, to: string, state: FakePlayback, duration_s = 60) {
  const w = mount(FilesMediaView, { props: { kind, src: from, name: "clip" } });
  const element = w.find(kind).element as HTMLMediaElement;
  fakePlayback(element, state);
  await w.setProps({ src: to });
  // A new src is a new medium: what was playing is gone until its metadata arrives.
  state.currentTime = 0;
  state.paused = true;
  state.duration = duration_s;
  await w.find(kind).trigger("loadedmetadata");
  return w;
}

const V1 = "/api/files/raw?path=out%2Fclip.mp4&v=1";
const V2 = "/api/files/raw?path=out%2Fclip.mp4&v=2";

describe("FilesMediaView resume", () => {
  it.each(["video", "audio"] as const)("a new version of the playing %s resumes where it was and keeps playing", async (kind) => {
    const state = { currentTime: 12, paused: false, duration: 60, plays: 0 };
    await swap(kind, V1, V2, state);
    expect(state.currentTime).toBe(12);
    expect(state.plays).toBe(1);
  });

  it("a paused one resumes at its place and stays paused", async () => {
    const state = { currentTime: 30, paused: true, duration: 60, plays: 0 };
    await swap("video", V1, V2, state);
    expect(state.currentTime).toBe(30);
    expect(state.plays).toBe(0);
  });

  it("stops at the end of a shorter new version", async () => {
    const state = { currentTime: 50, paused: true, duration: 60, plays: 0 };
    await swap("video", V1, V2, state, 20);
    expect(state.currentTime).toBe(20);
  });

  it("another file starts from the beginning", async () => {
    const state = { currentTime: 12, paused: false, duration: 60, plays: 0 };
    await swap("video", V1, "/api/files/raw?path=out%2Fother.mp4&v=1", state);
    expect(state.currentTime).toBe(0);
    expect(state.plays).toBe(0);
  });

  it("a metadata event with nothing pending changes nothing", async () => {
    const w = mount(FilesMediaView, { props: { kind: "video", src: V1, name: "clip" } });
    const state = { currentTime: 5, paused: true, duration: 60, plays: 0 };
    fakePlayback(w.find("video").element as HTMLMediaElement, state);
    await w.find("video").trigger("loadedmetadata");
    expect(state).toEqual({ currentTime: 5, paused: true, duration: 60, plays: 0 });
  });
});
