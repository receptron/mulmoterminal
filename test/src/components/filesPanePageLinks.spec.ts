import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { HTML_LINK_FROM_FRAME, HTML_LINK_FROM_HOST } from "../../../common/htmlLinkMessage";
import FilesPane from "../../../src/components/FilesPane.vue";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import { oneFile } from "./filesPaneFixture";

const fakeEditor = fakeCmEditor("text");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

const FILES = ["page.html", "README.md", "table.csv"];
const HREF = "https://example.com/";
const HELLO = { source: HTML_LINK_FROM_FRAME, kind: "hello" };
const OPEN = { source: HTML_LINK_FROM_FRAME, kind: "open", href: HREF };
const OPENED = [[HREF, "_blank", "noopener,noreferrer"]];

const answerFor = (url: string): object => {
  if (url.includes("/list")) return { entries: FILES.map((name) => ({ name, dir: false, size: 10 })) };
  return url.includes("/text") ? { text: "text", version: "v1" } : { ok: true, version: "v1" };
};

// #4415. An HTML page's external links open from the Files pane's Preview too, and a browser tab stays
// the only thing such a page can ask the pane for (#2269).
describe("the links of an HTML page in the Files pane's Preview", () => {
  let open: ReturnType<typeof vi.fn>;
  let pane: VueWrapper;

  const show = async (name: string) => {
    pane = mount(FilesPane, { props: { cwd: "/proj", initialState: oneFile(name, { expanded: [], showPreview: true }) }, attachTo: document.body });
    await flushPromises();
  };
  const frameWindow = (): Window => {
    const page = pane.find<HTMLIFrameElement>("iframe").element.contentWindow;
    if (!page) throw new Error("the frame has no window");
    return page;
  };
  const post = (data: unknown, source: Window = frameWindow()) => window.dispatchEvent(new MessageEvent("message", { data, source }));
  const answersTo = (data: unknown): unknown[][] => {
    const answer = vi.spyOn(frameWindow(), "postMessage").mockImplementation(() => {});
    post(data);
    return answer.mock.calls;
  };

  beforeEach(() => {
    open = vi.fn();
    vi.stubGlobal("open", open);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => ({ ok: true, json: async () => answerFor(String(input)) })),
    );
    Object.defineProperty(navigator, "userActivation", { value: { isActive: true }, configurable: true });
  });
  afterEach(() => {
    pane.unmount();
    Reflect.deleteProperty(navigator, "userActivation");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("answers the page and opens the link it hands over", async () => {
    await show("page.html");
    expect(answersTo(HELLO)).toEqual([[{ source: HTML_LINK_FROM_HOST }, "*"]]);
    post(OPEN);
    expect(open.mock.calls).toEqual(OPENED);
  });

  it("opens nothing without a gesture, for another window or for another scheme", async () => {
    await show("page.html");
    post(OPEN, window);
    post({ ...OPEN, href: "javascript:alert(1)" });
    Object.defineProperty(navigator, "userActivation", { value: { isActive: false }, configurable: true });
    post(OPEN);
    expect(open).not.toHaveBeenCalled();
  });

  it.each(["README.md", "table.csv"])("neither answers nor opens while %s is in the frame", async (name) => {
    await show(name);
    expect(answersTo(HELLO)).toEqual([]);
    post(OPEN);
    expect(open).not.toHaveBeenCalled();
  });

  it("neither answers nor opens once the page's Preview is closed", async () => {
    await show("page.html");
    await pane
      .findAll("button")
      .find((button) => button.text() === "Edit")
      ?.trigger("click");
    await flushPromises();
    expect(answersTo(HELLO)).toEqual([]);
    post(OPEN);
    expect(open).not.toHaveBeenCalled();
  });

  it("stops listening once the pane is gone", async () => {
    const messageListeners = (calls: unknown[][]) => calls.filter(([type]) => type === "message").map(([, listener]) => listener);
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    await show("page.html");
    const listening = messageListeners(added.mock.calls);
    expect(listening.length).toBeGreaterThan(0);
    pane.unmount();
    expect(messageListeners(removed.mock.calls)).toEqual(expect.arrayContaining(listening));
  });
});
