import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import FilesPane from "../../../src/components/FilesPane.vue";

// #3841: the preview of an open file offers "Open in <app>", and picking it reaches the same call the
// tree's right-click entry makes — for the cell beside the pane, then its Canvas.
const fakeEditor = fakeCmEditor("");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

const RETOUCH = { toolName: "retouchPhoto", group: "render", opensFiles: { extensions: [".jpg"], pathArgument: "imagePath", arguments: { adjustments: {} } } };

interface Calls {
  appCalls: unknown[];
}

function mockServer(): Calls {
  const calls: Calls = { appCalls: [] };
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "https://x");
    if (url.pathname === "/api/apps") return new Response(JSON.stringify({ apps: [RETOUCH] }), { status: 200 });
    if (url.pathname === "/api/apps/call") {
      calls.appCalls.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ content: [{ type: "text", text: "shown" }] }), { status: 200 });
    }
    if (url.pathname.includes("/list")) return new Response(JSON.stringify({ entries: [] }), { status: 200 });
    if (url.pathname.endsWith("/backups")) return new Response(JSON.stringify({ backups: [] }), { status: 200 });
    return new Response(JSON.stringify({ version: "v7" }), { status: 200 });
  }) as unknown as typeof fetch;
  return calls;
}

async function mountOn(path: string, props: Record<string, unknown> = {}): Promise<VueWrapper> {
  const w = mount(FilesPane, {
    props: {
      cwd: "/proj",
      canvasTarget: true,
      storiesRoots: { workspaces: [], roots: [] },
      viewModeSession: "s1",
      initialState: { tabs: [{ path }], activePath: path, expanded: [] },
      ...props,
    },
    global: { stubs: { FilesCanvasView: true } },
    attachTo: document.body,
  });
  await flushPromises();
  return w;
}

const appButton = (w: VueWrapper) => w.find('[data-testid="files-open-with-app-retouchPhoto"]');

describe("the Files pane's preview opens a file in an app (#3841)", () => {
  let calls: Calls;
  beforeEach(() => {
    calls = mockServer();
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("calls the app for the cell beside the pane with the file's absolute path, then opens its Canvas", async () => {
    const w = await mountOn("photos/a.jpg");
    await appButton(w).trigger("click");
    await flushPromises();
    expect(calls.appCalls).toEqual([{ sessionId: "s1", toolName: "retouchPhoto", arguments: { adjustments: {}, imagePath: "/proj/photos/a.jpg" } }]);
    expect(w.emitted("open-canvas")).toHaveLength(1);
  });

  it("offers nothing on a file no app opens", async () => {
    const w = await mountOn("docs/paper.pdf");
    expect(w.find('[data-testid="files-open-in-os"]').exists()).toBe(true);
    expect(w.findAll('[data-testid^="files-open-with-app-"]')).toHaveLength(0);
  });

  it("offers nothing where there is no cell's Canvas beside the pane", async () => {
    expect(appButton(await mountOn("photos/a.jpg", { canvasTarget: false })).exists()).toBe(false);
  });
});
