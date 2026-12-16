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

/** Reads of a path in `held` wait until `answer(path)` (or `answerFirst` / `answerLatest`, one of
 *  them only); `failing` paths answer 500. A write waits for `answer("write")` while `holding.writes`
 *  is set; each write takes the next of `holding.outcomes` (409 for "conflict", 500 for "error", else saved).
 *  `requests` records every request made. */
function serve() {
  const held = new Set<string>();
  const failing = new Set<string>();
  const waiting: { path: string; resume: () => void }[] = [];
  const holding: { writes: boolean; outcomes: ("saved" | "conflict" | "error")[] } = { writes: false, outcomes: [] };
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    requests.push(`${url.pathname.split("/").pop()} ${path}`);
    if (url.pathname.endsWith("/backup")) return json(200, { stored: true });
    if (url.pathname.endsWith("/write")) {
      const outcome = holding.outcomes.shift() ?? "saved";
      if (holding.writes) await new Promise<void>((resume) => waiting.push({ path: "write", resume }));
      if (outcome === "error") return json(500, { error: "disk full" });
      return outcome === "conflict" ? json(409, { error: "changed on disk", version: "v9" }) : json(200, { version: "v2" });
    }
    if (held.has(path)) await new Promise<void>((resume) => waiting.push({ path, resume }));
    if (url.pathname.endsWith("/version")) return json(200, { version: "v1" });
    if (failing.has(path)) return json(500, { error: `could not read ${path}` });
    return json(200, { text: `text of ${path}`, version: "v1" });
  };
  const answer = (path: string): void => waiting.filter((w) => w.path === path).forEach((w) => w.resume());
  const answerLatest = (path: string): void =>
    waiting
      .filter((w) => w.path === path)
      .at(-1)
      ?.resume();
  const answerFirst = (path: string): void => {
    const first = waiting.findIndex((w) => w.path === path);
    if (first >= 0) waiting.splice(first, 1)[0].resume();
  };
  return { held, failing, holding, requests, answer, answerFirst, answerLatest };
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
    expect(file.dirty.value).toBe(false);
  });

  it.each(["conflict", "error"] as const)(
    "keeps the file being left unsaved when its save (%s) only reached the backup and the close calls the read off",
    async (outcome) => {
      const { server, file, tabs } = await onAOf(["b.md"]);
      server.held.add("b.md");
      const opening = tabs.open("b.md");
      await flushPromises();
      file.dirty.value = true;
      file.editSeq.value += 1;
      server.holding.writes = true;
      server.holding.outcomes = [outcome];
      server.answer("b.md");
      await flushPromises();
      await tabs.close("b.md");
      server.answer("write");
      await opening;
      await flushPromises();

      expect(file.openPath.value).toBe("a.md");
      expect(file.dirty.value).toBe(true);
    },
  );

  it("does not read the closed file when it is closed while the file being left is saving first", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    file.dirty.value = true;
    file.editSeq.value += 1;
    server.holding.writes = true;
    server.requests.length = 0;
    const opening = tabs.open("b.md");
    await flushPromises();
    await tabs.close("b.md");
    server.answer("write");
    await opening;
    await flushPromises();

    expect(server.requests.filter((r) => r.endsWith(" b.md"))).toEqual([]);
    expect(file.openPath.value).toBe("a.md");
  });

  it("does not save the file being left for a read that was closed before it answered", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    file.dirty.value = true;
    file.editSeq.value += 1;
    await tabs.close("b.md");
    server.requests.length = 0;
    server.answer("b.md");
    await opening;
    await flushPromises();

    expect(server.requests.filter((r) => r.startsWith("write "))).toEqual([]);
    expect(file.dirty.value).toBe(true);
  });

  it("leaves the reopened tab's record of the file it left alone when the closed read lands last", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const first = tabs.open("b.md");
    await flushPromises();
    await tabs.close("b.md");
    file.showPreview.value = true;
    const again = tabs.open("b.md", true);
    await flushPromises();
    server.answerLatest("b.md");
    await again;
    await flushPromises();
    server.answer("b.md");
    await first;
    await flushPromises();

    expect(file.openPath.value).toBe("b.md");
    expect(tabs.strip.value.tabs.find((tab) => tab.path === "a.md")?.showPreview).toBe(true);
  });

  const typeInto = (file: OpenFile): void => {
    file.dirty.value = true;
    file.editSeq.value += 1;
  };

  it("keeps the file being left clean when it was saved before the closed read answered", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    typeInto(file);
    await file.save();
    expect(file.dirty.value).toBe(false);
    await tabs.close("b.md");
    server.answer("b.md");
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("a.md");
    expect(file.dirty.value).toBe(false);
  });

  it("keeps a later edit unsaved when a Save lands before the departure save that only reached the backup", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    server.holding.writes = true;
    server.holding.outcomes = ["saved", "conflict"];
    typeInto(file);
    const saving = file.save();
    await flushPromises();
    typeInto(file);
    server.answer("b.md");
    await flushPromises();
    await tabs.close("b.md");
    server.answerFirst("write");
    await saving;
    await flushPromises();
    server.answerFirst("write");
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("a.md");
    expect(file.dirty.value).toBe(true);
  });

  it("shows the file it lands on clean after the file being left was banked on the way out", async () => {
    const { server, file, tabs } = await onAOf(["clip.mp4"]);
    server.held.add("clip.mp4");
    const opening = tabs.open("clip.mp4");
    await flushPromises();
    typeInto(file);
    server.holding.outcomes = ["conflict"];
    server.answer("clip.mp4");
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("clip.mp4");
    expect(file.dirty.value).toBe(false);
  });

  async function conflictedSaveThenDeparture(close: boolean) {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const opening = tabs.open("b.md");
    await flushPromises();
    server.holding.outcomes = ["conflict", "conflict"];
    typeInto(file);
    await file.save();
    expect(file.conflict.value).not.toBeNull();
    server.holding.writes = true;
    typeInto(file);
    server.answer("b.md");
    await flushPromises();
    if (close) await tabs.close("b.md");
    server.answer("write");
    await opening;
    await flushPromises();
    return file;
  }

  // The conflict is the answer to a save the reader asked for, so it is shown on the file it is about:
  // the read waiting for that save stands down rather than land over it (#4101).
  it("keeps the file being left, with its conflict, when a save asked for during the read conflicted", async () => {
    const file = await conflictedSaveThenDeparture(false);
    expect(file.openPath.value).toBe("a.md");
    expect(file.conflict.value).not.toBeNull();
    expect(file.dirty.value).toBe(true);
  });

  it("keeps the conflict the file being left raised during the read when the close calls the read off", async () => {
    const file = await conflictedSaveThenDeparture(true);
    expect(file.openPath.value).toBe("a.md");
    expect(file.conflict.value).not.toBeNull();
    expect(file.dirty.value).toBe(true);
  });

  it("calls off every open of the closed path still out, not only the newest", async () => {
    const { server, file, tabs } = await onAOf(["b.md"]);
    server.held.add("b.md");
    const first = tabs.open("b.md");
    await flushPromises();
    const second = tabs.open("b.md");
    await flushPromises();
    await tabs.close("b.md");
    file.showPreview.value = true;
    const again = tabs.open("b.md", true);
    await flushPromises();
    server.answerLatest("b.md");
    await again;
    await flushPromises();
    server.answer("b.md");
    await Promise.all([first, second]);
    await flushPromises();

    expect(file.openPath.value).toBe("b.md");
    expect(tabs.strip.value.tabs.find((tab) => tab.path === "a.md")?.showPreview).toBe(true);
  });
});
