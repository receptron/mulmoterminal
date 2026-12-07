// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, describe, expect, it } from "vitest";
import { mountEditVideoAutoEditRoutes } from "../../../../server/backends/media/editVideoAutoEdit";
import { AUTO_EDIT_MODEL_ROUTE, AUTO_EDIT_ROUTE, TRANSCRIPT_LINE_ROUTE } from "../../../../plugins/editVideo/autoEditStatus";
import { jsonPost, routeCall } from "../../../helpers/routeCall";

const dir = mkdtempSync(path.join(tmpdir(), "edit-video-auto-edit-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const downloads: string[] = [];
const model = {
  missing: (): string[] => [],
  start: () => void downloads.push("start"),
  status: () => ({ capable: false, model: { name: "large-v3-turbo", state: "downloading" } }),
};
const app = express();
app.use(express.json());
mountEditVideoAutoEditRoutes(app, { missing: () => model.missing(), start: () => model.start(), status: () => model.status() });
const call = routeCall(app);

const video = path.join(dir, "talk.mp4");
writeFileSync(video, "not really a video");
const notVideo = path.join(dir, "notes.txt");
writeFileSync(notVideo, "a file that is not a video");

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

const TWO_LINES = {
  language: "en",
  segments: [
    {
      start_s: 0,
      end_s: 2,
      text: "Hello. Bye.",
      words: [
        { start_s: 0, end_s: 1, text: "Hello.", probability: 0.9 },
        { start_s: 1, end_s: 2, text: "Bye.", probability: 0.9 },
      ],
    },
  ],
};

describe("starting an automatic edit", () => {
  it.each([
    ["a body that is not an object", "[]"],
    ["a relative path", JSON.stringify({ videoPath: "talk.mp4", mode: "full", language: "en" })],
    ["a video that does not exist", JSON.stringify({ videoPath: path.join(dir, "none.mp4"), mode: "full", language: "en" })],
    ["a folder", JSON.stringify({ videoPath: dir, mode: "full", language: "en" })],
    ["a file that is not a video", JSON.stringify({ videoPath: notVideo, mode: "full", language: "en" })],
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
    expect((await call(`${AUTO_EDIT_ROUTE}?videoPath=${encodeURIComponent(notVideo)}`)).status).toBe(400);
  });
});

describe("correcting a transcript line", () => {
  const transcriptPath = path.join(dir, "talk.transcript.json");
  const fix = (extra: Record<string, unknown>) =>
    jsonPost({ videoPath: video, transcriptPath, start: 0, end: 2, was: "the whether", text: "the weather", ...extra });
  const wordsOnDisk = (file: string) => JSON.parse(readFileSync(file, "utf8")).segments[0].words.map((word: { text: string }) => word.text);

  it("writes the correction into the transcript and answers its lines", async () => {
    writeFileSync(transcriptPath, JSON.stringify(TRANSCRIPT));
    const res = await call(TRANSCRIPT_LINE_ROUTE, fix({}));
    expect(res.status).toBe(200);
    expect(res.body.transcript).toEqual([{ start: 0, end: 2, text: "the weather" }]);
    expect(wordsOnDisk(transcriptPath)).toEqual(["the", "weather"]);
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("loses neither of two corrections sent at once", async () => {
    writeFileSync(transcriptPath, JSON.stringify(TWO_LINES));
    const [first, second] = await Promise.all([
      call(TRANSCRIPT_LINE_ROUTE, fix({ start: 0, end: 1, was: "Hello.", text: "Hi." })),
      call(TRANSCRIPT_LINE_ROUTE, fix({ start: 1, end: 2, was: "Bye.", text: "Ciao." })),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(wordsOnDisk(transcriptPath)).toEqual(["Hi.", "Ciao."]);
  });

  it("answers 422 and leaves the file as it was when no line is at those times", async () => {
    writeFileSync(transcriptPath, JSON.stringify(TRANSCRIPT));
    const res = await call(TRANSCRIPT_LINE_ROUTE, fix({ start: 5, end: 6, text: "x" }));
    expect(res.status).toBe(422);
    expect(JSON.parse(readFileSync(transcriptPath, "utf8"))).toEqual(TRANSCRIPT);
  });

  it("writes only the transcript beside the video it names", async () => {
    const elsewhere = path.join(dir, "other.transcript.json");
    writeFileSync(elsewhere, JSON.stringify(TRANSCRIPT));
    expect((await call(TRANSCRIPT_LINE_ROUTE, fix({ transcriptPath: elsewhere }))).status).toBe(400);
    expect(JSON.parse(readFileSync(elsewhere, "utf8"))).toEqual(TRANSCRIPT);
    expect((await call(TRANSCRIPT_LINE_ROUTE, fix({ transcriptPath: video }))).status).toBe(400);
    expect(readFileSync(video, "utf8")).toBe("not really a video");
  });

  it("refuses a fix without the video, or without the text the line had", async () => {
    writeFileSync(transcriptPath, JSON.stringify(TRANSCRIPT));
    expect((await call(TRANSCRIPT_LINE_ROUTE, fix({ videoPath: undefined }))).status).toBe(400);
    expect((await call(TRANSCRIPT_LINE_ROUTE, fix({ was: undefined }))).status).toBe(400);
  });

  it("answers 500 with the file named when the transcript cannot be read", async () => {
    writeFileSync(transcriptPath, "{not json");
    const res = await call(TRANSCRIPT_LINE_ROUTE, fix({}));
    expect(res.status).toBe(500);
    expect(String(res.body.error)).toContain("talk.transcript.json");
  });
});

describe("downloading the transcription model", () => {
  it("starts the download where transcribing can run, voice input or not, and answers its status", async () => {
    downloads.length = 0;
    const res = await call(AUTO_EDIT_MODEL_ROUTE, { method: "POST" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ capable: false, model: { name: "large-v3-turbo", state: "downloading" } });
    expect(downloads).toEqual(["start"]);
  });

  it("refuses, naming the commands, where transcribing cannot run", async () => {
    downloads.length = 0;
    model.missing = () => ["whisper-cli"];
    const res = await call(AUTO_EDIT_MODEL_ROUTE, { method: "POST" });
    model.missing = () => [];
    expect(res.status).toBe(503);
    expect(String(res.body.error)).toContain("whisper-cli");
    expect(downloads).toEqual([]);
  });
});
