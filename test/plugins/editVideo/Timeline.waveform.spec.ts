import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import Timeline from "../../../plugins/editVideo/Timeline.vue";
import { PEAKS_PER_SECOND, type Waveform } from "../../../plugins/editVideo/waveform";

const clips = [
  { start: 0, end: 1, speed: 1 },
  { start: 1, end: 2, speed: 1 },
];
// Loud in the first second of the source, silent in the second.
const waveform: Waveform = { peaksPerSecond: PEAKS_PER_SECOND, peaks: [...new Array(PEAKS_PER_SECOND).fill(80), ...new Array(PEAKS_PER_SECOND).fill(0)] };

const mountTimeline = (shown?: Waveform | null) =>
  mount(Timeline, { props: { clips, time: 0, selected: null, ...(shown === undefined ? {} : { waveform: shown }) } });

describe("Timeline's waveform", () => {
  it("draws the audio a clip plays inside its bar, and nothing in a silent clip", () => {
    const wrapper = mountTimeline(waveform);
    const wave = wrapper.get('[data-testid="edit-video-wave-0"]');
    expect(wave.attributes("viewBox")).toBe(`0 0 ${PEAKS_PER_SECOND} 1`);
    expect(wave.attributes("preserveAspectRatio")).toBe("none");
    expect(wave.get("path").attributes("d")).toContain("M0 0h1V1h-1Z");
    expect(wrapper.find('[data-testid="edit-video-wave-1"]').exists()).toBe(false);
  });

  it("follows the clips: a clip moved to the loud second draws it", async () => {
    const wrapper = mountTimeline(waveform);
    await wrapper.setProps({ clips: [clips[1], clips[0]] });
    expect(wrapper.find('[data-testid="edit-video-wave-0"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="edit-video-wave-1"]').exists()).toBe(true);
  });

  it("draws no waveform until the server has one", () => {
    expect(mountTimeline(null).find("svg").exists()).toBe(false);
    expect(mountTimeline().find("svg").exists()).toBe(false);
  });

  it("keeps the bars and handles clickable over the waveform", () => {
    expect(mountTimeline(waveform).get('[data-testid="edit-video-wave-0"]').classes()).toContain("pointer-events-none");
  });
});
