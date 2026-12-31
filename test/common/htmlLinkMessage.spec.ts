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

/** What the browser is left to do with a click: follow the link in the named target, or nothing. */
type BrowserAction = { target: string | null } | "nothing";

const linkOf = (target: Element): Element => target.closest("a, area") ?? target;

/** Clicks `#target`, and waits until the reporter has decided. */
const click = async (window: PageWindow, init: object = {}): Promise<BrowserAction> => {
  const target = window.document.querySelector("#target");
  if (!target) throw new Error("the page has no #target");
  const follows = target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, composed: true, ...init }));
  const action: BrowserAction = follows ? { target: linkOf(target).getAttribute("target") } : "nothing";
  await new Promise((resolve) => window.setTimeout(resolve, 0));
  return action;
};

const LINK = `<a id="target" href="${HREF}">x</a>`;

describe("the link reporter", () => {
  it.each([
    ["a new-tab link", `<a id="target" target="_blank" href="${HREF}">x</a>`],
    ["a link with no target", LINK],
    ["a link to a named target", `<a id="target" target="_self" href="${HREF}">x</a>`],
    ["an element inside the link", `<a href="${HREF}"><b id="target">x</b></a>`],
    ["an href with spaces around it", `<a id="target" href=" ${HREF} ">x</a>`],
    ["an image map's area", `<map><area id="target" href="${HREF}"></map>`],
    ["an SVG link", `<svg><a href="${HREF}"><text id="target">x</text></a></svg>`],
    ["an SVG link written with xlink", `<svg><a xlink:href="${HREF}"><text id="target">x</text></a></svg>`],
    ["a link whose click a row above it stops", `<div onclick="event.stopPropagation()">${LINK}</div>`],
    ["a link whose click a row above it stops the old way", `<div onclick="event.cancelBubble = true">${LINK}</div>`],
    [
      "a link in a dialog that stops clicks on their way in",
      `<div id="d">${LINK}</div><script>d.addEventListener("click", (e) => e.stopPropagation(), true)</script>`,
    ],
    [
      "a link in a dialog that stops them the old way",
      `<div id="d">${LINK}</div><script>d.addEventListener("click", (e) => { e.cancelBubble = true; }, true)</script>`,
    ],
    ["a link whose own handler stops the click at once", `<a id="target" href="${HREF}" onclick="event.stopImmediatePropagation()">x</a>`],
    ["a link whose handler clicks something else", `${LINK}<b id="b">b</b><script>target.onclick = () => b.click()</script>`],
    [
      "a link that the page clicks a button for on the window",
      `${LINK}<b id="b">b</b><script>addEventListener("click", (e) => e.target === target && b.click())</script>`,
    ],
  ])("hands over %s, and leaves the browser a target it cannot open", async (_name, body) => {
    const page = await framedPage(body);
    const target = page.window.document.querySelector("#target");
    const written = target && linkOf(target).getAttribute("target");
    expect(await click(page.window)).toEqual({ target: "_blank" });
    expect(page.posted()).toEqual([HELLO, OPEN]);
    expect(target && linkOf(target).getAttribute("target")).toBe(written);
  });

  it("hands over a link inside a component's shadow root", async () => {
    const page = await framedPage('<div id="host"></div>');
    const root = page.window.document.querySelector("#host")?.attachShadow({ mode: "open" });
    if (!root) throw new Error("the page has no #host");
    root.innerHTML = LINK;
    root.querySelector("a")?.dispatchEvent(new page.window.MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
    await vi.waitFor(() => expect(page.posted()).toEqual([HELLO, OPEN]));
  });

  it.each([
    ["an anchor", '<a id="target" href="#top">x</a>'],
    ["a relative link", '<a id="target" href="other.html">x</a>'],
    ["another scheme", '<a id="target" href="mailto:a@example.com">x</a>'],
    ["an anchor with no href", '<a id="target">x</a>'],
    ["no link", '<b id="target">x</b>'],
  ])("leaves %s alone", async (_name, body) => {
    const page = await framedPage(body);
    expect(await click(page.window)).toEqual({ target: null });
    expect(page.posted()).toEqual([HELLO]);
  });

  // The browser opens these itself, sandbox or not.
  it.each(["metaKey", "ctrlKey", "shiftKey", "altKey"])("leaves a click with %s to the browser", async (key) => {
    const page = await framedPage(LINK);
    expect(await click(page.window, { [key]: true })).toEqual({ target: null });
    expect(page.posted()).toEqual([HELLO]);
  });

  const CANCEL = "addEventListener('click', (event) => event.preventDefault())";
  it.each([
    ["on the link", `<a id="target" href="${HREF}" onclick="event.preventDefault()">x</a>`],
    ["on the link, by returning false", `<a id="target" href="${HREF}" onclick="return false">x</a>`],
    ["on the link, after stopping the click", `<a id="target" href="${HREF}" onclick="event.stopPropagation(); event.preventDefault()">x</a>`],
    ["on the link, stopping the click there", `<a id="target" href="${HREF}" onclick="event.preventDefault(); event.stopPropagation()">x</a>`],
    ["on the window, while the page loads", `${LINK}<script>addEventListener('DOMContentLoaded', () => ${CANCEL})</script>`],
    ["on the window, after the page loaded", `${LINK}<script>addEventListener('load', () => ${CANCEL})</script>`],
  ])("leaves a link the page handles %s to the page", async (_name, body) => {
    const page = await framedPage(body);
    expect(await click(page.window)).toBe("nothing");
    expect(page.posted()).toEqual([HELLO]);
  });

  it("lets the page's handlers see the target as written, on the link and on the window", async () => {
    const see = "document.body.dataset.seen = (document.body.dataset.seen ?? '') + target.target + ';'";
    const nested = `<b id="b">b</b>`;
    const page = await framedPage(
      `<a id="target" target="_self" href="${HREF}">x</a>${nested}<script>target.onclick = () => { b.click(); ${see}; }; addEventListener("click", (e) => { if (e.target === target) ${see}; })</script>`,
    );
    await click(page.window);
    expect(page.window.document.body.getAttribute("data-seen")).toBe("_self;_self;");
    expect(page.posted()).toEqual([HELLO, OPEN]);
  });

  it.each(["event.preventDefault()", "event.stopPropagation(); event.preventDefault()"])("keeps a target the page writes after %s", async (handled) => {
    const page = await framedPage(`<a id="target" href="${HREF}" onclick="${handled}; this.target = 'details'">x</a>`);
    await click(page.window);
    expect(page.window.document.querySelector("#target")?.getAttribute("target")).toBe("details");
    expect(page.posted()).toEqual([HELLO]);
  });

  it.each([
    ["adds a query to it", HREF, "this.href += '?format=csv'"],
    ["writes it only then", "#", `this.href = '${HREF}?format=csv'`],
    ["adds a query after stopping the click", HREF, "event.stopPropagation(); this.href += '?format=csv'"],
    ["writes it only after stopping the click", "#", `event.stopPropagation(); this.href = '${HREF}?format=csv'`],
    ["writes it only after stopping the click the old way", "#", `event.cancelBubble = true; this.href = '${HREF}?format=csv'`],
  ])("hands over the destination as the click left it, when the page %s", async (_name, href, handler) => {
    const page = await framedPage(`<a id="target" href="${href}" onclick="${handler}">x</a>`);
    expect(await click(page.window)).toEqual({ target: "_blank" });
    expect(page.posted()).toEqual([HELLO, { ...OPEN, href: `${HREF}?format=csv` }]);
  });

  it("leaves a link the page points back into itself after stopping the click", async () => {
    const page = await framedPage(`<a id="target" href="${HREF}" onclick="event.stopPropagation(); this.href = '#details'">x</a>`);
    expect(await click(page.window)).toEqual({ target: null });
    expect(page.posted()).toEqual([HELLO]);
  });

  it("works in a page whose own names hide the browser's", async () => {
    const names = "const parent = document.body, addEventListener = null, setTimeout = null, host = null;";
    const page = await framedPage(`${LINK}<script>${names}</script>`);
    await click(page.window);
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
    const page = await framedPage(LINK);
    await click(page.window);
    await click(page.window);
    expect(page.posted()).toEqual([HELLO, OPEN, OPEN]);
  });

  it("leaves links alone under a card that does not answer", async () => {
    const page = await framedPage(LINK, "silent");
    tell(page.window, ANSWER, page.window);
    tell(page.window, { source: "other" }, page.window.parent);
    expect(await click(page.window)).toEqual({ target: null });
    expect(page.posted()).toEqual([HELLO]);
  });

  it("does nothing in a tab of its own", async () => {
    const { window } = new JSDOM(`${LINK}${HTML_LINK_REPORTER_TAG}`, { runScripts: "dangerously" });
    const heard = vi.fn();
    window.addEventListener("message", heard);
    expect(await click(window)).toEqual({ target: null });
    expect(heard).not.toHaveBeenCalled();
  });
});
