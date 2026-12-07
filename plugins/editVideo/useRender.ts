import { computed, type ComputedRef, type Ref } from "vue";
import type { Clip, TimedText } from "./edit";
import { renderableSegments, type Renderable } from "./renderable";
import type { CaptionsFix, CaptionsFixAnswer } from "./captionsFix";
import { cancelRender, renderStatus, saveCaptionsFix, startRender } from "./renderClient";
import type { RenderStatus } from "./renderStatus";
import { useJobFollower } from "./useJobFollower";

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

export const sameJson = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other);

export function useRender(videoPath: () => string | null, clips: () => readonly Clip[], texts: () => readonly TimedText[]): Render {
  const { status, settle } = useJobFollower(videoPath, {
    read: renderStatus,
    running: (each: RenderStatus) => each.state === "rendering",
    idle: (each: RenderStatus) => each.state === "idle",
  });
  const renderable = computed(() => renderableSegments(clips()));
  const rendering = computed(() => status.value?.state === "rendering");
  const stale = computed(() => status.value?.state === "done" && !(sameJson(status.value.clips, clips()) && sameJson(status.value.texts, texts())));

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

  return { status, renderable, rendering, stale, start, cancel, fixCaptions };
}
