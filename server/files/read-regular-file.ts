// Read a file only when it is a regular one, checked on the open descriptor so what is checked is what
// is read. Opened nonblocking: a FIFO at the path would otherwise hold the open, and the worker or
// thread running it, until a writer came. A link to a regular file is followed, as a plain read would.
import { constants as fsConstants } from "node:fs";
import { open } from "node:fs/promises";

const OPEN_FLAGS = fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0);

export class NotRegularFileError extends Error {}

/** The file's text. Throws what the open throws (ENOENT, ...), or NotRegularFileError for a FIFO,
 *  a directory, a socket or a device. */
export async function readRegularFileText(file: string): Promise<string> {
  const handle = await open(file, OPEN_FLAGS);
  try {
    if (!(await handle.stat()).isFile()) throw new NotRegularFileError(`not a regular file: ${file}`);
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}
