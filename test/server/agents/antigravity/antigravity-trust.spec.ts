// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { antigravityTrusts, isTrustedWorkspace, trustedWorkspacesOf } from "../../../../server/agents/antigravity/antigravity-trust.js";

const identity = (dir: string): string => dir;

describe("trustedWorkspacesOf", () => {
  it("answers the listed directories, skipping entries that are not strings", () => {
    expect(trustedWorkspacesOf({ trustedWorkspaces: ["/a", 3, null, "/b"] })).toEqual(["/a", "/b"]);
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

  it("reads the list from agy's settings file", () => {
    const home = scratch();
    const project = scratch();
    fs.writeFileSync(path.join(home, "settings.json"), JSON.stringify({ trustedWorkspaces: [project] }));
    expect(antigravityTrusts(project, home)).toBe(true);
    expect(antigravityTrusts(path.join(project, "sub"), home)).toBe(false);
  });

  it("trusts nothing when the settings file is missing or not JSON", () => {
    const home = scratch();
    const project = scratch();
    expect(antigravityTrusts(project, home)).toBe(false);
    fs.writeFileSync(path.join(home, "settings.json"), "{ not json");
    expect(antigravityTrusts(project, home)).toBe(false);
  });
});
