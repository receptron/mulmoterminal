import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import { AMBIGUOUS_FIELD, AMBIGUOUS_STATUS } from "../../../common/ambiguousSpelling";

// #4078: the server refuses a `~` or drive spelling the pane's root also has. The pane names the
// file and the entry, and opens nothing.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

const refusal = () => new Response(JSON.stringify({ error: "ambiguous", [AMBIGUOUS_FIELD]: "~\\deep" }), { status: AMBIGUOUS_STATUS });

function mountOpenFile(): { file: OpenFile; unmount: () => void } {
  let file!: OpenFile;
  const wrapper = mount(
    defineComponent({
      setup() {
        file = useOpenFile(() => "/proj");
        return () => h("div");
      },
    }),
  );
  file.attach(document.createElement("div"));
  return { file, unmount: () => wrapper.unmount() };
}

describe("a refusal for a spelling the root also has", () => {
  let session: ReturnType<typeof mountOpenFile> | null = null;
  afterEach(() => session?.unmount());

  it.each(["~/a.md", "~/clip.mp4"])("opens nothing for %s and names the file and the folder", async (pathRel) => {
    const asked: string[] = [];
    globalThis.fetch = async (input) => {
      asked.push(String(input));
      return refusal();
    };
    session = mountOpenFile();
    await session.file.load(pathRel);
    await flushPromises();

    expect(session.file.openPath.value).toBeNull();
    expect(session.file.fileError.value).toContain(pathRel);
    expect(session.file.fileError.value).toContain("~\\deep");
    expect(session.file.fileError.value).not.toBe("ambiguous");
    expect(asked.every((url) => url.includes("within=%2Fproj"))).toBe(true);
  });
});
