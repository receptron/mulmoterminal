import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import FilesPane from "../../../src/components/FilesPane.vue";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// Download from the pane: the toolbar button for the open file and the row menu's entry, on this
// machine and on a remote host, and the reason shown when the server refuses.
const fakeEditor = fakeCmEditor("");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

const ENTRIES = [
  { name: "app.zip", dir: false, size: 9 },
  { name: "src", dir: true, size: 0 },
];
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let refusal: Response | null = null;
let saved: string[] = [];
const recordSave = (event: MouseEvent): void => {
  if (!(event.target instanceof HTMLAnchorElement)) return;
  event.preventDefault();
  saved.push(event.target.getAttribute("href") ?? "");
};

beforeEach(() => {
  refusal = null;
  saved = [];
  document.addEventListener("click", recordSave);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/api/files/raw")) return refusal ?? new Response("bytes");
      if (url.includes("/list")) return json({ entries: ENTRIES });
      if (url.includes("/text")) return json({ error: "this file cannot be edited as text", kind: "binary" }, 415);
      return json({ ok: true, version: "v1" });
    }),
  );
});

afterEach(() => {
  document.removeEventListener("click", recordSave);
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function mountPane(host: string | null = null): Promise<VueWrapper> {
  const w = mount(FilesPane, { props: { cwd: "/proj", host }, attachTo: document.body });
  await flushPromises();
  return w;
}

const row = (w: VueWrapper, name: string) => w.findAll('[data-testid="files-row"]').find((r) => r.text().includes(name));
const LOCAL_URL = "/api/files/raw?cwd=%2Fproj&path=app.zip&download=1";

describe("Download in the Files pane", () => {
  it("has a toolbar button once a file is open, one that cannot be shown included", async () => {
    const w = await mountPane();
    expect(w.find('[data-testid="files-download"]').exists()).toBe(false);
    await row(w, "app.zip")?.trigger("click");
    await flushPromises();
    await w.find('[data-testid="files-download"]').trigger("click");
    await flushPromises();
    expect(saved).toEqual([LOCAL_URL]);
  });

  it.each([
    [null, LOCAL_URL],
    ["lx", `/remote/lx/bytes${LOCAL_URL}`],
  ])("saves from the row menu on host %o", async (host, url) => {
    const w = await mountPane(host);
    await row(w, "app.zip")?.trigger("contextmenu");
    await flushPromises();
    document.querySelector<HTMLElement>('[data-testid="files-row-action-download"]')?.click();
    await flushPromises();
    expect(saved).toEqual([url]);
  });

  it("shows why a file was refused and saves nothing", async () => {
    refusal = json({ error: "not found" }, 404);
    const w = await mountPane();
    await row(w, "app.zip")?.trigger("contextmenu");
    await flushPromises();
    document.querySelector<HTMLElement>('[data-testid="files-row-action-download"]')?.click();
    await flushPromises();
    expect(w.text()).toContain("Could not download app.zip: not found");
    expect(saved).toEqual([]);
  });
});
