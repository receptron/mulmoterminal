// @vitest-environment node
import { describe, it, expect, beforeAll, vi } from "vitest";
import express from "express";
import { mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { appRequest } from "../../../helpers/appRequest.js";
import { mountFileGrantRoutes } from "../../../../server/backends/files/fileGrants.js";
import { mountFilesRoutes } from "../../../../server/backends/files/files.js";
import { HTML_LINK_REPORTER_TAG } from "../../../../common/htmlLinkMessage.js";
import { makeTempDir } from "../../../support/tempDir";
import { canSymlink } from "../../../support/canSymlink";
import { sameOriginGuard } from "../../../../server/routes/same-origin-guard.js";
import { initProjectRoots } from "../../../../server/infra/fs/project-root.js";

let request: ReturnType<typeof appRequest>;
let outside: string;
let home: string;
const clip = Buffer.from(Array.from({ length: 64 }, (_, i) => i));

beforeAll(() => {
  const ws = makeTempDir("mt-grant-ws-");
  outside = makeTempDir("mt-grant-outside-");
  home = makeTempDir("mt-grant-home-");
  vi.spyOn(os, "homedir").mockReturnValue(home);
  writeFileSync(path.join(outside, "clip.mp4"), clip);
  writeFileSync(path.join(outside, "secret.png"), Buffer.from([1, 2, 3]));
  writeFileSync(path.join(outside, "notes.txt"), "text");
  writeFileSync(path.join(outside, "page.html"), '<p>hi</p><img src="secret.png">');
  mkdirSync(path.join(outside, "dir.mp4"));
  mkdirSync(path.join(home, "Movies"));
  writeFileSync(path.join(home, "Movies", "home.mp4"), clip);
  initProjectRoots({ workspace: ws, knownProjects: () => [] });
  writeFileSync(path.join(outside, "swapped.png"), Buffer.from([7, 7, 7]));
  const app = express();
  // In the app's own order: the guard ahead of the body parser and every route.
  app.use(sameOriginGuard((origin) => origin === undefined || origin === "http://localhost:6901"));
  app.use(express.json());
  mountFileGrantRoutes(app);
  mountFilesRoutes(app, { workspace: ws, sessionCwds: () => [outside] });
  request = appRequest(app);
});

const grant = async (filePath: string) => {
  const res = await request("/api/files/grant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: filePath }) });
  return { status: res.status, body: (await res.json()) as { url?: string; error?: string } };
};

describe("one-file grants for a file outside the served directories", () => {
  it("is never a save, whatever the query asks", async () => {
    const { body } = await grant(path.join(outside, "clip.mp4"));
    expect((await request(`${body.url ?? ""}?download=1`)).headers.get("content-disposition")).toBe("inline; filename=clip.mp4");
  });

  it("serves the granted video, with Range for seeking", async () => {
    const { status, body } = await grant(path.join(outside, "clip.mp4"));
    expect(status).toBe(200);
    expect(body.url).toMatch(/^\/api\/files\/granted\/[0-9a-f]{48}\/clip\.mp4$/);
    const full = await request(body.url ?? "");
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await full.arrayBuffer())).toEqual(clip);
    const part = await request(body.url ?? "", { headers: { range: "bytes=0-15" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 0-15/64");
  });

  // The pane puts the disk version on a granted URL (`?v=`) so a rewritten file is fetched again; the
  // route reads no query, so the page and a seek must answer the same with it as without it.
  it("answers a page and a Range read the same with a ?v= on the URL", async () => {
    const video = (await grant(path.join(outside, "clip.mp4"))).body.url ?? "";
    const part = await request(`${video}?v=abc`, { headers: { range: "bytes=0-15" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 0-15/64");
    expect(Buffer.from(await part.arrayBuffer())).toEqual(clip.subarray(0, 16));
    const pageUrl = (await grant(path.join(outside, "page.html"))).body.url ?? "";
    const page = await request(`${pageUrl}?v=abc`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("expands a ~ path", async () => {
    const { status, body } = await grant("~/Movies/home.mp4");
    expect(status).toBe(200);
    expect((await request(body.url ?? "")).status).toBe(200);
  });

  // The property the raw route's extraction was proved against: a granted file goes out exactly as
  // the raw route sends the same file from a directory it serves.
  it("sends a granted file exactly as the raw route sends it", async () => {
    const { body } = await grant(path.join(outside, "clip.mp4"));
    const ranges = [undefined, "bytes=0-15", "bytes=10-", "bytes=-5", "bytes=100-200", "bytes=9-3", "nonsense"];
    for (const range of ranges) {
      const init = range ? { headers: { range } } : {};
      const [granted, raw] = await Promise.all([
        request(body.url ?? "", init),
        request(`/api/files/raw?cwd=${encodeURIComponent(outside)}&path=clip.mp4`, init),
      ]);
      const headersOf = (r: Response) => [...r.headers.entries()].filter(([name]) => name !== "date").sort();
      expect({ range, status: granted.status, headers: headersOf(granted), body: Buffer.from(await granted.arrayBuffer()) }).toEqual({
        range,
        status: raw.status,
        headers: headersOf(raw),
        body: Buffer.from(await raw.arrayBuffer()),
      });
    }
  });

  it("serves only the granted name: not a sibling, not under a made-up token", async () => {
    const { body } = await grant(path.join(outside, "clip.mp4"));
    const url = body.url ?? "";
    expect((await request(url.replace(/clip\.mp4$/, "secret.png"))).status).toBe(404);
    expect((await request(url.replace(/[0-9a-f]{48}/, "0".repeat(48)))).status).toBe(404);
  });

  it("serves an HTML page under the preview CSP, and not the image it links beside itself", async () => {
    const { body } = await grant(path.join(outside, "page.html"));
    const page = await request(body.url ?? "");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("content-security-policy")).toContain("sandbox");
    expect(await page.text()).toBe(readFileSync(path.join(outside, "page.html"), "utf8") + HTML_LINK_REPORTER_TAG);
    expect((await request((body.url ?? "").replace(/page\.html$/, "secret.png"))).status).toBe(404);
  });

  it("hands back the same URL for the same file", async () => {
    const first = await grant(path.join(outside, "clip.mp4"));
    const second = await grant(path.join(outside, "clip.mp4"));
    expect(second.body.url).toBe(first.body.url);
  });

  it("says a missing file is missing, apart from the refusals", async () => {
    expect(await grant(path.join(outside, "gone.mp4"))).toEqual({ status: 404, body: { error: "file not found" } });
    expect((await grant("clip.mp4")).status).toBe(400);
    expect((await grant("")).status).toBe(400);
    expect((await grant(path.join(outside, "dir.mp4"))).status).toBe(400);
    expect((await grant(path.join(outside, "notes.txt"))).status).toBe(415);
  });

  // A grant names the file it was minted for. A symlink put in its place afterwards would serve the
  // file it points at — a second file through one grant.
  it.runIf(canSymlink)("stops serving a grant whose file was replaced by a symlink", async () => {
    const { body } = await grant(path.join(outside, "swapped.png"));
    expect((await request(body.url ?? "")).status).toBe(200);
    renameSync(path.join(outside, "swapped.png"), path.join(outside, "swapped-old.png"));
    symlinkSync(path.join(outside, "secret.png"), path.join(outside, "swapped.png"));
    expect((await request(body.url ?? "")).status).toBe(404);
  });

  it("refuses to mint for another site's page", async () => {
    const res = await request("/api/files/grant", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://evil.example" },
      body: JSON.stringify({ path: path.join(outside, "clip.mp4") }),
    });
    expect(res.status).toBe(403);
  });
});
