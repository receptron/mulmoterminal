import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { followRoute, isGridScreen, officeMode } from "../../../src/composables/officeMode";
import { routes } from "../../../src/router";
import { OFFICE_PATH, pageToOpen } from "../../../bin/cli-args.js";

afterEach(() => (officeMode.value = false));

const routerAt = async (path: string) => {
  const router = createRouter({ history: createMemoryHistory(), routes });
  router.afterEach((to) => followRoute(to.name));
  await router.push(path);
  return router;
};

describe("the office", () => {
  it("is not the place on screen until its address is opened", () => {
    expect(officeMode.value).toBe(false);
  });

  it("is a place of its own at /office", async () => {
    const router = await routerAt("/office");
    expect(router.currentRoute.value.name).toBe("office");
    expect(officeMode.value).toBe(true);
  });

  it("is left by opening the grid", async () => {
    const router = await routerAt("/office");
    await router.push("/terminals");
    expect(officeMode.value).toBe(false);
  });

  // Collections and the rest are drawn over a place: closing one lands where the user was.
  it("stays under a full-screen view opened over it", async () => {
    const router = await routerAt("/office");
    await router.push("/collections");
    expect(officeMode.value).toBe(true);
  });

  it("is not under a full-screen view opened over the grid", async () => {
    const router = await routerAt("/terminals");
    await router.push("/collections");
    expect(officeMode.value).toBe(false);
  });

  it("has the grid in front, as the terminals do, and no other screen does", () => {
    expect(isGridScreen("office")).toBe(true);
    expect(isGridScreen("terminals")).toBe(true);
    expect(isGridScreen("collections")).toBe(false);
  });
});

// The launcher is plain JS and cannot import the router: this is what keeps the two in step.
describe("--office", () => {
  it("opens the path the router shows the office at", () => {
    expect(routes.some((route) => route.path === OFFICE_PATH)).toBe(true);
  });

  it("sends the browser to that page, and to the address itself without the flag", () => {
    expect(pageToOpen("http://localhost:34567", true)).toBe("http://localhost:34567/office");
    expect(pageToOpen("http://localhost:34567", false)).toBe("http://localhost:34567");
  });
});
