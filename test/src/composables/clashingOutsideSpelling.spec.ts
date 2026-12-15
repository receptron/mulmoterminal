import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// #4078: with a folder named `~` at the pane's root, `~/a.md` could be that folder's file or the
// home directory's. The real loader refuses to open it, so nothing is read from — or later saved
// to — the home directory by mistake.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** `rootEntries` is what the pane's root lists (or a status to fail the listing with). Every request
 *  is recorded as `<route> cwd=<cwd> path=<path>`. */
function serve(rootEntries: { name: string; dir: boolean }[] | number) {
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input), "https://x");
    const route = url.pathname.split("/").pop() ?? "";
    const cwd = url.searchParams.get("cwd");
    const path = url.searchParams.get("path") ?? "";
    requests.push(`${route} cwd=${cwd} path=${path}`);
    if (route === "list") {
      if (typeof rootEntries === "number") return json(rootEntries, { error: "no" });
      return json(200, { entries: rootEntries.map((entry) => ({ ...entry, size: 0 })) });
    }
    if (route === "version") return json(200, { version: "v1" });
    return json(200, { text: `text at ${cwd}/${path}`, version: "v1" });
  };
  return requests;
}

function mountFile(): { file: OpenFile; unmount: () => void } {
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

const reads = (requests: string[]): string[] => requests.filter((r) => !r.startsWith("list "));

describe("a path spelled as outside the root that a root folder could also mean (#4078)", () => {
  let unmount = () => {};
  afterEach(() => unmount());

  it("is not opened, and nothing is read from the home directory, when the root has a folder named ~", async () => {
    const requests = serve([{ name: "~", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBeNull();
    expect(pane.file.fileError.value).toContain("~/a.md");
    expect(reads(requests)).toEqual([]);
  });

  it("is not opened when the root has a folder named like the drive", async () => {
    const requests = serve([{ name: "C:", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("C:/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBeNull();
    expect(reads(requests)).toEqual([]);
  });

  it("is opened from the home directory when the root has no such folder", async () => {
    const requests = serve([{ name: "docs", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBe("~/a.md");
    expect(pane.file.fileError.value).toBeNull();
    expect(reads(requests)).toContain("text cwd=~ path=a.md");
  });

  it("is opened as before when the root cannot be listed", async () => {
    serve(500);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBe("~/a.md");
  });

  it("does not list the root for a path no folder name can spell", async () => {
    const requests = serve([{ name: "~", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("/etc/a.md");
    await pane.file.load("docs/a.md");
    await flushPromises();

    expect(requests.filter((r) => r.startsWith("list "))).toEqual([]);
    expect(pane.file.openPath.value).toBe("docs/a.md");
  });
});
