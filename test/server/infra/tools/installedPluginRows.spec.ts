// @vitest-environment node
import { describe, it, expect } from "vitest";
import { installedPluginRows, planView } from "../../../../server/infra/tools/installedPluginRows";
import { createLedgerLock, FILE_SOURCE_REFUSED, installRequest, planRequest, uninstallRequest } from "../../../../server/routes/installedPluginRequests";
import { isInstalledPluginRow, isInstallPlanView, samePlanView, type InstallPlanView } from "../../../../common/installedPlugins";

const INSTALLED_AT = "2026-11-30T00:00:00.000Z";
const entry = (over: Record<string, string> = {}) => ({ name: "p", version: "1.0.0", tgz: "p.tgz", installedAt: INSTALLED_AT, ...over });

describe("installedPluginRows", () => {
  it("names the tool of an entry that loaded at start, matched by name and version", () => {
    const rows = installedPluginRows([entry({ source: "npm:p@1.0.0" }), entry({ name: "q" })], [{ name: "p", version: "1.0.0", toolName: "pTool" }]);
    expect(rows).toEqual([
      { name: "p", version: "1.0.0", source: "npm:p@1.0.0", installedAt: INSTALLED_AT, toolName: "pTool" },
      { name: "q", version: "1.0.0", source: null, installedAt: INSTALLED_AT, toolName: null },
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
  it("carries every field of the replaced entry except its name, which is the plan's", () => {
    const view = planView({ name: "p", version: "2.0.0", source: "npm:p@2.0.0", tgz: "p-2.tgz", replaces: entry({ source: "npm:p@1.0.0" }) });
    expect(view).toEqual({
      name: "p",
      version: "2.0.0",
      source: "npm:p@2.0.0",
      tgz: "p-2.tgz",
      replaces: { version: "1.0.0", source: "npm:p@1.0.0", tgz: "p.tgz", installedAt: INSTALLED_AT },
    });
    expect(isInstallPlanView(view)).toBe(true);
    expect(planView({ ...view, replaces: entry() }).replaces).toEqual({ version: "1.0.0", source: null, tgz: "p.tgz", installedAt: INSTALLED_AT });
  });

  it("is refused by the page's guard when a field is missing or the wrong type", () => {
    expect(isInstallPlanView({ name: "p", version: "1", source: "s", tgz: 1, replaces: null })).toBe(false);
    expect(isInstallPlanView({ name: "p", version: "1", source: "s", tgz: "t", replaces: { version: 1 } })).toBe(false);
    expect(isInstallPlanView({ name: "p", version: "1", source: "s", tgz: "t", replaces: { version: "1", source: null, tgz: "o" } })).toBe(false);
    expect(isInstalledPluginRow({ name: "p", version: "1", source: 3, installedAt: "x", toolName: null })).toBe(false);
  });
});

describe("samePlanView", () => {
  const replaced = { version: "1.0.0", source: "npm:p@1.0.0", tgz: "p-1.tgz", installedAt: INSTALLED_AT };
  const base: InstallPlanView = { name: "p", version: "2.0.0", source: "npm:p@2.0.0", tgz: "p-2.tgz", replaces: replaced };

  it("is true for equal plans, with and without a replaced entry", () => {
    expect(samePlanView(base, { ...base, replaces: { ...replaced } })).toBe(true);
    expect(samePlanView({ ...base, replaces: null }, { ...base, replaces: null })).toBe(true);
  });

  // Generated from the objects themselves, so a field added to the type and to these fixtures but
  // forgotten in samePlanView turns this red.
  it("is false when any one field differs, at either level", () => {
    for (const field of Object.keys(base).filter((key) => key !== "replaces")) {
      expect(samePlanView(base, { ...base, [field]: "other" }), field).toBe(false);
    }
    for (const field of Object.keys(replaced)) {
      expect(samePlanView(base, { ...base, replaces: { ...replaced, [field]: "other" } }), `replaces.${field}`).toBe(false);
    }
    expect(samePlanView(base, { ...base, replaces: null })).toBe(false);
    expect(samePlanView({ ...base, replaces: null }, base)).toBe(false);
    expect(samePlanView(base, { ...base, replaces: { ...replaced, source: null } })).toBe(false);
  });
});

describe("request bodies", () => {
  const plan = { name: "p", version: "1.0.0", source: "npm:p@1.0.0", tgz: "x.tgz", replaces: null };

  it("accepts and trims what is required", () => {
    expect(planRequest({ source: "  p  " })).toEqual({ ok: true, value: { source: "p" } });
    expect(installRequest({ source: "  p ", plan })).toEqual({ ok: true, value: { source: "p", plan } });
    expect(uninstallRequest({ name: "@s/p" })).toEqual({ ok: true, value: { name: "@s/p" } });
  });

  it("refuses a missing, empty, non-string or over-long field, and a body that is not an object", () => {
    for (const body of [null, "p", [], {}, { source: "" }, { source: "   " }, { source: 3 }, { source: "x".repeat(301) }])
      expect(planRequest(body).ok).toBe(false);
    expect(uninstallRequest({ name: "x".repeat(215) })).toEqual({ ok: false, error: "name is longer than 214 characters" });
  });

  it("refuses an install that does not carry the whole plan it was shown", () => {
    for (const shown of [undefined, null, {}, { name: "p", version: "1", source: "s", tgz: "t" }]) {
      expect(installRequest({ source: "p", plan: shown }).ok).toBe(false);
    }
  });
});

describe("a file: source from the page (#3721)", () => {
  const plan: InstallPlanView = { name: "p", version: "1.0.0", source: "file:/w/p.tgz", tgz: "p-1.0.0-0123456789ab.tgz", replaces: null };

  it("is refused on Check and Install, whatever its case or padding: a page must not read paths on this machine", () => {
    for (const source of ["file:/etc/passwd.tgz", "  file:./p.tgz ", "FILE:/w/p.tgz", "File:p.tgz"]) {
      expect(planRequest({ source })).toEqual({ ok: false, error: FILE_SOURCE_REFUSED });
      expect(installRequest({ source, plan })).toEqual({ ok: false, error: FILE_SOURCE_REFUSED });
    }
    expect(FILE_SOURCE_REFUSED).toContain("mulmoterminal plugin add");
  });

  it("leaves npm names and github: sources alone, including ones that merely contain file", () => {
    for (const source of ["filesize-plugin", "@file/p", "github:file/p#v1", "p@1.0.0"]) expect(planRequest({ source }).ok).toBe(true);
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
