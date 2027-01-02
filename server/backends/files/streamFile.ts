// Serving a file by streaming it to an HTTP response, with the one thing every raw-file
// route here kept forgetting: an `error` handler on the read stream. Without it, a file
// that vanishes or turns unreadable between stat and open (EACCES / ENOENT) emits an
// unhandled 'error' → uncaughtException, and the request hangs with no response.
import { createReadStream } from "node:fs";
import type { Readable } from "node:stream";
import type { FileHandle } from "node:fs/promises";
import type { Response } from "express";
import { encodeLike } from "./documentEncoding.js";

// What to do when the read stream errors, decided purely on whether the response has
// already begun. Once headers/body bytes are on the wire we can't change the status, so
// the only correct move is to abort the connection; before that, a clean 500 is possible.
export type StreamErrorAction = "500" | "destroy";

export function streamErrorAction(headersSent: boolean): StreamErrorAction {
  return headersSent ? "destroy" : "500";
}

// A response closed early destroys the stream: `pipe` alone leaves it paused with its file open. That
// includes one that closed before this was called, whose `close` will not be emitted again.
//
// `tail` is sent after the file in the file's own encoding, and only when the file was read to its end.
function pipeToResponse(stream: Readable, res: Response, tail?: string): void {
  // Registered before anything can return: destroying a stream does not stop its pending open failing.
  stream.on("error", () => {
    if (res.destroyed) return;
    if (streamErrorAction(res.headersSent) === "500") {
      res.removeHeader("Content-Disposition"); // it names the file, and what follows is an error
      res.status(500).json({ error: "failed to read file" });
    } else res.destroy();
  });
  if (res.destroyed) {
    stream.destroy();
    return;
  }
  res.on("close", () => stream.destroy());
  if (tail === undefined) {
    stream.pipe(res);
    return;
  }
  let head: Buffer = Buffer.alloc(0);
  stream.once("data", (chunk: unknown) => {
    if (Buffer.isBuffer(chunk)) head = chunk;
  });
  stream.on("end", () => res.end(encodeLike(head, tail)));
  stream.pipe(res, { end: false });
}

// Pipe a file to the response with the error handling above. `range` streams a byte slice
// (the caller has already set 206 + Content-Range); omit it for the whole file. `fd`, when given, is
// a descriptor already open on `abs`: the stream reads it, and closes it when done. `tail` is text to
// send after the file.
export function streamFileToResponse(abs: string, res: Response, range?: { start: number; end: number }, fd?: number, tail?: string): void {
  pipeToResponse(createReadStream(abs, { ...range, ...(fd === undefined ? {} : { fd }) }), res, tail);
}

/** `streamFileToResponse` for an already-open handle, which the stream closes when it is done. */
export function streamHandleToResponse(handle: FileHandle, res: Response, tail?: string): void {
  pipeToResponse(handle.createReadStream(), res, tail);
}
