// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { releaseOnClose } from "../../../server/routes/ws-accept.js";

const OPEN = 1;
const socket = (readyState: number) => ({ readyState, OPEN, once: vi.fn() });

describe("releaseOnClose", () => {
  it("waits for the close of an open socket", () => {
    const ws = socket(OPEN);
    const release = vi.fn();
    releaseOnClose(ws, release);
    expect(release).not.toHaveBeenCalled();
    expect(ws.once).toHaveBeenCalledWith("close", release);
  });

  it.each([0, 2, 3])("releases at once for a socket in state %i, which will not fire close for a new listener", (readyState) => {
    const ws = socket(readyState);
    const release = vi.fn();
    releaseOnClose(ws, release);
    expect(release).toHaveBeenCalledTimes(1);
    expect(ws.once).not.toHaveBeenCalled();
  });
});
