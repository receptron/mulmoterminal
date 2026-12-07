// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, describe, expect, it } from "vitest";
import { mountEditVideoRenderRoutes } from "../../../../server/backends/media/editVideoRender";
import { realpathOr } from "../../../../server/files/pathContainment";
import { createRenderJobs, type RenderRequest } from "../../../../server/backends/media/editVideoRenderJob";
import { RENDER_CANCEL_ROUTE, RENDER_ROUTE } from "../../../../plugins/editVideo/renderStatus";
import { jsonPost, routeCall } from "../../../helpers/routeCall";

const dir = mkdtempSync(path.join(tmpdir(), "edit-video-render-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const video = path.join(dir, "talk.mp4");
writeFileSync(video, "not really a video");
const notVideo = path.join(dir, "notes.txt");
writeFileSync(notVideo, "a file that is not a video");

const rendered: { videoPath: string; ranges: RenderRequest["ranges"]; texts: RenderRequest["texts"] }[] = [];
const app = express();
app.use(express.json());
mountEditVideoRenderRoutes(
  app,
  createRenderJobs({
    missingCommands: () => [],
    render: (videoPath, ranges, texts, signal) => {
      rendered.push({ videoPath, ranges: [...ranges], texts: [...texts] });
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    },
  }),
);
const call = routeCall(app);
const start = (body: unknown) => call(RENDER_ROUTE, jsonPost(body));
const status = (videoPath: string) => call(`${RENDER_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`);

describe("the render routes", () => {
  it.each([
    ["no object", "nope"],
    ["a relative path", { videoPath: "talk.mp4", clips: [] }],
    ["a missing video", { videoPath: path.join(dir, "gone.mp4"), clips: [] }],
    ["clips that are not a list", { videoPath: video, clips: "0-2" }],
    ["a clip that is not a clip", { videoPath: video, clips: [{ start: 3, end: 1 }] }],
    ["texts that are not a list", { videoPath: video, clips: [{ start: 0, end: 1 }], texts: "Hello" }],
    ["a text with no words", { videoPath: video, clips: [{ start: 0, end: 1 }], texts: [{ text: " ", start: 0, end: 1 }] }],
    [
      "one clip of several that is not a clip, rather than render the rest",
      {
        videoPath: video,
        clips: [
          { start: 0, end: 1 },
          { start: 3, end: 1 },
        ],
      },
    ],
  ])("refuse %s", async (_name, body) => {
    expect((await start(body)).status).toBe(400);
  });

  it.each([
    ["a clip at another speed", [{ start: 0, end: 1, speed: 2 }], "speed"],
    [
      "clips out of order",
      [
        { start: 4, end: 5 },
        { start: 0, end: 1 },
      ],
      "order",
    ],
  ])("refuse %s, saying why", async (_name, clips, word) => {
    const answer = await start({ videoPath: video, clips });
    expect(answer.status).toBe(422);
    expect(String(answer.body.error)).toContain(word);
  });

  it("start a render of the clips' ranges, report it, and stop it", async () => {
    const clips = [
      { start: 0, end: 1 },
      { start: 1, end: 2 },
      { start: 4, end: 5 },
    ];
    const texts = [{ text: "Hello", start: 0.5, end: 1.5, position: "top" }];
    const answer = await start({ videoPath: video, clips, texts });
    expect(answer.status).toBe(200);
    expect(answer.body.state).toBe("rendering");
    expect(rendered.at(-1)).toEqual({
      videoPath: realpathOr(video),
      ranges: [
        { start_s: 0, end_s: 2 },
        { start_s: 4, end_s: 5 },
      ],
      texts,
    });
    expect((await status(video)).body.state).toBe("rendering");
    expect((await call(RENDER_CANCEL_ROUTE, jsonPost({ videoPath: video }))).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await status(video)).body).toEqual({ state: "cancelled" });
  });

  it("read the status of a video by its path, and refuse a bad one", async () => {
    expect((await status(path.join(dir, "other.mp4"))).status).toBe(400);
    expect((await call(RENDER_CANCEL_ROUTE, jsonPost({}))).status).toBe(400);
    expect((await status(notVideo)).status).toBe(400);
    expect((await call(RENDER_CANCEL_ROUTE, jsonPost({ videoPath: notVideo }))).status).toBe(400);
  });
});
