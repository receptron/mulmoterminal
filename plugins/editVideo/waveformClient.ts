import { fetchWithTimeout } from "../../src/utils/fetchWithTimeout.js";
import { WAVEFORM_ROUTE, isWaveform, type Waveform } from "./waveform.js";

// The card's half of the waveform. Anything but a waveform or "still working" reads as none: the card then draws its
// clips without one, as it did before there was a waveform.

export type WaveformAnswer = { state: "ready"; waveform: Waveform } | { state: "working" } | { state: "none" };

const HTTP_ACCEPTED = 202;

export async function fetchWaveform(videoPath: string): Promise<WaveformAnswer> {
  try {
    const response = await fetchWithTimeout(`${WAVEFORM_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`);
    if (response.status === HTTP_ACCEPTED) return { state: "working" };
    const body: unknown = await response.json().catch(() => null);
    return response.ok && isWaveform(body) ? { state: "ready", waveform: body } : { state: "none" };
  } catch {
    return { state: "none" };
  }
}
