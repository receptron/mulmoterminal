import { describe, it, expect, vi } from "vitest";
import { computed, ref, shallowRef } from "vue";
import { useFilesTabs } from "../../../src/composables/useFilesTabs";
import type { OpenFile } from "../../../src/composables/useOpenFile";
import type { FilesTabState } from "../../../src/components/filesPaneState";

interface FakeFile {
  file: OpenFile;
  loads: { path: string; remembered: FilesTabState | null }[];
  /** Paths whose read does not land. */
  failing: Set<string>;
  /** Whether leaving the open file is refused — its edits could be neither saved nor banked. */
  stuck: { value: boolean };
  /** Paths whose reads wait until `release` lets every read of that path land. */
  slow: Set<string>;
  release: (path: string) => void;
  /** Let only the oldest held read of `path` land. */
  releaseOldest: (path: string) => void;
}

/** An open file whose only moving parts are the ones the tabs drive: which path is on screen, and
 *  whether a load or a close moved it. Everything else is inert. */
function fakeFile(): FakeFile {
  const openPath = ref<string | null>(null);
  const loads: FakeFile["loads"] = [];
  const failing = new Set<string>();
  const stuck = { value: false };
  const slow = new Set<string>();
  const held: { path: string; resume: () => void }[] = [];
  // As the real load does once the later read has its request id: a read it overtook while out does not land.
  const navigation = { n: 0 };
  const file: OpenFile = {
    openPath,
    openName: computed(() => openPath.value ?? ""),
    isMarkdown: computed(() => false),
    previewKind: computed(() => null),
    dirty: ref(false),
    editSeq: ref(0),
    saving: ref(false),
    fileError: ref<string | null>(null),
    unpreviewable: ref<string | null>(null),
    previewOnlySrc: ref(null),
    baseVersion: ref<string | null>(null),
    grantedSrc: ref<string | null>(null),
    conflict: ref(null),
    showPreview: ref(false),
    previewScrollTop: ref(0),
    dirConfigReport: ref(null),
    editor: shallowRef(null),
    previewSrc: computed(() => ""),
    previewToken: computed(() => null),
    generation: () => 0,
    attach: vi.fn(),
    teardown: vi.fn(),
    load: async (path, _force, remembered, wanted = () => true) => {
      loads.push({ path, remembered: remembered ?? null });
      const mine = ++navigation.n;
      if (slow.has(path)) await new Promise<void>((resume) => held.push({ path, resume }));
      if (!wanted() || mine !== navigation.n) return;
      if (path === openPath.value || stuck.value || failing.has(path)) return;
      openPath.value = path;
    },
    flush: async () => !stuck.value,
    close: async () => {
      if (stuck.value) return false;
      openPath.value = null;
      return true;
    },
    save: vi.fn(),
    togglePreview: vi.fn(),
    savedInPlace: vi.fn(async () => true),
    discardAndReload: vi.fn(),
    overwrite: vi.fn(),
    openInOs: vi.fn(),
    reportFailure: vi.fn(),
    place: () => ({ caret: { line: 5, col: 0 } }),
  };
  const release = (path: string): void => {
    held.filter((gate) => gate.path === path).forEach((gate) => gate.resume());
  };
  const releaseOldest = (path: string): void => {
    const index = held.findIndex((gate) => gate.path === path);
    if (index >= 0) held.splice(index, 1)[0]?.resume();
  };
  return { file, loads, failing, stuck, slow, release, releaseOldest };
}

