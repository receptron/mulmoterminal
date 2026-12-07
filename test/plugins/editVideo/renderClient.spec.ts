import { beforeEach, describe, expect, it, vi } from "vitest";
import { RENDER_CANCEL_ROUTE, RENDER_ROUTE } from "../../../plugins/editVideo/renderStatus";
import { CAPTIONS_FIX_ROUTE } from "../../../plugins/editVideo/captionsFix";

const answers: (() => Promise<Response>)[] = [];
const asked: { url: string; init: RequestInit | undefined }[] = [];
vi.mock("../../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    const next = answers.shift();
    return next ? next() : Promise.reject(new Error("no answer queued"));
  },
}));
const { cancelRender, captionsToFix, renderStatus, saveCaptionsFix, startRender } = await import("../../../plugins/editVideo/renderClient");

const json = (status: number, body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
const clips = [{ start: 0, end: 1, speed: 1 }];
const texts = [{ text: "Hello", start: 0, end: 1, position: "bottom" as const }];

beforeEach(() => {
  answers.length = 0;
  asked.length = 0;
});

describe("renderClient", () => {
  it("starts a render with the clips and the texts, and takes the status", async () => {
    answers.push(json(200, { state: "rendering", clips, texts, step: "video" }));
    expect(await startRender("/v/a.mp4", clips, texts)).toEqual({ state: "rendering", clips, texts, step: "video" });
    expect(asked[0]?.url).toBe(RENDER_ROUTE);
    expect(JSON.parse(String(asked[0]?.init?.body))).toEqual({ videoPath: "/v/a.mp4", clips, texts });
  });

  it("asks the status by the video's path, and cancels by it", async () => {
    answers.push(json(200, { state: "idle" }), json(200, { state: "cancelled" }));
    expect(await renderStatus("/v/a b.mp4")).toEqual({ state: "idle" });
    expect(await cancelRender("/v/a b.mp4")).toEqual({ state: "cancelled" });
    expect(asked.map((each) => each.url)).toEqual([`${RENDER_ROUTE}?videoPath=%2Fv%2Fa+b.mp4`, RENDER_CANCEL_ROUTE]);
  });

  it("reads a refusal as a failure with the server's reason", async () => {
    answers.push(json(422, { error: "a clip plays at another speed" }));
    expect(await startRender("/v/a.mp4", clips, [])).toEqual({ state: "failed", error: "a clip plays at another speed" });
  });

  it("reads something that is not a status, or no server, as a failure", async () => {
    answers.push(json(200, { state: "paused" }), () => Promise.reject(new TypeError("Failed to fetch")));
    expect((await renderStatus("/v/a.mp4")).state).toBe("failed");
    expect(await renderStatus("/v/a.mp4")).toEqual({ state: "failed", error: "could not reach the server: Failed to fetch" });
  });
});

describe("the captions fix client", () => {
  const ready = { state: "ready", captions: { madeFrom: "m", cues: [{ start_s: 0, end_s: 1, text: "hi" }], telops: [], topics: [] } };
  const fix = { videoPath: "/v/a.mp4", madeFrom: "m", cues: ["hello"], telops: [], topics: [] };

  it("reads the words by the video's path, and reads a bad answer or no server as a failure", async () => {
    answers.push(json(200, ready), json(200, { state: "ready" }), json(400, { error: "bad path" }), () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await captionsToFix("/v/a.mp4")).toEqual(ready);
    expect(asked[0]?.url).toBe(`${CAPTIONS_FIX_ROUTE}?videoPath=%2Fv%2Fa.mp4`);
    expect((await captionsToFix("/v/a.mp4")).state).toBe("failed");
    expect(await captionsToFix("/v/a.mp4")).toEqual({ state: "failed", error: "bad path" });
    expect((await captionsToFix("/v/a.mp4")).state).toBe("failed");
  });

  it("posts the fix, and takes the answer: saved with the status, or refused with the reason", async () => {
    const saved = { state: "saved", status: { state: "rendering", clips: [{ start: 0, end: 1, speed: 1 }], texts: [], step: "captions" } };
    const stale = { state: "refused", reason: "stale", error: "made again" };
    answers.push(json(200, saved), json(200, stale));
    expect(await saveCaptionsFix(fix)).toEqual(saved);
    expect(asked[0]?.url).toBe(CAPTIONS_FIX_ROUTE);
    expect(JSON.parse(String(asked[0]?.init?.body))).toEqual(fix);
    expect(await saveCaptionsFix(fix)).toEqual(stale);
  });

  it("reads a server error, a bad answer or no server as a refusal that failed, with the reason", async () => {
    answers.push(json(400, { error: "bad fix" }), json(200, { state: "saved" }), () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await saveCaptionsFix(fix)).toEqual({ state: "refused", reason: "failed", error: "bad fix" });
    expect(await saveCaptionsFix(fix)).toMatchObject({ state: "refused", reason: "failed" });
    expect(await saveCaptionsFix(fix)).toMatchObject({ state: "refused", reason: "failed", error: expect.stringContaining("could not reach") });
  });
});
