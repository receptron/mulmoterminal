// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { PassThrough } from "node:stream";
import { fstatSync, openSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Response } from "express";
import { streamErrorAction, streamFileToResponse, streamHandleToResponse } from "../../../../server/backends/files/streamFile.js";
import { open } from "node:fs/promises";
import { untilTrue } from "../../../helpers/untilTrue.js";
import { makeTempDir } from "../../../support/tempDir";

describe("streamErrorAction", () => {
  it("sends a 500 while the response is still open", () => {
    expect(streamErrorAction(false)).toBe("500");
  });
  // Once bytes are on the wire the status is fixed, so the only honest move is to abort.
  it("destroys the connection once headers have been sent", () => {
    expect(streamErrorAction(true)).toBe("destroy");
  });
});

// A fake express Response backed by a real Writable so `.pipe(res)` works. `destroy`
// already exists on Writable (so it's spied, not reassigned); `status`/`json` are added.
function fakeRes(headersSent: boolean) {
  const stream = new PassThrough();
  const status = vi.fn().mockReturnThis();
  const json = vi.fn().mockReturnThis();
  const destroy = vi.spyOn(stream, "destroy");
  const removeHeader = vi.fn();
  Object.assign(stream, { headersSent, status, json, removeHeader });
  const res = stream as unknown as Response;
  return { res, stream, status, json, destroy, removeHeader };
}

// Real file I/O has no settle time we can name: on a loaded Windows runner the open hadn't
// even delivered a byte after the 20ms sleep this used to use, so the test read an empty
// buffer and failed. Wait for the outcome itself instead of guessing how long it takes.
const SETTLE_TIMEOUT_MS = 3000;
const LARGER_THAN_A_STREAM_BUFFER_BYTES = 4 * 1024 * 1024;
const CLOSED_HANDLE_FD = -1;
// With and without text to send after the file.
const TAILS = [undefined, "<tail>"];

