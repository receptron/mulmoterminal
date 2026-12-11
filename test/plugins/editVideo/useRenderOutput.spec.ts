import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, type PropType } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import type { OutputJobClient } from "../../../plugins/editVideo/outputJobClient";
import type { RenderStatus } from "../../../plugins/editVideo/renderStatus";
import { useRenderOutput, type RenderOutputProps } from "../../../plugins/editVideo/useRenderOutput";

const clips = [{ start: 0, end: 1, speed: 1 }];
const captioned: RenderStatus = {
  state: "done",
  outputPath: "/v/o.mp4",
  clips,
  texts: [],
  captions: { state: "done", videoPath: "/v/c.mp4", srtPath: "/v/c.srt" },
};
const idle = () => Promise.resolve({ state: "idle" as const });
const client: OutputJobClient<{ text: string }, never> = { start: vi.fn(idle), status: vi.fn(idle), cancel: vi.fn(idle) };

// The section reads its props through the composable, so a render that finishes after the card opened has to show.
const Probe = defineComponent({
  props: {
    videoPath: { type: [String, null] as PropType<string | null>, required: true },
    clips: { type: Array as PropType<RenderOutputProps["clips"]>, required: true },
    render: { type: [Object, null] as PropType<RenderStatus | null>, required: true },
    renderStale: { type: Boolean, required: true },
  },
  setup(props) {
    const { canStart } = useRenderOutput(client, props);
    return () => h("p", String(canStart.value));
  },
});

describe("useRenderOutput", () => {
  it("follows the render and its staleness as they change", async () => {
    const wrapper = mount(Probe, { props: { videoPath: "/v/talk.mp4", clips, render: null, renderStale: false } });
    await flushPromises();
    const seen = [wrapper.text()];
    await wrapper.setProps({ render: captioned });
    seen.push(wrapper.text());
    await wrapper.setProps({ renderStale: true });
    seen.push(wrapper.text());
    expect(seen).toEqual(["false", "true", "false"]);
  });

  it("asks the server about the video it was given", async () => {
    mount(Probe, { props: { videoPath: "/v/talk.mp4", clips, render: captioned, renderStale: false } });
    await flushPromises();
    expect(client.status).toHaveBeenCalledWith("/v/talk.mp4");
  });
});
