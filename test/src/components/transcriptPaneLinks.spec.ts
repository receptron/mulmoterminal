// A reply's link to a file opens as the path clicked in the cell's terminal would (#4033 step 3);
// a web link is left to the browser.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";

const opened: unknown[][] = [];
vi.mock("../../../src/composables/openFileAsClicked", () => ({
  openFileAsClicked: (...args: unknown[]) => opened.push(args),
}));

const TranscriptPane = (await import("../../../src/components/TranscriptPane.vue")).default;

const REPLY = [
  "Rendered [clip.mp4](out/clip.mp4) and [the page](/repo/out/page.html).",
  "See [a.ts](src/a.ts:12:5), [docs](https://example.com/docs), [cdn](//example.com/a.html) and [above](#top).",
  "Also [local](file:///repo/out/page.html) and [drive](C:/work/a.ts:7).",
].join(" ");

const answer = {
  view: { status: "ok", turns: [{ at: "2026-12-15T01:00:00.000Z", rows: [{ kind: "assistant", text: REPLY }] }], truncated: false },
  older: null,
};

const mountPane = async (props: Record<string, unknown> = {}) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(answer) }));
  const w = mount(TranscriptPane, { props: { sessionId: "s1", cwd: "/repo", ...props }, attachTo: document.body });
  await flushPromises();
  return w;
};

/** Click a link by its text; true when the page kept the browser from following it. */
const click = (w: Awaited<ReturnType<typeof mountPane>>, text: string, init: MouseEventInit = {}): boolean => {
  const anchor = w.findAll("a").find((a) => a.text() === text);
  if (!anchor) throw new Error(`no link ${text}`);
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  anchor.element.dispatchEvent(event);
  return event.defaultPrevented;
};

afterEach(() => {
  opened.length = 0;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("TranscriptPane file links", () => {
  it("opens a file link for this cell, with its place in the file, instead of following it", async () => {
    const w = await mountPane();
    expect(click(w, "clip.mp4")).toBe(true);
    expect(click(w, "the page")).toBe(true);
    expect(click(w, "a.ts", { metaKey: true })).toBe(true);
    expect(click(w, "a.ts", { ctrlKey: true })).toBe(true);
    expect(opened).toEqual([
      ["out/clip.mp4", "/repo", { session: "s1", location: undefined, newTab: false, host: null }],
      ["/repo/out/page.html", "/repo", { session: "s1", location: undefined, newTab: false, host: null }],
      ["src/a.ts", "/repo", { session: "s1", location: { line: 12, col: 5 }, newTab: true, host: null }],
      ["src/a.ts", "/repo", { session: "s1", location: { line: 12, col: 5 }, newTab: true, host: null }],
    ]);
  });

  it("passes the remote host the cell runs on", async () => {
    const w = await mountPane({ host: "box" });
    click(w, "clip.mp4");
    expect(opened).toEqual([["out/clip.mp4", "/repo", { session: "s1", location: undefined, newTab: false, host: "box" }]]);
  });

  it("leaves a web link, a network name and an anchor to the browser", async () => {
    const w = await mountPane();
    expect(click(w, "docs")).toBe(false);
    expect(click(w, "cdn")).toBe(false);
    expect(click(w, "above")).toBe(false);
    expect(opened).toEqual([]);
  });

  // A middle-click is the browser's own "open in a new tab", and the Library's reader has no cell.
  it("does nothing for a middle-click, without a cwd, or in the Library's reader", async () => {
    expect(click(await mountPane(), "clip.mp4", { button: 1 })).toBe(false);
    expect(click(await mountPane({ cwd: null }), "clip.mp4")).toBe(false);
    expect(click(await mountPane({ embedded: true }), "clip.mp4")).toBe(false);
    expect(opened).toEqual([]);
  });

  // The shared sanitizer drops a `file:` or drive-letter href before the pane sees it, so such a link renders as
  // text, exactly as before this pane handled links: narrowed here on purpose, not handled.
  it.each(["local", "drive"])("gets no href for the %s link, so there is nothing to open", async (label) => {
    const w = await mountPane();
    const link = w.findAll("a").find((a) => a.text() === label);
    expect(link).toBeDefined();
    expect(link?.attributes("href")).toBeUndefined();
  });
});
