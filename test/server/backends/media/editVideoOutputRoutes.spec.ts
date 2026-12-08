// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, describe, expect, it } from "vitest";
import { createOutputJobs } from "../../../../server/backends/media/editVideoOutputJob";
import { mountOutputJobRoutes } from "../../../../server/backends/media/editVideoOutputRoutes";
import { realpathOr } from "../../../../server/files/pathContainment";
import { PUBLISH_TEXT_CANCEL_ROUTE, PUBLISH_TEXT_ROUTE, type PublishTextWritten } from "../../../../plugins/editVideo/publishTextStatus";
import type { RenderStatus } from "../../../../plugins/editVideo/renderStatus";
import { jsonPost, routeCall } from "../../../helpers/routeCall";

const dir = mkdtempSync(path.join(tmpdir(), "edit-video-publish-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const video = path.join(dir, "talk.mp4");
writeFileSync(video, "not really a video");
const notVideo = path.join(dir, "notes.txt");
writeFileSync(notVideo, "a file that is not a video");

const clips = [{ start: 0, end: 1, speed: 1 }];
const captioned: RenderStatus = {
  state: "done",
  outputPath: "o",
  clips,
  texts: [],
  captions: { state: "done", videoPath: "c", srtPath: "s" },
};
const written: string[] = [];
const app = express();
app.use(express.json());
const jobs = createOutputJobs<PublishTextWritten>(
  {
    missingCommands: () => [],
    make: (videoPath, signal) => {
      written.push(videoPath);
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    },
  },
  () => captioned,
);
mountOutputJobRoutes(app, { route: PUBLISH_TEXT_ROUTE, cancelRoute: PUBLISH_TEXT_CANCEL_ROUTE }, jobs);
const call = routeCall(app);
const status = (videoPath: string) => call(`${PUBLISH_TEXT_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`);

describe("an output job's routes (the publish text's, for one)", () => {
  it.each([
    ["no object", "nope"],
    ["a relative path", { videoPath: "talk.mp4" }],
    ["a missing video", { videoPath: path.join(dir, "gone.mp4") }],
    ["a file that is not a video", { videoPath: notVideo }],
  ])("refuse %s", async (_name, body) => {
    expect((await call(PUBLISH_TEXT_ROUTE, jsonPost(body))).status).toBe(400);
    expect((await call(PUBLISH_TEXT_CANCEL_ROUTE, jsonPost(body))).status).toBe(400);
  });

  it("refuse to read the status of a bad path", async () => {
    expect((await status(notVideo)).status).toBe(400);
    expect((await call(PUBLISH_TEXT_ROUTE)).status).toBe(400);
  });

  it("start writing for the video's real path, report it, and stop it", async () => {
    expect((await status(video)).body).toEqual({ state: "idle" });
    expect((await call(PUBLISH_TEXT_ROUTE, jsonPost({ videoPath: video }))).body).toEqual({ state: "working", clips });
    expect(written).toEqual([realpathOr(video)]);
    expect((await status(video)).body).toEqual({ state: "working", clips });
    expect((await call(PUBLISH_TEXT_CANCEL_ROUTE, jsonPost({ videoPath: video }))).status).toBe(200);
    await jobs.idle();
    expect((await status(video)).body).toEqual({ state: "cancelled" });
  });
});
