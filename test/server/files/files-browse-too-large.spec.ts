// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { writeFileSync, rmSync, statSync, utimesSync } from "node:fs";
import path from "node:path";
import express from "express";
import { makeTempDir } from "../../support/tempDir.js";
import { routeCall } from "../../helpers/routeCall";
import { appRequest } from "../../helpers/appRequest.js";
import { mountFilesBrowseRoutes, MAX_EDIT_BYTES } from "../../../server/files/files-browse";
import { mountFilesPageRoute, servedPageUrl } from "../../../server/backends/files/filesPage.js";
import { HTML_LINK_REPORTER_TAG } from "../../../common/htmlLinkMessage.js";
import type { FileIdentity } from "../../../server/files/fileIdentity.js";

// #4033. The text route's 413 carries the page route's URL for the file it refused, so the pane can
// draw a page too large to edit without building a URL of its own that could name another file.

const REVISION = /^s:\d+:\d+:\d+$/;
const digest = (text: string): string => createHash("sha256").update(text).digest("hex");

describe("the text route's refusal of a file too large to edit", () => {
  const BIG_PAGE = `<!doctype html><title>BIG</title>${"x".repeat(MAX_EDIT_BYTES)}`;

  it("asks for a page URL with the request's names and the file it resolved", async () => {
    const dir = makeTempDir("mt-files-");
    writeFileSync(path.join(dir, "big.html"), BIG_PAGE);
    const asked: [string | null, string, FileIdentity][] = [];
    const app = express();
    const pageUrl = (cwd: string | null, pathRel: string, refused: FileIdentity) => {
      asked.push([cwd, pathRel, refused]);
      return "/api/files/page/given/big.html";
    };
    mountFilesBrowseRoutes(app, { defaultCwd: dir, backupRoot: path.join(dir, ".backups"), pageUrl });

    const res = await routeCall(app)(`/api/files/browse/text?cwd=${encodeURIComponent(dir)}&path=big.html`);
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: "file too large to edit", pageUrl: "/api/files/page/given/big.html", revision: expect.stringMatching(REVISION) });
    const { dev, ino } = statSync(path.join(dir, "big.html"), { bigint: true });
    expect(asked).toEqual([[dir, "big.html", expect.objectContaining({ dev, ino })]]);
    rmSync(dir, { recursive: true, force: true });
  });

  // Both routes as the app mounts them: the URL on the 413 draws the very file that was refused.
  it("hands over a URL that draws the refused file, and none where the page route would not", async () => {
    const [workspace, session] = [makeTempDir("mt-files-ws-"), makeTempDir("mt-files-session-")];
    writeFileSync(path.join(workspace, "big.html"), BIG_PAGE);
    writeFileSync(path.join(workspace, "big.md"), BIG_PAGE);
    const served = { workspace, sessionCwds: () => [session] };
    const app = express();
    mountFilesPageRoute(app, served);
    const pageUrl = (cwd: string | null, pathRel: string, refused: FileIdentity) => servedPageUrl(served, cwd, pathRel, refused);
    mountFilesBrowseRoutes(app, { defaultCwd: workspace, backupRoot: path.join(workspace, ".backups"), pageUrl });
    const text = async (file: string) => routeCall(app)(`/api/files/browse/text?cwd=${encodeURIComponent(workspace)}&path=${file}`);

    const page = await text("big.html");
    expect(page.status).toBe(413);
    const drawn = await (await appRequest(app)(String(page.body.pageUrl))).text();
    // By digest: on a mismatch the report would otherwise print both pages, megabytes of them.
    expect(digest(drawn)).toBe(digest(BIG_PAGE + HTML_LINK_REPORTER_TAG));
    expect((await text("big.md")).body).toEqual({ error: "file too large to edit", revision: expect.stringMatching(REVISION) });
    [workspace, session].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });

  // #4059. Too large to hash, so the file's stat is its revision: the same until it is rewritten.
  it("gives the version route's 413 a revision that moves when the file is rewritten", async () => {
    const workspace = makeTempDir("mt-files-rev-");
    const file = path.join(workspace, "clip.mp4");
    writeFileSync(file, BIG_PAGE);
    const app = express();
    mountFilesBrowseRoutes(app, { defaultCwd: workspace, backupRoot: path.join(workspace, ".backups") });
    const version = async () => routeCall(app)(`/api/files/browse/version?cwd=${encodeURIComponent(workspace)}&path=clip.mp4`);

    const first = await version();
    expect(first.status).toBe(413);
    expect(first.body.revision).toMatch(REVISION);
    expect((await version()).body.revision).toBe(first.body.revision);
    writeFileSync(file, `${BIG_PAGE}x`);
    expect((await version()).body.revision).not.toBe(first.body.revision);
    rmSync(workspace, { recursive: true, force: true });
  });

  // The pane reads the revision from both: the text route when it opens a large page, the version
  // route on each check. They must agree, and move with a rewrite that keeps the size.
  it("gives the same revision on both routes, and moves it with a same-size rewrite", async () => {
    const workspace = makeTempDir("mt-files-rev-");
    const file = path.join(workspace, "big.html");
    writeFileSync(file, BIG_PAGE);
    utimesSync(file, 1_000_000, 1_000_000);
    const app = express();
    mountFilesBrowseRoutes(app, { defaultCwd: workspace, backupRoot: path.join(workspace, ".backups") });
    const at = (route: string) => routeCall(app)(`/api/files/browse/${route}?cwd=${encodeURIComponent(workspace)}&path=big.html`);

    const [text1, version1] = [await at("text"), await at("version")];
    expect(text1.body.revision).toMatch(REVISION);
    expect(version1.body.revision).toBe(text1.body.revision);
    writeFileSync(file, BIG_PAGE.replace(/^./, "y"));
    utimesSync(file, 2_000_000, 2_000_000);
    const [text2, version2] = [await at("text"), await at("version")];
    expect(text2.body.revision).not.toBe(text1.body.revision);
    expect(version2.body.revision).toBe(text2.body.revision);
    rmSync(workspace, { recursive: true, force: true });
  });
});
