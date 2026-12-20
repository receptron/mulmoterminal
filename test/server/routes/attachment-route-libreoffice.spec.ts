// @vitest-environment node
// The route as the app mounts it — no converter injected — with only the process boundary faked:
// a LibreOffice found on PATH is handed the .pptx under the conversion deadline.
import { describe, it, expect, vi, afterAll } from "vitest";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { ATTACHMENTS_ROUTE } from "../../../common/officeAttachment";

const runBounded = vi.hoisted(() => vi.fn());
vi.mock("../../../server/office/runBounded", () => ({ runBounded }));
const { mountAttachmentRoutes } = await import("../../../server/routes/attachment-routes");
const { CONVERSION_TIMEOUT_MS } = await import("../../../server/office/pptxToPdf");

const root = mkdtempSync(path.join(os.tmpdir(), "attachments-lo-"));
const workspace = path.join(root, "work");
const binDir = path.join(root, "bin");
const soffice = path.join(binDir, process.platform === "win32" ? "soffice.exe" : "soffice");
mkdirSync(binDir, { recursive: true });
writeFileSync(soffice, "");
chmodSync(soffice, 0o755);
const savedPath = process.env.PATH;
process.env.PATH = binDir;
afterAll(() => {
  process.env.PATH = savedPath;
  rmSync(root, { recursive: true, force: true });
});

describe("POST /api/attachments with the default converter", () => {
  it("hands the .pptx to the LibreOffice on PATH under the deadline and answers its PDF", async () => {
    runBounded.mockImplementation(async (_bin: string, args: string[]) => {
      writeFileSync(path.join(args[args.indexOf("--outdir") + 1] ?? "", "input.pdf"), "%PDF-1.7");
      return { status: 0, stderr: "", timedOut: false };
    });
    const app = express();
    mountAttachmentRoutes(app, { workspace });
    const res = await routeCall(app)(ATTACHMENTS_ROUTE, {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "x-drop-filename": "deck.pptx" },
      body: Buffer.from("pptx bytes"),
    });
    expect(runBounded).toHaveBeenCalledWith(soffice, expect.arrayContaining(["--convert-to", "pdf"]), CONVERSION_TIMEOUT_MS);
    expect(res.body.mimeType).toBe("application/pdf");
    expect(readFileSync(path.join(workspace, String(res.body.path)), "utf8")).toBe("%PDF-1.7");
  });
});
