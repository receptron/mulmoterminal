import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { EXTERNAL_CHECK_MS } from "../../../src/composables/externalFileChanges";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// #4033. An outside page waits on a second request — its grant — before it lands. What the reader
// does meanwhile must survive: typing in the buffer, and the file they picked over a background re-check.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
const editor = fakeCmEditor("");
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => editor };
});

interface Server {
  versions: Map<string, string>;
  holdGrant: boolean;
  release: () => void;
  holdWrite: boolean;
  releaseWrite: () => void;
  releaseNewestWrite: () => void;
  holdVersionBody: boolean;
  releaseVersionBody: () => void;
  writes: string[];
  conflicts: number;
  textReads: string[];
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function serve(): Server {
  const held: Array<() => void> = [];
  const server: Server = {
    versions: new Map(),
    holdGrant: false,
    release: () => {},
    holdWrite: false,
    releaseWrite: () => held.splice(0).forEach((resume) => resume()),
    releaseNewestWrite: () => held.pop()?.(),
    holdVersionBody: false,
    releaseVersionBody: () => {},
    writes: [],
    conflicts: 0,
    textReads: [],
  };
  // Conditional, as the real route is: a write measured from an old version is refused. The disk
  // takes it at once; only the answer is held, as a slow response would be.
  const write = async (path: string, init: RequestInit | undefined): Promise<Response> => {
    server.writes.push(path);
    const sent: unknown = JSON.parse(String(init?.body));
    const onDisk = server.versions.get(path) ?? "v1";
    const accepted = typeof sent === "object" && sent !== null && "baseVersion" in sent && sent.baseVersion === onDisk;
    const written = `w${server.writes.length}`;
    if (accepted) server.versions.set(path, written);
    else server.conflicts += 1;
    if (server.holdWrite) await new Promise<void>((resolve) => held.push(resolve));
    return accepted ? json(200, { version: written }) : json(409, { version: onDisk });
  };
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "https://x");
    const path = `${url.searchParams.get("cwd")}/${url.searchParams.get("path")}`;
    if (url.pathname === "/api/files/grant") {
      if (server.holdGrant) await new Promise<void>((resolve) => (server.release = resolve));
      return json(200, { url: "/api/files/granted/tok/page.html" });
    }
    if (url.pathname.endsWith("/backup")) return json(200, { stored: true });
    if (url.pathname.endsWith("/write")) return await write(path, init);
    const version = server.versions.get(path) ?? "v1";
    if (url.pathname.endsWith("/version") && server.holdVersionBody) {
      // The headers are in; the body is not — fetch hands the response over before it has one.
      const body = new Promise<unknown>((resolve) => (server.releaseVersionBody = () => resolve({ version })));
      return { ok: true, status: 200, json: () => body } as unknown as Response;
    }
    if (url.pathname.endsWith("/version")) return json(200, { version });
    server.textReads.push(path);
    return json(200, { text: `text of ${path}`, version });
  };
  return server;
}

function mountOpenFile(): { file: OpenFile; unmount: () => void } {
  let file!: OpenFile;
  const wrapper = mount(
    defineComponent({
      setup() {
        file = useOpenFile(
          () => "/proj",
          () => null,
          () => true,
        );
        return () => h("div");
      },
    }),
  );
  file.attach(document.createElement("div"));
  return { file, unmount: () => wrapper.unmount() };
}

const type = (file: OpenFile): void => {
  file.dirty.value = true;
  file.editSeq.value += 1;
};

