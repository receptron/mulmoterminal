// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, describe, expect, it } from "vitest";
import { mountEditVideoAutoEditRoutes } from "../../../../server/backends/media/editVideoAutoEdit";
import { AUTO_EDIT_ROUTE, TRANSCRIPT_LINE_ROUTE } from "../../../../plugins/editVideo/autoEditStatus";
import { jsonPost, routeCall } from "../../../helpers/routeCall";

const dir = mkdtempSync(path.join(tmpdir(), "edit-video-auto-edit-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const app = express();
app.use(express.json());
mountEditVideoAutoEditRoutes(app);
const call = routeCall(app);

const video = path.join(dir, "talk.mp4");
writeFileSync(video, "not really a video");

const TRANSCRIPT = {
  language: "en",
  segments: [
    {
      start_s: 0,
      end_s: 2,
      text: "the whether",
      words: [
        { start_s: 0, end_s: 1, text: "the", probability: 0.9 },
        { start_s: 1, end_s: 2, text: "whether", probability: 0.4 },
      ],
    },
  ],
};

describe("starting an automatic edit", () => {
  it.each([
    ["a body that is not an object", "[]"],
    ["a relative path", JSON.stringify({ videoPath: "talk.mp4", mode: "full", language: "en" })],
    ["a video that does not exist", JSON.stringify({ videoPath: path.join(dir, "none.mp4"), mode: "full", language: "en" })],
    ["an unknown mode", JSON.stringify({ videoPath: video, mode: "render", language: "en" })],
    ["a language that is not a code", JSON.stringify({ videoPath: video, mode: "full", language: "en; rm -rf /" })],
  ])("refuses %s", async (_name, body) => {
    const res = await call(AUTO_EDIT_ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body });
    expect(res.status).toBe(400);
    expect(typeof res.body.error).toBe("string");
  });

  it("answers that no job ran for a video nobody started one for", async () => {
    const res = await call(`${AUTO_EDIT_ROUTE}?videoPath=${encodeURIComponent(video)}`);
    expect(res.body).toEqual({ state: "none" });
  });

  it("refuses to read the status of a path that is not a video on disk", async () => {
    expect((await call(`${AUTO_EDIT_ROUTE}?videoPath=relative.mp4`)).status).toBe(400);
  });
});

describe("correcting a transcript line", () => {
  const transcriptPath = path.join(dir, "talk.transcript.json");

  it("writes the correction into the transcript and answers its lines", async () => {
    writeFileSync(transcriptPath, JSON.stringify(TRANSCRIPT));
    const res = await call(TRANSCRIPT_LINE_ROUTE, jsonPost({ transcriptPath, start: 0, end: 2, was: "the whether", text: "the weather" }));
    expect(res.status).toBe(200);
    expect(res.body.transcript).toEqual([{ start: 0, end: 2, text: "the weather" }]);
    const written = JSON.parse(readFileSync(transcriptPath, "utf8"));
    expect(written.segments[0].words.map((word: { text: string }) => word.text)).toEqual(["the", "weather"]);
  });

  it("answers 422 and leaves the file as it was when no line is at those times", async () => {
    writeFileSync(transcriptPath, JSON.stringify(TRANSCRIPT));
    const res = await call(TRANSCRIPT_LINE_ROUTE, jsonPost({ transcriptPath, start: 5, end: 6, was: "the whether", text: "x" }));
    expect(res.status).toBe(422);
    expect(JSON.parse(readFileSync(transcriptPath, "utf8"))).toEqual(TRANSCRIPT);
  });

  it("refuses a file that is not a transcript", async () => {
    const res = await call(TRANSCRIPT_LINE_ROUTE, jsonPost({ transcriptPath: video, start: 0, end: 2, was: "the whether", text: "x" }));
    expect(res.status).toBe(400);
    expect(readFileSync(video, "utf8")).toBe("not really a video");
  });

  it("refuses a fix without the text the line had", async () => {
    writeFileSync(transcriptPath, JSON.stringify(TRANSCRIPT));
    expect((await call(TRANSCRIPT_LINE_ROUTE, jsonPost({ transcriptPath, start: 0, end: 2, text: "x" }))).status).toBe(400);
  });

  it("answers 500 with the file named when the transcript cannot be read", async () => {
    const broken = path.join(dir, "broken.transcript.json");
    writeFileSync(broken, "{not json");
    const res = await call(TRANSCRIPT_LINE_ROUTE, jsonPost({ transcriptPath: broken, start: 0, end: 2, was: "the whether", text: "x" }));
    expect(res.status).toBe(500);
    expect(String(res.body.error)).toContain("broken.transcript.json");
  });
});
