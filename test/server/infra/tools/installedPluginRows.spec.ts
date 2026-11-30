// @vitest-environment node
import { describe, it, expect } from "vitest";
import { installedPluginRows, planView } from "../../../../server/infra/tools/installedPluginRows";
import { createLedgerLock, installRequest, planRequest, uninstallRequest } from "../../../../server/routes/installedPluginRequests";
import { isInstalledPluginRow, isInstallPlanView } from "../../../../common/installedPlugins";

const entry = (over: Record<string, string> = {}) => ({ name: "p", version: "1.0.0", tgz: "p.tgz", installedAt: "2026-11-30T00:00:00.000Z", ...over });

describe("installedPluginRows", () => {
  it("names the tool of an entry that loaded at start, matched by name and version", () => {
    const rows = installedPluginRows([entry({ source: "npm:p@1.0.0" }), entry({ name: "q" })], [{ name: "p", version: "1.0.0", toolName: "pTool" }]);
    expect(rows).toEqual([
      { name: "p", version: "1.0.0", source: "npm:p@1.0.0", installedAt: "2026-11-30T00:00:00.000Z", toolName: "pTool" },
      { name: "q", version: "1.0.0", source: null, installedAt: "2026-11-30T00:00:00.000Z", toolName: null },
    ]);
  });

  it("reads an entry updated since start as not loaded: the running server has the old version", () => {
    expect(installedPluginRows([entry({ version: "2.0.0" })], [{ name: "p", version: "1.0.0", toolName: "pTool" }])[0]?.toolName).toBeNull();
  });

  it("is empty for an empty ledger, and every row passes the page's guard", () => {
    expect(installedPluginRows([], [])).toEqual([]);
    expect(installedPluginRows([entry()], []).every(isInstalledPluginRow)).toBe(true);
  });
});

describe("planView", () => {
  it("keeps what the page shows about the replaced entry, and nothing else of it", () => {
    const view = planView({ name: "p", version: "2.0.0", source: "npm:p@2.0.0", tgz: "p-2.tgz", replaces: entry({ source: "npm:p@1.0.0" }) });
    expect(view).toEqual({
      name: "p",
      version: "2.0.0",
      source: "npm:p@2.0.0",
      tgz: "p-2.tgz",
      replaces: { version: "1.0.0", source: "npm:p@1.0.0", tgz: "p.tgz" },
    });
    expect(isInstallPlanView(view)).toBe(true);
    expect(planView({ ...view, replaces: entry() }).replaces).toEqual({ version: "1.0.0", source: null, tgz: "p.tgz" });
  });

  it("is refused by the page's guard when a field is missing or the wrong type", () => {
    expect(isInstallPlanView({ name: "p", version: "1", source: "s", tgz: 1, replaces: null })).toBe(false);
    expect(isInstallPlanView({ name: "p", version: "1", source: "s", tgz: "t", replaces: { version: 1 } })).toBe(false);
    expect(isInstallPlanView({ name: "p", version: "1", source: "s", tgz: "t", replaces: { version: "1", source: null } })).toBe(false);
    expect(isInstalledPluginRow({ name: "p", version: "1", source: 3, installedAt: "x", toolName: null })).toBe(false);
  });
});

describe("request bodies", () => {
  it("accepts and trims what is required", () => {
    expect(planRequest({ source: "  p  " })).toEqual({ ok: true, value: { source: "p" } });
    expect(installRequest({ source: "github:o/r#v1", tgz: "x.tgz", replacesTgz: null })).toEqual({
      ok: true,
      value: { source: "github:o/r#v1", tgz: "x.tgz", replacesTgz: null },
    });
    expect(installRequest({ source: "p", tgz: "x.tgz", replacesTgz: "old.tgz" })).toEqual({
      ok: true,
      value: { source: "p", tgz: "x.tgz", replacesTgz: "old.tgz" },
    });
    expect(uninstallRequest({ name: "@s/p" })).toEqual({ ok: true, value: { name: "@s/p" } });
  });

  it("refuses a missing, empty, non-string or over-long field, and a body that is not an object", () => {
    for (const body of [null, "p", [], {}, { source: "" }, { source: "   " }, { source: 3 }, { source: "x".repeat(301) }])
      expect(planRequest(body).ok).toBe(false);
    expect(installRequest({ source: "p" })).toEqual({ ok: false, error: "tgz is required" });
    // Required, not defaulted: an install that does not say what it replaces is not bound to what was shown.
    expect(installRequest({ source: "p", tgz: "x.tgz" })).toEqual({ ok: false, error: "replacesTgz is required" });
    expect(installRequest({ source: "p", tgz: "x.tgz", replacesTgz: 3 })).toEqual({ ok: false, error: "replacesTgz is required" });
    expect(uninstallRequest({ name: "x".repeat(215) })).toEqual({ ok: false, error: "name is longer than 214 characters" });
  });
});

describe("createLedgerLock", () => {
  it("is held by one caller at a time, and free again once released", () => {
    const lock = createLedgerLock();
    expect(lock.acquire()).toBe(true);
    expect(lock.acquire()).toBe(false);
    lock.release();
    expect(lock.acquire()).toBe(true);
  });
});
