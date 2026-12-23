// @vitest-environment node
// #4260. A refused save says why in a word the browser can translate, and leaves the file alone.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import express from "express";
import { tmpdir } from "node:os";
import path from "node:path";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { warmUnderScratchHome } from "../../helpers/warmImport";

await warmUnderScratchHome(() => import("../../../server/config/config-routes.js"));

const dirs: string[] = [];
afterEach(() => {
  vi.doUnmock("../../../server/config/config-lock.js");
  vi.doUnmock("../../../server/config/app-config.js");
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function mountWith(text: string, mockModules = () => {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "mt-save-refusals-"));
  dirs.push(dir);
  vi.stubEnv("HOME", dir);
  vi.stubEnv("USERPROFILE", dir);
  mkdirSync(path.join(dir, ".mulmoterminal"), { recursive: true });
  const file = path.join(dir, ".mulmoterminal", "config.json");
  writeFileSync(file, text);
  vi.resetModules();
  mockModules();
  const { mountConfigRoutes, APP_CONFIG_FILE } = await import("../../../server/config/config-routes.js");
  expect(APP_CONFIG_FILE.startsWith(dir), "config path must be inside the temp HOME").toBe(true);
  const app = express();
  app.use(express.json());
  mountConfigRoutes(app, dir, vi.fn());
  return { call: routeCall(app), file, dir };
}

const ROUTES: [string, unknown][] = [
  ["/api/config", { usageGauge: false }],
  ["/api/config/palette-favorites", { key: "a", favorite: true }],
];

describe.each(ROUTES)("POST %s", (route, body) => {
  it("names the copy it kept of a file it cannot read", async () => {
    const broken = '{ "usageGauge": true, }';
    const { call, file, dir } = await mountWith(broken);
    const res = await call(route, jsonPost(body));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "unreadable", error: expect.stringContaining("NOT overwritten") });
    expect(readFileSync(file, "utf8")).toBe(broken);
    expect(res.body.backup).not.toBe(path.basename(file));
    expect(readFileSync(path.join(dir, ".mulmoterminal", String(res.body.backup)), "utf8")).toBe(broken);
  });

  it("does not suggest removing the file when no copy could be made", async () => {
    const { call, file } = await mountWith("{ broken", () =>
      vi.doMock("../../../server/config/app-config.js", async (original) => ({
        ...(await original<typeof import("../../../server/config/app-config.js")>()),
        backupCorruptConfig: () => null,
      })),
    );
    const res = await call(route, jsonPost(body));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "unreadable", backup: null, error: expect.stringContaining("permissions") });
    expect(res.body.error).not.toContain("remove");
    expect(readFileSync(file, "utf8")).toBe("{ broken");
  });

  it("says the config could not be locked", async () => {
    const { call, file } = await mountWith("{}", () =>
      vi.doMock("../../../server/config/config-lock.js", async (original) => {
        const real = await original<typeof import("../../../server/config/config-lock.js")>();
        return { ...real, withConfigLock: async (target: string) => Promise.reject(new real.ConfigLockTimeout(target)) };
      }),
    );
    const res = await call(route, jsonPost(body));
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ code: "busy", error: expect.any(String) });
    expect(readFileSync(file, "utf8")).toBe("{}");
  });

  it("says the file could not be written", async () => {
    const { call } = await mountWith("{}", () =>
      vi.doMock("../../../server/config/app-config.js", async (original) => ({
        ...(await original<typeof import("../../../server/config/app-config.js")>()),
        saveAppConfig: () => false,
      })),
    );
    const res = await call(route, jsonPost(body));
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ code: "notWritten", error: "failed to persist config" });
  });
});
