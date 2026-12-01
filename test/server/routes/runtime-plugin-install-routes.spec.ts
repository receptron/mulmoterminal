// @vitest-environment node
//
// Settings → Installed plugins over real HTTP, with the registry faked: the two-step install writes
// nothing until the checked bytes are confirmed, refuses bytes that changed in between, lists and
// removes, and holds one change at a time.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { INSTALLED_PLUGIN_ROUTES } from "../../../common/installedPlugins";
import { runtimePluginPaths } from "../../../server/infra/tools/runtime-plugins";
import { mountRuntimePluginInstallRoutes } from "../../../server/routes/runtime-plugin-install-routes";

const POSIX_ONLY = process.platform === "win32" ? "builds the fixture tgz with POSIX tar" : false;
// By absolute path, where both macOS and Linux runners keep it, rather than whatever PATH finds first.
const TAR = "/usr/bin/tar";
const TARBALL = "https://registry.npmjs.org/p/-/p-1.0.0.tgz";

function packageBytes(marker: string): Buffer {
  const stage = mkdtempSync(path.join(tmpdir(), "mt-install-route-stage-"));
  mkdirSync(path.join(stage, "package", "dist"), { recursive: true });
  writeFileSync(path.join(stage, "package", "package.json"), JSON.stringify({ name: "p", version: "1.0.0", main: "./dist/index.js" }));
  writeFileSync(path.join(stage, "package", "dist", "index.js"), `export const TOOL_DEFINITION = {}; // ${marker}\n`);
  execFileSync(TAR, ["-czf", path.join(stage, "out.tgz"), "-C", stage, "package"]);
  const bytes = readFileSync(path.join(stage, "out.tgz"));
  rmSync(stage, { recursive: true, force: true });
  return bytes;
}

/** A registry serving p@1.0.0 whose bytes the test can swap, and whose packument can be held back. */
function registry(initial: Buffer) {
  const noop = (): void => undefined;
  const state: { bytes: Buffer; hold: Promise<void> | null; arrived: () => void } = { bytes: initial, hold: null, arrived: noop };
  const packument = () => {
    const integrity = `sha512-${createHash("sha512").update(state.bytes).digest("base64")}`;
    return { name: "p", "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": { name: "p", version: "1.0.0", dist: { tarball: TARBALL, integrity } } } };
  };
  const fetch: typeof globalThis.fetch = async (input) => {
    if (String(input) === TARBALL) return new Response(new Uint8Array(state.bytes));
    if (state.hold) {
      state.arrived();
      await state.hold;
    }
    return new Response(JSON.stringify(packument()));
  };
  return { state, fetch };
}

