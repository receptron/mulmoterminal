import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// #4078. Closing a tab whose file is still being read calls that read off: it never lands, never
// reports a failure, and the file still on screen gets back what the read had cleared.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Reads of a path in `held` wait for `answer`; the others answer at once. `failing` paths answer 500. */
function serve() {
  const held = new Set<string>();
  const failing = new Set<string>();
  const waiting: Array<() => void> = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    if (url.pathname.endsWith("/version")) return json(200, { version: "v1" });
    if (held.has(path)) await new Promise<void>((resume) => waiting.push(resume));
    if (failing.has(path)) return json(500, { error: `could not read ${path}` });
    return json(200, { text: `text of ${path}`, version: "v1" });
  };
  return { held, failing, answer: () => waiting.splice(0).forEach((resume) => resume()) };
}

function mountOpenFile(): { file: OpenFile; unmount: () => void } {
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
  return { file, unmount: () => w.unmount() };
}

describe("cancelOpen (#4078)", () => {
  let unmount = () => {};
  afterEach(() => unmount());

  async function onPreviewedA() {
    const server = serve();
    const opened = mountOpenFile();
    unmount = opened.unmount;
    await opened.file.load("a.md");
    await opened.file.togglePreview();
    await flushPromises();
    expect(opened.file.showPreview.value).toBe(true);
    return { server, file: opened.file };
  }

  it("keeps the file on screen, with its Preview, when the open it called off is answered", async () => {
    const { server, file } = await onPreviewedA();
    server.held.add("b.md");
    const loading = file.load("b.md");
    await flushPromises();
    expect(file.showPreview.value).toBe(false);
    file.cancelOpen("b.md");
    server.answer();
    await loading;

    expect(file.openPath.value).toBe("a.md");
    expect(file.showPreview.value).toBe(true);
    expect(file.fileError.value).toBeNull();
  });

  it("reports nothing when the open it called off fails", async () => {
    const { server, file } = await onPreviewedA();
    server.held.add("b.md");
    server.failing.add("b.md");
    const loading = file.load("b.md");
    await flushPromises();
    file.cancelOpen("b.md");
    server.answer();
    await loading;

    expect(file.openPath.value).toBe("a.md");
    expect(file.fileError.value).toBeNull();
  });

  it("leaves an open of another path alone", async () => {
    const { server, file } = await onPreviewedA();
    server.held.add("b.md");
    const loading = file.load("b.md");
    await flushPromises();
    file.cancelOpen("c.md");
    server.answer();
    await loading;

    expect(file.openPath.value).toBe("b.md");
  });

  it("lets a later open of the same path land", async () => {
    const { server, file } = await onPreviewedA();
    server.held.add("b.md");
    const first = file.load("b.md");
    await flushPromises();
    file.cancelOpen("b.md");
    const again = file.load("b.md");
    await flushPromises();
    server.answer();
    await Promise.all([first, again]);

    expect(file.openPath.value).toBe("b.md");
  });
});
