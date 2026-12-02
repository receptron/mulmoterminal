// The Canvas's Apps list (#3741): it lists the apps a call would accept, builds the form from the
// app's schema, and calls the app for this cell — saying why when the call is refused.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";

const picked: { paths: string[]; error: string | null } = { paths: ["/Users/me/photo.jpg"], error: null };
vi.mock("../../../src/composables/pickPaths", async () => {
  const { ref } = await import("vue");
  return { filePickerOpen: ref(false), pickPaths: () => Promise.resolve(picked) };
});

const AppLauncher = (await import("../../../src/components/AppLauncher.vue")).default;

const SESSION = "0da31c26-6acd-4492-9e04-cb4ec4ea294a";
const TOOLS = [
  { toolName: "retouchPhoto", group: "render", description: "Retouch a photo. More." },
  { toolName: "spawnBackgroundChat", group: null },
];
const RETOUCH = {
  name: "retouchPhoto",
  group: "render",
  parameters: { type: "object", properties: { imagePath: { type: "string" }, exposure: { type: "number" } }, required: ["imagePath"] },
};

let callAnswer: { status: number; body: unknown };
const sent: { url: string; body: unknown }[] = [];
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

async function route(input: RequestInfo | URL, init?: RequestInit) {
  const url = String(input);
  sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  if (url === "/api/tools") return reply(200, { tools: TOOLS });
  if (url === "/api/apps/retouchPhoto") return reply(200, RETOUCH);
  if (url === "/api/apps/call") return reply(callAnswer.status, callAnswer.body);
  return reply(404, { error: "no route" });
}

beforeEach(() => {
  sent.length = 0;
  picked.error = null;
  callAnswer = { status: 200, body: { content: [{ type: "text", text: "shown" }] } };
  vi.stubGlobal("fetch", vi.fn(route));
});

const openRetouch = async () => {
  const wrapper = mount(AppLauncher, { props: { sessionId: SESSION } });
  await flushPromises();
  await wrapper.get('[data-testid="app-launcher-app-retouchPhoto"]').trigger("click");
  await flushPromises();
  return wrapper;
};

describe("AppLauncher", () => {
  it("lists only the apps a call accepts", async () => {
    const wrapper = mount(AppLauncher, { props: { sessionId: SESSION } });
    await flushPromises();
    expect(wrapper.find('[data-testid="app-launcher-app-retouchPhoto"]').text()).toContain("Retouch a photo.");
    expect(wrapper.find('[data-testid="app-launcher-app-spawnBackgroundChat"]').exists()).toBe(false);
  });

  it("fills a path from the file dialog and calls the app for this cell", async () => {
    const wrapper = await openRetouch();
    await wrapper.get('[data-testid="app-field-imagePath-pick"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-testid="app-field-exposure"]').setValue("0.5");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(sent.at(-1)).toEqual({
      url: "/api/apps/call",
      body: { sessionId: SESSION, toolName: "retouchPhoto", arguments: { imagePath: "/Users/me/photo.jpg", exposure: 0.5 } },
    });
    expect(wrapper.emitted("opened")).toHaveLength(1);
  });

  it("names a missing required field without calling anything", async () => {
    const wrapper = await openRetouch();
    const before = sent.length;
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(sent).toHaveLength(before);
    expect(wrapper.get('[data-testid="app-launcher-error"]').text()).toContain("imagePath");
  });

  it.each([
    [
      { status: 200, body: { content: [{ type: "text", text: 'Tool "retouchPhoto" is not available to this session.' }], isError: true } },
      "not available to this session",
    ],
    [{ status: 403, body: { error: "publishes or acts in the user's account" } }, "publishes or acts"],
  ])("shows why the call was refused, and stays open", async (answer, shown) => {
    callAnswer = answer;
    const wrapper = await openRetouch();
    await wrapper.get('[data-testid="app-field-imagePath"]').setValue("/a.jpg");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.get('[data-testid="app-launcher-error"]').text()).toContain(shown);
    expect(wrapper.emitted("opened")).toBeUndefined();
  });

  it("shows why the file dialog did not open", async () => {
    picked.error = "no dialog on this host";
    const wrapper = await openRetouch();
    await wrapper.get('[data-testid="app-field-imagePath-pick"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="app-launcher-error"]').text()).toContain("no dialog on this host");
  });
});