describe("useFilesTabs (#2267)", () => {
  it("closes the only tab to an empty pane", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    await tabs.close("a");

    expect(tabs.strip.value).toEqual({ tabs: [], activePath: null });
    expect(f.file.openPath.value).toBeNull();
  });

  it("keeps the tab when the file it shows cannot be left", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    await tabs.open("b", true);
    f.stuck.value = true;
    await tabs.close("b");
    await tabs.open("a");

    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "b"]);
    expect(tabs.strip.value.activePath).toBe("b");
  });

  it("changes nothing when the file asked for did not arrive", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    f.failing.add("gone");
    await tabs.open("gone", true);
    await tabs.open("gone");

    expect(tabs.strip.value).toEqual({ tabs: [{ path: "a" }], activePath: "a" });
  });

  it("records where the reader was in the tab being left, and hands it back on return", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    await tabs.open("b", true);
    await tabs.open("a");

    expect(f.loads.at(-1)).toEqual({ path: "a", remembered: { path: "a", showPreview: false, caret: { line: 5, col: 0 } } });
  });

  it("drops a closed front's neighbour too when its file has gone, leaving none in front", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    await tabs.open("b", true);
    await tabs.open("a");
    f.failing.add("b");
    await tabs.close("a");

    expect(tabs.strip.value).toEqual({ tabs: [], activePath: null });
    expect(f.file.openPath.value).toBeNull();
  });

  it("skips a closed front's neighbour whose file has gone for the next one, telling the pane once", async () => {
    const f = fakeFile();
    const opening = vi.fn();
    const tabs = useFilesTabs(f.file, undefined, opening);
    await tabs.open("a");
    await tabs.open("b", true);
    await tabs.open("c", true);
    await tabs.open("a");
    f.failing.add("b");
    opening.mockClear();
    await tabs.close("a");

    expect(tabs.strip.value).toEqual({ tabs: [{ path: "c", showPreview: false, caret: { line: 5, col: 0 } }], activePath: "c" });
    expect(f.file.openPath.value).toBe("c");
    // Closing the front tab selects a neighbour, which closes a gallery over the pane like any choice.
    expect(opening).toHaveBeenCalledTimes(1);
  });

  it("puts the open file down only when it can be left, keeping its tab for the caller to settle", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    f.stuck.value = true;
    expect(await tabs.putDown()).toBe(false);
    expect(f.file.openPath.value).toBe("a");
    f.stuck.value = false;
    expect(await tabs.putDown()).toBe(true);

    expect(f.file.openPath.value).toBeNull();
    expect(tabs.strip.value).toMatchObject({ activePath: "a" });
  });

  it("lets a file opened during a restore take the front tab's place", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await f.file.load("z");
    await tabs.restore({ tabs: [{ path: "a" }, { path: "b" }], activePath: "b" }, () => false);

    expect(tabs.strip.value).toEqual({ tabs: [{ path: "a" }, { path: "z" }], activePath: "z" });
  });

  it("keeps a restore's tabs with none in front when nothing is on screen and it may not open", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.restore({ tabs: [{ path: "a" }], activePath: "a" }, () => false);

    expect(tabs.strip.value).toEqual({ tabs: [{ path: "a" }], activePath: null });
    expect(f.loads).toEqual([]);
  });

  it("closes the front tab from the key, the last one too", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    await tabs.open("b", true);
    await tabs.closeFront();
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a"]);
    expect(f.file.openPath.value).toBe("a");

    await tabs.closeFront();
    expect(tabs.strip.value).toEqual({ tabs: [], activePath: null });
    expect(f.file.openPath.value).toBeNull();

    await tabs.closeFront(); // nothing in front: nothing to do
    expect(tabs.strip.value).toEqual({ tabs: [], activePath: null });
  });

  it("steps round the tabs from the key", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    await tabs.open("b", true);
    await tabs.open("c", true);
    await tabs.step(1);
    expect(f.file.openPath.value).toBe("a");
    await tabs.step(-1);
    expect(f.file.openPath.value).toBe("c");
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "b", "c"]);
  });

  it("forgets the strip on reset", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    tabs.reset();
    expect(tabs.strip.value).toEqual({ tabs: [], activePath: null });
  });
});

