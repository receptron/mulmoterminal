import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { useFilesTabs } from "../../../src/composables/useFilesTabs";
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
 *  is recorded as `<route> cwd=<cwd> path=<path>`, and its whole URL path in `urls`. While
 *  `listing.held` is set, a listing waits for `listing.release()`. */
function serve(rootEntries: { name: string; dir: boolean }[] | number, missing: readonly string[] = []) {
  const requests: string[] = [];
  const urls: string[] = [];
  const waiting: (() => void)[] = [];
  const listing = { held: false, release: () => waiting.splice(0).forEach((resume) => resume()) };
  const textWaiting: (() => void)[] = [];
  const texts = { held: false, release: () => textWaiting.splice(0).forEach((resume) => resume()) };
  const writeWaiting: (() => void)[] = [];
  const writes = { held: false, release: () => writeWaiting.splice(0).forEach((resume) => resume()) };
  globalThis.fetch = async (input) => {
    const url = new URL(String(input), "https://x");
    const route = url.pathname.split("/").pop() ?? "";
    const cwd = url.searchParams.get("cwd");
    const path = url.searchParams.get("path") ?? "";
    requests.push(`${route} cwd=${cwd} path=${path}`);
    urls.push(url.pathname);
    if (route === "list" && listing.held) await new Promise<void>((resume) => waiting.push(resume));
    if (route === "text" && texts.held) await new Promise<void>((resume) => textWaiting.push(resume));
    if (route === "list") {
      if (typeof rootEntries === "number") return json(rootEntries, { error: "no" });
      return json(200, { entries: rootEntries.map((entry) => ({ ...entry, size: 0 })) });
    }
    if (route === "write" && writes.held) await new Promise<void>((resume) => writeWaiting.push(resume));
    if (route === "write") return json(409, { error: "changed on disk", version: "v9" });
    if (route === "backup") return json(200, { stored: true });
    if (missing.includes(path)) return json(404, { error: `not found: ${path}` });
    if (route === "version") return json(200, { version: "v1" });
    return json(200, { text: `text at ${cwd}/${path}`, version: "v1" });
  };
  return Object.assign(requests, { urls, listing, texts, writes });
}