describe("streamFileToResponse", () => {
  it("serves an existing file", async () => {
    const dir = makeTempDir("mt-stream-");
    const file = path.join(dir, "a.txt");
    writeFileSync(file, "hello");
    const { res, stream, status } = fakeRes(false);
    const chunks: Buffer[] = [];
    stream.on("data", (c: Buffer) => chunks.push(c));
    streamFileToResponse(file, res);
    // The pipe ends the response once the file is drained, so by then `chunks` holds it all.
    await vi.waitFor(() => expect(stream.readableEnded).toBe(true), { timeout: SETTLE_TIMEOUT_MS });
    expect(Buffer.concat(chunks).toString()).toBe("hello");
    expect(status).not.toHaveBeenCalled();
  });

  it.each(["hello", ""])("sends the tail after a file holding %j", async (content) => {
    const file = path.join(makeTempDir("mt-stream-tail-"), "a.html");
    writeFileSync(file, content);
    const { res, stream } = fakeRes(false);
    const chunks: Buffer[] = [];
    stream.on("data", (c: Buffer) => chunks.push(c));
    streamFileToResponse(file, res, undefined, undefined, "<tail>");
    await vi.waitFor(() => expect(stream.readableEnded).toBe(true), { timeout: SETTLE_TIMEOUT_MS });
    expect(Buffer.concat(chunks).toString()).toBe(`${content}<tail>`);
  });

  // A browser reads the whole page in the encoding its byte order mark names, the tail included.
  it.each(["utf-16le", "utf-16be", "utf-8"])("sends the tail in the encoding of a %s page", async (encoding) => {
    const file = path.join(makeTempDir("mt-stream-encoding-"), "a.html");
    const littleEndian = Buffer.from("\ufeffpage", "utf16le");
    const pages = new Map([
      ["utf-16le", littleEndian],
      ["utf-16be", Buffer.from(littleEndian).swap16()],
      ["utf-8", Buffer.from("\ufeffpage")],
    ]);
    writeFileSync(file, pages.get(encoding) ?? "");
    const { res, stream } = fakeRes(false);
    const chunks: Buffer[] = [];
    stream.on("data", (c: Buffer) => chunks.push(c));
    streamFileToResponse(file, res, undefined, undefined, "<tail>");
    await vi.waitFor(() => expect(stream.readableEnded).toBe(true), { timeout: SETTLE_TIMEOUT_MS });
    expect(new TextDecoder(encoding).decode(Buffer.concat(chunks))).toBe("page<tail>");
  });

  // Regression (#744): the read stream errored with no handler → uncaughtException and a
  // hung request. A file that can't be opened must now yield a clean 500.
  it.each(TAILS)("responds 500 when the file can't be read and nothing was sent yet (tail %s)", async (tail) => {
    const { res, status, json, destroy, removeHeader } = fakeRes(false);
    streamFileToResponse(path.join(tmpdir(), "does-not-exist-xyz.bin"), res, undefined, undefined, tail);
    await vi.waitFor(() => expect(status).toHaveBeenCalledWith(500), { timeout: SETTLE_TIMEOUT_MS });
    expect(json).toHaveBeenCalledWith({ error: "failed to read file" });
    expect(removeHeader).toHaveBeenCalledWith("Content-Disposition");
    expect(destroy).not.toHaveBeenCalled();
  });

  it.each(TAILS)("destroys the connection when the stream errors after headers were sent (tail %s)", async (tail) => {
    const { res, status, destroy } = fakeRes(true);
    streamFileToResponse(path.join(tmpdir(), "does-not-exist-xyz.bin"), res, undefined, undefined, tail);
    await vi.waitFor(() => expect(destroy).toHaveBeenCalled(), { timeout: SETTLE_TIMEOUT_MS });
    expect(status).not.toHaveBeenCalled();
  });

  // Unhandled, this error would fail the run: the open is still pending when the stream is destroyed.
  it("stays quiet when the client had already left and the file cannot be opened", async () => {
    const gone = fakeRes(false);
    gone.stream.destroy();
    const missing = path.join(tmpdir(), "does-not-exist-xyz.bin");
    const uncaught = vi.fn();
    process.once("uncaughtException", uncaught);
    streamFileToResponse(missing, gone.res);
    const live = fakeRes(false);
    streamFileToResponse(missing, live.res);
    await vi.waitFor(() => expect(live.status).toHaveBeenCalledWith(500), { timeout: SETTLE_TIMEOUT_MS });
    await new Promise((resolve) => setImmediate(resolve));
    process.off("uncaughtException", uncaught);
    expect(uncaught).not.toHaveBeenCalled();
    expect(gone.status).not.toHaveBeenCalled();
  });

  // The Files pane's Download asks for the status and drops the body, on every save.
  it.each(TAILS)("closes the file when the client leaves before the end (tail %s)", async (tail) => {
    const file = path.join(makeTempDir("mt-stream-left-"), "big.bin");
    writeFileSync(file, Buffer.alloc(LARGER_THAN_A_STREAM_BUFFER_BYTES));
    const fd = openSync(file, "r");
    const { ino } = statSync(file);
    // The number may be handed to another file once it is closed, so what it names is asked too.
    const stillOpen = (): boolean => {
      try {
        return fstatSync(fd).ino === ino;
      } catch {
        return false;
      }
    };
    const { res, stream } = fakeRes(false);
    streamFileToResponse(file, res, undefined, fd, tail);
    await untilTrue(() => stream.writableLength > 0 || stream.readableLength > 0, "the first bytes", SETTLE_TIMEOUT_MS);
    expect(stillOpen()).toBe(true);
    stream.destroy();
    await untilTrue(() => !stillOpen(), "the file closing", SETTLE_TIMEOUT_MS);
    expect(stillOpen()).toBe(false);
  });
});

describe("streamHandleToResponse", () => {
  // A client gone while the page was being opened: its `close` has already fired, so only the
  // response's own state can say so, and the handle must still be closed.
  it.each(TAILS)("closes the handle when the response was already closed (tail %s)", async (tail) => {
    const dir = makeTempDir("mt-stream-handle-");
    const file = path.join(dir, "page.html");
    // Larger than a read stream's buffer, so reading to the end cannot be what closes it.
    writeFileSync(file, Buffer.alloc(LARGER_THAN_A_STREAM_BUFFER_BYTES));
    const handle = await open(file, "r");
    const { res, stream } = fakeRes(false);
    // Its `close` has fired and gone before the call, as for a client lost during the open.
    const gone = new Promise((resolve) => stream.once("close", resolve));
    stream.destroy();
    await gone;
    streamHandleToResponse(handle, res, tail);
    // A closed FileHandle reports its descriptor as -1.
    await untilTrue(() => handle.fd === CLOSED_HANDLE_FD, "the handle closing", SETTLE_TIMEOUT_MS);
    expect(handle.fd).toBe(CLOSED_HANDLE_FD);
  });
});
