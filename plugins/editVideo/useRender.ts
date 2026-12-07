import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef, type Ref } from "vue";
import type { Clip } from "./edit";
import { renderableRanges, type Renderable } from "./renderable";
import { cancelRender, renderStatus, startRender } from "./renderClient";
import type { RenderStatus } from "./renderStatus";
import { POLL_INTERVAL_MS } from "./useAutoEdit";

// The card's render: whether its edit can be rendered here, the server's status while it renders, and whether a
// finished file is still of the edit on the card. A render started before the card opened is found again.

export interface Render {
  status: Ref<RenderStatus | null>;
  renderable: ComputedRef<Renderable>;
  rendering: ComputedRef<boolean>;
  /** The finished file is of clips the card no longer has. */
  stale: ComputedRef<boolean>;
  start: () => Promise<void>;
  cancel: () => Promise<void>;
}

const sameClips = (one: readonly Clip[], other: readonly Clip[]): boolean => JSON.stringify(one) === JSON.stringify(other);

export function useRender(videoPath: () => string | null, clips: () => readonly Clip[]): Render {
  const status = ref<RenderStatus | null>(null);
  const closed = { now: false, polling: false };
  const renderable = computed(() => renderableRanges(clips()));
  const rendering = computed(() => status.value?.state === "rendering");
  const stale = computed(() => status.value?.state === "done" && !sameClips(status.value.clips, clips()));

  const wait = () => new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

  /** Asks again until the render is no longer running; one follower at a time, however many answers started one. */
  async function follow(video: string): Promise<void> {
    if (closed.polling || closed.now || status.value?.state !== "rendering") return;
    closed.polling = true;
    await wait();
    const next = closed.now ? null : await renderStatus(video);
    closed.polling = false;
    if (next === null || closed.now) return;
    status.value = next;
    await follow(video);
  }

  async function settle(video: string, answer: Promise<RenderStatus>): Promise<void> {
    const next = await answer;
    if (closed.now) return;
    status.value = next;
    await follow(video);
  }

  const start = async () => {
    const video = videoPath();
    if (video === null || !renderable.value.ok || rendering.value) return;
    await settle(video, startRender(video, clips()));
  };
  const cancel = async () => {
    const video = videoPath();
    if (video !== null) await settle(video, cancelRender(video));
  };

  onMounted(async () => {
    const video = videoPath();
    if (video === null) return;
    const found = await renderStatus(video);
    if (!closed.now && found.state !== "idle") await settle(video, Promise.resolve(found));
  });
  onBeforeUnmount(() => {
    closed.now = true;
  });
  return { status, renderable, rendering, stale, start, cancel };
}
