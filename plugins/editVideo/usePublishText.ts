import { computed, type ComputedRef, type Ref } from "vue";
import type { Clip } from "./edit";
import { cancelPublishText, publishTextStatus, startPublishText } from "./publishTextClient";
import type { PublishTextStatus } from "./publishTextStatus";
import { useJobFollower } from "./useJobFollower";
import { sameClips } from "./useRender";

// The card's publish text: the server's status while Claude Code writes it, and whether a finished text is still of the
// edit on the card. Writing started before the card opened is found again.

export interface PublishText {
  status: Ref<PublishTextStatus | null>;
  writing: ComputedRef<boolean>;
  /** The finished text is of clips the card no longer has. */
  stale: ComputedRef<boolean>;
  start: () => Promise<void>;
  cancel: () => Promise<void>;
}

export function usePublishText(videoPath: () => string | null, clips: () => readonly Clip[]): PublishText {
  const { status, settle } = useJobFollower(videoPath, {
    read: publishTextStatus,
    running: (each: PublishTextStatus) => each.state === "writing",
    idle: (each: PublishTextStatus) => each.state === "idle",
  });
  const writing = computed(() => status.value?.state === "writing");
  const stale = computed(() => status.value?.state === "done" && !sameClips(status.value.clips, clips()));

  const start = async () => {
    const video = videoPath();
    if (video === null || writing.value) return;
    await settle(video, () => startPublishText(video));
  };
  const cancel = async () => {
    const video = videoPath();
    if (video !== null) await settle(video, () => cancelPublishText(video));
  };
  return { status, writing, stale, start, cancel };
}
