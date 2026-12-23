// While the server reads config.json again, an edit in Settings would be saved from lists it replaced.
import { it, expect, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import SettingsModal from "../../../../src/components/SettingsModal.vue";

const page = vi.hoisted(() => ({ reloads: 0 }));
vi.mock("../../../../src/utils/reloadPage", () => ({ reloadPage: () => (page.reloads += 1) }));

it("takes no edit from asking the server until it refuses, or the page is reloaded", async () => {
  const answers: ((response: Response) => void)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: unknown) => (url === "/api/config/reload" ? new Promise<Response>((resolve) => answers.push(resolve)) : Promise.resolve(new Response("{}")))),
  );
  const w = mount(SettingsModal);
  const inert = () => w.get('[data-testid="settings-body"]').attributes("inert") !== undefined;
  const click = async () => {
    await w.get('[data-testid="settings-config-reload"]').trigger("click");
    await flushPromises();
  };
  expect(inert()).toBe(false);
  await click();
  expect(inert()).toBe(true);
  answers[0](new Response(JSON.stringify({ error: "x" }), { status: 400 }));
  await flushPromises();
  expect(inert()).toBe(false);
  await click();
  answers[1](new Response("{}"));
  await flushPromises();
  expect(page.reloads).toBe(1);
  expect(inert()).toBe(true);
});
