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

let refusal: Response | Promise<Response> | null = null;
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

const mountOn = (host: string | null, cwd: string | null) => mount(FilesPane, { props: { cwd, host }, attachTo: document.body });

async function mountPane(host: string | null = null, cwd: string | null = "/proj"): Promise<ReturnType<typeof mountOn>> {
  const w = mountOn(host, cwd);
  await flushPromises();
  return w;
}

const row = (w: VueWrapper, name: string) => w.findAll('[data-testid="files-row"]').find((r) => r.text().includes(name));
async function downloadFromMenu(w: VueWrapper): Promise<void> {
  await row(w, "app.zip")?.trigger("contextmenu");
  await flushPromises();
  document.querySelector<HTMLElement>('[data-testid="files-row-action-download"]')?.click();
  await flushPromises();
}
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
    await downloadFromMenu(w);
    expect(saved).toEqual([url]);
  });

  it("shows why a file was refused and saves nothing", async () => {
    refusal = json({ error: "not found" }, 404);
    const w = await mountPane();
    await downloadFromMenu(w);
    expect(w.text()).toContain("Could not download app.zip: not found");
    expect(saved).toEqual([]);
  });

  it("saves from the server's default folder, which the pane has no path for", async () => {
    const w = await mountPane(null, null);
    await downloadFromMenu(w);
    expect(saved).toEqual(["/api/files/raw?path=app.zip&download=1"]);
  });

  it("takes its own error away when a retry works", async () => {
    refusal = json({ error: "not found" }, 404);
    const w = await mountPane();
    await downloadFromMenu(w);
    expect(w.text()).toContain("Could not download");
    refusal = null;
    await downloadFromMenu(w);
    expect(saved).toEqual([LOCAL_URL]);
    expect(w.text()).not.toContain("Could not download");
  });

  it("keeps quiet about a first try refused after a second one worked", async () => {
    let answerLate: (res: Response) => void = () => {};
    refusal = new Promise((resolve) => (answerLate = resolve));
    const w = await mountPane();
    await downloadFromMenu(w);
    refusal = null;
    await downloadFromMenu(w);
    answerLate(json({ error: "not found" }, 404));
    await flushPromises();
    expect(saved).toEqual([LOCAL_URL]);
    expect(w.text()).not.toContain("Could not download");
  });

  it.each([{ cwd: "/other" }, { host: "lx" }])("takes an open row menu away when the pane moves to %o", async (moved) => {
    const w = await mountPane();
    await row(w, "app.zip")?.trigger("contextmenu");
    await flushPromises();
    expect(document.querySelector('[data-testid="files-row-action-download"]')).not.toBeNull();
    await w.setProps(moved);
    await w.vm.reload();
    await flushPromises();
    expect(document.querySelector('[data-testid="files-row-menu"]')).toBeNull();
  });

  it.each([null, json({ error: "not found" }, 404)])("gives the keyboard back to the row, refused or not (%o)", async (answer) => {
    refusal = answer;
    const w = await mountPane();
    await row(w, "app.zip")?.trigger("keydown", { key: "F10", shiftKey: true });
    await flushPromises();
    document.querySelector<HTMLElement>('[data-testid="files-row-action-download"]')?.click();
    await flushPromises();
    expect(document.activeElement).toBe(row(w, "app.zip")?.element);
  });

  /** The pane moved in place, the way its hosts do it. */
  const moveTo = async (w: Awaited<ReturnType<typeof mountPane>>, moved: { cwd?: string; host?: string }): Promise<void> => {
    await w.setProps(moved);
    await w.vm.reload();
    await flushPromises();
  };
  const pendingAnswer = (): ((res: Response) => void) => {
    let answer: (res: Response) => void = () => {};
    refusal = new Promise((resolve) => (answer = resolve));
    return (res) => answer(res);
  };

  it("does not report a refusal to the folder the pane has moved to", async () => {
    const answerLate = pendingAnswer();
    const w = await mountPane();
    await downloadFromMenu(w);
    await moveTo(w, { cwd: "/other" });
    answerLate(json({ error: "not found" }, 404));
    await flushPromises();
    expect(w.text()).not.toContain("Could not download");
  });

  it("takes a refusal already shown away when the pane moves", async () => {
    refusal = json({ error: "not found" }, 404);
    const w = await mountPane();
    await downloadFromMenu(w);
    expect(w.text()).toContain("Could not download");
    await moveTo(w, { cwd: "/other" });
    expect(w.text()).not.toContain("Could not download");
  });

  it.each([{ cwd: "/other" }, { host: "lx" }, null])("still saves the file asked for after the pane moves to %o (null: closes)", async (moved) => {
    const answerLate = pendingAnswer();
    const w = await mountPane();
    await downloadFromMenu(w);
    if (moved) await moveTo(w, moved);
    else w.unmount();
    expect(saved).toEqual([]);
    answerLate(new Response("bytes"));
    await flushPromises();
    expect(saved).toEqual([LOCAL_URL]);
  });
});
