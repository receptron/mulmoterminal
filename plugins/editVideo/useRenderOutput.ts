import { computed, type ComputedRef } from "vue";
import { isCaptionedRender } from "./captionedRender";
import type { Clip } from "./edit";
import type { OutputJobClient } from "./outputJobClient";
import type { RenderStatus } from "./renderStatus";
import { useOutputJob, type OutputJob } from "./useOutputJob";

/** What a card section making a file from the last render is given. */
export interface RenderOutputProps {
  videoPath: string | null;
  clips: readonly Clip[];
  render: RenderStatus | null;
  /** The render is of an edit the card no longer has. */
  renderStale: boolean;
}

export interface RenderOutput<Done extends object, Asked extends object> extends OutputJob<Done, Asked> {
  /** The render it is made from is there: finished, of the card's edit, with its captions. */
  canStart: ComputedRef<boolean>;
}

export function useRenderOutput<Done extends object, Asked extends object = never>(
  client: OutputJobClient<Done, Asked>,
  props: RenderOutputProps,
): RenderOutput<Done, Asked> {
  const job = useOutputJob(
    client,
    () => props.videoPath,
    () => props.clips,
  );
  return { ...job, canStart: computed(() => isCaptionedRender(props.render, props.renderStale)) };
}
