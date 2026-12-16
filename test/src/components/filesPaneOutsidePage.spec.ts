import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import FilesPane from "../../../src/components/FilesPane.vue";

// #4033. A page outside the pane's root opens on its own, as outside text does (#3238), and its
// Preview and its tab are the one-file URL a click on it already got for a tab — the page route
// does not serve its directory.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

const OUTSIDE = "/tmp/out/report.html";
const GRANTED = "/api/files/granted/tok/report.html";

const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

function serve(grantStatus = 200): { granted: string[] } {
  const granted: string[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "https://x");
    if (url.pathname === "/api/files/grant") {
      granted.push(typeof init?.body === "string" ? init.body : "");
      return grantStatus === 200 ? reply(200, { url: GRANTED }) : reply(grantStatus, { error: "refused" });
    }
    if (url.pathname.includes("/list")) return reply(200, { entries: [] });
    if (url.pathname.endsWith("/backups")) return reply(200, { backups: [] });
    return reply(200, { text: "<p>report</p>", version: "v1" });
  }) as unknown as typeof fetch;
  return { granted };
}

async function mountOn(path: string, canvasTarget = true): Promise<VueWrapper> {
  const w = mount(FilesPane, {
    props: {
      cwd: "/proj",
      canvasTarget,
      storiesRoots: { workspaces: [], roots: [] },
      initialState: { tabs: [{ path }], activePath: path, expanded: [] },
    },
    global: { stubs: { FilesCanvasView: true } },
    attachTo: document.body,
  });
  await flushPromises();
  return w;
}

const tabButton = (w: VueWrapper) => w.find('[data-testid="files-preview-tab"]');

describe("the Files pane shows a page outside its root through a grant (#4033)", () => {
  let open: MockInstance<typeof window.open>;
  beforeEach(() => {
    open = vi.spyOn(window, "open").mockImplementation(() => null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("asks for the page's grant and opens its tab at that URL", async () => {
    const { granted } = serve();
    const w = await mountOn(OUTSIDE);
    expect(granted).toEqual([JSON.stringify({ path: OUTSIDE })]);
    await tabButton(w).trigger("click");
    expect(open).toHaveBeenCalledWith(GRANTED, "_blank", "noopener,noreferrer");
  });

  it("draws its Preview from the grant", async () => {
    serve();
    const w = await mountOn(OUTSIDE);
    const toPreview = w.findAll("button").find((b) => b.text() === "Preview");
    await toPreview?.trigger("click");
    await flushPromises();
    expect(w.get("iframe").attributes("src")).toBe(`${GRANTED}?v=v1`);
  });

  // With no grant, no route serves the file: the page route's URL under the pane's root would name
  // another file there, for a spelling it accepts (`~/…`, `C:/…`).
  it.each([OUTSIDE, "~/out/report.html", "C:/out/report.html", "~/out/chart.svg"])("offers no tab for %s when the grant is refused", async (path) => {
    serve(415);
    const w = await mountOn(path);
    expect(tabButton(w).exists()).toBe(false);
  });

  // On the full screen an outside SVG keeps the raw tab it had, which names the file's own directory.
  it("keeps the full screen's raw tab for an outside SVG", async () => {
    serve();
    const w = await mountOn("~/out/chart.svg", false);
    await tabButton(w).trigger("click");
    expect(open).toHaveBeenCalledWith("/api/files/raw?cwd=%7E%2Fout&path=chart.svg&within=%2Fproj", "_blank", "noopener,noreferrer");
  });

  it("offers no tab under the root for an outside page on the full screen", async () => {
    serve();
    const w = await mountOn("~/out/report.html", false);
    expect(tabButton(w).exists()).toBe(false);
  });

  // The full screen takes its path from the URL, not a click, so it asks for no grant.
  it("asks for no grant on the full screen", async () => {
    const { granted } = serve();
    await mountOn(OUTSIDE, false);
    expect(granted).toEqual([]);
  });
});
