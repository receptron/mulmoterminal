// Persist a chat attachment (a photo / PDF the phone staged to Firebase Storage)
// into the workspace at data/attachments/YYYY/MM/<id>.<ext>, so the spawned
// `claude` session can Read it by path.
//
// A lean port of MulmoClaude's server/utils/files/attachment-store.ts — no hooks,
// companions, or loaders (the terminal only needs the bytes on disk at a
// referenceable workspace-relative path). Writes atomically (temp + rename), the
// same pattern the other MulmoTerminal backends use.
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ATTACHMENTS_DIR, extensionForMime, yearMonthUtc } from "./attachment-path.js";

export interface SavedAttachment {
  relativePath: string;
  mimeType: string;
}

// A writer bound to the workspace root: `bytes` under a new name ending in `extension`, answered
// with the workspace-relative path. `now` is injected so a test gets a stable partition directory.
async function writeAtomically(absPath: string, bytes: Buffer): Promise<void> {
  await mkdir(path.dirname(absPath), { recursive: true });
  const tmp = `${absPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, bytes);
    await rename(tmp, absPath);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

export function createWriteAttachment(workspaceRoot: string, now: () => Date = () => new Date()) {
  return async function writeAttachment(bytes: Buffer, extension: string): Promise<string> {
    const partition = yearMonthUtc(now());
    // Full UUID, not an 8-hex (32-bit) prefix: rename() silently overwrites on a name
    // clash, and 32 bits collides at realistic upload counts (birthday bound ~77k files).
    const filename = `${randomUUID()}${extension}`;
    const relativePath = path.posix.join(ATTACHMENTS_DIR, partition, filename);
    await writeAtomically(path.join(workspaceRoot, ATTACHMENTS_DIR, partition, filename), bytes);
    return relativePath;
  };
}

/** A file made from a saved attachment (a PDF of a .pptx), beside it under the same id, as
 *  MulmoClaude's saveCompanion names it. */
export function createWriteCompanion(workspaceRoot: string) {
  return async function writeCompanion(originalRelativePath: string, bytes: Buffer, extension: string): Promise<string> {
    const { dir, name } = path.posix.parse(originalRelativePath);
    const relativePath = path.posix.join(dir, `${name}${extension}`);
    await writeAtomically(path.join(workspaceRoot, ...relativePath.split("/")), bytes);
    return relativePath;
  };
}

// The phone's saver: base64 from the relay, named by its MIME type.
export function createSaveAttachment(workspaceRoot: string, now: () => Date = () => new Date()) {
  const writeAttachment = createWriteAttachment(workspaceRoot, now);
  return async function saveAttachment(base64Data: string, mimeType: string): Promise<SavedAttachment> {
    return { relativePath: await writeAttachment(Buffer.from(base64Data, "base64"), extensionForMime(mimeType)), mimeType };
  };
}
