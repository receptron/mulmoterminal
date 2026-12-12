// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createDataSourceKeyStore } from "../../../server/config/data-source-keys";

const OWNER_ONLY = 0o600;
const MODE_BITS = 0o777;
const CONCURRENT_SAVES = 40;

describe("createDataSourceKeyStore", () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "mt-dsk-"));
    file = path.join(dir, "sub", "data-source-keys.json");
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("starts with nothing when the file does not exist", async () => {
    const store = createDataSourceKeyStore(file, {});
    expect(await store.statuses()).toEqual([
      { id: "estat", origin: "none", saved: false },
      { id: "edinet", origin: "none", saved: false },
      { id: "gbiz", origin: "none", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
    expect(await store.key("estat")).toBeNull();
  });

  it("saves a key readable by the owner only, and reads it back", async () => {
    const store = createDataSourceKeyStore(file, {});
    await store.save("estat", "abc");
    expect(await store.key("estat")).toBe("abc");
    expect(await store.statuses()).toEqual([
      { id: "estat", origin: "settings", saved: true },
      { id: "edinet", origin: "none", saved: false },
      { id: "gbiz", origin: "none", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ estat: "abc" });
    if (process.platform !== "win32") expect((await stat(file)).mode & MODE_BITS).toBe(OWNER_ONLY);
  });

  it("ends owner-only even when the file it replaces was readable by others", async () => {
    const store = createDataSourceKeyStore(file, {});
    await store.save("estat", "first");
    await chmod(file, 0o644);
    await store.save("estat", "second");
    expect(await store.key("estat")).toBe("second");
    if (process.platform !== "win32") expect((await stat(file)).mode & MODE_BITS).toBe(OWNER_ONLY);
  });

  it("leaves no temp file behind after a save", async () => {
    const store = createDataSourceKeyStore(file, {});
    await store.save("estat", "abc");
    expect((await readdir(path.dirname(file))).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("prefers the environment variable over a saved key", async () => {
    const store = createDataSourceKeyStore(file, { ESTAT_APP_ID: "from-env" });
    await store.save("estat", "saved");
    expect(await store.key("estat")).toBe("from-env");
    expect(await store.statuses()).toEqual([
      { id: "estat", origin: "env", saved: true },
      { id: "edinet", origin: "none", saved: false },
      { id: "gbiz", origin: "none", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
  });

  it("removes a saved key", async () => {
    const store = createDataSourceKeyStore(file, {});
    await store.save("estat", "abc");
    await store.remove("estat");
    expect(await store.key("estat")).toBeNull();
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({});
  });

  it("reads a file that is not JSON as empty, and a save replaces it", async () => {
    const store = createDataSourceKeyStore(file, {});
    await store.save("estat", "x");
    await writeFile(file, "{ not json");
    expect(await store.key("estat")).toBeNull();
    await store.save("estat", "y");
    expect(await store.key("estat")).toBe("y");
  });

  it("keeps the last of saves that arrive together", async () => {
    const store = createDataSourceKeyStore(file, {});
    await Promise.all(["a", "b", "c", "d"].map((value) => store.save("estat", value)));
    expect(await store.key("estat")).toBe("d");
  });

  it("two stores on one file (two servers sharing a home) both save without failing", async () => {
    const stores = [createDataSourceKeyStore(file, {}), createDataSourceKeyStore(file, {})];
    const values = Array.from({ length: CONCURRENT_SAVES }, (_, index) => String(index));
    const results = await Promise.allSettled(values.map((value, index) => stores[index % stores.length].save("estat", value)));
    expect(results.filter((result) => result.status === "rejected")).toEqual([]);
    expect(values).toContain(await stores[0].key("estat"));
  });

  it("a failed write names the file, not the key, and the next change still runs", async () => {
    const blocked = path.join(dir, "blocker");
    await writeFile(blocked, "a file where a directory should be");
    const store = createDataSourceKeyStore(path.join(blocked, "keys.json"), {});
    const failure = await store.save("estat", "secret-value").catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).toMatch(/keys\.json/);
    expect(String(failure)).not.toContain("secret-value");
    await expect(store.remove("estat")).rejects.toThrow(/keys\.json/);
  });
});
