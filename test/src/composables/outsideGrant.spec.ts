import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { outsideGrantPath, withDiskVersion } from "../../../src/composables/outsideGrant";
import { openFileMedia, useOpenFile, type OpenFile } from "../../../src/composables/useOpenFile";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import { EXTERNAL_CHECK_MS } from "../../../src/composables/externalFileChanges";

// #4033. A page or media outside the pane's root opens in the pane on its own, drawn from the one-file
// URL a click on it already gets for a tab: the raw and page routes do not serve its directory.
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeCmEditor("") };
});

describe("outsideGrantPath", () => {
  it.each(["/tmp/clip.mp4", "~/Movies/clip.mov", "/tmp/report.html", "/tmp/page.htm", "/tmp/chart.svg", "/tmp/paper.pdf", "/tmp/shot.png", "C:/out/a.mp3"])(
    "grants %s outside the root",
    (pathRel) => {
      expect(outsideGrantPath(true, null, pathRel)).toBe(pathRel);
    },
  );

  it.each([
    ["a file under the root", null, "out/clip.mp4"],
    ["a text file outside", null, "/tmp/notes.md"],
    ["a file a tab would only download", null, "/tmp/book.xlsx"],
    ["a file with no extension", null, "/tmp/Makefile"],
    ["a remote host's outside file", "lx", "/tmp/clip.mp4"],
  ])("leaves %s alone", (_label, host, pathRel) => {
    expect(outsideGrantPath(true, host, pathRel)).toBeNull();
  });

  it("treats an empty host as this machine", () => {
    expect(outsideGrantPath(true, "", "/tmp/clip.mp4")).toBe("/tmp/clip.mp4");
  });

  it("grants nothing on a surface that does not grant", () => {
    expect(outsideGrantPath(false, null, "/tmp/clip.mp4")).toBeNull();
  });
});

describe("withDiskVersion", () => {
  it("puts the version on the URL, encoded", () => {
    expect(withDiskVersion("/api/files/granted/t/a.html", "12:34 5")).toBe("/api/files/granted/t/a.html?v=12%3A34%205");
  });

  it.each([null, ""])("leaves the URL alone with no version (%s)", (version) => {
    expect(withDiskVersion("/api/files/granted/t/a.html", version)).toBe("/api/files/granted/t/a.html");
  });
});

type Reply = { status: number; body: unknown };
interface Answers {
  version?: Reply;
  text?: Reply;
  grant?: Reply;
}

const GRANTED = (name: string): string => `/api/files/granted/tok/${name}`;

/** The routes an open makes, answered as told; records what the grant was asked for. */
function serve(answers: Answers): { granted: string[] } {
  const granted: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "https://x");
    const reply = (r: Reply) => new Response(JSON.stringify(r.body), { status: r.status });
    if (url.pathname === "/api/files/grant") {
      const asked = typeof init?.body === "string" ? init.body : "";
      granted.push(asked);
      const name = String(JSON.parse(asked).path).split("/").pop() ?? "";
      return reply(answers.grant ?? { status: 200, body: { url: GRANTED(name) } });
    }
    // The pane's root, listed before a `~/` or drive path is opened (#4078): no folder there shares a name.
    if (url.pathname.endsWith("/list")) return reply({ status: 200, body: { entries: [] } });
    if (url.pathname.endsWith("/version")) return reply(answers.version ?? { status: 200, body: { version: "v1" } });
    return reply(answers.text ?? { status: 200, body: { text: "<p>hi</p>", version: "v1" } });
  };
  return { granted };
}

