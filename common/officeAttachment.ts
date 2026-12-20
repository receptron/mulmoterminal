// The wire contract for a file put into the workspace from the office chat (POST, raw bytes).
// Path and answer match MulmoClaude's attachment route (`apiRoutes.ts` `attachments.upload`), which
// keeps files in the same `data/attachments/YYYY/MM/` of the same workspace. The body differs on
// purpose: MulmoClaude sends a JSON data URL, which inflates by a third and would cap office files
// under this server's JSON limit; here the bytes are the body and the name rides in
// DROP_FILENAME_HEADER, as the terminal's drop does (dropUpload.ts).
export const ATTACHMENTS_ROUTE = "/api/attachments";

export interface AttachmentUploadResponse {
  /** Relative to the workspace, as MulmoClaude answers. */
  path: string;
  /** The file as uploaded. MulmoClaude always sends it, equal to `path` unless it converted the
   *  file into a companion (#4182); nothing is converted here, so it is always `path`. */
  originalPath: string;
  /** The same file, absolute. Ours alone: an office chat can be a cell launched in another
   *  directory, where the relative path would name nothing. */
  absolutePath: string;
  mimeType: string;
}
