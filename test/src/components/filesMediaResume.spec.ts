import { describe, it, expect } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import FilesMediaView from "../../../src/components/FilesMediaView.vue";

// #4059. A rewritten video or sound picks up where it was: the pane swaps `src` for the new version,
// and a browser would otherwise start it over, paused.

interface Medium {
  time_s: number;
  paused: boolean;
  duration_s: number;
}

/** jsdom plays nothing, so the element stands in for a browser: each `src` is its own medium, and the
 *  moment the DOM writes a new one the player is back at the start, paused — what a real element does,
 *  and what a reader that ran after the DOM patch would see. */
class FakePlayer {
  readonly media = new Map<string, Medium>();
  plays = 0;
  readonly element: HTMLMediaElement;
  constructor(element: HTMLMediaElement) {
    this.element = element;
    const current = (): Medium => this.mediumFor(element.getAttribute("src") ?? "");
    Object.defineProperty(element, "currentTime", { get: () => current().time_s, set: (v: number) => (current().time_s = v), configurable: true });
    Object.defineProperty(element, "paused", { get: () => current().paused, configurable: true });
    Object.defineProperty(element, "duration", { get: () => current().duration_s, configurable: true });
    element.play = async () => {
      this.plays += 1;
      current().paused = false;
    };
  }
  mediumFor(src: string): Medium {
    const known = this.media.get(src);
    if (known) return known;
    const fresh = { time_s: 0, paused: true, duration_s: Number.NaN };
    this.media.set(src, fresh);
    return fresh;
  }
  /** Where the current medium is, as the browser would report it. */
  now(): Medium {
    return this.mediumFor(this.element.getAttribute("src") ?? "");
  }
}

const V1 = "/api/files/raw?path=out%2Fclip.mp4&v=1";
const V2 = "/api/files/raw?path=out%2Fclip.mp4&v=2";
const V3 = "/api/files/raw?path=out%2Fclip.mp4&v=3";
const OTHER = "/api/files/raw?path=out%2Fother.mp4&v=1";

function mountAt(kind: "video" | "audio", src: string, at: Partial<Medium>): { w: VueWrapper; player: FakePlayer } {
  const w = mount(FilesMediaView, { props: { kind, src, name: "clip" } });
  const player = new FakePlayer(w.find(kind).element as HTMLMediaElement);
  Object.assign(player.mediumFor(src), { time_s: 0, paused: true, duration_s: 60 }, at);
  return { w, player };
}

/** The new version's metadata arriving: its length becomes known, then the element says so. */
async function loaded(w: VueWrapper, player: FakePlayer, kind: "video" | "audio", duration_s = 60): Promise<void> {
  player.now().duration_s = duration_s;
  await w.find(kind).trigger("loadedmetadata");
}

describe("FilesMediaView resume", () => {
  it.each(["video", "audio"] as const)("a new version of the playing %s resumes where it was and keeps playing", async (kind) => {
    const { w, player } = mountAt(kind, V1, { time_s: 12, paused: false });
    await w.setProps({ src: V2 });
    await loaded(w, player, kind);
    expect(player.now()).toMatchObject({ time_s: 12, paused: false });
    expect(player.plays).toBe(1);
  });

  it("a paused one resumes at its place and stays paused", async () => {
    const { w, player } = mountAt("video", V1, { time_s: 30, paused: true });
    await w.setProps({ src: V2 });
    await loaded(w, player, "video");
    expect(player.now()).toMatchObject({ time_s: 30, paused: true });
    expect(player.plays).toBe(0);
  });

  it("a playing one stops at the end of a shorter new version rather than being told to play", async () => {
    const { w, player } = mountAt("video", V1, { time_s: 50, paused: false });
    await w.setProps({ src: V2 });
    await loaded(w, player, "video", 20);
    expect(player.now().time_s).toBe(20);
    expect(player.plays).toBe(0);
  });

  it("keeps the first place through a second rewrite that lands before the first one loaded", async () => {
    const { w, player } = mountAt("video", V1, { time_s: 12, paused: false });
    await w.setProps({ src: V2 });
    await w.setProps({ src: V3 });
    await loaded(w, player, "video");
    expect(player.now()).toMatchObject({ time_s: 12, paused: false });
    expect(player.plays).toBe(1);
  });

  it("forgets the place when another file opens while a new version is loading", async () => {
    const { w, player } = mountAt("video", V1, { time_s: 12, paused: false });
    await w.setProps({ src: V2 });
    await w.setProps({ src: OTHER });
    await loaded(w, player, "video");
    expect(player.now()).toMatchObject({ time_s: 0, paused: true });
    expect(player.plays).toBe(0);
  });

  it("another file starts from the beginning", async () => {
    const { w, player } = mountAt("video", V1, { time_s: 12, paused: false });
    await w.setProps({ src: OTHER });
    await loaded(w, player, "video");
    expect(player.now()).toMatchObject({ time_s: 0, paused: true });
    expect(player.plays).toBe(0);
  });

  it("restores once: a later metadata event leaves the player where the user put it", async () => {
    const { w, player } = mountAt("video", V1, { time_s: 12, paused: false });
    await w.setProps({ src: V2 });
    await loaded(w, player, "video");
    player.now().time_s = 40;
    await loaded(w, player, "video");
    expect(player.now().time_s).toBe(40);
    expect(player.plays).toBe(1);
  });

  it("keeps the same element across a new version", async () => {
    const { w, player } = mountAt("video", V1, { time_s: 12, paused: false });
    await w.setProps({ src: V2 });
    expect(w.find("video").element).toBe(player.element);
  });
});
