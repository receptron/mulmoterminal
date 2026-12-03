// The pane's half of `view.page`: what the parent is told it may let a page name, and how the
// server's answer is read. Every failure is a REJECTION, which the parent answers `known: false` —
// an empty batch instead would tell the page its list had ended.
import { describe, it, expect, vi, afterEach } from "vitest";
import { ref } from "vue";
import { pagedConfig, previewPageRows, previewReadPorts } from "../../../src/utils/sharedAppPreviewPage";
import type { PreviewPage } from "../../../common/sharedAppPreview";

const FRONT: PreviewPage = { id: "public", html: "", audience: "public", paged: ["msg-index"] };

const answering = (body: unknown) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(body) }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what the parent may let a page name", () => {
  it("is the page on screen's collections, and nothing at all for a page without any", () => {
    expect(pagedConfig(FRONT)).toEqual({ paged: ["msg-index"] });
    expect(pagedConfig({ id: "desk", html: "", audience: "member" })).toEqual({});
    expect(pagedConfig(null)).toEqual({});
  });
});

describe("reading the server's answer", () => {
  it("hands back the rows that are records, and `more` only when it is true", async () => {
    answering({ ok: true, rows: [{ id: "m3" }, "junk", null], more: "yes" });
    expect(await previewPageRows("/page", FRONT, { requestId: "r", cid: "msg-index" })).toEqual({ rows: [{ id: "m3" }], more: false });
  });

  it("rejects a refusal or an answer it cannot read, rather than resolving an empty batch", async () => {
    for (const body of [{ ok: false }, { ok: false, rows: [] }, { ok: true }, { ok: true, rows: "m3" }, "nope", null]) {
      answering(body);
      await expect(previewPageRows("/page", FRONT, { requestId: "r", cid: "msg-index" })).rejects.toThrow("msg-index");
    }
  });

  it("rejects with no page on screen, without asking anything", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(previewPageRows("/page", null, { requestId: "r", cid: "msg-index" })).rejects.toThrow("msg-index");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("the pane's read ports", () => {
  it("pages the page on screen WHEN ASKED, and sends each read to its own route", async () => {
    const urls: string[] = [];
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: { body?: string }) => {
        urls.push(url);
        bodies.push(JSON.parse(init?.body ?? "{}"));
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, rows: [], more: false, found: false }) });
      }),
    );
    const onScreen = ref<PreviewPage | null>({ id: "public", html: "", audience: "public" });
    const ports = previewReadPorts((path) => `/api/shared-app/preview/${path}`, onScreen);
    // The page changes under the parent after the ports were built; the ask goes out under the new one.
    onScreen.value = { id: "desk", html: "", audience: "member" };
    await ports.page({ requestId: "r", cid: "msg-index" });
    await ports.lookup({ requestId: "r2", cid: "votes", key: "q1" });
    expect(urls).toEqual(["/api/shared-app/preview/page", "/api/shared-app/preview/lookup"]);
    expect(bodies[0]).toEqual({ key: "member:desk", cid: "msg-index" });
  });
});
