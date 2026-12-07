import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef, type Ref } from "vue";
import type { Clip, TimedText } from "./edit";
import { renderableRanges, type Renderable } from "./renderable";
import type { CaptionsFix, CaptionsFixAnswer } from "./captionsFix";
import { cancelRender, renderStatus, saveCaptionsFix, startRender } from "./renderClient";
import type { RenderStatus } from "./renderStatus";
import { POLL_INTERVAL_MS } from "./useAutoEdit";

// The card's render: whether its edit can be rendered here, the server's status while it renders, and whether a
// finished file is still of the edit on the card. A render started before the card opened is found again.

export interface Render {
  status: Ref<RenderStatus | null>;
  renderable: ComputedRef<Renderable>;
  rendering: ComputedRef<boolean>;
  /** The finished file is of clips or text the card no longer has. */
  stale: ComputedRef<boolean>;
  start: () => Promise<void>;
  cancel: () => Promise<void>;
  /** Saves fixed caption words and follows the burn that starts; answers why when the fix is refused, null when not sent. */
  fixCaptions: (fix: CaptionsFix) => Promise<CaptionsFixAnswer | null>;
}

const same = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other);

export function useRender(videoPath: () => string | null, clips: () => readonly Clip[], texts: () => readonly TimedText[]): Render {
  const status = ref<RenderStatus | null>(null);
  const closed = { now: false, polling: false };
  const renderable = computed(() => renderableRanges(clips()));
  const rendering = computed(() => status.value?.state === "rendering");
  const stale = computed(() => status.value?.state === "done" && !(same(status.value.clips, clips()) && same(status.value.texts, texts())));

  const wait = () => new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  /** Requests numbered as they are sent: an answer to an older request than one already applied is out of date. */
  const tickets = { sent: 0, applied: 0 };

  async function ask(request: () => Promise<RenderStatus>): Promise<RenderStatus | null> {
    const ticket = ++tickets.sent;
    const answer = await request();
    if (closed.now || ticket < tickets.applied) return null;
    tickets.applied = ticket;
    return answer;
  }

  /** Asks again until the render is no longer running; one follower at a time, however many answers started one. */
  async function follow(video: string): Promise<void> {
    if (closed.polling || closed.now || status.value?.state !== "rendering") return;
    closed.polling = true;
    await wait();
    const next = closed.now ? null : await ask(() => renderStatus(video));
    closed.polling = false;
    // A dropped answer ends nothing: whoever was turned away while this one asked relies on it to keep asking.
    if (next !== null) status.value = next;
    await follow(video);
  }

  async function settle(video: string, request: () => Promise<RenderStatus>): Promise<void> {
    const next = await ask(request);
    if (next === null) return;
    status.value = next;
    await follow(video);
  }

  const start = async () => {
    const video = videoPath();
    if (video === null || !renderable.value.ok || rendering.value) return;
    const sent = { clips: clips(), texts: texts() };
    await settle(video, () => startRender(video, sent.clips, sent.texts));
  };
  const cancel = async () => {
    const video = videoPath();
    if (video !== null) await settle(video, () => cancelRender(video));
  };

  const fixCaptions = async (fix: CaptionsFix): Promise<CaptionsFixAnswer | null> => {
    const video = videoPath();
    if (video === null || rendering.value) return null;
    const answer = await saveCaptionsFix({ videoPath: video, ...fix });
    // The burn is followed like a render; the caller only waits for whether the fix was taken.
    if (answer.state === "saved") void settle(video, () => Promise.resolve(answer.status));
    return answer;
  };

  onMounted(async () => {
    const video = videoPath();
    if (video === null) return;
    const found = await ask(() => renderStatus(video));
    if (found === null || found.state === "idle") return;
    status.value = found;
    await follow(video);
  });
  onBeforeUnmount(() => {
    closed.now = true;
  });
  return { status, renderable, rendering, stale, start, cancel, fixCaptions };
}
