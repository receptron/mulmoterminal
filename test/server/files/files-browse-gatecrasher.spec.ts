// @vitest-environment node
// #3933. The gatecrasher policy route: the opened policy.json, the two documents beside it read under
// the same containment, and the Preview drawn from all three.
import { describe, it, expect, afterEach } from "vitest";
import { makeTempDir } from "../../support/tempDir.js";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { mountFilesBrowseRoutes } from "../../../server/files/files-browse";
import { readSibling } from "../../../server/files/gatecrasherSiblings";

const MODEL = {
  version: 1,
  app: { name: "shop", description: "a shop" },
  roles: [{ id: "customer", description: "buys", identifiedBy: "session" }],
  entities: [{ id: "order", store: "postgres:orders", owner: "customer_id" }],
};
const SURFACE = {
  version: 1,
  include: ["src/**"],
  entries: [
    {
      id: "GET /orders/:id",
      kind: "http",
      name: "read",
      locations: [{ file: "src/orders.ts" }],
      auth: "session",
      operations: [{ entity: "order", action: "read" }],
    },
  ],
};
const POLICY = { version: 1, actions: ["read"], rules: [{ role: "customer", entity: "order", action: "read", decision: "allow" }] };

const made: string[] = [];
afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const project = (siblings: Record<string, string>): string => {
  const dir = makeTempDir("mt-files-gatecrasher-");
  made.push(dir);
  mkdirSync(path.join(dir, "app", ".gatecrasher"), { recursive: true });
  writeFileSync(path.join(dir, "app", ".gatecrasher", "policy.json"), JSON.stringify(POLICY));
  Object.entries(siblings).forEach(([name, body]) => writeFileSync(path.join(dir, "app", ".gatecrasher", name), body));
  return dir;
};

const get = (dir: string, extra = "", headers: Record<string, string> = {}) => {
  const app = express();
  mountFilesBrowseRoutes(app, { defaultCwd: dir, backupRoot: path.join(dir, ".backups") });
  return routeCall(app)(`/api/files/browse/gatecrasher?cwd=${encodeURIComponent(dir)}&path=app/.gatecrasher/policy.json${extra}`, { headers });
};

const BOTH = { "model.json": JSON.stringify(MODEL), "surface.json": JSON.stringify(SURFACE) };

describe("GET /api/files/browse/gatecrasher", () => {
  it("reads the documents beside the policy and draws the table under the bare sandbox", async () => {
    const res = await get(project(BOTH), "&embed=1");
    expect(res.status).toBe(200);
    expect(res.headers["content-security-policy"]).toBe("sandbox");
    expect(res.text).toContain("<h1>Access policy: shop</h1>");
    expect(res.text).toContain('<tr><td>read</td><td class="mark d-allow">allow</td></tr>');
    expect(res.text).not.toContain("<script");
  });

  it("says which sibling is missing and still answers 200", async () => {
    const res = await get(project({ "model.json": JSON.stringify(MODEL) }), "&embed=1");
    expect(res.status).toBe(200);
    expect(res.text).toContain("surface.json is not in this folder.");
    expect(res.text).not.toContain("<table>");
  });

  it("does not read a sibling that is a link out of the base", async () => {
    const outside = makeTempDir("mt-files-gatecrasher-outside-");
    made.push(outside);
    writeFileSync(path.join(outside, "surface.json"), JSON.stringify(SURFACE));
    const dir = project({ "model.json": JSON.stringify(MODEL) });
    symlinkSync(path.join(outside, "surface.json"), path.join(dir, "app", ".gatecrasher", "surface.json"));
    const res = await get(dir, "&embed=1");
    expect(res.text).toContain("surface.json could not be read.");
    expect(res.text).not.toContain("<table>");
  });

  // Read where the link really leads, as the opened file is: a link that stays inside the base is fine.
  it("reads a sibling that is a link to a file elsewhere in the base", async () => {
    const dir = project({ "model.json": JSON.stringify(MODEL) });
    writeFileSync(path.join(dir, "surface.json"), JSON.stringify(SURFACE));
    symlinkSync(path.join(dir, "surface.json"), path.join(dir, "app", ".gatecrasher", "surface.json"));
    expect((await get(dir, "&embed=1")).text).toContain('<tr><td>read</td><td class="mark d-allow">allow</td></tr>');
  });

  it("does not read a sibling that is a folder", async () => {
    const dir = project({ "model.json": JSON.stringify(MODEL) });
    mkdirSync(path.join(dir, "app", ".gatecrasher", "surface.json"));
    expect((await get(dir, "&embed=1")).text).toContain("surface.json could not be read.");
  });

  it("speaks the request's language, and gives the tab its toolbar", async () => {
    const res = await get(project(BOTH), "", { "Accept-Language": "ja" });
    expect(res.text).toContain("<h1>アクセス方針: shop</h1>");
    expect(res.text).toContain('<button type="button" data-show="rendered" aria-pressed="true">方針</button>');
    expect(res.headers["content-security-policy"]).toMatch(/^sandbox allow-scripts; script-src 'nonce-[A-Za-z0-9_-]+'$/);
  });
});

describe("readSibling", () => {
  const SMALL_LIMIT_BYTES = 4;

  it("refuses a sibling over the size limit, and reads one at it", () => {
    const dir = project({ "model.json": "1234", "surface.json": "12345" });
    const doc = { base: dir, dirRel: "app/.gatecrasher" };
    expect(readSibling(doc, "model.json", SMALL_LIMIT_BYTES)).toEqual({ kind: "text", text: "1234" });
    expect(readSibling(doc, "surface.json", SMALL_LIMIT_BYTES)).toEqual({ kind: "unreadable" });
  });

  it("finds a sibling of a document served from the base itself", () => {
    const dir = project({});
    writeFileSync(path.join(dir, "model.json"), "{}");
    expect(readSibling({ base: dir, dirRel: "" }, "model.json", SMALL_LIMIT_BYTES)).toEqual({ kind: "text", text: "{}" });
    expect(readSibling({ base: dir, dirRel: "" }, "surface.json", SMALL_LIMIT_BYTES)).toEqual({ kind: "missing" });
  });

  it("refuses a name that climbs out of the base", () => {
    const dir = project({});
    writeFileSync(path.join(dir, "x.json"), "{}");
    const base = path.join(dir, "app");
    expect(readSibling({ base, dirRel: "" }, "../x.json", SMALL_LIMIT_BYTES)).toEqual({ kind: "unreadable" });
    expect(readSibling({ base, dirRel: ".." }, "x.json", SMALL_LIMIT_BYTES)).toEqual({ kind: "unreadable" });
  });
});
