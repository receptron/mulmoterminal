import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLISH_TEXT_CANCEL_ROUTE, PUBLISH_TEXT_ROUTE, isPublishTextStatus } from "../../../plugins/editVideo/publishTextStatus";
import { THUMBNAIL_CANCEL_ROUTE, THUMBNAIL_ROUTE, isThumbnailStatus, thumbnailAskedOf } from "../../../plugins/editVideo/thumbnailStatus";

const answers: (() => Promise<Response>)[] = [];
const asked: { url: string; init: RequestInit | undefined }[] = [];
vi.mock("../../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    const next = answers.shift();
    return next ? next() : Promise.reject(new Error("no answer queued"));
  },
}));
const { publishTextClient, thumbnailClient } = await import("../../../plugins/editVideo/outputJobClients");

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
    { state: "working", clips },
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
    { state: "working" },
    { state: "working", clips: [{ start: 2, end: 1 }] },
    { state: "writing", clips },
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
    answers.push(json(200, { state: "working", clips }), json(200, { state: "working", clips }), json(200, { state: "cancelled" }));
    expect(await publishTextClient.start("/v/a b.mp4")).toEqual({ state: "working", clips });
    expect(await publishTextClient.status("/v/a b.mp4")).toEqual({ state: "working", clips });
    expect(await publishTextClient.cancel("/v/a b.mp4")).toEqual({ state: "cancelled" });
    expect(asked.map((each) => each.url)).toEqual([PUBLISH_TEXT_ROUTE, `${PUBLISH_TEXT_ROUTE}?videoPath=%2Fv%2Fa+b.mp4`, PUBLISH_TEXT_CANCEL_ROUTE]);
    expect(JSON.parse(String(asked[0]?.init?.body))).toEqual({ videoPath: "/v/a b.mp4" });
  });

  it("reads a refusal, an answer that is not a status, and no server as failures", async () => {
    answers.push(json(400, { error: "bad path" }), json(200, { state: "busy" }));
    expect(await publishTextClient.start("/v/a.mp4")).toEqual({ state: "failed", error: "bad path" });
    expect(await publishTextClient.status("/v/a.mp4")).toEqual({ state: "failed", error: "the server answered something that is not a status" });
    expect(await publishTextClient.cancel("/v/a.mp4")).toEqual({ state: "failed", error: "could not reach the server: no answer queued" });
  });
});

describe("isThumbnailStatus", () => {
  it.each([
    { state: "working", clips },
    { state: "done", thumbnailPath: "/v/a.edited.thumbnail.jpg", catchLine: "要らない", madeFrom: "m1", maxChars: 14, clips },
    { state: "blocked", reason: "noTranscript" },
  ])("takes %j", (status) => {
    expect(isThumbnailStatus(status)).toBe(true);
  });

  it.each([
    { state: "done", textPath: "/v/a.edited.youtube.md", text: "# t", clips },
    { state: "done", thumbnailPath: "/v/a.jpg", clips },
    { state: "done", thumbnailPath: "/v/a.jpg", catchLine: 1, clips },
    { state: "done", thumbnailPath: "/v/a.jpg", catchLine: "x" },
    { state: "done", thumbnailPath: "/v/a.jpg", catchLine: "x", maxChars: 14, clips },
    { state: "done", thumbnailPath: "/v/a.jpg", catchLine: "x", madeFrom: "m1", maxChars: "14", clips },
  ])("refuses %j", (value) => {
    expect(isThumbnailStatus(value)).toBe(false);
  });
});

describe("thumbnailClient", () => {
  it("asks the thumbnail routes", async () => {
    answers.push(json(200, { state: "working", clips }), json(200, { state: "idle" }), json(200, { state: "cancelled" }));
    await thumbnailClient.start("/v/a.mp4");
    await thumbnailClient.status("/v/a.mp4");
    await thumbnailClient.cancel("/v/a.mp4");
    expect(asked.map((each) => each.url)).toEqual([THUMBNAIL_ROUTE, `${THUMBNAIL_ROUTE}?videoPath=%2Fv%2Fa.mp4`, THUMBNAIL_CANCEL_ROUTE]);
    expect(asked[0]?.init?.body).toBe(JSON.stringify({ videoPath: "/v/a.mp4" }));
  });

  it("sends what a start asks beside the video", async () => {
    answers.push(json(200, { state: "working", clips }), json(200, { state: "working", clips }));
    await thumbnailClient.start("/v/a.mp4", { regenerate: true });
    await thumbnailClient.start("/v/a.mp4", { catchLine: { madeFrom: "m1", catchLine: "直した" } });
    expect(asked.map((each) => each.init?.body)).toEqual([
      JSON.stringify({ regenerate: true, videoPath: "/v/a.mp4" }),
      JSON.stringify({ catchLine: { madeFrom: "m1", catchLine: "直した" }, videoPath: "/v/a.mp4" }),
    ]);
  });
});

describe("thumbnailAskedOf", () => {
  it.each<[string, Record<string, unknown>, unknown]>([
    ["nothing", { videoPath: "/v/a.mp4" }, {}],
    ["a new line", { regenerate: true }, { regenerate: true }],
    [
      "a fixed line, and only its two fields",
      { catchLine: { madeFrom: "m1", catchLine: "直した", extra: 1 } },
      { catchLine: { madeFrom: "m1", catchLine: "直した" } },
    ],
  ])("reads %s", (_name, body, expected) => {
    expect(thumbnailAskedOf(body)).toEqual(expected);
  });

  it.each<[string, Record<string, unknown>]>([
    ["both at once", { regenerate: true, catchLine: { madeFrom: "m1", catchLine: "x" } }],
    ["regenerate that is not true", { regenerate: false }],
    ["regenerate as a string", { regenerate: "true" }],
    ["a line with no madeFrom", { catchLine: { catchLine: "x" } }],
    ["a line that is a string", { catchLine: "x" }],
    ["a line that is null", { catchLine: null }],
  ])("refuses %s", (_name, body) => {
    expect(thumbnailAskedOf(body)).toBeNull();
  });
});