describe.skipIf(POSIX_ONLY)("installed-plugin routes", () => {
  let workspace: string;
  let server: Server;
  let base: string;
  let reg: ReturnType<typeof registry>;

  const post = async (route: string, body: unknown) => {
    const res = await fetch(`${base}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const pluginFiles = () => {
    const { pluginsDir } = runtimePluginPaths(workspace);
    return existsSync(pluginsDir) ? readdirSync(pluginsDir) : [];
  };

  beforeEach(() => {
    workspace = mkdtempSync(path.join(tmpdir(), "mt-install-routes-"));
    reg = registry(packageBytes("first"));
    const app = express();
    app.use(express.json());
    mountRuntimePluginInstallRoutes(app, { workspace, loaded: [], fetch: reg.fetch });
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.close();
    rmSync(workspace, { recursive: true, force: true });
  });

  it("checks without installing, then installs exactly the bytes it showed", async () => {
    const planned = await post(INSTALLED_PLUGIN_ROUTES.plan, { source: "p" });
    expect(planned.status).toBe(200);
    expect(planned.body.plan).toMatchObject({ name: "p", version: "1.0.0", source: "npm:p@1.0.0", replaces: null });
    expect(pluginFiles()).toEqual([]);
    const plan = planned.body.plan as { tgz: string };
    const installed = await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p", plan });
    expect(installed.status).toBe(200);
    expect(installed.body.entry).toMatchObject({ name: "p", version: "1.0.0", tgz: plan.tgz });
    expect(pluginFiles().sort()).toEqual([plan.tgz, "plugins.json"].sort());
  });

  it("refuses bytes that changed after they were checked, and writes nothing", async () => {
    const planned = await post(INSTALLED_PLUGIN_ROUTES.plan, { source: "p" });
    reg.state.bytes = packageBytes("second");
    const installed = await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p", plan: planned.body.plan });
    expect(installed.status).toBe(409);
    expect(installed.body.error).toMatch(/changed since it was checked/);
    expect(pluginFiles()).toEqual([]);
  });

  it("refuses when what the checked plan replaces changed in between — another tab installed meanwhile", async () => {
    const planned = await post(INSTALLED_PLUGIN_ROUTES.plan, { source: "p" });
    const plan = planned.body.plan as { tgz: string; replaces: unknown };
    expect(plan.replaces).toBeNull();
    const { pluginsDir, ledger } = runtimePluginPaths(workspace);
    mkdirSync(pluginsDir, { recursive: true });
    const other = [{ name: "p", version: "0.9.0", tgz: "p-0.9.0-aaaaaaaaaaaa.tgz", installedAt: "2026-11-30T00:00:00.000Z" }];
    writeFileSync(ledger, JSON.stringify(other));
    const installed = await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p", plan });
    expect(installed.status).toBe(409);
    expect(installed.body.plan).toMatchObject({ replaces: { version: "0.9.0", tgz: "p-0.9.0-aaaaaaaaaaaa.tgz" } });
    expect(JSON.parse(readFileSync(ledger, "utf-8"))).toEqual(other);
  });

  it("refuses a plan that differs in any field from what core computes now — here the source recorded", async () => {
    const plan = (await post(INSTALLED_PLUGIN_ROUTES.plan, { source: "p" })).body.plan as Record<string, unknown>;
    const installed = await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p", plan: { ...plan, source: "github:o/r#v1.0.0" } });
    expect(installed.status).toBe(409);
    expect(pluginFiles()).toEqual([]);
  });

  it("installs over an entry when the request names the one the plan showed", async () => {
    const { pluginsDir, ledger } = runtimePluginPaths(workspace);
    mkdirSync(pluginsDir, { recursive: true });
    writeFileSync(ledger, JSON.stringify([{ name: "p", version: "0.9.0", tgz: "p-0.9.0-aaaaaaaaaaaa.tgz", installedAt: "2026-11-30T00:00:00.000Z" }]));
    const plan = (await post(INSTALLED_PLUGIN_ROUTES.plan, { source: "p" })).body.plan as { tgz: string; replaces: { tgz: string } };
    const installed = await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p", plan });
    expect(installed.status).toBe(200);
    expect(installed.body.replaced).toMatchObject({ version: "0.9.0" });
  });

  it("lists the ledger, and removes an entry", async () => {
    const planned = await post(INSTALLED_PLUGIN_ROUTES.plan, { source: "p" });
    await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p", plan: planned.body.plan });
    const listed = (await (await fetch(`${base}${INSTALLED_PLUGIN_ROUTES.ledger}`)).json()) as { ledgerPath: string; plugins: unknown[] };
    expect(listed.ledgerPath).toBe(runtimePluginPaths(workspace).ledger);
    expect(listed.plugins).toEqual([expect.objectContaining({ name: "p", version: "1.0.0", source: "npm:p@1.0.0", toolName: null })]);
    expect((await post(INSTALLED_PLUGIN_ROUTES.uninstall, { name: "p" })).status).toBe(200);
    expect(JSON.parse(readFileSync(runtimePluginPaths(workspace).ledger, "utf-8"))).toEqual([]);
    expect((await post(INSTALLED_PLUGIN_ROUTES.uninstall, { name: "p" })).status).toBe(404);
  });

  it("answers 422 with core's reason for a download that fails, and 400 for a body it cannot use", async () => {
    const failing = express();
    failing.use(express.json());
    mountRuntimePluginInstallRoutes(failing, { workspace, loaded: [], fetch: () => Promise.resolve(new Response("nope", { status: 404 })) });
    const other = failing.listen(0);
    const otherBase = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    const res = await fetch(`${otherBase}${INSTALLED_PLUGIN_ROUTES.plan}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"source":"p"}',
    });
    other.close();
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/404/);
    expect((await post(INSTALLED_PLUGIN_ROUTES.plan, {})).status).toBe(400);
    expect((await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p" })).status).toBe(400);
    expect((await post(INSTALLED_PLUGIN_ROUTES.install, { source: "p", plan: { tgz: "x.tgz" } })).status).toBe(400);
  });

  it("refuses a second change while one is in progress", async () => {
    let release: () => void = () => undefined;
    reg.state.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Waits for the first request to be INSIDE the held registry call, so it provably holds the lock.
    const arrived = new Promise<void>((resolve) => {
      reg.state.arrived = resolve;
    });
    const first = post(INSTALLED_PLUGIN_ROUTES.plan, { source: "p" });
    try {
      await arrived;
      const second = await post(INSTALLED_PLUGIN_ROUTES.uninstall, { name: "p" });
      expect(second.status).toBe(409);
    } finally {
      release();
    }
    expect((await first).status).toBe(200);
  });

  it("reports a ledger it will not read instead of listing it as empty", async () => {
    mkdirSync(runtimePluginPaths(workspace).pluginsDir, { recursive: true });
    writeFileSync(runtimePluginPaths(workspace).ledger, "{not json");
    expect((await fetch(`${base}${INSTALLED_PLUGIN_ROUTES.ledger}`)).status).toBe(422);
  });
});

