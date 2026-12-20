// A file the office chat puts into the workspace, kept there for the agent to read by path
// (common/officeAttachment.ts). Keyed by the workspace, not a session. The request names no path:
// only bytes, a type and a filename whose suffix alone is used (dropExtension), so the saved path
// is the server's choice. A .pptx also gets a PDF beside it when LibreOffice can make one, and the
// answer then names the PDF, as MulmoClaude's does.
import path from "node:path";
import express, { type Express } from "express";
import { MAX_DROP_BYTES } from "../../common/dropUpload.js";
import { ATTACHMENTS_ROUTE, type AttachmentUploadResponse } from "../../common/officeAttachment.js";
import { createWriteAttachment, createWriteCompanion } from "../backends/remoteHost/attachmentStore.js";
import { convertPptxToPdf } from "../office/pptxToPdf.js";
import { dropExtension } from "../session/session-drops.js";
import { originalFilename } from "./raw-upload.js";

const FALLBACK_MIME = "application/octet-stream";
const PDF_MIME = "application/pdf";

export interface AttachmentRouteDeps {
  workspace: string;
  now?: () => Date;
  maxBytes?: number;
  convertPptx?: (bytes: Buffer) => Promise<Buffer | null>;
}

type Answer = (saved: string, original: string, mimeType: string) => AttachmentUploadResponse;

export function mountAttachmentRoutes(app: Express, deps: AttachmentRouteDeps): void {
  const writeAttachment = createWriteAttachment(deps.workspace, deps.now);
  const withPdf = pdfCompanion(deps);
  const answer: Answer = (saved, original, mimeType) => ({ path: saved, originalPath: original, absolutePath: path.join(deps.workspace, saved), mimeType });
  app.post(ATTACHMENTS_ROUTE, express.raw({ type: () => true, limit: deps.maxBytes ?? MAX_DROP_BYTES }), async (req, res) => {
    const bytes: unknown = req.body;
    // An empty file is a real file, as in the terminal's drop: only a body that is not bytes is refused.
    if (!Buffer.isBuffer(bytes)) return res.status(400).json({ error: "a raw body is required" });
    const mimeType = req.get("content-type") ?? FALLBACK_MIME;
    try {
      const saved = await writeAttachment(bytes, dropExtension(originalFilename(req), mimeType));
      // By the saved suffix, not by MIME as MulmoClaude does: a browser may send a .pptx as
      // application/octet-stream, and the suffix is what names the saved file anyway.
      const pdf = path.posix.extname(saved) === ".pptx" ? await withPdf(saved, bytes) : null;
      return res.json(pdf === null ? answer(saved, saved, mimeType) : answer(pdf, saved, PDF_MIME));
    } catch (err) {
      console.error(`[attachments] could not save an uploaded file under ${deps.workspace}:`, err);
      return res.status(500).json({ error: "could not save the file" });
    }
  });
}

// The PDF's workspace path, or null when none was made: the .pptx is already saved, so a failed
// conversion leaves the drop as it would be without LibreOffice rather than failing it.
function pdfCompanion(deps: AttachmentRouteDeps): (saved: string, bytes: Buffer) => Promise<string | null> {
  const convert = deps.convertPptx ?? ((bytes: Buffer) => convertPptxToPdf(bytes));
  const writeCompanion = createWriteCompanion(deps.workspace);
  return async (saved, bytes) => {
    try {
      const pdf = await convert(bytes);
      return pdf === null ? null : await writeCompanion(saved, pdf, ".pdf");
    } catch (err) {
      console.warn(`[attachments] no PDF was made of ${saved}:`, err);
      return null;
    }
  };
}
