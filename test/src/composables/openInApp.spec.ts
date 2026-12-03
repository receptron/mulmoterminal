import { describe, it, expect, vi } from "vitest";
import { openInApp } from "../../../src/composables/openInApp";

// "Open in <app>" (#3838). The Canvas to open is the cell's the app drew on, so a pane that moved to
// another cell while the app was drawing must not open the new cell's Canvas.

function deferred() {
  const settle: { resolve: () => void; reject: (err: unknown) => void } = { resolve: () => undefined, reject: () => undefined };
  const promise = new Promise<void>((resolve, reject) => {
    settle.resolve = resolve;
    settle.reject = reject;
  });
  return { promise, ...settle };
}

const ARGS = { adjustments: {}, imagePath: "/p/a.jpg" };

describe("openInApp", () => {
  it("calls the app for the cell beside the pane with the entry's arguments, and opens its Canvas", async () => {
    const call = vi.fn(async () => undefined);
    expect(await openInApp({ session: "s1", stillBeside: () => true, call }, "retouchPhoto", ARGS)).toEqual({ kind: "shown" });
    expect(call).toHaveBeenCalledWith("s1", "retouchPhoto", ARGS);
  });

  it("does not open a Canvas when the pane moved to another cell while the app was drawing", async () => {
    const answer = deferred();
    let beside = "s1";
    const pending = openInApp({ session: beside, stillBeside: () => beside === "s1", call: () => answer.promise }, "retouchPhoto", ARGS);
    beside = "s2";
    answer.resolve();
    expect(await pending).toEqual({ kind: "moved" });
  });

  it("asks whether the pane is still there only after the app answered", async () => {
    const answer = deferred();
    const stillBeside = vi.fn(() => true);
    const pending = openInApp({ session: "s1", stillBeside, call: () => answer.promise }, "retouchPhoto", ARGS);
    await Promise.resolve();
    expect(stillBeside).not.toHaveBeenCalled();
    answer.resolve();
    await pending;
    expect(stillBeside).toHaveBeenCalledTimes(1);
  });

  it.each([null, undefined, ""])("calls nothing without a cell (%j)", async (session) => {
    const call = vi.fn(async () => undefined);
    expect(await openInApp({ session, stillBeside: () => true, call }, "retouchPhoto", ARGS)).toEqual({ kind: "noCell" });
    expect(call).not.toHaveBeenCalled();
  });

  it("reports why the app refused, whatever was thrown", async () => {
    const refused = (thrown: unknown) => openInApp({ session: "s1", stillBeside: () => true, call: () => Promise.reject(thrown) }, "retouchPhoto", ARGS);
    expect(await refused(new Error("Not a photo"))).toEqual({ kind: "failed", error: "Not a photo" });
    expect(await refused("HTTP 502")).toEqual({ kind: "failed", error: "HTTP 502" });
  });
});
