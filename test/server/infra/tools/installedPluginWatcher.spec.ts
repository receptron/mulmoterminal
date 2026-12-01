// @vitest-environment node
//
// The watcher reads the ledger once right after it starts (a change between the first read at boot and
// the watch would otherwise go unnoticed), then again after a change to plugins/ (#3714).
import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { watchInstalledPlugins } from "../../../../server/infra/tools/installedPluginWatcher";
import { INSTALLED_PLUGINS_CHANGED_CHANNEL } from "../../../../common/installedPlugins";

const made: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const until = async (condition: () => boolean, timeoutMs = 5000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

describe("watchInstalledPlugins", () => {
  it("reloads once at start, then after a change, publishing each time", async () => {
    vi.stubEnv("MULMOTERMINAL_SKIP_INSTALLED_PLUGINS", "0");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const workspace = mkdtempSync(path.join(tmpdir(), "mt-plugin-watch-"));
    made.push(workspace);
    const pluginsDir = path.join(workspace, "plugins");
    let reloads = 0;
    const published: unknown[] = [];
    const stop = watchInstalledPlugins({
      pluginsDir,
      reload: () => {
        reloads += 1;
        return Promise.resolve({ before: [], after: [] });
      },
      publish: (channel, data) => published.push([channel, data]),
    });
    try {
      await until(() => reloads === 1);
      expect(published).toEqual([[INSTALLED_PLUGINS_CHANGED_CHANNEL, { tools: [] }]]);
      writeFileSync(path.join(pluginsDir, "plugins.json"), "[]");
      await until(() => reloads === 2);
    } finally {
      stop();
    }
  });

  it("does nothing under the test runner's switch", () => {
    vi.stubEnv("MULMOTERMINAL_SKIP_INSTALLED_PLUGINS", "1");
    const reload = vi.fn();
    const stop = watchInstalledPlugins({ pluginsDir: path.join(tmpdir(), "never-made"), reload, publish: () => undefined });
    stop();
    expect(reload).not.toHaveBeenCalled();
  });
});
