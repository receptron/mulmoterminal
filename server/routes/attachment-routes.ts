// A file the office chat puts into the workspace, kept there for the agent to read by path
// (common/officeAttachment.ts). Keyed by the workspace, not a session, so it works before any
// conversation has started. The request names no path: only bytes, a type and a filename whose
// suffix alone is used (dropExtension), so the saved path is the server's choice.
import path from "node:path";
import express, { type Express } from "express";
import { MAX_DROP_BYTES } from "../../common/dropUpload.js";
import { ATTACHMENTS_ROUTE, type AttachmentUploadResponse } from "../../common/officeAttachment.js";
import { createWriteAttachment } from "../backends/remoteHost/attachmentStore.js";
import { dropExtension } from "../session/session-drops.js";
import { originalFilename } from "./raw-upload.js";

const FALLBACK_MIME = "application/octet-stream";

export interface AttachmentRouteDeps {
  workspace: string;
  now?: () => Date;
  maxBytes?: number;
}

export function mountAttachmentRoutes(app: Express, deps: AttachmentRouteDeps): void {
  const writeAttachment = createWriteAttachment(deps.workspace, deps.now);
  app.post(ATTACHMENTS_ROUTE, express.raw({ type: () => true, limit: deps.maxBytes ?? MAX_DROP_BYTES }), async (req, res) => {
    const bytes: unknown = req.body;
    // An empty file is a real file, as in the terminal's drop: only a body that is not bytes is refused.
    if (!Buffer.isBuffer(bytes)) return res.status(400).json({ error: "a raw body is required" });
    const mimeType = req.get("content-type") ?? FALLBACK_MIME;
    try {
      const saved = await writeAttachment(bytes, dropExtension(originalFilename(req), mimeType));
      const body: AttachmentUploadResponse = { path: saved, originalPath: saved, absolutePath: path.join(deps.workspace, saved), mimeType };
      return res.json(body);
    } catch (err) {
      console.error(`[attachments] could not save an uploaded file under ${deps.workspace}:`, err);
      return res.status(500).json({ error: "could not save the file" });
    }
  });
}
