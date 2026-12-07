import { onBeforeUnmount, ref, watch, type Ref } from "vue";
import type { Waveform } from "./waveform";
import { fetchWaveform } from "./waveformClient";

// The waveform of the card's video, asked for once it is wanted (the timeline is shown) and asked again while the
// server is still decoding. Gives up after as long as the server lets a decode run.

const POLL_INTERVAL_MS = 1000;
const MAX_POLLS = 600;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useWaveform(videoPath: () => string | null, wanted: () => boolean): Ref<Waveform | null> {
  const waveform = ref<Waveform | null>(null);
  const asking: { video: string | null; stopped: boolean } = { video: null, stopped: false };
  const current = (video: string) => !asking.stopped && asking.video === video;

  async function ask(video: string, polls = 0): Promise<void> {
    const answer = await fetchWaveform(video);
    if (!current(video)) return;
    if (answer.state === "ready") waveform.value = answer.waveform;
    if (answer.state !== "working" || polls >= MAX_POLLS) return;
    await wait(POLL_INTERVAL_MS);
    if (current(video)) await ask(video, polls + 1);
  }

  watch(
    () => (wanted() ? videoPath() : null),
    (video) => {
      if (video === null || video === asking.video) return;
      asking.video = video;
      waveform.value = null;
      void ask(video);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    asking.stopped = true;
  });
  return waveform;
}
