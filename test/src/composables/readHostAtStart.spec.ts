import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { SYMLINK_ESCAPE, SYMLINK_ESCAPE_FIELD, SYMLINK_ESCAPE_PATH_FIELD } from "../../../common/symlinkEscape";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// #4078. A read answers to the host it was sent to. When the pane moves from a remote cell to a local
// one while the read is out, the remote's answer must not be granted on this server.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const SYMLINK_REFUSAL = {
  error: "path escapes the project root",
  [SYMLINK_ESCAPE_FIELD]: SYMLINK_ESCAPE,
  [SYMLINK_ESCAPE_PATH_FIELD]: "/remote/only/clip.mp4",
};

/** Every read is held until `answer`; the grants asked for are recorded. */
function serve(reply: Response | (() => Response)) {
  const granted: string[] = [];
  const held: Array<() => void> = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "https://x");
    if (url.pathname === "/api/files/grant") {
      granted.push(String(init?.body));
      return json(200, { url: "/api/files/granted/tok/file" });
    }
    await new Promise<void>((resolve) => held.push(resolve));
    return typeof reply === "function" ? reply() : reply;
  };
  return { granted, answer: () => held.splice(0).forEach((resume) => resume()) };
}

function mountOn(host: { value: string | null }, grantsOutside = false): { file: OpenFile; unmount: () => void } {
  let file!: OpenFile;
  const w = mount(
    defineComponent({
      setup() {
        file = useOpenFile(
          () => "/proj",
          () => host.value,
          () => grantsOutside,
        );
        return () => h("div");
      },
    }),
  );
  file.attach(document.createElement("div"));
  return { file, unmount: () => w.unmount() };
}

describe("a read answers to the host it was sent to (#4078)", () => {
  let unmount = () => {};
  afterEach(() => unmount());

  it("does not grant a remote file behind a symlink on this server after the pane moved here", async () => {
    const server = serve(() => json(403, SYMLINK_REFUSAL));
    const host: { value: string | null } = { value: "box" };
    const opened = mountOn(host);
    unmount = opened.unmount;
    const loading = opened.file.load("clip.mp4");
    await flushPromises();
    host.value = null;
    server.answer();
    await loading;

    expect(server.granted).toEqual([]);
  });

  it("does not grant a remote outside page on this server after the pane moved here", async () => {
    const server = serve(() => json(200, { text: "<p>remote</p>", version: "v1" }));
    const host: { value: string | null } = { value: "box" };
    const opened = mountOn(host, true);
    unmount = opened.unmount;
    const loading = opened.file.load("/elsewhere/page.html");
    await flushPromises();
    host.value = null;
    server.answer();
    await loading;

    expect(server.granted).toEqual([]);
  });

  it("still grants a local file behind a symlink", async () => {
    const server = serve(() => json(403, SYMLINK_REFUSAL));
    const opened = mountOn({ value: null });
    unmount = opened.unmount;
    const loading = opened.file.load("clip.mp4");
    await flushPromises();
    server.answer();
    await loading;

    expect(server.granted).toHaveLength(1);
  });

  it("does not grant remote media outside the root on this server after the pane moved here", async () => {
    const server = serve(() => json(200, { version: "v3" }));
    const host: { value: string | null } = { value: "box" };
    const opened = mountOn(host, true);
    unmount = opened.unmount;
    const loading = opened.file.load("/elsewhere/clip.mp4");
    await flushPromises();
    host.value = null;
    server.answer();
    await loading;

    expect(server.granted).toEqual([]);
    expect(opened.file.fileError.value).toBeNull();
    expect(opened.file.openPath.value).toBe("/elsewhere/clip.mp4");
  });

  it("does not preview a remote page too large to edit from this server's page route after the pane moved here", async () => {
    const server = serve(() => json(413, { error: "file too large", revision: "r1", pageUrl: "/api/files/page/tok/big.html" }));
    const host: { value: string | null } = { value: "box" };
    const opened = mountOn(host);
    unmount = opened.unmount;
    const loading = opened.file.load("big.html");
    await flushPromises();
    host.value = null;
    server.answer();
    await loading;

    expect(opened.file.previewOnlySrc.value).toBeNull();
    expect(opened.file.openPath.value).toBe("big.html");
  });
});
