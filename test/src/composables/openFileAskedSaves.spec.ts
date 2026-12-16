import { describe, it, expect, afterEach, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import type { OpenFile } from "../../../src/composables/useOpenFile";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import { serve, mountOpenFile, opened, holdNext, type Reply, type Server } from "../../helpers/openFileServer";

// A save the reader asked for (Save, Overwrite, anything that saves first) while the next file is being
// read: its answer is about the file on screen, so that file stays until the save has landed (#4101).
const fakeEditor = fakeCmEditor("in the buffer");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

describe("a save asked for while the next file is read", () => {
  let session: { file: OpenFile; unmount: () => void };
  afterEach(() => session?.unmount());
  const conflicted: Reply = { ok: false, status: 409, body: { error: "changed", version: "v9" } };
  const failedWrite: Reply = { ok: false, status: 500, body: { error: "disk" } };

  // A read replaces the buffer only while no save the reader asked for is out, and none has failed since
  // the read began: a failed save's answer is about the file on screen, so that file stays to show it.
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

  it.each([
    ["opens it once the save lands", {}, "other.md", null],
    ["stays, with the save's error, when the save fails", { write: failedWrite }, "notes.md", "disk"],
  ])("waits on a save already out when the next file is asked for: %s", async (_, server: Server, onScreen, error) => {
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
    expect(file.openPath.value).toBe("notes.md");
    releaseWrite();
    await saving;
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe(onScreen);
    expect(file.fileError.value).toBe(error);
  });

  // A save that failed is not undone by a later one that lands: the read it called off stays off.
  it("keeps the file on screen when a save that conflicted is retried and lands", async () => {
    serve({ write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseRead = holdNext("text", "other.md");
    const opening = file.load("other.md");
    await flushPromises();
    file.dirty.value = true;
    await file.save();
    serve({});
    file.overwrite();
    await flushPromises();
    releaseRead();
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    expect(file.dirty.value).toBe(false);
  });

  // Called off by the failed save, the read has no departure to make: the buffer is not written again.
  it("writes nothing more once a save asked for during the read has failed", async () => {
    const { calls } = serve({ write: failedWrite });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseRead = holdNext("text", "other.md");
    const opening = file.load("other.md");
    await flushPromises();
    file.dirty.value = true;
    file.editSeq.value += 1;
    await file.save();
    const writesAfterSave = calls.filter((call) => call.startsWith("write:")).length;
    releaseRead();
    await opening;
    await flushPromises();

    expect(calls.filter((call) => call.startsWith("write:"))).toHaveLength(writesAfterSave);
    expect(file.openPath.value).toBe("notes.md");
  });

  it("keeps the save's error, not the failed read's, when both fail", async () => {
    serve({
      text: (p) => (p === "gone.md" ? { ok: false, status: 500, body: { error: "boom" } } : { ok: true, body: { text: "on disk", version: "v1" } }),
      write: failedWrite,
    });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseRead = holdNext("text", "gone.md");
    const opening = file.load("gone.md");
    await flushPromises();
    file.dirty.value = true;
    await file.save();
    releaseRead();
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    expect(file.fileError.value).toBe("disk");
  });

  // Typed into the file being left while the next read was out, its departure write is out when Save is
  // pressed: the read is asked again after that write, so the save still answers on its own file.
  it.each([
    ["the departure write answers first", true],
    ["the save answers first", false],
  ])("keeps a save started during the departure's own write on its file, when %s", async (_, departureFirst) => {
    serve({ write: conflicted });
    session = mountOpenFile();
    const { file } = session;
    await opened(file);
    const releaseRead = holdNext("text", "other.md");
    const opening = file.load("other.md");
    await flushPromises();
    file.dirty.value = true;
    file.editSeq.value += 1;
    const releaseDeparture = holdNext("write", "notes.md");
    releaseRead();
    await flushPromises();
    serve({ write: failedWrite });
    const releaseSave = holdNext("write", "notes.md");
    const saving = file.save();
    await flushPromises();
    (departureFirst ? releaseDeparture : releaseSave)();
    await flushPromises();
    (departureFirst ? releaseSave : releaseDeparture)();
    await saving;
    await opening;
    await flushPromises();

    expect(file.openPath.value).toBe("notes.md");
    expect(file.fileError.value).toBe("disk");
  });
});
