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
  writes: string[];
  textReads: string[];
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function serve(): Server {
  const server: Server = { versions: new Map(), holdGrant: false, release: () => {}, writes: [], textReads: [] };
  globalThis.fetch = async (input) => {
    const url = new URL(String(input), "https://x");
    const path = `${url.searchParams.get("cwd")}/${url.searchParams.get("path")}`;
    if (url.pathname === "/api/files/grant") {
      if (server.holdGrant) await new Promise<void>((resolve) => (server.release = resolve));
      return json(200, { url: "/api/files/granted/tok/page.html" });
    }
    if (url.pathname.endsWith("/write")) {
      server.writes.push(path);
      return json(200, { version: "w1" });
    }
    const version = server.versions.get(path) ?? "v1";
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
