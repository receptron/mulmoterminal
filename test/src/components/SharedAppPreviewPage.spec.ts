// THE OLDER ROWS OF A CAPPED INDEX (`view.page`), asked from inside the sandbox.
//
// The page holds the newest N rows its cap allows and asks for the ones after the last it holds.
// What these pin is the pane's half: the collections the parent lets a page name are the ones THE
// PAGE ON SCREEN was offered, the ask reaches the server naming that page, and a read that failed
// is "nobody looked" — never an empty batch, which would tell the page it had reached the end.
import { describe, it, expect, vi, afterEach } from "vitest";
import { until } from "../../helpers/hopUntil";
import { answered, connect, mountPreview } from "../../helpers/previewFrame";

const PAGE = "<h1>Chat</h1>";

const chat = (pages: unknown[] = [{ id: "public", html: PAGE, audience: "public", paged: ["msg-index"] }]) => ({
  declared: true,
  ok: true,
  preview: {
    aid: "aid-1",
    submit: {},
    pages,
    publicFace: "open",
    fromLiveApp: false,
    generatedForm: false,
    datasets: { "public:public": { "msg-index": [] } },
    unreadable: [],
    warnings: [],
  },
});

/** The preview read, and the page route answering `pageAnswer` — recorded, so a test can say what
 *  was asked and that nothing was asked at all. */
const serving = (payload: unknown, pageAnswer: unknown) => {
  const asked: unknown[] = [];
  const fetcher = vi.fn((url: string, init?: { body?: string }) => {
    const toPage = String(url).includes("/api/shared-app/preview/page");
    if (toPage) asked.push(JSON.parse(init?.body ?? "{}"));
    return Promise.resolve({ ok: true, json: () => Promise.resolve(toPage ? pageAnswer : payload) });
  });
  vi.stubGlobal("fetch", fetcher);
  return asked;
};

const ask = (over: Record<string, unknown> = {}) => ({ type: "mc-public-view:page", requestId: "r-page", cid: "msg-index", ...over });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("asking for the older rows of a capped index", () => {
  it("asks the server for the page on screen, from the cursor, and answers with the batch", async () => {
    const asked = serving(chat(), { ok: true, rows: [{ id: "m3", text: "older" }], more: true });
    const { port, answers } = await connect(await mountPreview());

    port.postMessage(ask({ after: "m4" }));
    await until(answered(answers, "r-page"), "an answer for r-page");

    expect(answers).toContainEqual({ type: "mc-public-view:pageResult", requestId: "r-page", known: true, rows: [{ id: "m3", text: "older" }], more: true });
    expect(asked).toEqual([{ key: "public:public", cid: "msg-index", after: "m4" }]);
  });

  it("asks for the first batch without a cursor", async () => {
    const asked = serving(chat(), { ok: true, rows: [], more: false });
    const { port, answers } = await connect(await mountPreview());

    port.postMessage(ask());
    await until(answered(answers, "r-page"), "an answer for r-page");

    expect(asked).toEqual([{ key: "public:public", cid: "msg-index" }]);
  });

  it("refuses a collection the page on screen was not offered, without asking the server", async () => {
    const asked = serving(chat([{ id: "public", html: PAGE, audience: "public" }]), { ok: true, rows: [{ id: "x" }], more: false });
    const { port, answers } = await connect(await mountPreview());

    port.postMessage(ask());
    await until(answered(answers, "r-page"), "an answer for r-page");

    expect(answers).toContainEqual({ type: "mc-public-view:pageResult", requestId: "r-page", known: false, rows: [], more: false });
    expect(asked).toEqual([]);
  });

  it("says nobody looked when the server could not read, rather than that the list has ended", async () => {
    serving(chat(), { ok: false });
    const { port, answers } = await connect(await mountPreview());

    port.postMessage(ask({ after: "gone" }));
    await until(answered(answers, "r-page"), "an answer for r-page");

    expect(answers).toContainEqual({ type: "mc-public-view:pageResult", requestId: "r-page", known: false, rows: [], more: false });
  });
});
