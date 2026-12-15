import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { useFilesTabs, type FilesTabs } from "../../../src/composables/useFilesTabs";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// #4078. The real loader under the real strip: a tab closed while its file is being read stays
// closed, whatever else the reader did meanwhile, and its read reports nothing.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Reads of a path in `held` wait until `answer(path)`; `failing` paths answer 500. A write waits
 *  until `answer("write")` while `holdWrites` is set. */
function serve() {
  const held = new Set<string>();
  const failing = new Set<string>();
  const waiting: { path: string; resume: () => void }[] = [];
  const holding = { writes: false };
  globalThis.fetch = async (input) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    if (url.pathname.endsWith("/write")) {
      if (holding.writes) await new Promise<void>((resume) => waiting.push({ path: "write", resume }));
      return json(200, { version: "v2" });
    }
    if (url.pathname.endsWith("/version")) return json(200, { version: "v1" });
    if (held.has(path)) await new Promise<void>((resume) => waiting.push({ path, resume }));
    if (failing.has(path)) return json(500, { error: `could not read ${path}` });
    return json(200, { text: `text of ${path}`, version: "v1" });
  };
  const answer = (path: string): void => waiting.filter((w) => w.path === path).forEach((w) => w.resume());
  return { held, failing, holding, answer };
}

function mountPane(): { file: OpenFile; tabs: FilesTabs; unmount: () => void } {
  let file!: OpenFile;
  const w = mount(
    defineComponent({
      setup() {
        file = useOpenFile(() => "/proj");
        return () => h("div");
      },
    }),
  );
  file.attach(document.createElement("div"));
  return { file, tabs: useFilesTabs(file), unmount: () => w.unmount() };
}

const paths = (tabs: FilesTabs): string[] => tabs.strip.value.tabs.map((tab) => tab.path);

describe("a tab closed while its file is being read, on the real loader (#4078)", () => {
  let unmount = () => {};
  afterEach(() => unmount());

  async function onAOf(names: string[]) {
    const server = serve();
    const pane = mountPane();
    unmount = pane.unmount;
    await pane.tabs.open("a.md");
    for (const name of names) await pane.tabs.open(name, true);
    await pane.tabs.open("a.md");
    return { server, ...pane };
  }

  it("stays closed when its read lands", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    await tabs.close("b.md");
    server.answer("b.md");
    await opening;
    await flushPromises();

    expect(paths(tabs)).toEqual(["a.md"]);
    expect(tabs.strip.value.activePath).toBe("a.md");
    expect(file.openPath.value).toBe("a.md");
  });

  it("stays closed when the tab in front was clicked again before the close", async () => {
    const { server, file, tabs } = await onAOf(["b.md", "c.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    await tabs.open("a.md");
    await tabs.close("b.md");
    server.answer("b.md");
    await opening;
    await flushPromises();

    expect(paths(tabs)).toEqual(["a.md", "c.md"]);
    expect(tabs.strip.value.activePath).toBe("a.md");
    expect(file.openPath.value).toBe("a.md");
  });

  it("reports nothing when its read fails after the close", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    server.failing.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    await tabs.close("b.md");
    server.answer("b.md");
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("a.md");
    expect(file.fileError.value).toBeNull();
  });

  it("opens when it is opened again after the close, the first read landing first", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const first = tabs.open("b.md");
    await flushPromises();
    await tabs.close("b.md");
    const again = tabs.open("b.md");
    await flushPromises();
    server.answer("b.md");
    await Promise.all([first, again]);
    await flushPromises();

    expect(tabs.strip.value.activePath).toBe("b.md");
    expect(file.openPath.value).toBe("b.md");
  });

  it("still opens when a different tab is closed meanwhile", async () => {
    const { server, file, tabs } = await onAOf(["b.md", "c.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    await tabs.close("c.md");
    server.answer("b.md");
    await opening;
    await flushPromises();

    expect(paths(tabs)).toEqual(["a.md", "b.md"]);
    expect(file.openPath.value).toBe("b.md");
  });

  it("stays closed when it is closed while the file being left is still saving", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    // Typed into a.md while b.md was out: landing b.md has to save a.md first.
    file.dirty.value = true;
    file.editSeq.value += 1;
    server.holding.writes = true;
    server.answer("b.md");
    await flushPromises();
    await tabs.close("b.md");
    server.answer("write");
    await opening;
    await flushPromises();

    expect(paths(tabs)).toEqual(["a.md"]);
    expect(file.openPath.value).toBe("a.md");
  });
});
