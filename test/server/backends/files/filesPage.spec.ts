// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import express from "express";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { appRequest } from "../../../helpers/appRequest.js";
import { mountFilesPageRoute, servedPageUrl } from "../../../../server/backends/files/filesPage.js";
import { filesPageUrl } from "../../../../common/filesPage.js";
import { HTML_LINK_REPORTER_TAG } from "../../../../common/htmlLinkMessage.js";
import { makeTempDir } from "../../../support/tempDir";

// #2269. The Files pane's Preview of an HTML file. It serves file bytes, so it takes both of its
// rules from routes that already do: the raw route's authorised base, and presentHtml's CSP.
// Named by absolute path, not found on PATH; Node has no mkfifo of its own.
const MKFIFO = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => existsSync(candidate));

let request: ReturnType<typeof appRequest>;
let ws: string;
let session: string;
let stranger: string;

beforeAll(() => {
  ws = makeTempDir("mt-page-ws-");
  session = makeTempDir("mt-page-session-");
  stranger = makeTempDir("mt-page-stranger-");
  mkdirSync(path.join(session, "reports"), { recursive: true });
  writeFileSync(path.join(session, "reports", "weekly.html"), "<!doctype html><html><body>WEEKLY</body></html>");
  writeFileSync(path.join(session, "reports", "chart.png"), "PNG");
  writeFileSync(path.join(stranger, "secret.html"), "<html>SECRET</html>");
  symlinkSync(path.join(stranger, "secret.html"), path.join(session, "reports", "link.html"));
  const app = express();
  mountFilesPageRoute(app, { workspace: ws, sessionCwds: () => [session] });
  request = appRequest(app);
});

