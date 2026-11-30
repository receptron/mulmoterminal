import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { officeMode, setOfficeMode } from "../../../src/composables/officeMode";
import { routes } from "../../../src/router";
import { OFFICE_PATH, pageToOpen } from "../../../bin/cli-args.js";

afterEach(() => setOfficeMode(false));

describe("office mode", () => {
  it("is off until entered", () => {
    expect(officeMode.value).toBe(false);
  });

  it("is remembered for the tab, so a reload stays in it", () => {
    setOfficeMode(true);
    expect(sessionStorage.getItem("mt-office-mode")).toBe("1");
    setOfficeMode(false);
    expect(sessionStorage.getItem("mt-office-mode")).toBeNull();
  });

  it("is entered through /office, which lands on the grid", async () => {
    const router = createRouter({ history: createMemoryHistory(), routes });
    await router.push("/office");
    expect(router.currentRoute.value.name).toBe("terminals");
    expect(officeMode.value).toBe(true);
  });

  it("is not entered by opening the grid itself", async () => {
    const router = createRouter({ history: createMemoryHistory(), routes });
    await router.push("/terminals");
    expect(officeMode.value).toBe(false);
  });
});

// The launcher is plain JS and cannot import the router: this is what keeps the two in step.
describe("--office", () => {
  it("opens the path the router enters office mode on", () => {
    expect(routes.some((route) => route.path === OFFICE_PATH)).toBe(true);
  });

  it("sends the browser to that page, and to the address itself without the flag", () => {
    expect(pageToOpen("http://localhost:34567", true)).toBe("http://localhost:34567/office");
    expect(pageToOpen("http://localhost:34567", false)).toBe("http://localhost:34567");
  });
});
