import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";

// The card opened on a video with nothing else (Open in editVideo): the automatic edit the server runs for it.
vi.mock("../../../plugins/editVideo/videoSource", () => ({ grantedVideoUrl: vi.fn() }));
vi.mock("../../../plugins/editVideo/autoEditClient", () => ({
  startAutoEdit: vi.fn(),
  autoEditStatus: vi.fn(),
  fixTranscriptLine: vi.fn(),
  downloadModel: vi.fn(),
  modelStatus: vi.fn(),
}));
const { grantedVideoUrl } = await import("../../../plugins/editVideo/videoSource");
const client = await import("../../../plugins/editVideo/autoEditClient");
const View = (await import("../../../plugins/editVideo/View.vue")).default;

const sendTextMessage = vi.fn(() => true);
vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

beforeEach(() => {
  sendTextMessage.mockClear();
  vi.mocked(grantedVideoUrl).mockReset().mockResolvedValue("http://localhost/api/files/granted/t/talk.mp4");
  vi.mocked(client.autoEditStatus).mockReset().mockResolvedValue({ state: "none" });
  vi.mocked(client.startAutoEdit).mockReset().mockResolvedValue({ state: "queued" });
  vi.mocked(client.fixTranscriptLine).mockReset();
  vi.mocked(client.downloadModel).mockReset();
  vi.mocked(client.modelStatus).mockReset();
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("the automatic edit of a video opened on its own", () => {
  const done = {
    state: "done" as const,
    result: {
      clips: [
        { start: 1, end: 4, speed: 1 },
        { start: 6, end: 9, speed: 1 },
      ],
      sourceDuration_s: 10,
      fillerCuts: 1,
      transcriptPath: "/v/talk.transcript.json",
      transcript: [
        { start: 1, end: 4, text: "はじめに" },
        { start: 4, end: 6, text: "えー" },
        { start: 6, end: 9, text: "本題です。" },
      ],
    },
  };

  const mountWhole = async (viewState?: Record<string, unknown>) => {
    const { data, message } = buildEditVideoResult({ videoPath: "/v/talk.mp4" });
    const wrapper = mount(View, {
      props: { selectedResult: { toolName: "editVideo", uuid: "u2", message, data, ...(viewState ? { viewState } : {}) }, sendTextMessage },
      attachTo: document.body,
    });
    await flushPromises();
    return wrapper;
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts on its own, follows the job, and shows the clips and the transcript it brings", async () => {
    vi.useFakeTimers();
    vi.mocked(client.startAutoEdit).mockResolvedValue({ state: "running", step: "transcribing" });
    vi.mocked(client.autoEditStatus).mockResolvedValueOnce({ state: "none" }).mockResolvedValue(done);
    const wrapper = await mountWhole();
    expect(client.startAutoEdit).toHaveBeenCalledWith("/v/talk.mp4", "full");
    expect(wrapper.get('[data-testid="edit-video-auto-edit"]').attributes("data-state")).toBe("running");
    await vi.advanceTimersByTimeAsync(2000);
    await flushPromises();
    expect(wrapper.get('[data-testid="edit-video-auto-edit"]').attributes("data-state")).toBe("done");
    const lineRows = wrapper.findAll('[data-testid="edit-video-transcript-line"]');
    expect(lineRows.map((row) => row.attributes("data-cut"))).toEqual(["false", "true", "false"]);
    const kept = wrapper.emitted("updateResult")?.at(-1)?.[0];
    expect(kept).toMatchObject({ viewState: { edit: { clips: done.result.clips }, transcript: { transcriptPath: done.result.transcriptPath } } });
  });

  it("does not start again when the card was edited before", async () => {
    await mountWhole({ edit: { videoPath: "/v/talk.mp4", clips: [{ start: 0, end: 5, speed: 1 }], texts: [] } });
    expect(client.autoEditStatus).toHaveBeenCalledWith("/v/talk.mp4");
    expect(client.startAutoEdit).not.toHaveBeenCalled();
  });

  it("shows a job finished while the card was closed without replacing the edit", async () => {
    vi.mocked(client.autoEditStatus).mockResolvedValue(done);
    const wrapper = await mountWhole({ edit: { videoPath: "/v/talk.mp4", clips: [{ start: 0, end: 5, speed: 1 }], texts: [] } });
    expect(wrapper.get('[data-testid="edit-video-auto-edit"]').attributes("data-state")).toBe("done");
    expect(wrapper.emitted("updateResult")).toBeUndefined();
  });

  it("offers the model download when the model is missing, and starts once it lands", async () => {
    vi.mocked(client.startAutoEdit).mockResolvedValueOnce({ state: "needsModel" }).mockResolvedValue({ state: "queued" });
    vi.mocked(client.downloadModel).mockResolvedValue({ capable: true, model: { name: "large-v3-turbo", state: "downloading" } });
    vi.mocked(client.modelStatus).mockResolvedValue({ capable: true, model: { name: "large-v3-turbo", state: "ready" } });
    const wrapper = await mountWhole();
    await wrapper.get('[data-testid="edit-video-download-model"]').trigger("click");
    await flushPromises();
    expect(client.downloadModel).toHaveBeenCalled();
    expect(client.startAutoEdit).toHaveBeenCalledTimes(2);
    expect(wrapper.get('[data-testid="edit-video-auto-edit"]').attributes("data-state")).toBe("queued");
  });

  it("says what is missing on this machine", async () => {
    vi.mocked(client.startAutoEdit).mockResolvedValue({ state: "unavailable", missing: ["whisper-cli"] });
    const wrapper = await mountWhole();
    expect(wrapper.get('[data-testid="edit-video-auto-edit"]').text()).toContain("whisper-cli");
  });
});
