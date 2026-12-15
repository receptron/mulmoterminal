// @vitest-environment node
// A session's remembered directory decides where a reconnect starts it. A directory that has since
// been removed (a deleted worktree) must not be that answer: agy's config writers would create it
// again before the spawn's own check could refuse it, so the remembered value is withdrawn instead.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SESSION = "bf488420-850f-4dcb-931c-727614d6eaf7";
let home: string;

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "remembered-session-dir-"));
  vi.resetModules();
  vi.doMock("node:os", async () => {
    const actual = await vi.importActual<typeof import("node:os")>("node:os");
    return { ...actual, default: { ...actual, homedir: () => home }, homedir: () => home };
  });
});

afterEach(async () => {
  const { whenSessionStatePersisted } = await import("../../../server/session/reaping/persist-drain.js");
  await whenSessionStatePersisted();
  vi.doUnmock("node:os");
  vi.resetModules();
  rmSync(home, { recursive: true, force: true });
});

async function registryWith(dir: string) {
  const registry = await import("../../../server/session/registry.js");
  await registry.devTerminalCwdsHydrated;
  registry.markDevTerminalSession(SESSION, dir);
  return registry;
}

describe("rememberedSessionDir", () => {
  it("answers the directory while it exists", async () => {
    const dir = path.join(home, "project");
    mkdirSync(dir);
    const registry = await registryWith(dir);
    expect(registry.rememberedSessionDir(SESSION)).toBe(dir);
  });

  it("withdraws a directory that has been removed, and leaves it removed", async () => {
    const dir = path.join(home, "worktree");
    mkdirSync(dir);
    const registry = await registryWith(dir);
    rmSync(dir, { recursive: true });
    expect(registry.sessionCwd(SESSION)).toBe(dir);
    expect(registry.rememberedSessionDir(SESSION)).toBeNull();
    expect(existsSync(dir)).toBe(false);
  });

  it("answers nothing for a session it never saw", async () => {
    const registry = await import("../../../server/session/registry.js");
    await registry.devTerminalCwdsHydrated;
    expect(registry.rememberedSessionDir(SESSION)).toBeNull();
  });
});
