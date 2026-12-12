// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import { routeCall } from "../../../helpers/routeCall";
import { requireQueryVideo } from "../../../../server/backends/media/videoFile";

const BAD = { error: "`videoPath` must be an absolute path to a video that exists" };

describe("requireQueryVideo", () => {
  const dirs = { root: "" };
  const app = express();
  app.get("/v", async (req, res) => {
    const videoPath = await requireQueryVideo(req, res);
    if (videoPath !== null) res.json({ videoPath });
  });
  const call = routeCall(app);

  beforeAll(async () => {
    dirs.root = await mkdtemp(path.join(os.tmpdir(), "query-video-"));
    await writeFile(path.join(dirs.root, "talk.mp4"), "x");
    await writeFile(path.join(dirs.root, "notes.txt"), "x");
    await mkdir(path.join(dirs.root, "folder.mp4"));
  });
  afterAll(async () => {
    await rm(dirs.root, { recursive: true, force: true });
  });

  it("hands back a video that exists, and leaves the answer to the route", async () => {
    const res = await call(`/v?videoPath=${encodeURIComponent(path.join(dirs.root, "talk.mp4"))}`);
    expect(res.status).toBe(200);
    expect(String(res.body.videoPath).endsWith("talk.mp4")).toBe(true);
  });

  it.each([
    ["no videoPath", () => ""],
    ["a relative path", () => "videoPath=talk.mp4"],
    ["a file that is not a video", () => `videoPath=${encodeURIComponent(path.join(dirs.root, "notes.txt"))}`],
    ["a video that does not exist", () => `videoPath=${encodeURIComponent(path.join(dirs.root, "gone.mp4"))}`],
    ["a directory named like a video", () => `videoPath=${encodeURIComponent(path.join(dirs.root, "folder.mp4"))}`],
    ["the parameter twice", () => `videoPath=a.mp4&videoPath=b.mp4`],
  ])("answers 400 for %s", async (_name, query) => {
    const res = await call(`/v?${query()}`);
    expect([res.status, res.body]).toEqual([400, BAD]);
  });
});
