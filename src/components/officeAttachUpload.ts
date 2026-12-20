// Putting a file into the workspace from the office chat (POST /api/attachments).
import { ATTACHMENTS_ROUTE, type AttachmentUploadResponse } from "../../common/officeAttachment";
import { isRecord } from "../../common/isRecord";
import { postRawFile, type RawFileResult } from "./dropUpload";

const isAttachmentAnswer = (value: unknown): value is AttachmentUploadResponse =>
  isRecord(value) &&
  typeof value.path === "string" &&
  typeof value.absolutePath === "string" &&
  value.absolutePath !== "" &&
  typeof value.mimeType === "string";

export const uploadOfficeAttachment = (file: File): Promise<RawFileResult<AttachmentUploadResponse>> =>
  postRawFile(ATTACHMENTS_ROUTE, file, isAttachmentAnswer);

/** The `officeDrop` message for an upload that did not happen: too large, not reached, or refused. */
export function officeDropFailureKey(status: number | null): "tooLarge" | "unreachable" | "failed" {
  if (status === 413) return "tooLarge";
  return status === null ? "unreachable" : "failed";
}
