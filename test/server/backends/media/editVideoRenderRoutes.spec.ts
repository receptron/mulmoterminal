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
import { THUMBNAIL_ROUTE, type ThumbnailAsked, type ThumbnailMade } from "../../../../plugins/editVideo/thumbnailStatus";
import type { OutputJobTools } from "../../../../server/backends/media/editVideoOutputJob";
import { CAPTIONS_FIX_ROUTE, type CaptionsFix, type CaptionsToFixAnswer } from "../../../../plugins/editVideo/captionsFix";
import { CaptionFixRefused } from "../../../../server/backends/media/editVideoCaptionsFix";
import { jsonPost, routeCall } from "../../../helpers/routeCall";

const dir = mkdtempSync(path.join(tmpdir(), "edit-video-render-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const video = path.join(dir, "talk.mp4");
writeFileSync(video, "not really a video");
const notVideo = path.join(dir, "notes.txt");
writeFileSync(notVideo, "a file that is not a video");

const rendered: { videoPath: string; segments: RenderRequest["segments"]; texts: RenderRequest["texts"] }[] = [];
const app = express();
app.use(express.json());
mountEditVideoRenderRoutes(
  app,
  createRenderJobs({
    missingCommands: () => [],
    burnAgain: () => Promise.resolve({ state: "noTranscript" }),
    render: (videoPath, segments, texts, signal) => {
      rendered.push({ videoPath, segments: [...segments], texts: [...texts] });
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

  it("refuse an edit with no clips", async () => {
    expect((await start({ videoPath: video, clips: [] })).status).toBe(400);
  });

  it("start a render of the clips in play order at their speeds, report it, and stop it", async () => {
    const clips = [
      { start: 4, end: 5, speed: 2 },
      { start: 0, end: 1 },
      { start: 1, end: 2 },
      { start: 4, end: 5, speed: 0.5 },
    ];
    const texts = [{ text: "Hello", start: 0.5, end: 1.5, position: "top" }];
    const answer = await start({ videoPath: video, clips, texts });
    expect(answer.status).toBe(200);
    expect(answer.body.state).toBe("rendering");
    expect(rendered.at(-1)).toEqual({
      videoPath: realpathOr(video),
      segments: [
        { start_s: 4, end_s: 5, speed: 2 },
        { start_s: 0, end_s: 2, speed: 1 },
        { start_s: 4, end_s: 5, speed: 0.5 },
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

describe("the captions fix routes", () => {
  const captioned = path.join(dir, "captioned.mp4");
  writeFileSync(captioned, "not really a video either");
  const toFix: CaptionsToFixAnswer = {
    state: "ready",
    captions: { madeFrom: "m1", cues: [{ start_s: 0, end_s: 1, text: "hello" }], telops: [], topics: [{ start_s: 0, text: "intro" }] },
  };
  const saves: { videoPath: string; fix: CaptionsFix }[] = [];
  const fixApp = express();
  fixApp.use(express.json());
  const fixJobs = createRenderJobs({
    missingCommands: () => [],
    render: () => Promise.resolve({ outputPath: path.join(dir, "captioned.edited.mp4"), captions: { state: "done", videoPath: "c", srtPath: "s" } }),
    burnAgain: () => Promise.resolve({ state: "done", videoPath: "c2", srtPath: "s" }),
  });
  mountEditVideoRenderRoutes(fixApp, fixJobs, {
    read: () => Promise.resolve(toFix),
    save: (videoPath, fix) => {
      if (fix.madeFrom !== "m1") return Promise.reject(new CaptionFixRefused("stale", "made again since"));
      saves.push({ videoPath, fix });
      return Promise.resolve();
    },
  });
  const fixCall = routeCall(fixApp);
  const fix = (body: unknown) => fixCall(CAPTIONS_FIX_ROUTE, jsonPost(body));
  const words = { madeFrom: "m1", cues: ["hi"], telops: [], topics: ["intro"] };

  const read = (videoPath: string) => fixCall(`${CAPTIONS_FIX_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`);

  it("answer no words before a render here has captions, and refuse a bad path", async () => {
    expect((await read(captioned)).body).toEqual({ state: "none" });
    expect((await read(notVideo)).status).toBe(400);
  });

  it.each([
    ["a bad path", { ...words, videoPath: notVideo }],
    ["no madeFrom", { videoPath: captioned, cues: [], telops: [], topics: [] }],
    ["words that are not strings", { ...words, videoPath: captioned, cues: [1] }],
  ])("refuse a fix with %s", async (_name, body) => {
    expect((await fix(body)).status).toBe(400);
  });

  it("refuse a fix before the video was rendered with captions, then save one and burn again", async () => {
    expect((await fix({ ...words, videoPath: captioned })).body).toMatchObject({ state: "refused", reason: "notCaptioned" });
    fixJobs.start({ videoPath: realpathOr(captioned), clips: [{ start: 0, end: 1, speed: 1 }], segments: [{ start_s: 0, end_s: 1, speed: 1 }], texts: [] });
    await fixJobs.idle();
    expect((await read(captioned)).body).toEqual(toFix);
    expect((await fix({ ...words, videoPath: captioned, madeFrom: "old" })).body).toEqual({ state: "refused", reason: "stale", error: "made again since" });
    const answer = await fix({ ...words, videoPath: captioned });
    expect(answer.body).toMatchObject({ state: "saved", status: { state: "rendering", step: "captions" } });
    expect(saves).toEqual([{ videoPath: realpathOr(captioned), fix: words }]);
    await fixJobs.idle();
    expect(fixJobs.status(realpathOr(captioned))).toMatchObject({ state: "done", captions: { videoPath: "c2" } });
  });
});

describe("a render while a thumbnail is being made", () => {
  it("stops the thumbnail and starts only once it has stopped", async () => {
    const order: string[] = [];
    const renderApp = express();
    renderApp.use(express.json());
    const renderJobs = createRenderJobs({
      missingCommands: () => [],
      render: () => {
        order.push("render");
        return Promise.resolve({ outputPath: path.join(dir, "talk.edited.mp4"), captions: { state: "done", videoPath: "c", srtPath: "s" } });
      },
      burnAgain: () => Promise.resolve({ state: "noTranscript" }),
    });
    const neverAsked: OutputJobTools<{ textPath: string; text: string }> = {
      missingCommands: () => [],
      make: () => Promise.reject(new Error("not asked")),
    };
    const making: OutputJobTools<ThumbnailMade, ThumbnailAsked> = {
      missingCommands: () => [],
      make: (_videoPath, signal) => {
        order.push("thumbnail");
        return new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => {
            order.push("thumbnail stopped");
            setTimeout(() => reject(new Error("aborted")), 20);
          }),
        );
      },
    };
    mountEditVideoRenderRoutes(renderApp, renderJobs, undefined, { publish: neverAsked, thumbnail: making });
    const renderCall = routeCall(renderApp);
    const body = { videoPath: video, clips: [{ start: 0, end: 1 }] };
    await renderCall(RENDER_ROUTE, jsonPost(body));
    await renderJobs.idle();
    expect((await renderCall(THUMBNAIL_ROUTE, jsonPost({ videoPath: video }))).body.state).toBe("working");

    expect((await renderCall(RENDER_ROUTE, jsonPost(body))).body.state).toBe("rendering");
    await renderJobs.idle();
    expect(order).toEqual(["render", "thumbnail", "thumbnail stopped", "render"]);
    const thumbnail = await renderCall(`${THUMBNAIL_ROUTE}?${new URLSearchParams({ videoPath: video }).toString()}`);
    expect(thumbnail.body).toEqual({ state: "cancelled" });
  });

  it("starts no render that was cancelled while it waited, and offers or takes no captions fix meanwhile", async () => {
    const stillToFix: CaptionsToFixAnswer = { state: "ready", captions: { madeFrom: "m1", cues: [], telops: [], topics: [] } };
    const order: string[] = [];
    const renderApp = express();
    renderApp.use(express.json());
    const renderJobs = createRenderJobs({
      missingCommands: () => [],
      render: () => {
        order.push("render");
        return Promise.resolve({ outputPath: path.join(dir, "talk.edited.mp4"), captions: { state: "done", videoPath: "c", srtPath: "s" } });
      },
      burnAgain: () => Promise.resolve({ state: "noTranscript" }),
    });
    const held: { release: () => void } = { release: () => undefined };
    const making: OutputJobTools<ThumbnailMade, ThumbnailAsked> = {
      missingCommands: () => [],
      make: (_videoPath, signal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => {
            held.release = () => reject(new Error("aborted"));
          }),
        ),
    };
    const neverAsked: OutputJobTools<{ textPath: string; text: string }> = { missingCommands: () => [], make: () => Promise.reject(new Error("not asked")) };
    const saved: string[] = [];
    mountEditVideoRenderRoutes(
      renderApp,
      renderJobs,
      { read: () => Promise.resolve(stillToFix), save: (videoPath) => Promise.resolve(void saved.push(videoPath)) },
      { publish: neverAsked, thumbnail: making },
    );
    const renderCall = routeCall(renderApp);
    const body = { videoPath: video, clips: [{ start: 0, end: 1 }] };
    await renderCall(RENDER_ROUTE, jsonPost(body));
    await renderJobs.idle();
    await renderCall(THUMBNAIL_ROUTE, jsonPost({ videoPath: video }));

    const second = renderCall(RENDER_ROUTE, jsonPost(body));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await renderCall(`${CAPTIONS_FIX_ROUTE}?${new URLSearchParams({ videoPath: video }).toString()}`)).body).toEqual({ state: "none" });
    const fixed = await renderCall(CAPTIONS_FIX_ROUTE, jsonPost({ videoPath: video, madeFrom: "m1", cues: ["hi"], telops: [], topics: ["intro"] }));
    expect(fixed.body).toMatchObject({ state: "refused", reason: "rendering" });
    expect((await renderCall(RENDER_CANCEL_ROUTE, jsonPost({ videoPath: video }))).body.state).toBe("rendering");
    held.release();
    expect((await second).body.state).toBe("done");
    await renderJobs.idle();
    expect(order).toEqual(["render"]);
    expect(saved).toEqual([]);
  });
});
