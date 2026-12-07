import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { CaptionsFix, CaptionsFixAnswer, CaptionsToFixAnswer } from "../../../plugins/editVideo/captionsFix";
import type { CaptionsOutcome, RenderStatus } from "../../../plugins/editVideo/renderStatus";

type ReadAnswer = CaptionsToFixAnswer | { state: "failed"; error: string };
const reads: (ReadAnswer | Promise<ReadAnswer>)[] = [];
const readFor: string[] = [];
vi.mock("../../../plugins/editVideo/renderClient", () => ({
  captionsToFix: (videoPath: string) => {
    readFor.push(videoPath);
    return Promise.resolve(reads.shift() ?? { state: "none" });
  },
}));
const CaptionWords = (await import("../../../plugins/editVideo/CaptionWords.vue")).default;

const clips = [{ start: 0, end: 1, speed: 1 }];
const captioned: CaptionsOutcome = { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" };
const rendered = (captions: CaptionsOutcome = captioned): RenderStatus => ({ state: "done", outputPath: "/v/talk.edited.mp4", clips, texts: [], captions });
const ready: CaptionsToFixAnswer = {
  state: "ready",
  captions: {
    madeFrom: "m1",
    cues: [
      { start_s: 0.5, end_s: 1.5, text: "hello there" },
      { start_s: 2, end_s: 3, text: "second" },
    ],
    telops: [],
    topics: [{ start_s: 0, text: "intro" }],
  },
};

function view(status: RenderStatus | null, save: (fix: CaptionsFix) => Promise<CaptionsFixAnswer | null> = () => Promise.resolve(null), stale = false) {
  return mount(CaptionWords, { props: { videoPath: "/v/talk.mp4", status, stale, save } });
}

beforeEach(() => {
  reads.length = 0;
  readFor.length = 0;
});

describe("CaptionWords", () => {
  it("lists the words of a captioned render with their times, leaving out a kind with none", async () => {
    reads.push(ready);
    const wrapper = view(rendered());
    await flushPromises();
    expect(readFor).toEqual(["/v/talk.mp4"]);
    expect(wrapper.get("[data-testid=edit-video-captions-fix-cues-0]").element).toHaveProperty("value", "hello there");
    expect(wrapper.get("[data-testid=edit-video-captions-fix-topics-0]").element).toHaveProperty("value", "intro");
    expect(wrapper.find("[data-testid=edit-video-captions-fix-telops-0]").exists()).toBe(false);
    expect(wrapper.text()).toContain("Topic labels");
  });

  it.each<[string, RenderStatus | null, boolean]>([
    ["no render", null, false],
    ["a render without captions", rendered({ state: "noTranscript" }), false],
    ["a render that runs", { state: "rendering", clips, texts: [], step: "captions" }, false],
    ["a render of an earlier edit", rendered(), true],
  ])("shows nothing and reads nothing for %s", async (_name, status, stale) => {
    reads.push(ready);
    const wrapper = view(status, undefined, stale);
    await flushPromises();
    expect(readFor).toEqual([]);
    expect(wrapper.find("[data-testid=edit-video-captions-fix]").exists()).toBe(false);
  });

  it("saves only a change, sending every field's words with what they were made from", async () => {
    reads.push(ready);
    const sent: CaptionsFix[] = [];
    const wrapper = view(rendered(), (fix) => {
      sent.push(structuredClone(fix));
      return Promise.resolve({ state: "saved", status: { state: "rendering", clips, texts: [], step: "captions" } });
    });
    await flushPromises();
    const save = wrapper.get("[data-testid=edit-video-captions-fix-save]");
    expect(save.attributes("disabled")).toBeDefined();
    await wrapper.get("[data-testid=edit-video-captions-fix-cues-1]").setValue("the second");
    expect(save.attributes("disabled")).toBeUndefined();
    await save.trigger("click");
    await flushPromises();
    expect(sent).toEqual([{ madeFrom: "m1", cues: ["hello there", "the second"], telops: [], topics: ["intro"] }]);
    expect(wrapper.find("[data-testid=edit-video-captions-fix-problem]").exists()).toBe(false);
  });

  it("says why a fix was refused, and reads the words again when they were made again", async () => {
    reads.push(ready, { state: "ready", captions: { ...ready.captions, madeFrom: "m2", cues: [{ start_s: 0, end_s: 1, text: "remade" }] } });
    const wrapper = view(rendered(), () => Promise.resolve({ state: "refused", reason: "stale", error: "made again" }));
    await flushPromises();
    await wrapper.get("[data-testid=edit-video-captions-fix-cues-0]").setValue("fixed");
    await wrapper.get("[data-testid=edit-video-captions-fix-save]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=edit-video-captions-fix-problem]").text()).toContain("made again since this card read them");
    expect(readFor).toHaveLength(2);
    expect(wrapper.get("[data-testid=edit-video-captions-fix-cues-0]").element).toHaveProperty("value", "remade");
  });

  it("says a running render refused the fix, keeping what was typed", async () => {
    reads.push(ready);
    const wrapper = view(rendered(), () => Promise.resolve({ state: "refused", reason: "rendering", error: "running" }));
    await flushPromises();
    await wrapper.get("[data-testid=edit-video-captions-fix-cues-0]").setValue("fixed");
    await wrapper.get("[data-testid=edit-video-captions-fix-save]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=edit-video-captions-fix-problem]").text()).toContain("Save again when it is done");
    expect(wrapper.get("[data-testid=edit-video-captions-fix-cues-0]").element).toHaveProperty("value", "fixed");
  });

  it("reads the words again after a burn finishes, and says when they cannot be read", async () => {
    reads.push(ready, { state: "failed", error: "EACCES" });
    const wrapper = view(rendered());
    await flushPromises();
    await wrapper.setProps({ status: { state: "rendering", clips, texts: [], step: "captions" } });
    await wrapper.setProps({ status: rendered({ ...captioned, srtPath: "/v/again.srt" }) });
    await flushPromises();
    expect(readFor).toHaveLength(2);
    expect(wrapper.get("[data-testid=edit-video-captions-fix-problem]").text()).toContain("Could not read the captions: EACCES");
  });

  it("keeps only the latest read: an earlier render's words that arrive late never fill the list", async () => {
    const late: { resolve: (answer: ReadAnswer) => void } = { resolve: () => undefined };
    reads.push(new Promise<ReadAnswer>((resolve) => (late.resolve = resolve)));
    reads.push({ state: "ready", captions: { ...ready.captions, madeFrom: "m2", cues: [{ start_s: 0, end_s: 1, text: "newer" }] } });
    const wrapper = view(rendered());
    await flushPromises();
    await wrapper.setProps({ status: rendered({ ...captioned, srtPath: "/v/again.srt" }) });
    await flushPromises();
    late.resolve(ready);
    await flushPromises();
    expect(wrapper.get("[data-testid=edit-video-captions-fix-cues-0]").element).toHaveProperty("value", "newer");
  });

  it("clears the list when the words cannot be read, rather than showing the last ones", async () => {
    reads.push(ready, { state: "failed", error: "EACCES" });
    const wrapper = view(rendered());
    await flushPromises();
    await wrapper.setProps({ status: rendered({ ...captioned, srtPath: "/v/again.srt" }) });
    await flushPromises();
    expect(wrapper.find("[data-testid=edit-video-captions-fix-cues-0]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=edit-video-captions-fix-problem]").text()).toContain("EACCES");
  });
});
