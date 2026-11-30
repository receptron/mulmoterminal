// @vitest-environment node
//
// `mulmoterminal plugin …`: what the arguments ask for, and what each outcome prints.
import { describe, it, expect } from "vitest";
import { exitCodeFor, installResultLines, listLines, parsePluginArgs, planLines, removeResultLines, RESTART_LINE } from "../../bin/plugin-command.js";

const entry = (over: Record<string, string> = {}) => ({
  name: "p",
  version: "1.0.0",
  tgz: "p-1.0.0-0123456789ab.tgz",
  installedAt: "2026-11-30T00:00:00.000Z",
  ...over,
});

describe("parsePluginArgs", () => {
  it("reads each command with its one argument, --yes and --cwd anywhere after it", () => {
    expect(parsePluginArgs(["add", "@s/p@1.0.0"])).toEqual({ action: "add", target: "@s/p@1.0.0", yes: false });
    expect(parsePluginArgs(["add", "--yes", "github:o/r#v1", "--cwd", "/w"])).toEqual({ action: "add", target: "github:o/r#v1", yes: true });
    expect(parsePluginArgs(["remove", "p", "--cwd", "rel"])).toEqual({ action: "remove", target: "p", yes: false });
    expect(parsePluginArgs(["list"])).toEqual({ action: "list", target: null, yes: false });
  });

  it("answers help for nothing, -h or --help", () => {
    for (const args of [[], ["-h"], ["add", "--help"]]) expect(parsePluginArgs(args)).toEqual({ help: true });
  });

  it("refuses an unknown command, an unknown flag, --yes off add, and the wrong number of arguments", () => {
    const errorOf = (args: string[]) => {
      const parsed = parsePluginArgs(args);
      return "error" in parsed ? parsed.error : null;
    };
    expect(errorOf(["install", "p"])).toMatch(/Unknown plugin command: install/);
    expect(errorOf(["toString"])).toMatch(/Unknown plugin command/);
    expect(errorOf(["add", "p", "--force"])).toMatch(/Unknown option for plugin add: --force/);
    expect(errorOf(["remove", "p", "--yes"])).toMatch(/--yes is only for plugin add/);
    expect(errorOf(["add"])).toMatch(/needs exactly one source/);
    expect(errorOf(["add", "a", "b"])).toMatch(/needs exactly one source/);
    expect(errorOf(["remove"])).toMatch(/needs exactly one name/);
    expect(errorOf(["list", "x"])).toMatch(/takes no arguments/);
  });
});

describe("what is printed", () => {
  const plan = { name: "p", version: "2.0.0", source: "npm:p@2.0.0", tgz: "p.tgz", replaces: null };

  it("shows the plan, the version it replaces, and that no code runs now", () => {
    expect(planLines(plan)).toEqual([
      "About to install p@2.0.0",
      "  from npm:p@2.0.0",
      "  Its code is not run now; MulmoTerminal runs it when it next starts.",
    ]);
    expect(planLines({ ...plan, replaces: entry({ source: "npm:p@1.0.0" }) })[2]).toBe("  replacing the installed 1.0.0 (npm:p@1.0.0)");
    expect(planLines({ ...plan, replaces: entry() })[2]).toBe("  replacing the installed 1.0.0");
  });

  it("says restart after a change, and nothing about restarting otherwise", () => {
    expect(installResultLines({ status: "installed", entry: entry(), replaced: entry({ version: "0.9.0" }) })).toEqual([
      "Installed p@1.0.0 (was 0.9.0).",
      RESTART_LINE,
    ]);
    expect(installResultLines({ status: "cancelled", plan })).toEqual(["Not installed."]);
    expect(installResultLines({ status: "failed", error: "boom" })).toEqual(["Not installed: boom"]);
    expect(removeResultLines({ status: "removed", entry: entry() }, "p")).toContain(RESTART_LINE);
    expect(removeResultLines({ status: "not-installed" }, "p")).toEqual(["p is not in the ledger."]);
    expect(removeResultLines({ status: "failed", error: "boom" }, "p")).toEqual(["Not removed: boom"]);
  });

  it("lists entries, says when there are none, and marks an entry without a recorded source", () => {
    expect(listLines([])).toEqual(["No plugins installed."]);
    expect(listLines([entry({ source: "github:o/r#v1" }), entry({ name: "q" })])).toEqual([
      "p@1.0.0  github:o/r#v1  installed 2026-11-30T00:00:00.000Z",
      "q@1.0.0  (source not recorded)  installed 2026-11-30T00:00:00.000Z",
    ]);
  });

  it("exits 0 only for a finished change or a list", () => {
    expect(["installed", "removed", "listed"].map(exitCodeFor)).toEqual([0, 0, 0]);
    expect(["cancelled", "failed", "not-installed"].map(exitCodeFor)).toEqual([1, 1, 1]);
  });
});
