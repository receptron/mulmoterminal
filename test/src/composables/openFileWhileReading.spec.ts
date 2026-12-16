import { describe, it, expect, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import type { OpenFile } from "../../../src/composables/useOpenFile";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import { serve, mountOpenFile, opened, holdNext, type Reply, type Server } from "../../helpers/openFileServer";

// Leaving a file while the next one's read, or the departure's own save, is still out: which of the
// two wins, what is saved on whose behalf, and what the conflict banner's buttons may still do.
const fakeEditor = fakeCmEditor("in the buffer");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

describe("a file left while the next one is still being read", () => {
  let session: { file: OpenFile; unmount: () => void };
  afterEach(() => session?.unmount());
  const conflicted: Reply = { ok: false, status: 409, body: { error: "changed", version: "v9" } };
  const failedWrite: Reply = { ok: false, status: 500, body: { error: "disk" } };
  const failsGone = (p: string): Reply =>
    p === "gone.md" ? { ok: false, status: 500, body: { error: "boom" } } : { ok: true, body: { text: "on disk", version: "v1" } };

  it.each([
    ["a conflicting save", conflicted, { version: "v9" }],
    ["a failed save whose backup landed", failedWrite, null],
  ])("keeps the buffer unsaved, with its banner and Preview, during the read and after it is called off (%s)", async (_how, write, banner) => {
    serve({ write });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    await file.save();
    file.dirty.value = true;
    file.showPreview.value = true;
    file.previewScrollTop.value = 40;
    const release = holdNext("text", "other.md");
    let wanted = true;
    const loading = file.load("other.md", false, null, () => wanted);
    await flushPromises();
    const during = { dirty: file.dirty.value, conflict: file.conflict.value, preview: file.showPreview.value, top: file.previewScrollTop.value };
    wanted = false;
    release();
    await loading;
    await flushPromises();

    expect(during).toEqual({ dirty: true, conflict: banner, preview: true, top: 40 });
    expect(file.openPath.value).toBe("notes.md");
    expect({ dirty: file.dirty.value, conflict: file.conflict.value, preview: file.showPreview.value, top: file.previewScrollTop.value }).toEqual(during);
  });

  it("keeps what the save said about a directory config when the next file does not open", async () => {
    const report = { parsed: true, ignored: ["headerColor"], unknown: [] };
    serve({ text: failsGone, write: { ok: true, body: { version: "v2", dirConfig: report } } });
    session = mountOpenFile();
    await opened(session.file, ".mulmoterminal.json");
    await session.file.save();
    await opened(session.file, "gone.md");
    expect(session.file.dirConfigReport.value).toEqual(report);
  });

  it("does not land an older read once a newer choice is saving the file it leaves", async () => {
    serve({ text: failsGone, write: failedWrite });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseOther = holdNext("text", "other.md");
    const older = file.load("other.md");
    await flushPromises();
    const releaseSecondSave = holdNext("write", "notes.md");
    const newer = file.load("gone.md");
    await flushPromises();
    releaseOther();
    await older;
    releaseSecondSave();
    await newer;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    expect(file.dirty.value).toBe(true);
  });

  it("keeps the buffer unsaved when closing it is overtaken by opening a file that fails", async () => {
    serve({ text: failsGone, write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseCloseSave = holdNext("write", "notes.md");
    const closing = file.close();
    await flushPromises();
    const releaseOpenSave = holdNext("write", "notes.md");
    const opening = file.load("gone.md");
    await flushPromises();
    releaseCloseSave();
    expect(await closing).toBe(false);
    releaseOpenSave();
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    expect(file.dirty.value).toBe(true);
  });

  // A second close, pressed while the first is still saving, is the one that empties the pane.
  it("lets the later of two overlapping closes empty the pane", async () => {
    serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseFirst = holdNext("write", "notes.md");
    const first = file.close();
    await flushPromises();
    const releaseSecond = holdNext("write", "notes.md");
    const second = file.close();
    await flushPromises();
    releaseFirst();
    expect(await first).toBe(false);
    expect(file.openPath.value).toBe("notes.md");
    releaseSecond();

    expect(await second).toBe(true);
    expect(file.openPath.value).toBeNull();
  });

  // The file on screen is asked for again by startup replays, keyboard moves and restores too.
  it("leaves a read for another file running when the file on screen is asked for again", async () => {
    serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseOther = holdNext("text", "other.md");
    const leaving = file.load("other.md");
    await flushPromises();
    await file.load("notes.md");
    releaseOther();
    await leaving;
    await flushPromises();

    expect(file.openPath.value).toBe("other.md");
  });

  /** notes.md left for other.md, whose read is held; then, with the buffer edited, a newer choice whose
   *  departure save is held. Returns the releases in the order a test needs them. */
  async function olderReadThenNewerChoice(file: OpenFile): Promise<{ releaseOlder: () => void; releaseNewer: () => void; newer: Promise<void> }> {
    const releaseOlder = holdNext("text", "other.md");
    void file.load("other.md");
    await flushPromises();
    file.dirty.value = true;
    file.editSeq.value += 1;
    const releaseNewer = holdNext("write", "notes.md");
    const newer = file.load("third.md");
    await flushPromises();
    return { releaseOlder, releaseNewer, newer };
  }

  it("does not save on behalf of an older read that a newer choice overtook", async () => {
    const { calls } = serve({ write: failedWrite });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const { releaseOlder, releaseNewer, newer } = await olderReadThenNewerChoice(file);
    calls.length = 0;
    releaseOlder();
    await flushPromises();
    expect(calls.filter((call) => call.startsWith("write:"))).toEqual([]);
    releaseNewer();
    await newer;
  });

  it("reports nothing for an older read that a newer choice overtook and that then failed", async () => {
    serve({
      write: failedWrite,
      text: (p) => (p === "other.md" ? { ok: false, status: 500, body: { error: "boom" } } : { ok: true, body: { text: "on disk", version: "v1" } }),
    });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const { releaseOlder, releaseNewer, newer } = await olderReadThenNewerChoice(file);
    releaseOlder();
    await flushPromises();
    expect(file.fileError.value).toBeNull();
    releaseNewer();
    await newer;
  });

  it("reloads nothing when the file its banner was on was left during the backup", async () => {
    const { calls } = serve({ write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    await file.save();
    const releaseBackup = holdNext("backup", "notes.md");
    const reloading = file.discardAndReload();
    await flushPromises();
    await opened(file, "other.md");
    calls.length = 0;
    releaseBackup();
    await reloading;
    await flushPromises();

    expect(file.openPath.value).toBe("other.md");
    expect(calls.filter((call) => call.startsWith("text:"))).toEqual([]);
  });

  const textReads = (calls: string[]): string[] => calls.filter((call) => call.startsWith("text:"));

  // The save in flight carries the old baseline, so an Overwrite taken now would send nothing and
  // clear the only banner that could retry it — with another file landing, nothing would show it.
  it("refuses Overwrite while a save is out, and keeps the banner and baseline for after it", async () => {
    serve({ write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    await file.save();
    const releaseRead = holdNext("text", "other.md");
    const opening = file.load("other.md");
    await flushPromises();
    const releaseSave = holdNext("write", "notes.md");
    const saving = file.save();
    await flushPromises();
    file.overwrite();

    expect(file.conflict.value).toEqual({ version: "v9" });
    expect(file.baseVersion.value).toBe("v1");
    releaseSave();
    await saving;
    expect(file.conflict.value).toEqual({ version: "v9" });
    serve({});
    file.overwrite();
    await flushPromises();
    expect(file.conflict.value).toBeNull();
    expect(file.dirty.value).toBe(false);
    releaseRead();
    await opening;
  });

  // A save started on the file on screen calls off a read for another file already out: its answer is
  // about this file, so it has to land here rather than be dropped or shown over the next one.
  describe.each([
    ["the next file's read answers first", true],
    ["the save answers first", false],
  ])("a save started while the next file is read, when %s", (_, readFirst) => {
    it.each([
      ["fails", failedWrite, (file: OpenFile) => expect(file.fileError.value).toBe("disk")],
      ["conflicts", conflicted, (file: OpenFile) => expect(file.conflict.value).toEqual({ version: "v9" })],
    ])("keeps the file it saved when the save %s, and says so there", async (_, reply, saidSo) => {
      serve({ write: conflicted });
      session = mountOpenFile();
      const { file } = session;
      await opened(file);
      file.dirty.value = true;
      await file.save();
      const releaseRead = holdNext("text", "other.md");
      const opening = file.load("other.md");
      await flushPromises();
      serve({ write: reply });
      const releaseWrite = holdNext("write", "notes.md");
      file.overwrite();
      await flushPromises();
      if (readFirst) releaseRead();
      await flushPromises();
      releaseWrite();
      if (!readFirst) releaseRead();
      await opening;
      await flushPromises();

      expect(file.openPath.value).toBe("notes.md");
      expect(file.dirty.value).toBe(true);
      saidSo(file);
    });
  });

  // Asked for after the save, the next file is the reader's latest choice; leaving saves or backs up anyway.
  it.each([
    ["lands", {}],
    ["fails", { write: failedWrite }],
  ])("still opens a file asked for after a save that %s started", async (_, server: Server) => {
    serve(server);
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseWrite = holdNext("write", "notes.md");
    const saving = file.save();
    await flushPromises();
    const opening = file.load("other.md");
    await flushPromises();
    releaseWrite();
    await saving;
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("other.md");
    expect(file.fileError.value).toBeNull();
  });

  it("lets Overwrite win over a Reload whose read is still out", async () => {
    serve({ write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    await file.save();
    serve({});
    const releaseRead = holdNext("text", "notes.md");
    const reloading = file.discardAndReload();
    await flushPromises();
    const releaseWrite = holdNext("write", "notes.md");
    fakeEditor.setDoc.mockClear();
    file.overwrite();
    releaseRead();
    await reloading;
    await flushPromises();
    releaseWrite();
    await flushPromises();

    expect(fakeEditor.setDoc).not.toHaveBeenCalled();
    expect(file.baseVersion.value).toBe("v2");
    expect(file.dirty.value).toBe(false);
  });

  it("reloads nothing when a second conflict replaces the banner while Reload's read is out", async () => {
    serve({ write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    await file.save();
    const releaseRead = holdNext("text", "notes.md");
    const reloading = file.discardAndReload();
    await flushPromises();
    await file.save();
    const secondBanner = file.conflict.value;
    fakeEditor.setDoc.mockClear();
    releaseRead();
    await reloading;
    await flushPromises();

    expect(secondBanner).not.toBeNull();
    expect(file.conflict.value).toBe(secondBanner);
    expect(fakeEditor.setDoc).not.toHaveBeenCalled();
    expect(file.dirty.value).toBe(true);
  });

  it("reports nothing for a refused backup when a second conflict replaced the banner meanwhile", async () => {
    serve({ write: conflicted, backup: { ok: false, status: 500, body: { error: "full" } } });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    await file.save();
    file.fileError.value = null;
    const releaseBackup = holdNext("backup", "notes.md");
    const reloading = file.discardAndReload();
    await flushPromises();
    await file.save();
    file.fileError.value = null;
    releaseBackup();
    await reloading;
    await flushPromises();

    expect(file.conflict.value).not.toBeNull();
    expect(file.fileError.value).toBeNull();
  });

  it("closes a conflicted file whose edits were backed up to a clean, empty pane", async () => {
    serve({ write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    await file.save();
    expect(file.conflict.value).not.toBeNull();

    expect(await file.close()).toBe(true);
    expect(file.openPath.value).toBeNull();
    expect(file.dirty.value).toBe(false);
    expect(file.conflict.value).toBeNull();
  });

  it.each([
    ["typed into", (file: OpenFile) => (file.editSeq.value += 1)],
    [
      "left for another whose departure save is out",
      (file: OpenFile) => {
        file.dirty.value = true;
        holdNext("write", "notes.md");
        void file.load("other.md");
      },
    ],
  ])("reloads nothing when the file is %s during the backup", async (_what, meanwhile) => {
    const { calls } = serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseBackup = holdNext("backup", "notes.md");
    const reloading = file.discardAndReload();
    await flushPromises();
    meanwhile(file);
    calls.length = 0;
    releaseBackup();
    await reloading;
    await flushPromises();
    expect(textReads(calls)).toEqual([]);
  });

  it("reloads nothing when a read started before Reload lands during the backup", async () => {
    const { calls } = serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseOther = holdNext("text", "other.md");
    const leaving = file.load("other.md");
    await flushPromises();
    const releaseBackup = holdNext("backup", "notes.md");
    const reloading = file.discardAndReload();
    await flushPromises();
    releaseOther();
    await leaving;
    calls.length = 0;
    releaseBackup();
    await reloading;
    await flushPromises();
    expect(file.openPath.value).toBe("other.md");
    expect(textReads(calls)).toEqual([]);
  });

  it("reads once when a second Reload is pressed while the first is backing up", async () => {
    const { calls } = serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseFirstBackup = holdNext("backup", "notes.md");
    const first = file.discardAndReload();
    await flushPromises();
    const releaseSecondRead = holdNext("text", "notes.md");
    calls.length = 0;
    const second = file.discardAndReload();
    await flushPromises();
    releaseFirstBackup();
    await first;
    await flushPromises();
    releaseSecondRead();
    await second;
    await flushPromises();
    expect(textReads(calls)).toEqual(["text:notes.md"]);
  });

  it("stays on the file on screen when it is chosen again while leaving it is still saving", async () => {
    const { calls } = serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseSave = holdNext("write", "notes.md");
    const leaving = file.load("other.md");
    await flushPromises();
    await file.load("notes.md");
    calls.length = 0;
    releaseSave();
    await leaving;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    expect(textReads(calls)).toEqual([]);
  });

  it("keeps the file on screen when it is chosen again while closing it is still saving", async () => {
    serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseSave = holdNext("write", "notes.md");
    const closing = file.close();
    await flushPromises();
    await file.load("notes.md");
    releaseSave();

    expect(await closing).toBe(false);
    expect(file.openPath.value).toBe("notes.md");
  });

  it("does not land a read whose own save of the edits answered after a newer choice", async () => {
    serve({ write: failedWrite });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseRead = holdNext("text", "other.md");
    const older = file.load("other.md");
    await flushPromises();
    file.dirty.value = true;
    file.editSeq.value += 1;
    const releaseOlderSave = holdNext("write", "notes.md");
    releaseRead();
    await flushPromises();
    const releaseNewerSave = holdNext("write", "notes.md");
    const newer = file.load("third.md");
    await flushPromises();
    releaseOlderSave();
    await older;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    releaseNewerSave();
    await newer;
  });

  it.each([
    ["answers", null],
    ["fails", "boom"],
  ])("keeps text typed while Reload's read is out, and reports the read only when it %s with an error", async (_what, error) => {
    const reads = { n: 0 };
    // The first read opens the file; Reload's is the one that may fail.
    const text = (): Reply => (++reads.n > 1 && error ? { ok: false, status: 500, body: { error } } : { ok: true, body: { text: "on disk", version: "v1" } });
    serve({ write: conflicted, text });
    session = mountOpenFile();
    const { file } = session;
    await file.load("notes.md");
    await flushPromises();
    file.dirty.value = true;
    await file.save();
    const banner = file.conflict.value;
    expect(file.fileError.value).toBeNull();
    const releaseRead = holdNext("text", "notes.md");
    const reloading = file.discardAndReload();
    await flushPromises();
    file.editSeq.value += 1;
    fakeEditor.setDoc.mockClear();
    releaseRead();
    await reloading;
    await flushPromises();

    expect(fakeEditor.setDoc).not.toHaveBeenCalled();
    expect(file.dirty.value).toBe(true);
    expect(file.conflict.value).toBe(banner);
    expect(file.fileError.value).toBe(error);
  });

  it("lands no read for another file once a close is asked, while the close's own save is out", async () => {
    serve({ write: failedWrite });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseRead = holdNext("text", "other.md");
    const leaving = file.load("other.md");
    await flushPromises();
    const releaseCloseSave = holdNext("write", "notes.md");
    const closing = file.close();
    await flushPromises();
    releaseRead();
    await leaving;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    expect(file.dirty.value).toBe(true);
    releaseCloseSave();
    await closing;
  });

  it("does not close a pane torn down while the close's own save was out", async () => {
    serve({});
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    file.dirty.value = true;
    const releaseSave = holdNext("write", "notes.md");
    const closing = file.close();
    await flushPromises();
    file.teardown();
    releaseSave();

    expect(await closing).toBe(false);
  });
});
