// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { JSDOM } from "jsdom";
import { HTML_LINK_FROM_FRAME, HTML_LINK_REPORTER_TAG, htmlLinkHref } from "../../common/htmlLinkMessage";

describe("htmlLinkHref", () => {
  it.each(["https://example.com/", "http://example.com/a?b=c#d"])("reads %s", (href) => {
    expect(htmlLinkHref({ source: HTML_LINK_FROM_FRAME, href })).toBe(href);
  });

  it.each(["javascript:alert(1)", "file:///etc/hosts", "data:text/html,x", "/relative", "", 1, null, undefined])("refuses the href %j", (href) => {
    expect(htmlLinkHref({ source: HTML_LINK_FROM_FRAME, href })).toBeNull();
  });

  it.each([null, undefined, "https://example.com/", [], {}, { href: "https://example.com/" }, { source: "other", href: "https://example.com/" }])(
    "ignores the message %j",
    (data) => {
      expect(htmlLinkHref(data)).toBeNull();
    },
  );
});

/** The page as served, in a frame whose host is `postMessage`; or in a tab of its own without one. */
const openPage = (body: string, postMessage?: (message: unknown, target: string) => void) =>
  new JSDOM(body + HTML_LINK_REPORTER_TAG, {
    runScripts: "dangerously",
    beforeParse: (window) => {
      if (postMessage) Object.defineProperty(window, "parent", { value: { postMessage } });
    },
  }).window;

/** Clicks `#target`; whether the browser was left to follow the link. */
const click = (window: ReturnType<typeof openPage>): boolean => {
  const target = window.document.querySelector("#target");
  if (!target) throw new Error("the page has no #target");
  let followed = false;
  // Added after the reporter's, so it sees its verdict; and stops jsdom from trying to navigate.
  window.addEventListener("click", (event) => {
    followed = !event.defaultPrevented;
    event.preventDefault();
  });
  target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
  return followed;
};

describe("the link reporter", () => {
  it.each([
    ["a new-tab link", '<a id="target" target="_blank" href="https://example.com/">x</a>'],
    ["a link with no target", '<a id="target" href="https://example.com/">x</a>'],
    ["an element inside the link", '<a href="https://example.com/"><b id="target">x</b></a>'],
    ["an href with spaces around it", '<a id="target" href=" https://example.com/ ">x</a>'],
  ])("posts %s instead of following it", (_name, body) => {
    const post = vi.fn();
    expect(click(openPage(body, post))).toBe(false);
    expect(post.mock.calls).toEqual([[{ source: HTML_LINK_FROM_FRAME, href: "https://example.com/" }, "*"]]);
  });

  it.each([
    ["an anchor", '<a id="target" href="#top">x</a>'],
    ["a relative link", '<a id="target" href="other.html">x</a>'],
    ["another scheme", '<a id="target" href="mailto:a@example.com">x</a>'],
    ["no link", '<b id="target">x</b>'],
  ])("leaves %s alone", (_name, body) => {
    const post = vi.fn();
    expect(click(openPage(body, post))).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it("leaves a link the page handles itself to the page", () => {
    const post = vi.fn();
    click(openPage('<a id="target" href="https://example.com/" onclick="event.preventDefault()">x</a>', post));
    expect(post).not.toHaveBeenCalled();
  });

  it("leaves links alone in a tab of its own", () => {
    expect(click(openPage('<a id="target" href="https://example.com/">x</a>'))).toBe(true);
  });
});
