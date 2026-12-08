import { computed, type ComputedRef, type Ref } from "vue";
import type { Clip } from "./edit";
import type { OutputJobClient } from "./outputJobClient";
import type { OutputJobStatus } from "./outputJobStatus";
import { useJobFollower } from "./useJobFollower";
import { sameJson } from "./useRender";

// One of the card's output jobs: the server's status while it works, and whether a finished file is still of the edit
// on the card. A job started before the card opened is found again.

export interface OutputJob<Done extends object, Asked extends object = never> {
  status: Ref<OutputJobStatus<Done> | null>;
  working: ComputedRef<boolean>;
  /** The finished file is of clips the card no longer has. */
  stale: ComputedRef<boolean>;
  start: (asked?: Asked) => Promise<void>;
  cancel: () => Promise<void>;
}

export function useOutputJob<Done extends object, Asked extends object = never>(
  client: OutputJobClient<Done, Asked>,
  videoPath: () => string | null,
  clips: () => readonly Clip[],
): OutputJob<Done, Asked> {
  const { status, settle } = useJobFollower(videoPath, {
    read: client.status,
    running: (each: OutputJobStatus<Done>) => each.state === "working",
    idle: (each: OutputJobStatus<Done>) => each.state === "idle",
  });
  const working = computed(() => status.value?.state === "working");
  const stale = computed(() => status.value?.state === "done" && !sameJson(status.value.clips, clips()));

  const start = async (asked?: Asked) => {
    const video = videoPath();
    if (video === null || working.value) return;
    await settle(video, () => client.start(video, asked));
  };
  const cancel = async () => {
    const video = videoPath();
    if (video !== null) await settle(video, () => client.cancel(video));
  };
  return { status, working, stale, start, cancel };
}