describe("the Files pane's page route", () => {
  it("serves an HTML file under a live session's directory, sandboxed and offline", async () => {
    const res = await request(filesPageUrl(session, "reports/weekly.html"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("sandbox allow-scripts");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("connect-src 'none'");
    expect(await res.text()).toBe(readFileSync(path.join(session, "reports", "weekly.html"), "utf8") + HTML_LINK_REPORTER_TAG);
  });

  // The pane's version query does not name another file.
  it("ignores the query the pane adds to refetch a changed page", async () => {
    const res = await request(`${filesPageUrl(session, "reports/weekly.html")}?v=abc`);
    expect(res.status).toBe(200);
  });

  // The raw route's rule, unchanged: a base the server does not serve from is refused, whatever
  // file it holds.
  it("refuses a base that is neither the workspace nor a live session", async () => {
    const res = await request(filesPageUrl(stranger, "secret.html"));
    expect(res.status).toBe(403);
  });

  it("refuses a path that climbs out of its base, spelled or linked", async () => {
    expect((await request(filesPageUrl(session, "../" + path.basename(stranger) + "/secret.html"))).status).toBe(403);
    expect((await request(filesPageUrl(session, "reports/link.html"))).status).toBe(403);
  });

  // An escape cannot hide a separator in one segment: each is decoded on its own.
  it("does not let an encoded slash smuggle a separator", async () => {
    const res = await request(`/api/files/page/${encodeURIComponent(session)}/reports%2Fweekly.html`);
    expect(res.status).toBe(404);
  });

  // What the page links relatively — the chart beside it — goes to the raw route, which serves it.
  it("hands anything but the page to the raw route", async () => {
    const res = await request(filesPageUrl(session, "reports/chart.png"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/api/files/raw?cwd=${encodeURIComponent(session)}&path=${encodeURIComponent("reports/chart.png")}`);
  });

  it("answers a missing page with 404", async () => {
    expect((await request(filesPageUrl(session, "reports/none.html"))).status).toBe(404);
  });
});

// #4033. The text route asks this when it refuses a page as too large to edit, having resolved the file
// by rules of its own; the URL it hands the pane must draw that file, or there must be no URL.
describe("servedPageUrl", () => {
  const deps = () => ({ workspace: ws, sessionCwds: () => [session] });
  const posixOnly = process.platform === "win32" || process.getuid?.() === 0 ? it.skip : it;
  const idOf = (abs: string) => statSync(abs, { bigint: true });
  const weekly = () => path.join(session, "reports", "weekly.html");

  it("gives the page route's URL for a page it serves, and that URL draws the same file", async () => {
    const url = servedPageUrl(deps(), session, "reports/weekly.html", idOf(weekly()));
    expect(url).toBe(filesPageUrl(session, "reports/weekly.html"));
    expect(await (await request(url ?? "")).text()).toContain("WEEKLY");
  });

  it.each([
    ["a base the server does not serve", () => [stranger, "secret.html", path.join(stranger, "secret.html")]],
    ["a path spelled out of its base", () => [session, "../" + path.basename(stranger) + "/secret.html", path.join(stranger, "secret.html")]],
    ["a path linked out of its base", () => [session, "reports/link.html", path.join(stranger, "secret.html")]],
    ["a file that is not a page", () => [session, "reports/chart.png", path.join(session, "reports", "chart.png")]],
    ["no root to serve it from", () => [null, "reports/weekly.html", weekly()]],
    ["a relative root, which each route resolves its own way", () => [".", "reports/weekly.html", weekly()]],
    ["a dot segment, which the browser folds away", () => [session, "reports/./weekly.html", weekly()]],
  ])("gives none for %s", (_case, args) => {
    const [cwd, pathRel, abs] = args();
    expect(servedPageUrl(deps(), cwd, pathRel ?? "", idOf(abs ?? ""))).toBeNull();
  });

  // The text route resolved its own base: a relative root, say, resolves differently in each route.
  it("gives none when the route would serve another file of the same name", () => {
    mkdirSync(path.join(ws, "reports"), { recursive: true });
    writeFileSync(path.join(ws, "reports", "weekly.html"), "<html>WORKSPACE</html>");
    expect(servedPageUrl(deps(), session, "reports/weekly.html", idOf(path.join(ws, "reports", "weekly.html")))).toBeNull();
  });

  // The identity is the text route's own stat: a file replaced since then is not the one it refused.
  it("gives none for a page replaced after the text route looked at it", () => {
    const file = path.join(session, "replaced.html");
    writeFileSync(file, "<html>FIRST</html>");
    const refused = idOf(file);
    rmSync(file);
    writeFileSync(path.join(session, "other.html"), "<html>HOLDS THE INODE</html>");
    writeFileSync(file, "<html>SECOND</html>");
    expect(servedPageUrl(deps(), session, "replaced.html", refused)).toBeNull();
  });

  // Compared as bigint: a Windows file id past 2^53 loses its low bits as a number.
  it("gives none for an identity that differs only past a number's precision", () => {
    const real = idOf(weekly());
    expect(servedPageUrl(deps(), session, "reports/weekly.html", { dev: real.dev, ino: real.ino + 1n })).toBeNull();
  });

  posixOnly("gives none for a name the route cannot address, or a page it cannot read", () => {
    writeFileSync(path.join(session, "a\\b.html"), "<html>BACKSLASH</html>");
    writeFileSync(path.join(session, "locked.html"), "<html>LOCKED</html>");
    chmodSync(path.join(session, "locked.html"), 0o000);
    expect(servedPageUrl(deps(), session, "a\\b.html", idOf(path.join(session, "a\\b.html")))).toBeNull();
    expect(servedPageUrl(deps(), session, "locked.html", idOf(path.join(session, "locked.html")))).toBeNull();
    chmodSync(path.join(session, "locked.html"), 0o644);
  });

  // The open must not wait on a writer: a FIFO would hold the whole server.
  it.skipIf(!MKFIFO)("gives none for a FIFO named like a page, without waiting on it", () => {
    const fifo = path.join(session, "pipe.html");
    execFileSync(MKFIFO ?? "", [fifo]);
    expect(servedPageUrl(deps(), session, "pipe.html", idOf(fifo))).toBeNull();
  });
});
