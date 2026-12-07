import { beforeEach, describe, expect, it, vi } from "vitest";
import { RENDER_CANCEL_ROUTE, RENDER_ROUTE } from "../../../plugins/editVideo/renderStatus";

const answers: (() => Promise<Response>)[] = [];
const asked: { url: string; init: RequestInit | undefined }[] = [];
vi.mock("../../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    const next = answers.shift();
    return next ? next() : Promise.reject(new Error("no answer queued"));
  },
}));
const { cancelRender, renderStatus, startRender } = await import("../../../plugins/editVideo/renderClient");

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
