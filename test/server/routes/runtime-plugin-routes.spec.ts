// @vitest-environment node
// A plugin installed into a ledger the way MulmoClaude writes one, loaded and served end to end.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import type { RuntimePlugin } from "@mulmoclaude/core/runtime-plugins";
import { loadInstalledPlugins, runtimePluginPaths } from "../../../server/infra/tools/runtime-plugins";
import { mountRuntimePluginRoutes } from "../../../server/routes/runtime-plugin-routes";

const POSIX_ONLY = process.platform === "win32" ? "builds the fixture tgz with POSIX tar" : false;
// By absolute path, where both macOS and Linux runners keep it, rather than whatever PATH finds first.
const TAR = "/usr/bin/tar";
const PKG = "@fixture/weather";
const VERSION = "1.0.0";
const ENTRY = `export const TOOL_DEFINITION = { type: "function", name: "fixtureWeather", description: "fixture", parameters: { type: "object", properties: {} } };
export async function fixtureWeather(context, args) { return { message: "sunny", args }; }
`;

function writePluginTgz(dest: string): void {
  const stage = mkdtempSync(path.join(tmpdir(), "mt-runtime-plugin-stage-"));
  const root = path.join(stage, "package");
  mkdirSync(path.join(root, "dist"), { recursive: true });
  writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: PKG, version: VERSION, type: "module", exports: { ".": { import: "./dist/index.js" } } }),
  );
  writeFileSync(path.join(root, "dist", "index.js"), ENTRY);
  writeFileSync(path.join(root, "dist", "vue.js"), "export const plugin = {};\n");
  writeFileSync(path.join(root, "dist", "style.css"), ".weather{}\n");
  execFileSync(TAR, ["-czf", dest, "-C", stage, "package"]);
  rmSync(stage, { recursive: true, force: true });
}

