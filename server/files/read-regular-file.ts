// Read a file only when it is a regular one, checked on the open descriptor so what is checked is what
// is read. Opened nonblocking: a FIFO at the path would otherwise hold the open, and the worker or
// thread running it, until a writer came. A link to a regular file is followed, as a plain read would.
import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { isUtf8 } from "node:buffer";

const OPEN_FLAGS = fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0);

export class NotRegularFileError extends Error {}

/** Decoding would turn each bad byte into U+FFFD, so a file rewritten from the text would lose them. */
export class InvalidUtf8Error extends Error {}

function decodeUtf8(bytes: Buffer, file: string): string {
  if (!isUtf8(bytes)) throw new InvalidUtf8Error(`not valid UTF-8: ${file}`);
  return bytes.toString("utf8");
}

/** The file's text. Throws what the open throws (ENOENT, ...), or NotRegularFileError for a FIFO,
 *  a directory, a socket or a device, or InvalidUtf8Error. */
export async function readRegularFileText(file: string): Promise<string> {
  const handle = await open(file, OPEN_FLAGS);
  try {
    if (!(await handle.stat()).isFile()) throw new NotRegularFileError(`not a regular file: ${file}`);
    return decodeUtf8(await handle.readFile(), file);
  } finally {
    await handle.close();
  }
}

/** `readRegularFileText` for a caller that must stay synchronous. */
export function readRegularFileTextSync(file: string): string {
  const fd = openSync(file, OPEN_FLAGS);
  try {
    if (!fstatSync(fd).isFile()) throw new NotRegularFileError(`not a regular file: ${file}`);
    return decodeUtf8(readFileSync(fd), file);
  } finally {
    closeSync(fd);
  }
}

/** A read failure that means the file is not there. A missing directory on the way is ENOENT too;
 *  ENOTDIR means a FILE sits where a directory should, which is a broken setup, not an absent one. */
export const isMissingFileError = (err: unknown): boolean => typeof err === "object" && err !== null && "code" in err && err.code === "ENOENT";
