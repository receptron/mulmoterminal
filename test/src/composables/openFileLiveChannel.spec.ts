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
/** Over the edit cap: the version route answers 413 with this stat revision instead of a hash. */
let tooLargeRevision: string | null = null;
/** Over the edit cap on a server too old to send a revision: a bare 413. */
let bareTooLarge = false;
let textReads = 0;
/** Held reads: each resolves only when the test releases it. */
let holdReads = false;
const held: Array<() => void> = [];
globalThis.fetch = async (input) => {
  const url = new URL(String(input), "https://x");
  if (url.pathname.endsWith("/text")) textReads += 1;
  const answer = (): Response => {
    if (bareTooLarge) return new Response(JSON.stringify({ error: "file too large" }), { status: 413 });
    // A page over the cap comes back with the page route's URL, as the server gives one for a page it serves.
    const pageUrl = { pageUrl: `/api/files/page/%2Fproj/${url.searchParams.get("path") ?? ""}` };
    if (tooLargeRevision !== null) return new Response(JSON.stringify({ error: "file too large", revision: tooLargeRevision, ...pageUrl }), { status: 413 });
    if (url.pathname.endsWith("/backup")) return new Response(JSON.stringify({ stored: true }), { status: 200 });
    const body = url.pathname.endsWith("/version") ? { version: diskVersion } : { text: "x", version: diskVersion };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  if (!holdReads) return answer();
  const response = answer();
  return new Promise<Response>((resolve) => held.push(() => resolve(response)));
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
    tooLargeRevision = null;
    bareTooLarge = false;
    holdReads = false;
    held.length = 0;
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
    ["notes.markdown", "plugin:markdown:file:/proj/notes.markdown"],
    ["page.mdx", "plugin:markdown:file:/proj/page.mdx"],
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

  it("stops following a file when it is closed", async () => {
    await openAt("out/clip.mp4");
    session?.unmount();
    session = null;
    expect(fileChannels()).toEqual([]);
  });

  it("moves to the next file's channel when another opens", async () => {
    await openAt("out/clip.mp4");
    await session?.file.load("out/shot.png");
    await flushPromises();
    expect(fileChannels()).toEqual(["plugin:preview:file:/proj/out/shot.png"]);
  });

  // Too large to hash: the stat revision rides on the URL, so a rewrite still draws again.
  it("draws a rewritten video over the edit cap", async () => {
    tooLargeRevision = "s:1:3000000:9";
    await openAt("out/clip.mp4");
    expect(session?.mediaSrc()).toContain(`v=${encodeURIComponent("s:1:3000000:9")}`);
    tooLargeRevision = "s:2:3100000:9";
    listeners.get("plugin:preview:file:/proj/out/clip.mp4")?.();
    await flushPromises();
    expect(session?.mediaSrc()).toContain(`v=${encodeURIComponent("s:2:3100000:9")}`);
  });

  it("draws a video that grew past the edit cap", async () => {
    await openAt("out/clip.mp4");
    tooLargeRevision = "s:2:3100000:9";
    listeners.get("plugin:preview:file:/proj/out/clip.mp4")?.();
    await flushPromises();
    expect(session?.mediaSrc()).toContain(`v=${encodeURIComponent("s:2:3100000:9")}`);
  });

  // A change announced while the re-read of the previous one is still out: that read may have the
  // older bytes, so the check runs again once it lands instead of waiting for the slow one.
  it("checks again after a re-read that was out when the next change was announced", async () => {
    await openAt("out/clip.mp4");
    const announce = listeners.get("plugin:preview:file:/proj/out/clip.mp4");
    holdReads = true;
    diskVersion = "v2";
    announce?.();
    await flushPromises();
    held.shift()?.(); // the check's own version request: v2, so a re-read starts
    await flushPromises();
    diskVersion = "v3";
    const reread = held.shift(); // the re-read's request, answered with what was on disk when it was asked
    announce?.(); // v3 is announced while that re-read is out
    await flushPromises();
    reread?.();
    holdReads = false;
    await flushPromises();
    held.splice(0).forEach((release) => release());
    await flushPromises();
    expect(session?.mediaSrc()).toContain("v=v3");
  });

  const announceFor = (pathRel: string): void => listeners.get(`plugin:html:file:/proj/${pathRel}`)?.();
  const setDocCount = (): number => vi.mocked(session?.file.editor.value?.setDoc ?? (() => {})).mock?.calls.length ?? 0;
  // Unsaved edits are never replaced by a re-read: still dirty, on the version they were typed on.
  const expectEditsKept = (setDocCallsBefore: number): void => {
    expect(session?.file.dirty.value).toBe(true);
    expect(session?.file.baseVersion.value).toBe("v1");
    expect(setDocCount()).toBe(setDocCallsBefore);
  };

  // The banner stays up until the reload lands, and a change announced meanwhile is still checked for then.
  it("checks again after a Reload that was out when the next change was announced", async () => {
    await openAt("out/page.html");
    if (session) session.file.dirty.value = true;
    diskVersion = "v2";
    announceFor("out/page.html");
    await flushPromises();
    holdReads = true;
    void session?.file.discardAndReload();
    await flushPromises();
    held.shift()?.(); // the backup
    await flushPromises();
    const reread = held.shift(); // the reload's read, answered with v2
    diskVersion = "v3";
    announceFor("out/page.html");
    await flushPromises();
    reread?.();
    holdReads = false;
    await flushPromises();
    held.splice(0).forEach((release) => release());
    await flushPromises();
    expect(session?.file.baseVersion.value).toBe("v3");
  });

  // A read called off by its tab closing still counts as settled, or every later check would wait on it.
  it("takes a later change after a read for another file was called off", async () => {
    await openAt("out/page.html");
    const wanted = { now: true };
    holdReads = true;
    const leaving = session?.file.load("out/other.html", false, null, () => wanted.now);
    await flushPromises();
    wanted.now = false;
    holdReads = false;
    held.splice(0).forEach((release) => release());
    await leaving;
    await flushPromises();
    diskVersion = "v2";
    announceFor("out/page.html");
    await flushPromises();

    expect(session?.file.openPath.value).toBe("out/page.html");
    expect(session?.file.baseVersion.value).toBe("v2");
  });

  it("raises the banner for unsaved edits when the page is rewritten", async () => {
    await openAt("out/page.html");
    if (session) session.file.dirty.value = true;
    const setDocCalls = setDocCount();
    diskVersion = "v2";
    announceFor("out/page.html");
    await flushPromises();
    expect(session?.file.conflict.value).toEqual({ version: "v2" });
    expectEditsKept(setDocCalls);
  });

  // The stat revision is not what a save compares against, so a banner built on it would make
  // "overwrite anyway" fail once for nothing; the save's own 409 says it instead.
  it("leaves unsaved edits to the save when the page grew past the edit cap", async () => {
    await openAt("out/page.html");
    if (session) session.file.dirty.value = true;
    const setDocCalls = setDocCount();
    tooLargeRevision = "s:2:3100000:9";
    announceFor("out/page.html");
    await flushPromises();
    expect(session?.file.conflict.value).toBeNull();
    expectEditsKept(setDocCalls);
  });

  it("keeps a page that was too large to edit in its Preview when it comes back small", async () => {
    tooLargeRevision = "s:1:3000000:9";
    await openAt("out/page.html");
    expect(session?.file.previewOnlySrc.value).not.toBeNull();
    tooLargeRevision = null;
    diskVersion = "v2";
    announceFor("out/page.html");
    await flushPromises();
    expect(session?.file.previewOnlySrc.value).toBeNull();
    expect(session?.file.unpreviewable.value).toBeNull();
    expect(session?.file.showPreview.value).toBe(true);
  });

  it("opens a page that was always small in the editor, as before", async () => {
    await openAt("out/page.html");
    diskVersion = "v2";
    announceFor("out/page.html");
    await flushPromises();
    expect(session?.file.showPreview.value).toBe(false);
  });

  // A server older than the stat revision: a hashed file that grows past the cap reads as changed
  // once (its null differs from the hash), then compares equal and is left alone.
  it("reloads once, not on every check, when an older server stops giving a version", async () => {
    await openAt("out/page.html");
    const readsAtOpen = textReads;
    bareTooLarge = true;
    announceFor("out/page.html");
    await flushPromises();
    announceFor("out/page.html");
    await flushPromises();
    expect(textReads - readsAtOpen).toBe(1);
  });
});