describe("a file: source over HTTP (#3721)", () => {
  it("is refused on the mounted Check and Install routes before core reads anything", async () => {
    const workspace = mkdtempSync(path.join(tmpdir(), "mt-install-route-file-"));
    const reads: string[] = [];
    const app = express();
    app.use(express.json());
    mountRuntimePluginInstallRoutes(app, { workspace, loaded: [], fetch: (input) => (reads.push(String(input)), Promise.reject(new Error("no network"))) });
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = async (route: string, body: unknown) =>
      fetch(`${base}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const plan = { name: "p", version: "1.0.0", source: "file:/etc/p.tgz", tgz: "p-1.0.0-0123456789ab.tgz", replaces: null };
    try {
      for (const source of ["file:/etc/passwd.tgz", "FILE:/etc/p.tgz"]) {
        expect((await post(INSTALLED_PLUGIN_ROUTES.plan, { source })).status).toBe(400);
        expect((await post(INSTALLED_PLUGIN_ROUTES.install, { source, plan })).status).toBe(400);
      }
      expect(reads).toEqual([]);
      expect(existsSync(runtimePluginPaths(workspace).pluginsDir)).toBe(false);
    } finally {
      server.close();
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});

describe("a GitHub source and GITHUB_TOKEN (#3705)", () => {
  const TOKEN = "test-token-value-3705";
  const PLAN = { name: "p", version: "1.0.0", source: "github:o/private#v1", tgz: "p-1.0.0-0123456789ab.tgz", replaces: null };
  const HINT = "If the repository is private, set GITHUB_TOKEN to a token that can read it before starting MulmoTerminal.";

  /** Mounts the routes over GitHub answering 404, recording what each request authorized with. */
  async function serve(githubToken: string | undefined) {
    const workspace = mkdtempSync(path.join(tmpdir(), "mt-install-route-gh-"));
    const authorizations: (string | null)[] = [];
    const app = express();
    app.use(express.json());
    const fetchGithub: typeof fetch = (_input, init) => {
      authorizations.push(new Headers(init?.headers).get("authorization"));
      return Promise.resolve(new Response("Not Found", { status: 404 }));
    };
    mountRuntimePluginInstallRoutes(app, { workspace, loaded: [], fetch: fetchGithub, githubToken });
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = async (route: string, body: unknown) => {
      const res = await fetch(`${base}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, text: await res.text() };
    };
    const close = () => (server.close(), rmSync(workspace, { recursive: true, force: true }));
    return { post, authorizations, close };
  }

  it("sends the token on Check and Install, and answers neither with it", async () => {
    const routes = await serve(TOKEN);
    try {
      const checked = await routes.post(INSTALLED_PLUGIN_ROUTES.plan, { source: "github:o/private#v1" });
      const installed = await routes.post(INSTALLED_PLUGIN_ROUTES.install, { source: "github:o/private#v1", plan: PLAN });
      expect([checked.status, installed.status]).toEqual([422, 422]);
      expect(routes.authorizations.length).toBeGreaterThanOrEqual(2);
      expect(routes.authorizations.every((value) => value === `Bearer ${TOKEN}`)).toBe(true);
      expect(checked.text + installed.text).not.toContain(TOKEN);
      expect(checked.text + installed.text).not.toContain("If the repository is private");
    } finally {
      routes.close();
    }
  });

  it("without one, sends no authorization and says where GITHUB_TOKEN has to be set", async () => {
    const routes = await serve(undefined);
    try {
      const checked = await routes.post(INSTALLED_PLUGIN_ROUTES.plan, { source: "github:o/private#v1" });
      const installed = await routes.post(INSTALLED_PLUGIN_ROUTES.install, { source: "github:o/private#v1", plan: PLAN });
      expect(routes.authorizations.every((value) => value === null)).toBe(true);
      expect((JSON.parse(checked.text) as { error: string }).error).toMatch(new RegExp(`HTTP 404\\. ${HINT.replace(/\./g, "\\.")}$`));
      expect((JSON.parse(installed.text) as { error: string }).error).toContain(HINT);
    } finally {
      routes.close();
    }
  });
});