// #3075: a file with no tab and nothing asked of it opens in the view the pane carries.
describe("useFilesTabs — the carried view", () => {
  const carrying = (view: { showPreview: boolean; showCanvas: boolean } | null) => {
    const fake = fakeFile();
    const landed = vi.fn(async () => {});
    const viewFor = vi.fn(() => view);
    return { fake, landed, viewFor, tabs: useFilesTabs(fake.file, { viewFor, landed }) };
  };

  it("hands a carried Preview to the load, and puts nothing up afterwards", async () => {
    const { fake, landed, tabs } = carrying({ showPreview: true, showCanvas: false });
    await tabs.open("a.md");
    expect(fake.loads.at(-1)).toEqual({ path: "a.md", remembered: { path: "a.md", showPreview: true } });
    expect(landed).not.toHaveBeenCalled();
  });

  it("puts the carried Canvas view up only once the file is in front", async () => {
    const { fake, landed, tabs } = carrying({ showPreview: false, showCanvas: true });
    await tabs.open("a.md");
    expect(landed).toHaveBeenCalledWith("a.md");
    fake.failing.add("b.md");
    await tabs.open("b.md");
    expect(landed).toHaveBeenCalledTimes(1);
  });

  it("is not asked when the caller says how the file comes up", async () => {
    const { fake, landed, viewFor, tabs } = carrying({ showPreview: false, showCanvas: true });
    await tabs.open("a.md", false, { path: "a.md", showPreview: false });
    expect(viewFor).not.toHaveBeenCalled();
    expect(landed).not.toHaveBeenCalled();
    expect(fake.loads.at(-1)?.remembered).toEqual({ path: "a.md", showPreview: false });
  });

  it("is not asked for a file that has a tab", async () => {
    const { landed, viewFor, tabs } = carrying({ showPreview: false, showCanvas: true });
    await tabs.open("a.md", true, { path: "a.md" });
    await tabs.open("b.md", true, { path: "b.md" });
    await tabs.open("a.md");
    expect(viewFor).not.toHaveBeenCalled();
    expect(landed).not.toHaveBeenCalled();
  });

  it("opens on the editor when there is nothing to carry", async () => {
    const { fake, tabs } = carrying(null);
    await tabs.open("a.md");
    expect(fake.loads.at(-1)?.remembered).toBeNull();
  });

  describe("a tab closed while its file is still being read (#4078)", () => {
    async function onAWithTabs(paths: string[], slowPath: string) {
      const f = fakeFile();
      const tabs = useFilesTabs(f.file);
      await tabs.open("a");
      for (const path of paths) await tabs.open(path, true);
      await tabs.open("a");
      f.slow.add(slowPath);
      return { f, tabs };
    }
    const tabPaths = (strip: { tabs: { path: string }[] }): string[] => strip.tabs.map((tab) => tab.path);

    it("stays closed when its read lands, and the tab in front stays in front", async () => {
      const { f, tabs } = await onAWithTabs(["b"], "b");
      const opening = tabs.open("b");
      await tabs.close("b");
      f.release("b");
      await opening;

      expect(tabPaths(tabs.strip.value)).toEqual(["a"]);
      expect(tabs.strip.value.activePath).toBe("a");
      expect(f.file.openPath.value).toBe("a");
      expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "a", "b"]);
    });

    it("leaves the pane empty when every tab was closed meanwhile", async () => {
      const { f, tabs } = await onAWithTabs(["b"], "b");
      const opening = tabs.open("b");
      await tabs.close("b");
      await tabs.close("a");
      f.release("b");
      await opening;

      expect(tabs.strip.value).toEqual({ tabs: [], activePath: null });
      expect(f.file.openPath.value).toBeNull();
    });

    it("opens the tab when it is opened again after the close, while the first read is still out", async () => {
      const { f, tabs } = await onAWithTabs(["b"], "b");
      const first = tabs.open("b");
      await tabs.close("b");
      const again = tabs.open("b");
      f.release("b");
      await Promise.all([first, again]);

      expect(tabs.strip.value.activePath).toBe("b");
      expect(f.file.openPath.value).toBe("b");
    });

    it("still opens it when a different tab is closed meanwhile", async () => {
      const { f, tabs } = await onAWithTabs(["b", "c"], "b");
      const opening = tabs.open("b");
      await tabs.close("c");
      f.release("b");
      await opening;

      expect(tabPaths(tabs.strip.value)).toEqual(["a", "b"]);
      expect(tabs.strip.value.activePath).toBe("b");
      expect(f.file.openPath.value).toBe("b");
    });
  });
});

