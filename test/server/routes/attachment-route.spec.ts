// @vitest-environment node
// The POST /api/attachments contract, pinned at the route: raw bytes in, a workspace-relative path
// the server chose out, the file's suffix taken only when it is a safe extension.
import { describe, it, expect, afterAll, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { mountAttachmentRoutes } from "../../../server/routes/attachment-routes";
import { ATTACHMENTS_ROUTE } from "../../../common/officeAttachment";

const workspace = mkdtempSync(path.join(os.tmpdir(), "attachments-route-"));
const app = express();
const NOW = () => new Date(Date.UTC(2026, 11, 21));
// Never the real LibreOffice here: the .pptx cases below mount their own route with a converter.
mountAttachmentRoutes(app, { workspace, now: NOW, convertPptx: async () => null });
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

describe("POST /api/attachments with a .pptx", () => {
  const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  const PDF = Buffer.from("%PDF-1.7 slides");
  const postTo = (convertPptx: (bytes: Buffer) => Promise<Buffer | null>, name = "deck.pptx") => {
    const pptxApp = express();
    mountAttachmentRoutes(pptxApp, { workspace, now: NOW, convertPptx });
    return routeCall(pptxApp)(ATTACHMENTS_ROUTE, {
      method: "POST",
      headers: { "content-type": PPTX_MIME, "x-drop-filename": name },
      body: Buffer.from("pptx bytes"),
    });
  };

  it("keeps the .pptx, saves a PDF beside it under the same id, and answers the PDF", async () => {
    const converted: string[] = [];
    const res = await postTo(async (bytes) => {
      converted.push(bytes.toString());
      return PDF;
    });
    const original = String(res.body.originalPath);
    expect(converted).toEqual(["pptx bytes"]);
    expect(original).toMatch(/^data\/attachments\/2026\/12\/[0-9a-f-]{36}\.pptx$/);
    expect(res.body.path).toBe(original.replace(/\.pptx$/, ".pdf"));
    expect(res.body.mimeType).toBe("application/pdf");
    expect(res.body.absolutePath).toBe(path.join(workspace, savedPath(res.body)));
    expect(readFileSync(path.join(workspace, original), "utf8")).toBe("pptx bytes");
    expect(readFileSync(path.join(workspace, savedPath(res.body)))).toEqual(PDF);
  });

  it("answers the .pptx itself when no PDF could be made", async () => {
    const res = await postTo(async () => null);
    expect(res.status).toBe(200);
    expect(res.body.path).toBe(res.body.originalPath);
    expect(savedPath(res.body).endsWith(".pptx")).toBe(true);
    expect(res.body.mimeType).toBe(PPTX_MIME);
  });

  it("answers the .pptx itself when the conversion throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = await postTo(async () => {
      throw new Error("soffice crashed");
    });
    expect(res.status).toBe(200);
    expect(res.body.path).toBe(res.body.originalPath);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("answers the .pptx itself when the PDF cannot be saved, leaving no staging file", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const own = mkdtempSync(path.join(os.tmpdir(), "attachments-blocked-"));
    const dir = path.join(own, "data/attachments/2026/12");
    // The only .pptx in this workspace: put a non-empty directory where its PDF goes, so the rename fails.
    const blockPdf = async (): Promise<Buffer> => {
      const saved = readdirSync(dir).find((name) => name.endsWith(".pptx")) ?? "";
      mkdirSync(path.join(dir, saved.replace(/\.pptx$/, ".pdf"), "in-the-way"), { recursive: true });
      return PDF;
    };
    const blocked = express();
    mountAttachmentRoutes(blocked, { workspace: own, now: NOW, convertPptx: blockPdf });
    const res = await routeCall(blocked)(ATTACHMENTS_ROUTE, {
      method: "POST",
      headers: { "content-type": PPTX_MIME, "x-drop-filename": "deck.pptx" },
      body: Buffer.from("pptx bytes"),
    });
    expect(res.status).toBe(200);
    expect(res.body.path).toBe(res.body.originalPath);
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    rmSync(own, { recursive: true, force: true });
  });

  it("converts nothing that is not a .pptx", async () => {
    const convert = vi.fn(async () => PDF);
    for (const name of ["deck.ppt", "notes.docx", "deck.pptx.zip"]) await postTo(convert, name);
    expect(convert).not.toHaveBeenCalled();
  });
});