function mountFile(root: { cwd: string | null; host: string | null } = { cwd: "/proj", host: null }): { file: OpenFile; unmount: () => void } {
  let file!: OpenFile;
  const w = mount(
    defineComponent({
      setup() {
        file = useOpenFile(
          () => root.cwd,
          () => root.host,
        );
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

  it.each([
    ["a folder named like the drive", "C:", "C:/a.md"],
    ["media", "~", "~/clip.mp4"],
    ["the backslash spelling of home, which the server also expands", "~", "~\\a.md"],
  ])("is not opened, and nothing is read, for %s", async (_what, folder, path) => {
    const requests = serve([{ name: folder, dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load(path);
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

  it("is not opened, and nothing is read, when the root cannot be listed to check", async () => {
    const requests = serve(500);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBeNull();
    expect(pane.file.fileError.value).toContain("~/a.md");
    expect(reads(requests)).toEqual([]);
  });

  it.each(["docs", "~"])("sends no read when the pane moves to another root while the root is being listed, with a root folder %s", async (folder) => {
    const requests = serve([{ name: folder, dir: true }]);
    const root = { cwd: "/proj", host: null };
    const pane = mountFile(root);
    unmount = pane.unmount;
    requests.listing.held = true;
    const loading = pane.file.load("~/a.md");
    await flushPromises();
    root.cwd = "/other";
    requests.listing.release();
    await loading;
    await flushPromises();

    expect(reads(requests)).toEqual([]);
    expect(pane.file.openPath.value).toBeNull();
    expect(pane.file.fileError.value).toBeNull();
  });

  it.each(["docs", "~"])("sends no read when the pane moves to another machine while the root is being listed, with a root folder %s", async (folder) => {
    const requests = serve([{ name: folder, dir: true }]);
    const root: { cwd: string | null; host: string | null } = { cwd: "/proj", host: "box" };
    const pane = mountFile(root);
    unmount = pane.unmount;
    requests.listing.held = true;
    const loading = pane.file.load("~/a.md");
    await flushPromises();
    root.host = null;
    requests.listing.release();
    await loading;
    await flushPromises();

    expect(reads(requests)).toEqual([]);
    expect(pane.file.fileError.value).toBeNull();
  });

  it.each(["docs", "~"])("sends no read when the caller stops wanting it while the root is being listed, with a root folder %s", async (folder) => {
    const requests = serve([{ name: folder, dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    requests.listing.held = true;
    const wanted = { yes: true };
    const loading = pane.file.load("~/a.md", false, null, () => wanted.yes);
    await flushPromises();
    wanted.yes = false;
    requests.listing.release();
    await loading;
    await flushPromises();

    expect(reads(requests)).toEqual([]);
    expect(pane.file.fileError.value).toBeNull();
  });

  it("lists the root of the machine the pane is on", async () => {
    const requests = serve([{ name: "~", dir: true }]);
    const pane = mountFile({ cwd: "/proj", host: "box" });
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(requests.filter((r) => r.startsWith("list "))).toEqual(["list cwd=/proj path="]);
    expect(requests.urls.filter((u) => u.endsWith("/list")).every((u) => u.includes("box"))).toBe(true);
    expect(pane.file.openPath.value).toBeNull();
  });

  it("refuses a forced re-read the same way", async () => {
    const requests = serve([{ name: "~", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md", true);
    await flushPromises();

    expect(pane.file.openPath.value).toBeNull();
    expect(reads(requests)).toEqual([]);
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

  it("refuses a forced re-read of an open file once a clashing folder has appeared, keeping what is open", async () => {
    const root = [{ name: "docs", dir: true }];
    const requests = serve(root);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();
    expect(pane.file.openPath.value).toBe("~/a.md");
    root.push({ name: "~", dir: true });
    requests.length = 0;
    await pane.file.load("~/a.md", true);
    await flushPromises();

    expect(requests.filter((r) => r.startsWith("list "))).toEqual(["list cwd=/proj path="]);
    expect(reads(requests)).toEqual([]);
    expect(pane.file.openPath.value).toBe("~/a.md");
    expect(pane.file.fileError.value).toContain("~/a.md");
  });

  it.each([
    ["the root cannot be listed", 500],
    ["a root folder shares the name", [{ name: "~", dir: true }]],
  ] as const)("keeps the restored front tab, with the reason on screen, when its open is refused because %s", async (_why, rootEntries) => {
    serve(typeof rootEntries === "number" ? rootEntries : [...rootEntries]);
    const pane = mountFile();
    unmount = pane.unmount;
    const tabs = useFilesTabs(pane.file);
    await tabs.restore(
      {
        tabs: [
          { path: "~/a.md", showPreview: false },
          { path: "notes.md", showPreview: false },
        ],
        activePath: "~/a.md",
      },
      () => true,
    );
    await flushPromises();

    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["~/a.md", "notes.md"]);
    expect(tabs.strip.value.activePath).toBe("~/a.md");
    expect(pane.file.openPath.value).toBeNull();
    expect(pane.file.fileError.value).toContain("~/a.md");
  });

  it("still drops a restored front tab whose file is really gone", async () => {
    serve([], ["gone.md"]);
    const pane = mountFile();
    unmount = pane.unmount;
    const tabs = useFilesTabs(pane.file);
    await tabs.restore(
      {
        tabs: [
          { path: "gone.md", showPreview: false },
          { path: "notes.md", showPreview: false },
        ],
        activePath: "gone.md",
      },
      () => true,
    );
    await flushPromises();

    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["notes.md"]);
  });

  it("does not carry a refusal to the next root when the pane is torn down", async () => {
    serve([{ name: "~", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();
    expect(pane.file.refusedPath.value).toBe("~/a.md");
    pane.file.teardown();

    expect(pane.file.fileError.value).toBeNull();
    expect(pane.file.refusedPath.value).toBeNull();
  });

  it("opens a drive path when the root has no folder of that name", async () => {
    const requests = serve([{ name: "docs", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("C:/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBe("C:/a.md");
    expect(reads(requests)).toEqual(["text cwd=C:/ path=a.md"]);
  });

  it("lists the server's default root when the pane has none", async () => {
    const requests = serve([{ name: "~", dir: true }]);
    const pane = mountFile({ cwd: null, host: null });
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(requests.filter((r) => r.startsWith("list "))).toEqual(["list cwd=null path="]);
    expect(pane.file.openPath.value).toBeNull();
  });

  it("keeps the file being left unsaved when its save only reached the backup and the next open is refused", async () => {
    serve([{ name: "~", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("notes.md");
    await flushPromises();
    pane.file.dirty.value = true;
    pane.file.editSeq.value += 1;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBe("notes.md");
    expect(pane.file.dirty.value).toBe(true);
    expect(pane.file.fileError.value).toContain("~/a.md");
  });

  it("keeps a conflict when its reload is refused", async () => {
    const root = [{ name: "docs", dir: true }];
    serve(root);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("~/a.md");
    await flushPromises();
    root.push({ name: "~", dir: true });
    pane.file.conflict.value = { version: "v9" };
    await pane.file.load("~/a.md", true);
    await flushPromises();

    expect(pane.file.conflict.value).toEqual({ version: "v9" });
  });

  it("leaves the file on screen as it was when the next open is refused", async () => {
    serve([{ name: "~", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    await pane.file.load("notes.md");
    await flushPromises();
    pane.file.showPreview.value = true;
    pane.file.previewScrollTop.value = 120;
    await pane.file.load("~/a.md");
    await flushPromises();

    expect(pane.file.openPath.value).toBe("notes.md");
    expect(pane.file.showPreview.value).toBe(true);
    expect(pane.file.previewScrollTop.value).toBe(120);
  });

  it("calls off a read still out when a later open is refused", async () => {
    const requests = serve([{ name: "~", dir: true }]);
    const pane = mountFile();
    unmount = pane.unmount;
    requests.texts.held = true;
    const first = pane.file.load("c.md");
    await flushPromises();
    await pane.file.load("~/a.md");
    requests.texts.release();
    await first;
    await flushPromises();

    expect(pane.file.openPath.value).toBeNull();
    expect(pane.file.fileError.value).toContain("~/a.md");
  });

  it("sends no read when the pane moves to another root while the file being left is saved", async () => {
    const requests = serve([{ name: "docs", dir: true }]);
    const root = { cwd: "/proj", host: null };
    const pane = mountFile(root);
    unmount = pane.unmount;
    await pane.file.load("notes.md");
    await flushPromises();
    pane.file.dirty.value = true;
    pane.file.editSeq.value += 1;
    requests.writes.held = true;
    requests.length = 0;
    const loading = pane.file.load("~/a.md");
    await flushPromises();
    root.cwd = "/other";
    requests.writes.release();
    await loading;
    await flushPromises();

    expect(requests.filter((r) => r.startsWith("write "))).toHaveLength(1);
    expect(requests.filter((r) => r.endsWith("path=a.md"))).toEqual([]);
  });
});