function mountOpenFile(host: string | null = null, grants = true): { file: OpenFile; mediaSrc: () => string; unmount: () => void } {
  let file!: OpenFile;
  let media!: ReturnType<typeof openFileMedia>;
  const wrapper = mount(
    defineComponent({
      setup() {
        file = useOpenFile(
          () => "/proj",
          () => host,
          () => grants,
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

async function open(file: OpenFile, pathRel: string): Promise<void> {
  await file.load(pathRel);
  await flushPromises();
}

const asked = (path: string): string => JSON.stringify({ path });

describe("opening a page or media outside the root", () => {
  let session: ReturnType<typeof mountOpenFile> | null = null;
  afterEach(() => {
    session?.unmount();
    vi.useRealTimers();
  });

  it("draws a video from a grant for its own path, with its version on the URL", async () => {
    const { granted } = serve({ version: { status: 200, body: { version: "v7" } } });
    session = mountOpenFile();
    await open(session.file, "~/Movies/clip.mp4");
    expect(granted).toEqual([asked("~/Movies/clip.mp4")]);
    expect(session.file.fileError.value).toBeNull();
    expect(session.mediaSrc()).toBe(`${GRANTED("clip.mp4")}?v=v7`);
  });

  it("draws a video too large to version from its grant, without a version", async () => {
    const { granted } = serve({ version: { status: 413, body: { error: "file too large" } } });
    session = mountOpenFile();
    await open(session.file, "~/Movies/long.mp4");
    expect(granted).toEqual([asked("~/Movies/long.mp4")]);
    expect(session.mediaSrc()).toBe(GRANTED("long.mp4"));
  });

  it("previews a page from a grant and keeps its text to edit", async () => {
    const { granted } = serve({ text: { status: 200, body: { text: "<p>report</p>", version: "v3" } } });
    session = mountOpenFile();
    await open(session.file, "/tmp/out/report.html");
    expect(granted).toEqual([asked("/tmp/out/report.html")]);
    expect(session.file.unpreviewable.value).toBeNull();
    expect(session.file.editor.value?.setDoc).toHaveBeenLastCalledWith("<p>report</p>", "report.html");
    expect(session.file.previewSrc.value).toBe(`${GRANTED("report.html")}?v=v3`);
  });

  it("previews an SVG from a grant", async () => {
    serve({});
    session = mountOpenFile();
    await open(session.file, "/tmp/chart.svg");
    expect(session.file.previewSrc.value).toBe(`${GRANTED("chart.svg")}?v=v1`);
  });

  it("shows a page too large to edit in its Preview alone, from a grant", async () => {
    const { granted } = serve({ text: { status: 413, body: { error: "file too large to edit", pageUrl: "/api/files/page/%2Ftmp/big.html" } } });
    session = mountOpenFile();
    await open(session.file, "/tmp/big.html");
    expect(granted).toEqual([asked("/tmp/big.html")]);
    expect(session.file.previewOnlySrc.value).toBe(GRANTED("big.html"));
    expect(session.file.unpreviewable.value).toBe("file too large to edit");
  });

  it("says the file cannot be shown when a video's grant is refused", async () => {
    serve({ grant: { status: 415, body: { error: "not a file a tab can show" } } });
    session = mountOpenFile();
    await open(session.file, "/tmp/clip.mp4");
    expect(session.file.fileError.value).toBe("/tmp/clip.mp4 could not be shown here.");
    expect(session.mediaSrc()).toBe("");
  });

  it("says the file is gone when the grant finds nothing there", async () => {
    serve({ grant: { status: 404, body: { error: "file not found" } } });
    session = mountOpenFile();
    await open(session.file, "/tmp/clip.mp4");
    expect(session.file.fileError.value).toBe("/tmp/clip.mp4 is not there anymore.");
  });

  it("keeps a page's text with no Preview when its grant is refused", async () => {
    serve({ grant: { status: 415, body: { error: "refused" } } });
    session = mountOpenFile();
    await open(session.file, "/tmp/report.html");
    expect(session.file.fileError.value).toBeNull();
    expect(session.file.editor.value?.setDoc).toHaveBeenLastCalledWith("<p>hi</p>", "report.html");
    expect(session.file.grantedSrc.value).toBeNull();
    expect(session.file.previewSrc.value).toBe("");
  });

  it("asks for no grant for a page under the root, or for outside text", async () => {
    const { granted } = serve({});
    session = mountOpenFile();
    await open(session.file, "out/report.html");
    await open(session.file, "/tmp/notes.md");
    expect(granted).toEqual([]);
    expect(session.file.grantedSrc.value).toBeNull();
  });

  it("drops the grant when the next file is under the root", async () => {
    serve({});
    session = mountOpenFile();
    await open(session.file, "/tmp/report.html");
    await open(session.file, "out/report.html");
    expect(session.file.grantedSrc.value).toBeNull();
    expect(session.file.previewSrc.value).toBe("/api/files/page/%2Fproj/out/report.html?v=v1");
  });

  it("asks for no grant where the surface does not grant: the full screen's URL path", async () => {
    const { granted } = serve({});
    session = mountOpenFile(null, false);
    await open(session.file, "/tmp/clip.mp4");
    await open(session.file, "/tmp/report.html");
    expect(granted).toEqual([]);
    expect(session.file.grantedSrc.value).toBeNull();
  });

  it.each([
    ["too large to edit", 413, { error: "file too large to edit", pageUrl: "/api/files/page/%2Ftmp/big.svg" }],
    ["not UTF-8", 415, { error: "not a text file" }],
    ["behind a symlink out of its folder", 403, { error: "path escapes the project root", escape: "symlink", absolutePath: "/elsewhere/big.svg" }],
  ])("shows an outside SVG the text route refuses as %s in its Preview alone, from its grant", async (_label, status, body) => {
    const { granted } = serve({ text: { status, body } });
    session = mountOpenFile();
    await open(session.file, "/tmp/big.svg");
    expect(granted).toEqual([asked("/tmp/big.svg")]);
    expect(session.file.fileError.value).toBeNull();
    expect(session.file.previewOnlySrc.value?.split("?")[0]).toBe(GRANTED("big.svg"));
  });

  it("does not fall back to the page route's URL for an outside page whose grant is refused", async () => {
    serve({
      text: { status: 413, body: { error: "file too large to edit", pageUrl: "/api/files/page/%2Ftmp/big.html" } },
      grant: { status: 415, body: { error: "refused" } },
    });
    session = mountOpenFile();
    await open(session.file, "/tmp/big.html");
    expect(session.file.previewOnlySrc.value).toBeNull();
    expect(session.file.unpreviewable.value).toBe("file too large to edit");
  });

  it("keeps a non-UTF-8 page's version, so its Preview reloads on a rewrite and nothing re-reads it meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const { granted } = serve({ text: { status: 415, body: { error: "not a text file", version: "h1" } }, version: { status: 200, body: { version: "h1" } } });
    session = mountOpenFile();
    await open(session.file, "/tmp/latin1.html");
    expect(granted).toEqual([asked("/tmp/latin1.html")]);
    expect(session.file.baseVersion.value).toBe("h1");
    expect(session.file.previewOnlySrc.value).toBe(`${GRANTED("latin1.html")}?v=h1`);
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    expect(granted).toHaveLength(1);
  });

  it("previews an outside SVG on the full screen from the raw route, as before", async () => {
    const { granted } = serve({});
    session = mountOpenFile(null, false);
    await open(session.file, "/other/chart.svg");
    expect(granted).toEqual([]);
    expect(session.file.previewSrc.value).toBe("/api/files/raw?cwd=%2Fother&path=chart.svg&v=v1");
  });

  it("keeps the refusal when that grant is refused too, and asks again only when the file changes", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    const { granted } = serve({
      text: { status: 415, body: { error: "not a text file", version: "h1" } },
      version: { status: 200, body: { version: "h1" } },
      grant: { status: 415, body: { error: "refused" } },
    });
    session = mountOpenFile();
    await open(session.file, "/tmp/big.svg");
    expect(session.file.previewOnlySrc.value).toBeNull();
    expect(session.file.unpreviewable.value).toBe("not a text file");
    vi.advanceTimersByTime(EXTERNAL_CHECK_MS);
    await flushPromises();
    expect(granted).toHaveLength(1);
  });

  it("leaves the Preview for the editor when a re-read of the same page loses its grant", async () => {
    serve({});
    session = mountOpenFile();
    await open(session.file, "/tmp/report.html");
    await session.file.togglePreview();
    await flushPromises();
    expect(session.file.showPreview.value).toBe(true);
    serve({ grant: { status: 415, body: { error: "refused" } } });
    await session.file.load("/tmp/report.html", true);
    await flushPromises();
    expect(session.file.showPreview.value).toBe(false);
  });

  it("draws a re-read video from its NEW grant, with the new version on it", async () => {
    serve({ version: { status: 200, body: { version: "v1" } }, grant: { status: 200, body: { url: "/api/files/granted/first/clip.mp4" } } });
    session = mountOpenFile();
    await open(session.file, "~/Movies/clip.mp4");
    expect(session.mediaSrc()).toBe("/api/files/granted/first/clip.mp4?v=v1");
    serve({ version: { status: 200, body: { version: "v2" } }, grant: { status: 200, body: { url: "/api/files/granted/second/clip.mp4" } } });
    await session.file.load("~/Movies/clip.mp4", true);
    await flushPromises();
    expect(session.mediaSrc()).toBe("/api/files/granted/second/clip.mp4?v=v2");
  });

  it("previews a re-read page from its NEW grant, with the new version on it", async () => {
    serve({
      text: { status: 413, body: { error: "file too large", revision: "r1" } },
      grant: { status: 200, body: { url: "/api/files/granted/first/big.html" } },
    });
    session = mountOpenFile();
    await open(session.file, "/tmp/big.html");
    expect(session.file.previewOnlySrc.value).toBe("/api/files/granted/first/big.html?v=r1");
    serve({
      text: { status: 413, body: { error: "file too large", revision: "r2" } },
      grant: { status: 200, body: { url: "/api/files/granted/second/big.html" } },
    });
    await session.file.load("/tmp/big.html", true);
    await flushPromises();
    expect(session.file.previewOnlySrc.value).toBe("/api/files/granted/second/big.html?v=r2");
  });

  it("asks for no grant on a remote host", async () => {
    const { granted } = serve({});
    session = mountOpenFile("lx");
    await open(session.file, "/tmp/clip.mp4");
    expect(granted).toEqual([]);
  });
});