describe("the front tab's read, overtaken by another choice", () => {
  const restored = { tabs: [{ path: "a" }, { path: "b" }, { path: "c" }], activePath: "a" };

  it("keeps the front tab rather than taking it for a missing file", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("x");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("x");
    f.release("a");
    await restoring;
    f.release("x");
    await choosing;

    // x takes the front tab's place, as any plain open does; no neighbour was read in its stead.
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["x", "b", "c"]);
    expect(tabs.strip.value.activePath).toBe("x");
    expect(f.loads.map((load) => load.path)).toEqual(["a", "x"]);
  });

  it("reads the front tab again as soon as the choice that overtook it is closed, and nothing more when that read answers", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("b");
    const opening = vi.fn();
    const tabs = useFilesTabs(f.file, undefined, opening);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("b");
    f.release("a");
    f.slow.delete("a");
    await restoring;
    // One for the restore, one for the choice: the read-again after the close adds none.
    expect(opening).toHaveBeenCalledTimes(2);
    await tabs.close("b");

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "a"]);
    expect(f.file.openPath.value).toBe("a");
    expect(opening).toHaveBeenCalledTimes(2);
    f.release("b");
    await choosing;
    expect(opening).toHaveBeenCalledTimes(2);
    expect(f.file.openPath.value).toBe("a");
    expect(tabs.strip.value).toMatchObject({ activePath: "a" });
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "c"]);
  });

  it("reads the front tab again when the choice is closed while the front's own read is still out", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("b");
    const opening = vi.fn();
    const tabs = useFilesTabs(f.file, undefined, opening);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("b");
    f.slow.delete("a");
    expect(opening).toHaveBeenCalledTimes(2);
    await tabs.close("b");

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "a"]);
    expect(f.file.openPath.value).toBe("a");
    expect(opening).toHaveBeenCalledTimes(2);
    const stripBefore = tabs.strip.value;
    f.release("a");
    f.release("b");
    await Promise.all([restoring, choosing]);
    expect(opening).toHaveBeenCalledTimes(2);
    expect(tabs.strip.value).toEqual(stripBefore);
  });

  it("keeps the front tab and reads no neighbour when it is asked for again while its read is out", async () => {
    const f = fakeFile();
    f.slow.add("a");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const again = tabs.open("a");
    f.releaseOldest("a");
    await restoring;
    expect(f.loads.map((load) => load.path)).toEqual(["a", "a"]);
    expect(tabs.strip.value.activePath).toBe("a");
    f.release("a");
    await again;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "a"]);
    expect(tabs.strip.value.activePath).toBe("a");
    expect(f.file.openPath.value).toBe("a");
  });

  it("reads nothing again when a tab is closed after a newer choice already failed", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("b");
    f.failing.add("x");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const older = tabs.open("b");
    await tabs.open("x");
    f.release("a");
    await restoring;
    await tabs.close("b");
    f.release("b");
    await older;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "x"]);
    expect(tabs.strip.value).toMatchObject({ activePath: "a" });
  });

  it("reads nothing again when the file on screen was put down by something else, not overtaken", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.open("a");
    await tabs.open("b", true);
    await tabs.open("a");
    f.slow.add("b");
    const choosing = tabs.open("b");
    // A tree move puts the open file down itself, and settles the strip once the tree is refreshed.
    await f.file.close();
    await tabs.close("b");
    f.release("b");
    await choosing;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "a", "b"]);
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a"]);
  });

  it("reads nothing again when a front tab that did come up is put down by something else", async () => {
    const f = fakeFile();
    const tabs = useFilesTabs(f.file);
    await tabs.restore(restored, () => true);
    f.slow.add("b");
    const choosing = tabs.open("b");
    await f.file.close();
    await tabs.close("b");
    f.release("b");
    await choosing;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b"]);
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "c"]);
  });

  it("reads nothing again when a tree move puts down a front tab whose read never landed", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("b");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("b");
    f.release("a");
    await restoring;
    expect(await tabs.putDown()).toBe(true);
    await tabs.close("b");
    f.release("b");
    await choosing;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b"]);
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "c"]);
    expect(tabs.strip.value).toMatchObject({ activePath: "a" });
  });

  it("tells the pane of neither the read-again nor a neighbour tried after it", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("b");
    const opening = vi.fn();
    const tabs = useFilesTabs(f.file, undefined, opening);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("b");
    expect(opening).toHaveBeenCalledTimes(2);
    const closing = tabs.close("b");
    await Promise.resolve();
    expect(opening).toHaveBeenCalledTimes(2);
    f.failing.add("a");
    f.release("a");
    await Promise.all([restoring, closing]);
    f.release("b");
    await choosing;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "a", "c"]);
    expect(opening).toHaveBeenCalledTimes(2);
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["c"]);
    expect(tabs.strip.value).toMatchObject({ activePath: "c" });
  });

  it("keeps the front tab when the overtaking file is opened in a new tab", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("x");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("x", true);
    f.release("a");
    await restoring;
    f.release("x");
    await choosing;

    // A new tab goes in beside the front one, as it always does.
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "x", "b", "c"]);
    expect(tabs.strip.value.activePath).toBe("x");
  });

  it("reads nothing again when the overtaking choice fails rather than being closed", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("x");
    f.failing.add("x");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("x");
    f.release("a");
    await restoring;
    f.release("x");
    await choosing;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "x"]);
    expect(tabs.strip.value).toMatchObject({ activePath: "a" });
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "b", "c"]);
  });

  it("reads nothing again when a tab closed is not the latest open", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("b");
    f.slow.add("x");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const older = tabs.open("b");
    const newer = tabs.open("x");
    f.release("a");
    await restoring;
    await tabs.close("b");
    expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "x"]);
    f.release("b");
    f.release("x");
    await Promise.all([older, newer]);
    expect(f.file.openPath.value).toBe("x");
  });

  it("still drops a front tab whose file has gone, and tells the pane of the restore once", async () => {
    const f = fakeFile();
    f.failing.add("a");
    const opening = vi.fn();
    const tabs = useFilesTabs(f.file, undefined, opening);
    await tabs.restore(restored, () => true);

    expect(f.file.openPath.value).toBe("b");
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["b", "c"]);
    expect(opening).toHaveBeenCalledTimes(1);
  });

  it("keeps a front tab put down by a tree move while its read was out, even when that read finds nothing", async () => {
    const f = fakeFile();
    f.slow.add("a");
    f.slow.add("b");
    const tabs = useFilesTabs(f.file);
    const restoring = tabs.restore(restored, () => true);
    const choosing = tabs.open("b");
    f.releaseOldest("a");
    await restoring;
    const closing = tabs.close("b");
    await Promise.resolve();
    expect(await tabs.putDown()).toBe(true);
    // Renamed meanwhile: the old path is gone.
    f.failing.add("a");
    f.release("a");
    await closing;
    f.release("b");
    await choosing;

    expect(f.loads.map((load) => load.path)).toEqual(["a", "b", "a"]);
    expect(tabs.strip.value.tabs.map((tab) => tab.path)).toEqual(["a", "c"]);
    expect(tabs.strip.value).toMatchObject({ activePath: "a" });
  });
});
