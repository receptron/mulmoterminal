import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { openFileMedia, useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// #4059. The pane follows a previewed file's channel while it is open, so a render that rewrites it
// reaches the preview from the server's watch rather than the slow periodic check.
const listeners = new Map<string, () => void>();
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, listener: () => void) => {
      listeners.set(channel, listener);
      return () => listeners.delete(channel);
    },
    onReconnect: () => () => {},
  }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

let diskVersion = "v1";
globalThis.fetch = async (input) => {
  const url = new URL(String(input), "https://x");
  const body = url.pathname.endsWith("/version") ? { version: diskVersion } : { text: "x", version: diskVersion };
  return new Response(JSON.stringify(body), { status: 200 });
};

function mountOpenFile(host: string | null): { file: OpenFile; mediaSrc: () => string; unmount: () => void } {
  let file!: OpenFile;
  let media!: ReturnType<typeof openFileMedia>;
  const wrapper = mount(
    defineComponent({
      setup() {
        file = useOpenFile(
          () => "/proj",
          () => host,
          () => false,
        );
        media = openFileMedia(
          file,
          () => "/proj",
          () => host,
        );
        return () => h("div");
      },
    }),
  );
  file.attach(document.createElement("div"));
  return { file, mediaSrc: () => media.mediaSrc.value, unmount: () => wrapper.unmount() };
}

describe("the open file's live channel", () => {
  let session: ReturnType<typeof mountOpenFile> | null = null;
  afterEach(() => {
    session?.unmount();
    listeners.clear();
    diskVersion = "v1";
  });

  async function openAt(pathRel: string, host: string | null = null): Promise<void> {
    session = mountOpenFile(host);
    await session.file.load(pathRel);
    await flushPromises();
  }

  const fileChannels = (): string[] => [...listeners.keys()].filter((c) => c.startsWith("plugin:"));

  it.each([
    ["out/clip.mp4", "plugin:preview:file:/proj/out/clip.mp4"],
    ["out/shot.png", "plugin:preview:file:/proj/out/shot.png"],
    ["out/page.html", "plugin:html:file:/proj/out/page.html"],
    ["notes.md", "plugin:markdown:file:/proj/notes.md"],
  ])("follows %s on %s", async (pathRel, channel) => {
    await openAt(pathRel);
    expect(fileChannels()).toEqual([channel]);
  });

  it("follows nothing for a file it only reads as text", async () => {
    await openAt("src/a.ts");
    expect(fileChannels()).toEqual([]);
  });

  it("follows nothing on a remote host", async () => {
    await openAt("out/clip.mp4", "lx");
    expect(fileChannels()).toEqual([]);
  });

  it("draws the new version of a video when its channel announces a rewrite", async () => {
    await openAt("out/clip.mp4");
    expect(session?.mediaSrc()).toContain("v=v1");
    diskVersion = "v2";
    listeners.get("plugin:preview:file:/proj/out/clip.mp4")?.();
    await flushPromises();
    expect(session?.mediaSrc()).toContain("v=v2");
  });
});
