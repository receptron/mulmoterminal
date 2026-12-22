// The keyboard follows the Overview (#4225): a key meant for it must not reach the terminal it covers.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { router } from "../../../../src/router";

const OverviewOverlay = (await import("../../../../src/components/overview/OverviewOverlay.vue")).default;

beforeEach(() => vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ waiting: [], projects: [] }))));
afterEach(() => vi.unstubAllGlobals());

it("takes the keyboard when it opens, and gives it back when it is dismissed", async () => {
  const terminal = document.createElement("textarea");
  document.body.append(terminal);
  await router.push("/terminals");
  const wrapper = mount(OverviewOverlay, { global: { plugins: [router] }, attachTo: document.body });
  terminal.focus();
  await router.push("/overview");
  await flushPromises();
  expect(wrapper.element.ownerDocument.activeElement?.textContent).toBe("Overview");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  await flushPromises();
  expect(document.activeElement).toBe(terminal);
  wrapper.unmount();
  terminal.remove();
});

it("gives the keyboard back to what had it when a terminal under it takes it late", async () => {
  const under = document.createElement("div");
  under.className = "xterm";
  const terminal = under.appendChild(document.createElement("textarea"));
  const field = document.createElement("input");
  document.body.append(under, field);
  await router.push("/overview");
  const wrapper = mount(OverviewOverlay, { global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
  terminal.focus();
  expect(document.activeElement?.textContent).toBe("Overview");
  field.focus();
  terminal.focus();
  expect(document.activeElement).toBe(field);
  await router.push("/terminals");
  await flushPromises();
  terminal.focus();
  expect(document.activeElement).toBe(terminal);
  wrapper.unmount();
  [under, field].forEach((element) => element.remove());
});