describe.skipIf(POSIX_ONLY)("installed plugins", () => {
  let workspace: string;
  let plugins: RuntimePlugin[];
  let server: Server;
  let base: string;

  beforeAll(async () => {
    workspace = mkdtempSync(path.join(tmpdir(), "mt-runtime-plugins-"));
    const paths = runtimePluginPaths(workspace);
    mkdirSync(paths.pluginsDir, { recursive: true });
    writePluginTgz(path.join(paths.pluginsDir, "fixture-weather-1.0.0.tgz"));
    const entry = (fields: Record<string, string>) => ({
      name: PKG,
      version: VERSION,
      tgz: "fixture-weather-1.0.0.tgz",
      installedAt: "2026-11-30T00:00:00.000Z",
      ...fields,
    });
    writeFileSync(paths.ledger, JSON.stringify([entry({}), entry({ name: "../../escape" }), { name: "half" }]));
    vi.stubEnv("MULMOTERMINAL_SKIP_INSTALLED_PLUGINS", "0");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    plugins = await loadInstalledPlugins(workspace);
    const app = express();
    mountRuntimePluginRoutes(app, plugins, workspace);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server?.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(workspace, { recursive: true, force: true });
  });

  it("loads the healthy entry, and only it", () => {
    expect(plugins.map((p) => [p.name, p.version, p.definition.name])).toEqual([[PKG, VERSION, "fixtureWeather"]]);
  });

  it("runs the plugin's handler with the context it is given", async () => {
    expect(await plugins[0]?.execute?.({ app: {} }, { city: "Tokyo" })).toEqual({ message: "sunny", args: { city: "Tokyo" } });
  });

  it("lists it in MulmoClaude's shape, plus the key naming its package file's bytes", async () => {
    const body: unknown = await (await fetch(`${base}/api/plugins/runtime/list`)).json();
    expect(body).toEqual({
      plugins: [
        {
          name: PKG,
          version: VERSION,
          toolName: "fixtureWeather",
          description: "fixture",
          assetBase: "/api/plugins/runtime/%40fixture%2Fweather/1.0.0",
          contentKey: path.basename(plugins[0]?.cachePath ?? ""),
        },
      ],
    });
    expect(path.basename(plugins[0]?.cachePath ?? "")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("serves its View module and stylesheet with their types", async () => {
    const vue = await fetch(`${base}/api/plugins/runtime/%40fixture%2Fweather/1.0.0/dist/vue.js`);
    expect(vue.status).toBe(200);
    expect(vue.headers.get("content-type")).toBe("application/javascript; charset=utf-8");
    expect(vue.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await vue.text()).toBe("export const plugin = {};\n");
    const css = await fetch(`${base}/api/plugins/runtime/%40fixture%2Fweather/1.0.0/dist/style.css`);
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
  });

  it("serves the loaded bytes under their content key, and nothing under another key", async () => {
    const key = path.basename(plugins[0]?.cachePath ?? "");
    const keyed = await fetch(`${base}/api/plugins/runtime/%40fixture%2Fweather/1.0.0/@${key}/dist/vue.js`);
    expect(keyed.status).toBe(200);
    expect(await keyed.text()).toBe("export const plugin = {};\n");
    const head = await fetch(`${base}/api/plugins/runtime/%40fixture%2Fweather/1.0.0/@${key}/dist/vue.js`, { method: "HEAD" });
    expect(head.status).toBe(200);
    const other = await fetch(`${base}/api/plugins/runtime/%40fixture%2Fweather/1.0.0/@${"0".repeat(64)}/dist/vue.js`);
    expect(other.status).toBe(404);
  });

  it("serves nothing for a plugin or version it did not load, or a file it does not have", async () => {
    for (const url of [
      "/api/plugins/runtime/%40fixture%2Fweather/9.9.9/dist/vue.js",
      "/api/plugins/runtime/%40other%2Fplugin/1.0.0/dist/vue.js",
      "/api/plugins/runtime/%40fixture%2Fweather/1.0.0/dist/missing.js",
      "/api/plugins/runtime/%40fixture%2Fweather/1.0.0/dist",
    ]) {
      expect((await fetch(`${base}${url}`)).status, url).toBe(404);
    }
  });

  it("does not leave the plugin's directory, by path or by link", async () => {
    writeFileSync(path.join(workspace, "secret.txt"), "secret");
    // The folder the loader unpacked to (keyed by the package file's bytes), as the route serves it.
    const unpacked = plugins[0]?.cachePath ?? "";
    symlinkSync(path.join(workspace, "secret.txt"), path.join(unpacked, "dist", "leak.txt"));
    for (const url of [
      "/api/plugins/runtime/%40fixture%2Fweather/1.0.0/..%2F..%2F..%2F..%2Fsecret.txt",
      "/api/plugins/runtime/%40fixture%2Fweather/1.0.0/dist/leak.txt",
      "/api/plugins/runtime/%2E%2E%2F%2E%2E%2Fetc/passwd/dist/index.js",
    ]) {
      const res = await fetch(`${base}${url}`);
      expect(res.status, url).toBe(404);
    }
  });
});

describe.skipIf(POSIX_ONLY)("an installed plugin whose extracted directory is replaced after boot", () => {
  it("serves nothing once the directory leads out of the workspace", async () => {
    const workspace = mkdtempSync(path.join(tmpdir(), "mt-runtime-plugins-swap-"));
    const outside = mkdtempSync(path.join(tmpdir(), "mt-runtime-plugins-outside-"));
    const paths = runtimePluginPaths(workspace);
    mkdirSync(paths.pluginsDir, { recursive: true });
    writePluginTgz(path.join(paths.pluginsDir, "fixture-weather-1.0.0.tgz"));
    writeFileSync(paths.ledger, JSON.stringify([{ name: PKG, version: VERSION, tgz: "fixture-weather-1.0.0.tgz", installedAt: "2026-11-30T00:00:00.000Z" }]));
    vi.stubEnv("MULMOTERMINAL_SKIP_INSTALLED_PLUGINS", "0");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const plugins = await loadInstalledPlugins(workspace);
    const app = express();
    mountRuntimePluginRoutes(app, plugins, workspace);
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const url = `${base}/api/plugins/runtime/%40fixture%2Fweather/1.0.0/dist/vue.js`;
      expect((await fetch(url)).status).toBe(200);
      mkdirSync(path.join(outside, "dist"));
      writeFileSync(path.join(outside, "dist", "vue.js"), "outside the workspace");
      const cachePath = plugins[0]?.cachePath ?? "";
      expect(cachePath.startsWith(paths.cacheDir)).toBe(true);
      rmSync(cachePath, { recursive: true, force: true });
      symlinkSync(outside, cachePath);
      expect((await fetch(url)).status).toBe(404);
    } finally {
      server.close();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      rmSync(workspace, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("loadInstalledPlugins", () => {
  it("loads nothing when the test runner says to skip, whatever the ledger holds", async () => {
    vi.stubEnv("MULMOTERMINAL_SKIP_INSTALLED_PLUGINS", "1");
    expect(await loadInstalledPlugins("/nonexistent")).toEqual([]);
    vi.unstubAllEnvs();
  });

  it("loads nothing from a workspace with no ledger", async () => {
    vi.stubEnv("MULMOTERMINAL_SKIP_INSTALLED_PLUGINS", "0");
    const workspace = mkdtempSync(path.join(tmpdir(), "mt-runtime-plugins-empty-"));
    expect(await loadInstalledPlugins(workspace)).toEqual([]);
    rmSync(workspace, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
});
