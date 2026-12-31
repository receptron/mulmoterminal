// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { JSDOM } from "jsdom";
import { HTML_LINK_FROM_FRAME, HTML_LINK_FROM_HOST, HTML_LINK_REPORTER_TAG, htmlLinkMessage } from "../../common/htmlLinkMessage";

const HREF = "https://example.com/";

describe("htmlLinkMessage", () => {
  it("reads the page's hello", () => {
    expect(htmlLinkMessage({ source: HTML_LINK_FROM_FRAME, kind: "hello" })).toEqual({ kind: "hello" });
  });

  it.each([HREF, "http://example.com/a?b=c#d"])("reads a link to %s", (href) => {
    expect(htmlLinkMessage({ source: HTML_LINK_FROM_FRAME, kind: "open", href })).toEqual({ kind: "open", href });
  });

  it.each(["javascript:alert(1)", "file:///etc/hosts", "data:text/html,x", "/relative", "", 1, null, undefined])("refuses a link to %j", (href) => {
    expect(htmlLinkMessage({ source: HTML_LINK_FROM_FRAME, kind: "open", href })).toBeNull();
  });

  it.each([null, undefined, HREF, [], {}, { kind: "hello" }, { source: "other", kind: "open", href: HREF }, { source: HTML_LINK_FROM_FRAME, href: HREF }])(
    "ignores the message %j",
    (data) => {
      expect(htmlLinkMessage(data)).toBeNull();
    },
  );
});

type PageWindow = JSDOM["window"];

interface Page {
  window: PageWindow;
  posted: () => unknown[];
}

const ANSWER = { source: HTML_LINK_FROM_HOST };
const HELLO = { source: HTML_LINK_FROM_FRAME, kind: "hello" };
const OPEN = { source: HTML_LINK_FROM_FRAME, kind: "open", href: HREF };

const tell = (window: PageWindow, data: unknown, source: unknown): void => {
  const event = new window.Event("message");
  Object.defineProperties(event, { data: { value: data }, source: { value: source } });
  window.dispatchEvent(event);
};

/** The page as served, loaded in a frame; its card answers unless `card` is "silent". */
const framedPage = async (body: string, card: "answers" | "silent" = "answers"): Promise<Page> => {
  const postMessage = vi.fn();
  const host = { postMessage };
  const { window } = new JSDOM(body + HTML_LINK_REPORTER_TAG, {
    runScripts: "dangerously",
    beforeParse: (page) => {
      Object.defineProperty(page, "parent", { value: host });
    },
  });
  if (card === "answers") tell(window, ANSWER, host);
  await vi.waitFor(() => expect(window.document.readyState).toBe("complete"));
  return { window, posted: () => postMessage.mock.calls.map(([message]) => message) };
};

/** Clicks `#target`; whether the browser was left to follow the link. */
const click = (window: PageWindow): boolean => {
  const target = window.document.querySelector("#target");
  if (!target) throw new Error("the page has no #target");
  return target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
};

describe("the link reporter", () => {
  it.each([
    ["a new-tab link", `<a id="target" target="_blank" href="${HREF}">x</a>`],
    ["a link with no target", `<a id="target" href="${HREF}">x</a>`],
    ["an element inside the link", `<a href="${HREF}"><b id="target">x</b></a>`],
    ["an href with spaces around it", `<a id="target" href=" ${HREF} ">x</a>`],
    ["an image map's area", `<map><area id="target" href="${HREF}"></map>`],
    ["an SVG link", `<svg><a href="${HREF}"><text id="target">x</text></a></svg>`],
    ["an SVG link written with xlink", `<svg><a xlink:href="${HREF}"><text id="target">x</text></a></svg>`],
  ])("hands over %s instead of following it", async (_name, body) => {
    const page = await framedPage(body);
    expect(click(page.window)).toBe(false);
    expect(page.posted()).toEqual([HELLO, OPEN]);
  });

  it.each([
    ["an anchor", '<a id="target" href="#top">x</a>'],
    ["a relative link", '<a id="target" href="other.html">x</a>'],
    ["another scheme", '<a id="target" href="mailto:a@example.com">x</a>'],
    ["an anchor with no href", '<a id="target">x</a>'],
    ["no link", '<b id="target">x</b>'],
  ])("leaves %s alone", async (_name, body) => {
    const page = await framedPage(body);
    expect(click(page.window)).toBe(true);
    expect(page.posted()).toEqual([HELLO]);
  });

  const CANCEL = "addEventListener('click', (event) => event.preventDefault())";
  it.each([
    ["on the link", `<a id="target" href="${HREF}" onclick="event.preventDefault()">x</a>`],
    ["on the window, while the page loads", `<a id="target" href="${HREF}">x</a><script>addEventListener('DOMContentLoaded', () => ${CANCEL})</script>`],
    ["on the window, after the page loaded", `<a id="target" href="${HREF}">x</a><script>addEventListener('load', () => ${CANCEL})</script>`],
  ])("leaves a link the page handles %s to the page", async (_name, body) => {
    const page = await framedPage(body);
    click(page.window);
    click(page.window);
    expect(page.posted()).toEqual([HELLO]);
  });

  it("leaves a link to a handler the page added after an earlier click", async () => {
    const page = await framedPage(`<a id="target" href="${HREF}">x</a>`);
    click(page.window);
    page.window.addEventListener("click", (event) => event.preventDefault());
    click(page.window);
    expect(page.posted()).toEqual([HELLO, OPEN]);
  });

  it("works in a page whose own names hide the browser's", async () => {
    const names = "const parent = document.body, Element = null, addEventListener = null, removeEventListener = null, host = null;";
    const page = await framedPage(`<a id="target" href="${HREF}">x</a><script>${names}</script>`);
    expect(click(page.window)).toBe(false);
    expect(page.posted()).toEqual([HELLO, OPEN]);
  });

  it("reaches the host from a page that replaced window.parent", async () => {
    const { window } = new JSDOM("<iframe></iframe>", { runScripts: "dangerously" });
    const heard: unknown[] = [];
    window.addEventListener("message", (event) => heard.push(event.data));
    const frame = window.document.querySelector("iframe");
    frame?.contentWindow?.document.write(`<script>var parent = document.body;</script>${HTML_LINK_REPORTER_TAG}`);
    await vi.waitFor(() => expect(heard).toEqual([HELLO]));
  });

  it("leaves the page's last element last", async () => {
    const page = await framedPage("<!doctype html><html><body><main>x</main></body></html>");
    expect(page.window.document.body.lastElementChild?.tagName).toBe("MAIN");
    expect(page.window.document.querySelector("script")).toBeNull();
  });

  it("hands over each click once", async () => {
    const page = await framedPage(`<a id="target" href="${HREF}">x</a>`);
    click(page.window);
    click(page.window);
    expect(page.posted()).toEqual([HELLO, OPEN, OPEN]);
  });

  it("leaves links alone under a card that does not answer", async () => {
    const page = await framedPage(`<a id="target" href="${HREF}">x</a>`, "silent");
    tell(page.window, ANSWER, page.window);
    tell(page.window, { source: "other" }, page.window.parent);
    expect(click(page.window)).toBe(true);
    expect(page.posted()).toEqual([HELLO]);
  });

  it("does nothing in a tab of its own", async () => {
    const { window } = new JSDOM(`<a id="target" href="${HREF}">x</a>${HTML_LINK_REPORTER_TAG}`, { runScripts: "dangerously" });
    const heard = vi.fn();
    window.addEventListener("message", heard);
    expect(click(window)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(heard).not.toHaveBeenCalled();
  });
});
