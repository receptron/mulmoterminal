import { describe, it, expect } from "vitest";
import { canvasAppsRequests, requestCanvasApps, takeCanvasAppsRequest } from "../../../src/composables/canvasAppsRequest";

describe("canvasAppsRequest", () => {
  it("hands each request to one taker, once", () => {
    while (takeCanvasAppsRequest());
    expect(takeCanvasAppsRequest()).toBe(false);
    const before = canvasAppsRequests.value;
    requestCanvasApps();
    expect(canvasAppsRequests.value).toBe(before + 1);
    expect(takeCanvasAppsRequest()).toBe(true);
    expect(takeCanvasAppsRequest()).toBe(false);
  });

  it("folds requests made before anyone took them into one", () => {
    requestCanvasApps();
    requestCanvasApps();
    expect(takeCanvasAppsRequest()).toBe(true);
    expect(takeCanvasAppsRequest()).toBe(false);
  });
});
