// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { antigravityMayAskTrust, antigravityTrusts, isTrustedWorkspace, trustedWorkspacesOf } from "../../../../server/agents/antigravity/antigravity-trust.js";

const identity = (dir: string): string => dir;

describe("trustedWorkspacesOf", () => {
  it("answers the listed directories, skipping entries that are not strings", () => {
    expect(trustedWorkspacesOf({ trustedWorkspaces: ["/a", 3, null, "/b"] })).toEqual(["/a", "/b"]);
  });

  // How agy reads these is not known, and resolving them would trust the server's own directory.
  it("drops empty and relative entries", () => {
    expect(trustedWorkspacesOf({ trustedWorkspaces: ["", ".", "work/alpha", "/work/alpha"] })).toEqual(["/work/alpha"]);
  });

  it("answers none for settings that are missing or not that shape", () => {
    [null, undefined, "x", [], {}, { trustedWorkspaces: "/a" }, { trustedWorkspaces: { a: 1 } }].forEach((settings) =>
      expect(trustedWorkspacesOf(settings)).toEqual([]),
    );
  });
});

describe("isTrustedWorkspace", () => {
  it("trusts a listed directory, written with or without a trailing separator", () => {
    expect(isTrustedWorkspace("/work/alpha", ["/work/alpha"], identity)).toBe(true);
    expect(isTrustedWorkspace("/work/alpha/", ["/work/alpha"], identity)).toBe(true);
    expect(isTrustedWorkspace("/work/alpha", ["/work/alpha/"], identity)).toBe(true);
  });

  // agy asks again in a subdirectory of a trusted one, and in its parent.
  it("does not trust a subdirectory, a parent or a sibling of a listed directory", () => {
    expect(isTrustedWorkspace("/work/alpha/sub", ["/work/alpha"], identity)).toBe(false);
    expect(isTrustedWorkspace("/work", ["/work/alpha"], identity)).toBe(false);
    expect(isTrustedWorkspace("/work/alphabet", ["/work/alpha"], identity)).toBe(false);
    expect(isTrustedWorkspace("/work/alpha", [], identity)).toBe(false);
  });

  it("matches a directory reached through a link to the one it resolves to, either way round", () => {
    const resolve = (dir: string): string => dir.replace(/^\/tmp/u, "/private/tmp");
    expect(isTrustedWorkspace("/tmp/x", ["/private/tmp/x"], resolve)).toBe(true);
    expect(isTrustedWorkspace("/private/tmp/x", ["/tmp/x"], resolve)).toBe(true);
  });
});

describe("antigravityTrusts", () => {
  const made: string[] = [];
  afterEach(() => made.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
  const scratch = (): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agy-trust-")));
    made.push(dir);
    return dir;
  };

  it("reads the list from agy's settings file", async () => {
    const home = scratch();
    const project = scratch();
    fs.writeFileSync(path.join(home, "settings.json"), JSON.stringify({ trustedWorkspaces: [project] }));
    await expect(antigravityTrusts(project, home)).resolves.toBe(true);
    await expect(antigravityTrusts(path.join(project, "sub"), home)).resolves.toBe(false);
    expect([project, path.join(project, "sub")].map((dir) => antigravityMayAskTrust(dir, home))).toEqual([false, true]);
  });

  it("trusts nothing when the settings file is missing or not JSON", async () => {
    const home = scratch();
    const project = scratch();
    await expect(antigravityTrusts(project, home)).resolves.toBe(false);
    expect(antigravityMayAskTrust(project, home)).toBe(true);
    fs.writeFileSync(path.join(home, "settings.json"), "{ not json");
    await expect(antigravityTrusts(project, home)).resolves.toBe(false);
  });

  // Named by absolute path, not found on PATH; Node has no mkfifo of its own.
  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => fs.existsSync(candidate));
  it.skipIf(!mkfifo)("trusts nothing, without waiting, when the settings file is a FIFO", async () => {
    const home = scratch();
    execFileSync(String(mkfifo), [path.join(home, "settings.json")]);
    await expect(antigravityTrusts(scratch(), home)).resolves.toBe(false);
  });
});
