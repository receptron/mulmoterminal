// @vitest-environment node
//
// The two routes the preview pane asks: "is there an app here?" and "what would publishing it
// show?".
//
// What is pinned is the pair of answers that are NOT errors, because both look like faults from a
// status code and neither is: a directory with no `app.json` (most of them), and a declaration
// that publish would refuse (the author's work in progress, and the whole reason the pane exists).
// A route that 404s the first fills the log with normal operation; one that 500s the second hides
// the problems the author needs to read.
import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import express, { type Express } from "express";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDir } from "../../../support/tempDir";
import { appRequest } from "../../../helpers/appRequest.js";

const preview = vi.hoisted(() => vi.fn());
const pageRead = vi.hoisted(() => vi.fn());

vi.mock("../../../../server/backends/sharedApp/preview.js", () => ({ previewSharedApp: preview }));
vi.mock("../../../../server/backends/sharedApp/previewPage.js", () => ({ previewPage: pageRead }));
// The route resolves `?cwd=` through the workspace guard; here the directories are real temp dirs
// and which paths this server may serve is its own file's subject.
//
// The double ANSWERS on the refusing branch, because the real one does — it is the guard that
// writes the 400/404, and the handler returns without touching `res`. A double that merely
// returned null left the request hanging, which is a test that fails by timing out over a route
// that works. The contract being copied is "null means the response is already sent".
vi.mock("../../../../server/routes/routeParams.js", () => ({
  workspaceForRoute: (cwd: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) => {
    if (typeof cwd === "string" && cwd.length > 0) return cwd;
    res.status(400).json({ error: "no cwd" });
    return null;
  },
}));

let app: Express;
let root = "";

/** The route under test, called the way the pane calls it — through the real handler chain, but
 *  over an in-memory socket rather than a listening one.
 *
 *  This file used to open a real `listen(0)` per call and `fetch` it, which is the exact pattern
 *  `appRequest` exists to replace (see its header, and #1314). It is flaky, not merely slow:
 *  measured at 3 failures in 2000 round trips of this shape, arriving as `other side closed`, as
 *  a non-HTTP response, and once as another server's HTML — a wrong ANSWER, not a timeout (#1729).
 *  Nothing here needs a port: the subject is what the handler writes. */
async function get(url: string): Promise<{ status: number; body: unknown }> {
  const { mountSharedAppPreviewRoutes } = await import("../../../../server/backends/sharedApp/sharedAppPreviewRoutes.js");
  const server = express();
  mountSharedAppPreviewRoutes(server);
  const res = await appRequest(server)(url);
  return { status: res.status, body: await res.json() };
}

