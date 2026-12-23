// The keyboard follows the Overview (#4225). A terminal under it is the grid's to hold back (useInertWhileCovered.spec.ts).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { router } from "../../../../src/router";

const OverviewOverlay = (await import("../../../../src/components/overview/OverviewOverlay.vue")).default;

beforeEach(() => vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ waiting: [], projects: [] }))));
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["Escape", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))],
  ["its close button", () => document.querySelector<HTMLElement>("header button")?.click()],
])("takes the keyboard when it opens, and gives it back to what had it when dismissed by %s", async (_by, dismiss) => {
  const button = document.body.appendChild(document.createElement("button"));
  await router.push("/terminals");
  const wrapper = mount(OverviewOverlay, { global: { plugins: [router] }, attachTo: document.body });
  button.focus();
  await router.push("/overview");
  await flushPromises();
  expect(document.activeElement?.textContent).toBe("Overview");
  dismiss();
  await flushPromises();
  expect(router.currentRoute.value.name).toBe("terminals");
  expect(document.activeElement).toBe(button);
  wrapper.unmount();
  button.remove();
});
