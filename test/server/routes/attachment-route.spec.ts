// @vitest-environment node
// The POST /api/attachments contract, pinned at the route: raw bytes in, a workspace-relative path
// the server chose out, the file's suffix taken only when it is a safe extension.
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { mountAttachmentRoutes } from "../../../server/routes/attachment-routes";
import { ATTACHMENTS_ROUTE } from "../../../common/officeAttachment";

const workspace = mkdtempSync(path.join(os.tmpdir(), "attachments-route-"));
const app = express();
mountAttachmentRoutes(app, { workspace, now: () => new Date(Date.UTC(2026, 11, 21)) });
// A JSON parser after the route, as in the app: a dropped .json must be saved, not parsed.
app.use(express.json());
const call = routeCall(app);
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

const post = (contentType: string, bytes: Buffer, name?: string) =>
  call(ATTACHMENTS_ROUTE, {
    method: "POST",
    headers: { "content-type": contentType, ...(name === undefined ? {} : { "x-drop-filename": name }) },
    body: bytes,
  });

const savedPath = (body: Record<string, unknown>): string => {
  if (typeof body.path !== "string") throw new Error(`no path in ${JSON.stringify(body)}`);
  return body.path;
};

describe("POST /api/attachments", () => {
  it("saves the bytes under data/attachments/YYYY/MM and answers the relative path and type", async () => {
    const res = await post("text/csv", Buffer.from("a,b\n1,2\n"), encodeURIComponent("売上.csv"));
    expect(res.status).toBe(200);
    const saved = savedPath(res.body);
    expect(saved).toMatch(/^data\/attachments\/2026\/12\/[0-9a-f-]{36}\.csv$/);
    expect(res.body.mimeType).toBe("text/csv");
    expect(res.body.originalPath).toBe(saved);
    expect(res.body.absolutePath).toBe(path.join(workspace, saved));
    expect(readFileSync(path.join(workspace, saved), "utf8")).toBe("a,b\n1,2\n");
  });

  it("names an office file by its own suffix, which its MIME type alone would lose", async () => {
    const res = await post("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", Buffer.from([1, 2]), "plan.XLSX");
    expect(savedPath(res.body).endsWith(".xlsx")).toBe(true);
  });

  it("saves a dropped .json as bytes rather than parsing it", async () => {
    const res = await post("application/json", Buffer.from('{"a":1}'), "data.json");
    expect(readFileSync(path.join(workspace, savedPath(res.body)), "utf8")).toBe('{"a":1}');
  });

  it("keeps a path in the filename out of the saved path", async () => {
    const res = await post("text/plain", Buffer.from("x"), encodeURIComponent("../../etc/evil.sh/../notes.md"));
    const saved = savedPath(res.body);
    expect(saved.startsWith("data/attachments/2026/12/")).toBe(true);
    expect(saved.split("/")).toHaveLength(5);
  });

  it("falls back to the type for an undecodable or missing name", async () => {
    expect(savedPath((await post("application/pdf", Buffer.from("%PDF"), "%E0%A4%A")).body).endsWith(".pdf")).toBe(true);
    expect(savedPath((await post("application/pdf", Buffer.from("%PDF"))).body).endsWith(".pdf")).toBe(true);
  });

  it("saves an empty file", async () => {
    const res = await post("text/plain", Buffer.alloc(0), "empty.txt");
    expect(res.status).toBe(200);
    expect(readFileSync(path.join(workspace, savedPath(res.body)))).toHaveLength(0);
  });

  it("refuses a body over the cap with 413 and saves nothing", async () => {
    const small = express();
    const tiny = mkdtempSync(path.join(os.tmpdir(), "attachments-cap-"));
    mountAttachmentRoutes(small, { workspace: tiny, maxBytes: 4 });
    const res = await routeCall(small)(ATTACHMENTS_ROUTE, { method: "POST", headers: { "content-type": "text/plain" }, body: Buffer.from("12345") });
    expect(res.status).toBe(413);
    expect(readdirSync(tiny)).toEqual([]);
    rmSync(tiny, { recursive: true, force: true });
  });

  it("refuses a request with no body", async () => {
    const res = await call(ATTACHMENTS_ROUTE, { method: "POST" });
    expect(res.status).toBe(400);
  });

  it("leaves no temporary file behind", async () => {
    await post("text/plain", Buffer.from("x"), "x.txt");
    const dir = path.join(workspace, "data/attachments/2026/12");
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });
});
