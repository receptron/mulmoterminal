// @vitest-environment node
//
// Reading the installed-plugin ledger again while the server runs (#3714): the lists every reader holds
// (the MCP broker's definitions, the dispatch route, the tools pane, the installed-plugin routes) change
// in place, so a plugin added to or removed from the ledger is offered, or withdrawn, without a restart.
import { describe, it, expect, afterAll, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import express from "express";

const POSIX_ONLY = process.platform === "win32";

// The registry reads the workspace and this switch when it is imported, so both are set first —
// through vi.stubEnv, and put back after the file, so a spec that runs next in this worker sees the
// suite's own values.
const workspace = mkdtempSync(path.join(tmpdir(), "mt-installed-reload-"));
vi.stubEnv("CLAUDE_CWD", workspace);
vi.stubEnv("MULMOTERMINAL_SKIP_INSTALLED_PLUGINS", "0");
const registry = await import("../../../../server/infra/tools/plugins-registry.js");
const { rememberedPluginCount } = await import("../../../../server/infra/tools/runtime-plugins.js");
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(workspace, { recursive: true, force: true });
});

const pluginsDir = path.join(workspace, "plugins");

/** A real package file whose one tool answers with `answer`. */
function packagePlugin(name: string, toolName: string, answer: string): string {
  const stage = mkdtempSync(path.join(tmpdir(), "mt-installed-reload-stage-"));
  mkdirSync(path.join(stage, "package", "dist"), { recursive: true });
  writeFileSync(path.join(stage, "package", "package.json"), JSON.stringify({ name, version: "1.0.0", main: "./dist/index.js" }));
  const definition = { type: "function", name: toolName, description: `probe ${toolName}`, parameters: { type: "object", properties: {} } };
  writeFileSync(
    path.join(stage, "package", "dist", "index.js"),
    `export const TOOL_DEFINITION = ${JSON.stringify(definition)};\nexport async function ${toolName}() { return { message: ${JSON.stringify(answer)} }; }\n`,
  );
  mkdirSync(pluginsDir, { recursive: true });
  const tgz = `${name}-1.0.0.tgz`;
  execFileSync("/usr/bin/tar", ["-czf", path.join(pluginsDir, tgz), "-C", stage, "package"]);
  rmSync(stage, { recursive: true, force: true });
  return tgz;
}

const writeLedger = (entries: { name: string; tgz: string }[]) =>
  writeFileSync(
    path.join(pluginsDir, "plugins.json"),
    JSON.stringify(entries.map((entry) => ({ ...entry, version: "1.0.0", installedAt: "2026-12-01T00:00:00.000Z" }))),
  );

describe.skipIf(POSIX_ONLY)("reloadInstalledPlugins", () => {
  it("offers a plugin added to the ledger, and withdraws it when removed, in the lists readers already hold", async () => {
    const { toolDefinitions, toolSummaries, installedRuntimePlugins, plugins, reloadInstalledPlugins, mountAllRoutes } = registry;
    const app = express();
    app.use(express.json());
    mountAllRoutes(app);
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (tool: string) => fetch(`${base}/api/plugin/${tool}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    try {
      expect(toolDefinitions.some((d) => d.name === "reloadProbe")).toBe(false);
      expect((await call("reloadProbe")).status).toBe(404);

      writeLedger([{ name: "reload-probe", tgz: packagePlugin("reload-probe", "reloadProbe", "first answer") }]);
      const added = await reloadInstalledPlugins();
      expect(added.before).toEqual([]);
      expect(added.after).toEqual(["reloadProbe"]);
      expect(toolDefinitions.some((d) => d.name === "reloadProbe")).toBe(true);
      expect(toolSummaries.find((s) => s.toolName === "reloadProbe")?.group).toBe("plugins");
      expect(installedRuntimePlugins.map((p) => p.name)).toEqual(["reload-probe"]);
      expect(plugins.some((p) => p.toolName === "reloadProbe")).toBe(true);
      expect(await (await call("reloadProbe")).json()).toEqual({ message: "first answer" });
      // The installed-plugin routes read the same live list: the browser's View list, and Settings' rows.
      const listed = (await (await fetch(`${base}/api/plugins/runtime/list`)).json()) as { plugins: { toolName: string }[] };
      expect(listed.plugins.map((p) => p.toolName)).toEqual(["reloadProbe"]);
      const rows = (await (await fetch(`${base}/api/plugins/runtime/ledger`)).json()) as { plugins: { toolName: string | null }[] };
      expect(rows.plugins.map((row) => row.toolName)).toEqual(["reloadProbe"]);
      expect(registry.allowedToolNames().some((name) => name.endsWith("__reloadProbe"))).toBe(false);

      writeLedger([]);
      const removed = await reloadInstalledPlugins();
      expect(removed).toEqual({ before: ["reloadProbe"], after: [] });
      expect(toolDefinitions.some((d) => d.name === "reloadProbe")).toBe(false);
      expect(installedRuntimePlugins).toEqual([]);
      expect((await call("reloadProbe")).status).toBe(404);
    } finally {
      server.close();
    }
  }, 30_000);

  it("keeps what it offers when the ledger cannot be read, as a half-saved hand edit can be", async () => {
    writeLedger([{ name: "reload-hold", tgz: packagePlugin("reload-hold", "reloadHold", "held") }]);
    await registry.reloadInstalledPlugins();
    writeFileSync(path.join(pluginsDir, "plugins.json"), "{not json");
    const unreadable = await registry.reloadInstalledPlugins();
    expect(unreadable).toEqual({ before: ["reloadHold"], after: ["reloadHold"] });
    expect(registry.toolDefinitions.some((d) => d.name === "reloadHold")).toBe(true);
    writeLedger([]);
    expect((await registry.reloadInstalledPlugins()).after).toEqual([]);
  }, 30_000);

  it("keeps a plugin it already loaded instead of calling its code again", async () => {
    const tgz = packagePlugin("reload-keep", "reloadKeep", "kept");
    writeLedger([{ name: "reload-keep", tgz }]);
    await registry.reloadInstalledPlugins();
    const first = registry.installedRuntimePlugins[0];
    await registry.reloadInstalledPlugins();
    expect(registry.installedRuntimePlugins[0]).toBe(first);
    writeLedger([]);
    await registry.reloadInstalledPlugins();
  }, 30_000);

  it("forgets what the ledger no longer holds, so repeated reinstalls do not pile up", async () => {
    for (const round of [1, 2, 3]) {
      writeLedger([{ name: `reload-churn-${round}`, tgz: packagePlugin(`reload-churn-${round}`, `reloadChurn${round}`, `round ${round}`) }]);
      await registry.reloadInstalledPlugins();
      expect(rememberedPluginCount()).toBe(1);
    }
    writeLedger([]);
    await registry.reloadInstalledPlugins();
    expect(rememberedPluginCount()).toBe(0);
  }, 60_000);
});