describe("an outside page's grant wait", () => {
  let session: ReturnType<typeof mountOpenFile> | null = null;
  afterEach(() => {
    session?.unmount();
    vi.useRealTimers();
  });

  it("does not replace typing done in the same file while a re-read's grant is out", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.holdGrant = true;
    const reread = session.file.load("/tmp/a/page.html", true);
    await flushPromises();
    type(session.file);
    editor.setDoc.mockClear();
    server.release();
    await reread;
    await flushPromises();
    expect(editor.setDoc).not.toHaveBeenCalled();
    expect(session.file.dirty.value).toBe(true);
  });

  it("saves typing done in the file being left before the next one lands", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.holdGrant = true;
    const leaving = session.file.load("/tmp/b/page.html");
    await flushPromises();
    type(session.file);
    server.release();
    await leaving;
    await flushPromises();
    expect(server.writes).toEqual(["/tmp/a/page.html"]);
    expect(session.file.openPath.value).toBe("/tmp/b/page.html");
  });

  it("measures the next write from the departure write's version, so it is not refused as a conflict", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    type(session.file);
    server.holdGrant = true;
    const leaving = session.file.load("/tmp/b/page.html");
    await flushPromises();
    type(session.file);
    server.release();
    await leaving;
    await flushPromises();
    expect(server.writes).toEqual(["/tmp/a/page.html", "/tmp/a/page.html"]);
    expect(server.conflicts).toBe(0);
    expect(session.file.openPath.value).toBe("/tmp/b/page.html");
  });

  it("does not hand a save of the file being left to the file that lands meanwhile", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.holdGrant = true;
    const opening = session.file.load("/tmp/b/page.html");
    await flushPromises();
    server.holdWrite = true;
    const saving = session.file.save();
    await flushPromises();
    server.release();
    await flushPromises();
    // The save asked for on the file on screen answers there before the next file replaces it.
    expect(session.file.openPath.value).toBe("/tmp/a/page.html");
    server.releaseWrite();
    await saving;
    await opening;
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/b/page.html");
    expect(session.file.baseVersion.value).toBe("v1");
  });

  it("does not turn on the Preview of the file that lands while a Preview save of the one being left is out", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.holdGrant = true;
    const opening = session.file.load("/tmp/b/page.html");
    await flushPromises();
    type(session.file);
    server.holdWrite = true;
    const toggling = session.file.togglePreview();
    await flushPromises();
    server.release();
    await flushPromises();
    // The departure write lands first and the next file with it; the Preview's save answers after.
    server.releaseNewestWrite();
    await opening;
    await flushPromises();
    server.releaseWrite();
    await toggling;
    expect(session.file.openPath.value).toBe("/tmp/b/page.html");
    expect(session.file.showPreview.value).toBe(false);
    expect(session.file.conflict.value).toBeNull();
  });

  it("does not give a late departure answer's version to a file opened after it", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.holdGrant = true;
    const toB = session.file.load("/tmp/b/page.html");
    await flushPromises();
    type(session.file);
    server.holdWrite = true;
    server.holdGrant = false;
    server.release();
    await flushPromises();
    server.holdWrite = false;
    await session.file.load("/tmp/c/page.html");
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/c/page.html");
    server.releaseWrite();
    await toB;
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/c/page.html");
    expect(session.file.baseVersion.value).toBe("v1");
  });

  it("lets a later open win over an earlier one whose departure save answers last", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    type(session.file);
    server.holdWrite = true;
    const toB = session.file.load("/tmp/b/page.html");
    await flushPromises();
    server.holdWrite = false;
    await session.file.load("/tmp/c/page.html");
    await flushPromises();
    server.releaseWrite();
    await toB;
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/c/page.html");
    expect(server.textReads).not.toContain("/tmp/b/page.html");
  });

  it("does not let a forced re-read cancel an open waiting on its departure save", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    type(session.file);
    server.holdWrite = true;
    const toB = session.file.load("/tmp/b/page.html");
    await flushPromises();
    await session.file.load("/tmp/a/page.html", true);
    await flushPromises();
    server.releaseWrite();
    await toB;
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/b/page.html");
  });

  it("does not close a file opened after the close was asked for", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    type(session.file);
    server.holdWrite = true;
    const closing = session.file.close();
    await flushPromises();
    server.holdWrite = false;
    await session.file.load("/tmp/c/page.html");
    await flushPromises();
    server.releaseWrite();
    expect(await closing).toBe(false);
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/c/page.html");
  });

  it("does not take its own departure write for an outside change, and still sees the next one", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    type(session.file);
    server.holdWrite = true;
    const closing = session.file.close();
    await flushPromises();
    type(session.file);
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    server.releaseWrite();
    expect(await closing).toBe(false);
    expect(session.file.conflict.value).toBeNull();
    expect(session.file.baseVersion.value).toBe("w1");
    server.versions.set("/tmp/a/page.html", "x9");
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    expect(session.file.conflict.value).toEqual({ version: "x9" });
  });

  it("drops a re-check answer that spans a save", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    type(session.file);
    server.holdVersionBody = true;
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    await session.file.save();
    type(session.file);
    server.releaseVersionBody();
    await flushPromises();
    expect(session.file.baseVersion.value).toBe("w1");
    expect(session.file.conflict.value).toBeNull();
  });

  it("stays on the file being left when typing arrives while its departure write is out", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.holdGrant = true;
    server.holdWrite = true;
    const leaving = session.file.load("/tmp/b/page.html");
    await flushPromises();
    type(session.file);
    server.release();
    await flushPromises();
    type(session.file);
    server.releaseWrite();
    await leaving;
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/a/page.html");
    expect(session.file.dirty.value).toBe(true);
    expect(session.file.baseVersion.value).toBe("w1");
    server.holdWrite = false;
    await session.file.save();
    expect(server.conflicts).toBe(0);
  });

  it("keeps the buffer dirty when typing arrives while a save is out", async () => {
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    type(session.file);
    server.holdWrite = true;
    const saving = session.file.save();
    await flushPromises();
    type(session.file);
    server.releaseWrite();
    await saving;
    expect(session.file.baseVersion.value).toBe("w1");
    expect(session.file.dirty.value).toBe(true);
  });

  it("lets a re-check whose body arrives after a newer open began not cancel it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.versions.set("/tmp/a/page.html", "v2");
    server.holdVersionBody = true;
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    server.holdGrant = true;
    const opening = session.file.load("/tmp/b/page.html");
    await flushPromises();
    server.releaseVersionBody();
    await flushPromises();
    server.release();
    await opening;
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/b/page.html");
  });

  it("still re-reads the open page when it changes on disk once nothing is loading", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.versions.set("/tmp/a/page.html", "v2");
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    expect(server.textReads).toEqual(["/tmp/a/page.html", "/tmp/a/page.html"]);
    expect(session.file.baseVersion.value).toBe("v2");
  });

  it("lets a background re-check of the open file not cancel the file being opened", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const server = serve();
    session = mountOpenFile();
    await session.file.load("/tmp/a/page.html");
    await flushPromises();
    server.versions.set("/tmp/a/page.html", "v2");
    server.holdGrant = true;
    const opening = session.file.load("/tmp/b/page.html");
    await flushPromises();
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    server.release();
    await opening;
    await flushPromises();
    expect(session.file.openPath.value).toBe("/tmp/b/page.html");
  });
});
