import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { followRoute, isGridScreen, officeMode } from "../../../src/composables/officeMode";
import { routes } from "../../../src/router";
import { OFFICE_PATH, pageToOpen } from "../../../bin/cli-args.js";

afterEach(() => (officeMode.value = false));

const routerAt = async (path: string) => {
  const router = createRouter({ history: createMemoryHistory(), routes });
  router.afterEach((to) => followRoute(to.name, router.options.history.state.returnPath));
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

  it("has its documents as a place of its own, at an address of its own", async () => {
    const router = await routerAt("/office/documents");
    expect(router.currentRoute.value.name).toBe("officeDocuments");
    expect(officeMode.value).toBe(true);
    await router.push("/terminals");
    expect(officeMode.value).toBe(false);
  });

  it("stays the mode of a view opened from its documents", async () => {
    const router = await routerAt("/terminals");
    await router.push({ path: "/collections", state: { returnPath: "/office/documents" } });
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

  // What the toolbar does: the view's history entry records the place it was opened over.
  const openOver = (router: Awaited<ReturnType<typeof routerAt>>, path: string) =>
    router.push({ path, state: { returnPath: router.currentRoute.value.fullPath } });

  it("is under a view gone back to that was opened over it, though the grid was shown since", async () => {
    const router = await routerAt("/office");
    await openOver(router, "/collections");
    await router.push("/terminals");
    expect(officeMode.value).toBe(false);
    router.back();
    await new Promise((resolve) => setTimeout(resolve));
    expect(router.currentRoute.value.name).toBe("collections");
    expect(officeMode.value).toBe(true);
  });

  it("is the place a view was opened over whatever query its address carried", async () => {
    const router = await routerAt("/terminals");
    await router.push({ path: "/collections", state: { returnPath: "/office?from=link#top" } });
    expect(officeMode.value).toBe(true);
    await router.push({ path: "/collections", query: { again: "1" }, state: { returnPath: "/terminals" } });
    expect(officeMode.value).toBe(false);
  });

  it("has the grid in front, as the terminals do, and no other screen does", () => {
    expect(isGridScreen("office")).toBe(true);
    expect(isGridScreen("terminals")).toBe(true);
    expect(isGridScreen("collections")).toBe(false);
    // Drawn over the grid, as a full-screen view is.
    expect(isGridScreen("officeDocuments")).toBe(false);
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
