// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import express from "express";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { appRequest } from "../../../helpers/appRequest.js";
import { mountArtifactImagesRoute } from "../../../../server/backends/files/artifactImages.js";
import { makeTempDir } from "../../../support/tempDir";
import { canSymlink } from "../../../support/canSymlink";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
let request: ReturnType<typeof appRequest>;

beforeAll(() => {
  const ws = makeTempDir("mt-artifact-images-");
  const images = path.join(ws, "artifacts", "images");
  mkdirSync(path.join(images, "2026", "12"), { recursive: true });
  writeFileSync(path.join(images, "test.png"), PNG);
  writeFileSync(path.join(images, "2026", "12", "月次 図.png"), PNG);
  writeFileSync(path.join(images, "drawing.svg"), "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
  writeFileSync(path.join(images, "notes.txt"), "not an image");
  mkdirSync(path.join(ws, "data"), { recursive: true });
  writeFileSync(path.join(ws, "data", "other.png"), PNG);
  if (canSymlink) {
    const outside = makeTempDir("mt-artifact-images-outside-");
    writeFileSync(path.join(outside, "away.png"), PNG);
    symlinkSync(path.join(outside, "away.png"), path.join(images, "link-out.png"));
    symlinkSync(outside, path.join(images, "folder-out"));
  }
  const app = express();
  mountArtifactImagesRoute(app, { workspace: ws });
  request = appRequest(app);
});

describe("GET /artifacts/images/<rest>", () => {
  it("serves an image as the raw route does", async () => {
    const res = await request("/artifacts/images/test.png", { headers: { accept: "image/*,*/*;q=0.8" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG);
  });

  it("serves a file in a dated folder whose name is percent-encoded", async () => {
    const res = await request(`/artifacts/images/2026/12/${encodeURIComponent("月次 図.png")}`);
    expect(res.status).toBe(200);
    expect((await res.arrayBuffer()).byteLength).toBe(PNG.length);
  });

  it("sandboxes an SVG, which can carry a script", async () => {
    const res = await request("/artifacts/images/drawing.svg");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe("sandbox");
  });

  it.each([
    ["a file that is not media", "/artifacts/images/notes.txt"],
    ["a missing image", "/artifacts/images/gone.png"],
    ["an encoded climb to another workspace folder", "/artifacts/images/%2E%2E/%2E%2E/data/other.png"],
    ["an encoded separator carrying a climb", "/artifacts/images/..%2F..%2Fdata%2Fother.png"],
    ["an encoded backslash, which POSIX reads as part of a name", "/artifacts/images/2026%5C12%5C%E6%9C%88%E6%AC%A1%20%E5%9B%B3.png"],
  ])("404s for %s", async (_label, url) => {
    expect((await request(url)).status).toBe(404);
  });

  it.runIf(canSymlink)("refuses a link that leads out of the workspace", async () => {
    expect((await request("/artifacts/images/link-out.png")).status).not.toBe(200);
  });

  // The open refuses a link as the LAST segment by itself; a folder on the way is the containment's to catch.
  it.runIf(canSymlink)("refuses a file reached through a folder that links out of the workspace", async () => {
    expect((await request("/artifacts/images/folder-out/away.png")).status).toBe(404);
  });
});
