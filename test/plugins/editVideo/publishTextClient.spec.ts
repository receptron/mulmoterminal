import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLISH_TEXT_CANCEL_ROUTE, PUBLISH_TEXT_ROUTE, isPublishTextStatus } from "../../../plugins/editVideo/publishTextStatus";

const answers: (() => Promise<Response>)[] = [];
const asked: { url: string; init: RequestInit | undefined }[] = [];
vi.mock("../../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    const next = answers.shift();
    return next ? next() : Promise.reject(new Error("no answer queued"));
  },
}));
const { cancelPublishText, publishTextStatus, startPublishText } = await import("../../../plugins/editVideo/publishTextClient");

const json = (status: number, body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
const clips = [{ start: 0, end: 1, speed: 1 }];

beforeEach(() => {
  answers.length = 0;
  asked.length = 0;
});

describe("isPublishTextStatus", () => {
  it.each([
    { state: "idle" },
    { state: "cancelled" },
    { state: "writing", clips },
    { state: "done", textPath: "/v/a.edited.youtube.md", text: "# t", clips },
    { state: "failed", error: "x" },
    { state: "unavailable", missing: ["claude"] },
    { state: "blocked", reason: "rendering" },
    { state: "blocked", reason: "noTranscript" },
  ])("takes %j", (status) => {
    expect(isPublishTextStatus(status)).toBe(true);
  });

  it.each([
    null,
    "done",
    {},
    { state: "writing" },
    { state: "writing", clips: [{ start: 2, end: 1 }] },
    { state: "done", textPath: "p", clips },
    { state: "done", text: "t", textPath: 1, clips },
    { state: "failed" },
    { state: "unavailable", missing: [1] },
    { state: "blocked", reason: "busy" },
    { state: "running" },
  ])("refuses %j", (value) => {
    expect(isPublishTextStatus(value)).toBe(false);
  });
});

describe("publishTextClient", () => {
  it("starts, asks and cancels by the video's path", async () => {
    answers.push(json(200, { state: "writing", clips }), json(200, { state: "writing", clips }), json(200, { state: "cancelled" }));
    expect(await startPublishText("/v/a b.mp4")).toEqual({ state: "writing", clips });
    expect(await publishTextStatus("/v/a b.mp4")).toEqual({ state: "writing", clips });
    expect(await cancelPublishText("/v/a b.mp4")).toEqual({ state: "cancelled" });
    expect(asked.map((each) => each.url)).toEqual([PUBLISH_TEXT_ROUTE, `${PUBLISH_TEXT_ROUTE}?videoPath=%2Fv%2Fa+b.mp4`, PUBLISH_TEXT_CANCEL_ROUTE]);
    expect(JSON.parse(String(asked[0]?.init?.body))).toEqual({ videoPath: "/v/a b.mp4" });
  });

  it("reads a refusal, an answer that is not a status, and no server as failures", async () => {
    answers.push(json(400, { error: "bad path" }), json(200, { state: "busy" }));
    expect(await startPublishText("/v/a.mp4")).toEqual({ state: "failed", error: "bad path" });
    expect(await publishTextStatus("/v/a.mp4")).toEqual({ state: "failed", error: "the server answered something that is not a status" });
    expect(await cancelPublishText("/v/a.mp4")).toEqual({ state: "failed", error: "could not reach the server: no answer queued" });
  });
});