/** A POST route, called the way the pane calls it: one JSON body, one answer. */
async function post(route: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const { mountSharedAppPreviewRoutes } = await import("../../../../server/backends/sharedApp/sharedAppPreviewRoutes.js");
  const server = express();
  server.use(express.json());
  mountSharedAppPreviewRoutes(server);
  const res = await appRequest(server)(`/api/shared-app/preview/${route}?cwd=${encodeURIComponent(root)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const postIntent = (body: unknown) => post("intent", body);

const CORRECTION = { page: { id: "desk", audience: "member" }, kind: "correct", cid: "posts", itemId: "hello", values: { title: "again" } };

describe("shared app preview routes", () => {
  beforeAll(() => {
    app = express();
  });

  beforeEach(() => {
    preview.mockReset();
    pageRead.mockReset();
    root = makeTempDir("mt-preview-routes-");
  });

  it("says a directory with no app.json is not an app, rather than 404", async () => {
    const declared = await get(`/api/shared-app/declared?cwd=${encodeURIComponent(root)}`);

    expect(declared.status).toBe(200);
    expect(declared.body).toEqual({ declared: false });
    // And it costs nothing: the projection is never asked for.
    expect(preview).not.toHaveBeenCalled();
  });

  it("does not compute a projection to answer the probe", async () => {
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ aid: "a", name: "n" }));

    const declared = await get(`/api/shared-app/declared?cwd=${encodeURIComponent(root)}`);

    expect(declared.body).toEqual({ declared: true });
    // The reason the probe is its own route: the pane asks it for every directory a cell opens.
    expect(preview).not.toHaveBeenCalled();
  });

  it("answers the preview for a directory with no app without opening a session", async () => {
    const result = await get(`/api/shared-app/preview?cwd=${encodeURIComponent(root)}`);

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ declared: false });
    expect(preview).not.toHaveBeenCalled();
  });

  it("carries a refused declaration back as an ANSWER, not as a failure", async () => {
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ aid: "a", name: "n" }));
    preview.mockResolvedValue({ ok: false, partial: false, problems: ["public.view.path names no file"] });

    const result = await get(`/api/shared-app/preview?cwd=${encodeURIComponent(root)}`);

    // 200, because the author asked what publishing would do and this IS the answer. The pane's
    // whole job is to put these lines in front of them, and it cannot do that from a status code.
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ declared: true, ok: false, problems: ["public.view.path names no file"] });
  });

  it("hands the payload through untouched when there is one", async () => {
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ aid: "a", name: "n" }));
    const wire = {
      aid: "a",
      submit: { bookings: { createFields: ["slot"] } },
      pages: [],
      publicFace: "open",
      fromLiveApp: false,
      generatedForm: false,
      datasets: { "public:public": { bookings: [] } },
      unreadable: [],
      warnings: [],
    };
    // The backend also carries the full published projection and the generated form's inputs.
    preview.mockResolvedValue({ ok: true, config: { read: ["bookings"], enabled: true }, form: { bookings: {} }, ...wire });
    // `submit` is NOT one of the fields held back. The parent in the browser judges every
    // submission against it, and an empty map there refuses everything as `unknown-collection`.

    const result = await get(`/api/shared-app/preview?cwd=${encodeURIComponent(root)}`);

    // Named field by field, so neither of those reaches the browser for nobody to read.
    expect(result.body).toEqual({ declared: true, ok: true, preview: wire });
    expect(preview).toHaveBeenCalledWith(root);
  });

  it("refuses a request that names no directory", async () => {
    const result = await get("/api/shared-app/preview");

    // The guard answered and the handler returned without touching the response.
    expect(preview).not.toHaveBeenCalled();
    expect(result.status).toBe(400);
  });

  // --- what the intent route will read off a request ---------------------------------------------
  //
  // THE THIRD NARROWING OF THE SAME MESSAGE, and the one that had no test. The browser narrows an
  // ask before it posts (`askedIntent`), this route narrows the request, and the package narrows it
  // again before judging (`readIntentMessage`). When `correct` was added, the first and the third
  // learned it and this one did not — so a correction the page sent and the parent would have
  // performed came back `not-an-intent`, from the layer nobody was looking at. Every kind belongs
  // here, or the route is a filter on the vocabulary rather than a check of the shape.

  it("reads a correction, values and all", async () => {
    const result = await postIntent(CORRECTION);

    // Past the narrowing: what comes back is the BACKEND's answer about a directory with no app,
    // not this route's refusal to read the message. `not-an-intent` here would be the bug.
    expect(result.status).toBe(200);
    expect(result.body).not.toEqual({ ok: false, error: "not-an-intent" });
  });

  it("refuses a correction whose values are not all strings", async () => {
    // The rules compare stored values without coercing, so writing the string half of a mixed
    // payload produces a record that differs BY TYPE from the identical-looking one the published
    // page writes. Refused whole rather than trimmed, exactly as a submission is.
    const result = await postIntent({ ...CORRECTION, values: { title: "ok", views: 12 } });

    expect(result.body).toEqual({ ok: false, error: "not-an-intent" });
  });

  it("carries an EMPTY correction through to be refused BY NAME", async () => {
    // The one place this differs from a submission: a page that names no fields is holding a
    // promise, and `nothing-to-correct` is an answer where a dropped message is a dead button.
    const result = await postIntent({ ...CORRECTION, values: {} });

    expect(result.body).not.toEqual({ ok: false, error: "not-an-intent" });
  });

  it("refuses a correction that also names a destination", async () => {
    // A correction names fields, not a `to`. One arriving with both is an ask this host cannot
    // describe — the same line the withdrawal above draws.
    const result = await postIntent({ ...CORRECTION, to: "archived" });

    expect(result.body).toEqual({ ok: false, error: "not-an-intent" });
  });

  // --- what the page route will read off a request -----------------------------------------------
  //
  // The cursor is optional and nothing else is: a first batch names none. A cursor that is present
  // but not a non-empty string is refused here rather than read as "the first batch" — that would
  // hand the page its newest rows again, which it draws as older ones.

  it("passes a page ask through, with and without a cursor", async () => {
    pageRead.mockResolvedValue({ ok: true, rows: [{ id: "m3" }], more: false });

    expect((await post("page", { key: "public:public", cid: "msg-index", after: "m4" })).body).toEqual({ ok: true, rows: [{ id: "m3" }], more: false });
    await post("page", { key: "public:public", cid: "msg-index" });

    expect(pageRead.mock.calls).toEqual([
      [root, { key: "public:public", cid: "msg-index", after: "m4" }],
      [root, { key: "public:public", cid: "msg-index", after: undefined }],
    ]);
  });

  it("refuses a page ask it cannot read, without reading anything", async () => {
    const bad = [{}, { key: "public:public" }, { cid: "msg-index" }, { key: "", cid: "msg-index" }, { key: "public:public", cid: 7 }];
    const badCursor = ["", 7, null, ["m4"]].map((after) => ({ key: "public:public", cid: "msg-index", after }));
    for (const body of [...bad, ...badCursor]) {
      expect((await post("page", body)).body).toEqual({ ok: false });
    }
    expect(pageRead).not.toHaveBeenCalled();
  });

  it("mounts on an express app without touching anything else", async () => {
    const { mountSharedAppPreviewRoutes } = await import("../../../../server/backends/sharedApp/sharedAppPreviewRoutes.js");
    expect(() => mountSharedAppPreviewRoutes(app)).not.toThrow();
  });
});
