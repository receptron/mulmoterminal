// Where a generated picture is kept: `artifacts/images/YYYY/MM/<id>.<ext>` in the workspace, the
// folder MulmoClaude's image store writes (server/utils/files/image-store.ts) and both apps serve.
//
// The card draws the picture from the base64 in its result, so the user sees it either way. The
// AGENT is told only the tool's message, and without a file it has nothing to read or to hand to
// another tool: "use that picture as a reference" had no picture to point at.
import { randomUUID } from "node:crypto";
import { artifactsFileOps } from "../plugins/artifacts.js";
import { extensionForMime, yearMonthUtc } from "../remoteHost/attachment-path.js";

const IMAGES_DIR = "images";

/** The path under the artifacts root for a picture of `mimeType` made at `when`. */
export const generatedImageRelPath = (mimeType: string, when: Date, id: string): string =>
  `${IMAGES_DIR}/${yearMonthUtc(when)}/${id}${extensionForMime(mimeType)}`;

export interface GeneratedImageStoreDeps {
  write: (rel: string, content: Uint8Array) => Promise<void>;
  now: () => Date;
  id: () => string;
}

const DEFAULT_DEPS: GeneratedImageStoreDeps = {
  write: (rel, content) => artifactsFileOps.write(rel, content),
  now: () => new Date(),
  // The whole id: the writer replaces an existing file, so a clash would leave a path the agent
  // was already given naming another picture.
  id: () => randomUUID(),
};

/** Writes the picture and returns its workspace-relative path (`artifacts/images/...`), which is
 *  the form the broker turns into an absolute one for a cell outside the workspace
 *  (server/mcp/narration-artifact-paths.ts). */
export async function saveGeneratedImage(base64: string, mimeType: string, deps: GeneratedImageStoreDeps = DEFAULT_DEPS): Promise<string> {
  const rel = generatedImageRelPath(mimeType, deps.now(), deps.id());
  await deps.write(rel, Buffer.from(base64, "base64"));
  return `artifacts/${rel}`;
}
