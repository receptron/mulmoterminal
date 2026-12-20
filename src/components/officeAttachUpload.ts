// Putting a file into the workspace from the office chat (POST /api/attachments).
import { ATTACHMENTS_ROUTE, type AttachmentUploadResponse } from "../../common/officeAttachment";
import { isRecord } from "../../common/isRecord";
import { postRawFile, type RawFileResult } from "./dropUpload";

const isAttachmentAnswer = (value: unknown): value is AttachmentUploadResponse =>
  isRecord(value) &&
  typeof value.path === "string" &&
  typeof value.originalPath === "string" &&
  typeof value.absolutePath === "string" &&
  value.absolutePath !== "" &&
  typeof value.mimeType === "string";

export const uploadOfficeAttachment = (file: File): Promise<RawFileResult<AttachmentUploadResponse>> =>
  postRawFile(ATTACHMENTS_ROUTE, file, isAttachmentAnswer);

/** A .pptx that came back as itself: no PDF was made of it, so LibreOffice is missing or failed. */
export const slidesLeftUnconverted = (name: string, answer: AttachmentUploadResponse): boolean =>
  name.toLowerCase().endsWith(".pptx") && answer.path === answer.originalPath;

/** The `officeDrop` message for an upload that did not succeed: too large, refused, or unconfirmed —
 *  a lost answer can follow a file that was saved, so that one must not say it was not. */
export function officeDropFailureKey(status: number | null): "tooLarge" | "unreachable" | "failed" {
  if (status === 413) return "tooLarge";
  return status === null ? "unreachable" : "failed";
}
