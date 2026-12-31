import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { HTML_LINK_FROM_FRAME } from "../../../common/htmlLinkMessage";
import { withHtmlLinks } from "../../../src/components/presentHtmlView";

const View = defineComponent({ props: { name: { type: String, default: "" } }, setup: (props) => () => h("div", [h("p", props.name), h("iframe")]) });
const HREF = "https://example.com/";

let card: VueWrapper;
let open: ReturnType<typeof vi.fn>;

const setGesture = (isActive: boolean) => vi.stubGlobal("navigator", { userActivation: { isActive } });
const frameWindow = () => card.find("iframe").element.contentWindow;
const post = (data: unknown, source: Window | null = frameWindow()) => window.dispatchEvent(new MessageEvent("message", { data, source }));

beforeEach(() => {
  open = vi.fn();
  vi.stubGlobal("open", open);
  setGesture(true);
  card = mount(withHtmlLinks(View), { props: { name: "page" }, attachTo: document.body });
});

afterEach(() => {
  card.unmount();
  vi.unstubAllGlobals();
});

describe("withHtmlLinks", () => {
  it("passes the card's props to the view", () => {
    expect(card.text()).toBe("page");
  });

  it("opens a link its own frame posted, cut off from the app", () => {
    post({ source: HTML_LINK_FROM_FRAME, href: HREF });
    expect(open.mock.calls).toEqual([[HREF, "_blank", "noopener,noreferrer"]]);
  });

  it("opens nothing without a user's gesture", () => {
    setGesture(false);
    post({ source: HTML_LINK_FROM_FRAME, href: HREF });
    expect(open).not.toHaveBeenCalled();
  });

  it("opens nothing for another window, another scheme or another message", () => {
    post({ source: HTML_LINK_FROM_FRAME, href: HREF }, window);
    post({ source: HTML_LINK_FROM_FRAME, href: "javascript:alert(1)" });
    post({ source: "other", href: HREF });
    expect(open).not.toHaveBeenCalled();
  });

  it("stops listening once the card is gone", () => {
    const gone = frameWindow();
    card.unmount();
    post({ source: HTML_LINK_FROM_FRAME, href: HREF }, gone);
    expect(open).not.toHaveBeenCalled();
  });
});
