// @vitest-environment node
// The capture's range at the process boundary: with no history asked for, tmux gets no `-S` at all
// and captures the visible pane alone; a permission answer must not read a menu out of scrollback.
import { describe, expect, it, vi } from "vitest";

const spawned = vi.hoisted(() => ({ argv: [] as string[][] }));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCapture: (_file: string, args: string[]) => {
    spawned.argv.push(args);
    return { status: 0, stdout: "", stderr: "" };
  },
}));

const { tmuxCaptureStyledPane } = await import("../../../../server/infra/process/tmux");

const captureArgs = (historyLines: number): string[] => {
  spawned.argv = [];
  tmuxCaptureStyledPane("11111111-2222-4333-8444-555555555555", historyLines);
  return spawned.argv.find((args) => args.includes("capture-pane")) ?? [];
};

describe("tmuxCaptureStyledPane", () => {
  it("asks for no start line when no history is wanted", () => {
    const args = captureArgs(0);
    expect(args).toContain("capture-pane");
    expect(args).not.toContain("-S");
  });

  it("starts that many lines back when history is wanted", () => {
    const args = captureArgs(100);
    expect(args.slice(args.indexOf("-S"), args.indexOf("-S") + 2)).toEqual(["-S", "-100"]);
  });
});

describe("tmuxPaneInModeNow", async () => {
  const { tmuxPaneInModeNow } = await import("../../../../server/infra/process/tmux");
  it("asks tmux for pane_in_mode", () => {
    spawned.argv = [];
    tmuxPaneInModeNow("11111111-2222-4333-8444-555555555555");
    expect(spawned.argv.some((args) => args.includes("display-message") && args.includes("#{pane_in_mode}"))).toBe(true);
  });
});

describe("tmuxSessionClientPidsNow", async () => {
  const { parseClientPids, tmuxSessionClientPidsNow } = await import("../../../../server/infra/process/tmux");
  it("lists the exact session's clients by pid", () => {
    spawned.argv = [];
    tmuxSessionClientPidsNow("11111111-2222-4333-8444-555555555555");
    const args = spawned.argv.find((argv) => argv.includes("list-clients")) ?? [];
    expect(args.slice(args.indexOf("-t"), args.indexOf("-t") + 2)).toEqual(["-t", "=mt-11111111-2222-4333-8444-555555555555"]);
    expect(args).toContain("#{client_pid}");
  });

  it("parses one pid a line and drops anything that is not one", () => {
    expect(parseClientPids("29421\n 301 \n\nabc\n0\n")).toEqual([29421, 301]);
    expect(parseClientPids("")).toEqual([]);
  });
});
