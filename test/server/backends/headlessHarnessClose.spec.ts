// @vitest-environment node

import { connect, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { serveHarness } from "../../../server/backends/sharedApp/headlessPreview.js";

/** Long enough for a loopback close, far short of the spec timeout a hang used to reach. */
const CLOSE_BOUND_MS = 3000;
const SETTLE_MS = 100;

const opened: Socket[] = [];

afterEach(() => {
  opened.splice(0).forEach((socket) => socket.destroy());
});

async function connectTo(origin: string, firstBytes: string | null): Promise<void> {
  const socket = connect(Number(new URL(origin).port), "127.0.0.1");
  opened.push(socket);
  socket.on("error", () => undefined);
  await new Promise((resolve) => socket.once("connect", resolve));
  if (firstBytes !== null) socket.write(firstBytes);
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
}

async function closesWithinBound(close: () => Promise<void>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), CLOSE_BOUND_MS);
  });
  try {
    return await Promise.race([close().then(() => true as const), bound]);
  } finally {
    clearTimeout(timer);
  }
}

// The browser is still running when the harness is closed, and whatever sockets it holds to the
// harness are still open. Each case is one such socket, and close has to come back regardless.
describe("closing the harness while a client still holds a connection", () => {
  it.each([
    ["a connection that never sent a request (a browser's preconnect)", null],
    ["a request whose headers have not finished arriving", "GET / HTTP/1.1\r\nHost: harness\r\n"],
    ["a keep-alive connection after a finished request", "GET /favicon.ico HTTP/1.1\r\nHost: harness\r\n\r\n"],
  ])("returns with %s", async (_case, firstBytes) => {
    const harness = await serveHarness();
    await connectTo(harness.origin, firstBytes);
    expect(await closesWithinBound(harness.close)).toBe(true);
  });

  it("returns with no connection at all", async () => {
    const harness = await serveHarness();
    expect(await closesWithinBound(harness.close)).toBe(true);
  });

  it("returns with several connections in different states at once", async () => {
    const harness = await serveHarness();
    await connectTo(harness.origin, null);
    await connectTo(harness.origin, "GET / HTTP/1.1\r\n");
    await connectTo(harness.origin, "GET /favicon.ico HTTP/1.1\r\nHost: harness\r\n\r\n");
    expect(await closesWithinBound(harness.close)).toBe(true);
  });
});
