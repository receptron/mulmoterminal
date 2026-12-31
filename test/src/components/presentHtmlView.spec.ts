import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import { HTML_LINK_FROM_FRAME, HTML_LINK_FROM_HOST } from "../../../common/htmlLinkMessage";
import PluginFrame from "../../../src/components/PluginFrame.vue";
import { withHtmlLinks } from "../../../src/components/presentHtmlView";
import { getPlugin } from "../../../src/plugins-registry";

const View = defineComponent({
  props: { name: { type: String, default: "" }, page: { type: String, default: "" } },
  setup:
    (props, { slots }) =>
    () =>
      h("div", [h("p", props.name), slots.default?.(), h("iframe", { key: props.page })]),
});
const HREF = "https://example.com/";
const HELLO = { source: HTML_LINK_FROM_FRAME, kind: "hello" };
const OPEN = { source: HTML_LINK_FROM_FRAME, kind: "open", href: HREF };
const OPENED = [[HREF, "_blank", "noopener,noreferrer"]];

let open: ReturnType<typeof vi.fn>;

const setNavigator = (navigator: object) => vi.stubGlobal("navigator", navigator);
const post = (data: unknown, source: Window | null) => window.dispatchEvent(new MessageEvent("message", { data, source }));

beforeEach(() => {
  open = vi.fn();
  vi.stubGlobal("open", open);
  setNavigator({ userActivation: { isActive: true } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("withHtmlLinks", () => {
  let card: VueWrapper;
  const frameWindow = () => card.find("iframe").element.contentWindow;

  beforeEach(() => {
    card = mount(withHtmlLinks(View), { props: { name: "page" }, slots: { default: () => " slot" }, attachTo: document.body });
  });
  afterEach(() => card.unmount());

  const answersTo = (data: unknown): unknown[][] => {
    const page = frameWindow();
    if (!page) throw new Error("the frame has no window");
    const answer = vi.spyOn(page, "postMessage").mockImplementation(() => {});
    post(data, page);
    return answer.mock.calls;
  };

  it("passes the card's props and slots to the view", () => {
    expect(card.text()).toBe("page slot");
  });

  it("answers its page's hello, before the user has done anything", () => {
    setNavigator({ userActivation: { isActive: false } });
    expect(answersTo(HELLO)).toEqual([[{ source: HTML_LINK_FROM_HOST }, "*"]]);
    expect(open).not.toHaveBeenCalled();
  });

  it("opens a link its own frame posted, cut off from the app", () => {
    expect(answersTo(OPEN)).toEqual([]);
    expect(open.mock.calls).toEqual(OPENED);
  });

  it("opens nothing without a user's gesture", () => {
    setNavigator({ userActivation: { isActive: false } });
    post(OPEN, frameWindow());
    expect(open).not.toHaveBeenCalled();
  });

  it("neither answers nor opens in a browser that cannot tell a gesture", () => {
    setNavigator({});
    expect(answersTo(HELLO)).toEqual([]);
    post(OPEN, frameWindow());
    expect(open).not.toHaveBeenCalled();
  });

  it("opens nothing for another window, another scheme or another message", () => {
    post(OPEN, window);
    post({ ...OPEN, href: "javascript:alert(1)" }, frameWindow());
    post({ ...OPEN, source: "other" }, frameWindow());
    expect(open).not.toHaveBeenCalled();
  });

  it("hears the frame that replaced the first, and not the first", async () => {
    const first = frameWindow();
    await card.setProps({ page: "next" });
    post(OPEN, first);
    expect(open).not.toHaveBeenCalled();
    post(OPEN, frameWindow());
    expect(open.mock.calls).toEqual(OPENED);
  });

  it("stops listening once the card is gone", () => {
    const removal = vi.spyOn(window, "removeEventListener");
    card.unmount();
    expect(removal.mock.calls.filter(([type]) => type === "message")).toHaveLength(1);
  });
});

describe("the registered presentHtml card", () => {
  it("opens a link its page posted, from inside the card's Shadow DOM", async () => {
    const plugin = getPlugin("presentHtml");
    if (!plugin) throw new Error("presentHtml is not registered");
    const selectedResult = { uuid: "u1", toolName: "presentHtml", message: "", data: { title: "t", filePath: "artifacts/html/page.html" } };
    const card = mount(PluginFrame, { slots: { default: () => h(plugin.viewComponent, { selectedResult }) }, attachTo: document.body });
    await nextTick();
    const host = card.element instanceof HTMLElement ? card.element : null;
    const frame = host?.shadowRoot?.querySelector<HTMLIFrameElement>('[data-testid="present-html-iframe"]');
    if (!frame) throw new Error("the card has no frame");
    post(OPEN, frame.contentWindow);
    expect(open.mock.calls).toEqual(OPENED);
    card.unmount();
  });
});
