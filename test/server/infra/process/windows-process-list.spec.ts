// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import path from "node:path";
import type * as WindowsPowershell from "../../../../server/infra/process/windows-powershell.js";

const { answered } = vi.hoisted(() => ({ answered: vi.fn<() => Promise<string | null> | undefined>() }));
vi.mock("../../../../server/infra/process/windows-powershell.js", async (importOriginal) => {
  const actual = await importOriginal<typeof WindowsPowershell>();
  return { ...actual, runWindowsScript: (script: string) => answered() ?? actual.runWindowsScript(script) };
});
const { cutBelowAgents, listWindowsProcesses, parseWindowsProcesses } = await import("../../../../server/infra/process/windows-process-list.js");

const parse = (rows: unknown) => parseWindowsProcesses(JSON.stringify(rows))?.running;

describe("parseWindowsProcesses", () => {
  it("keeps each process with its parent, its program and its command line without the quotes, null for one that may not be read", () => {
    const rows = [
      { pid: 4640, ppid: 4, image: "smss.exe", command: null, startedMs: 100 },
      { pid: 8580, ppid: 4640, image: "cmd.exe", command: '"C:\\Windows\\System32\\cmd.exe" /c codex', startedMs: 200 },
    ];
    expect(parse(rows)).toEqual([
      { pid: 4640, ppid: 0, image: "smss.exe", command: null, startedMs: 100 },
      { pid: 8580, ppid: 4640, image: "cmd.exe", command: "C:\\Windows\\System32\\cmd.exe /c codex", startedMs: 200 },
    ]);
  });

  it.each([
    { what: "older than its child", parentMs: 100, ppid: 10 },
    { what: "of the same moment", parentMs: 200, ppid: 10 },
    { what: "younger than its child, so another that got the number", parentMs: 201, ppid: 0 },
  ])("answers $ppid for a parent $what", ({ parentMs, ppid }) => {
    const rows = [
      { pid: 10, ppid: 1, command: "a", startedMs: parentMs },
      { pid: 20, ppid: 10, command: "b", startedMs: 200 },
    ];
    expect(parse(rows)?.find((row) => row.pid === 20)?.ppid).toBe(ppid);
  });

  // cmd, node, codex, and one started by it.
  it.each([
    { starts: [1, 2, 3, 4], kept: [10, 20, 30, 40] },
    { starts: [1, 2, null, 4], kept: [10, 20] },
    { starts: [1, null, 3, 4], kept: [10] },
    { starts: [null, 2, 3, 4], kept: [] },
  ])("leaves out one of an unknown start and all below it ($starts)", ({ starts, kept }) => {
    const rows = starts.map((startedMs, i) => ({ pid: (i + 1) * 10, ppid: i * 10, command: "x", startedMs }));
    expect(parse(rows)?.map((row) => row.pid)).toEqual(kept);
    expect(parse(rows.toReversed())?.map((row) => row.pid)).toEqual(kept.toReversed());
  });

  it("ends for a process that is its own parent", () => {
    expect(
      parse([
        { pid: 0, ppid: 0 },
        { pid: 4, ppid: 0 },
      ]),
    ).toEqual([]);
  });

  it("drops a row without its numbers", () => {
    expect(parse([null, "x", { pid: "1", ppid: 2 }, { pid: 1 }, { pid: 3, ppid: 2, startedMs: 1 }])).toEqual([
      { pid: 3, ppid: 0, image: "", command: null, startedMs: 1 },
    ]);
  });

  it.each(["", "not json", "{}", "null"])("answers null for an output that is no listing (%j)", (stdout) => {
    expect(parseWindowsProcesses(stdout)).toBeNull();
  });
});

describe("cutBelowAgents", () => {
  const cut = (...images: string[]) =>
    cutBelowAgents(images.map((image, i) => ({ pid: i + 1, ppid: i, image, command: null, startedMs: 1 }))).map((row) => row.ppid);

  it.each([
    { how: "by npm", chain: ["cmd.exe", "Node.exe", "codex.exe"], parents: [0, 1, 2] },
    { how: "by its own program", chain: ["codex.exe", "powershell.exe", "codex.exe"], parents: [0, 0, 0] },
    { how: "by npm, with one that it started", chain: ["cmd.exe", "node.exe", "codex.exe", "cmd.exe", "codex.exe"], parents: [0, 1, 2, 0, 4] },
    { how: "under another name, with one that it started", chain: ["CMD.EXE", "agent.v2.exe", "powershell.exe", "codex.exe"], parents: [0, 1, 0, 0] },
    { how: "in a way that is not known", chain: ["launcher.exe", "codex.exe"], parents: [0, 0] },
  ])("goes from the pane only through what starts an agent: $how", ({ chain, parents }) => {
    expect(cut(...chain)).toEqual(parents);
  });
});

describe("listWindowsProcesses", () => {
  // The pane's process 100 has ended. Its number is the parent of one that was started long before, by an earlier owner of it.
  const STALE_CHILD = { pid: 300, ppid: 100, command: "codex", startedMs: 5 };
  const listing = (...rows: unknown[]) => answered.mockResolvedValueOnce(JSON.stringify(rows));

  it("gives the processes when each root is there since it was named", async () => {
    listing({ pid: 100, ppid: 1, command: "cmd", startedMs: 50 });
    expect(await listWindowsProcesses([100], 50)).toHaveLength(1);
  });

  it.each([
    { what: "has ended", rows: [STALE_CHILD], said: "ended" },
    { what: "is another that got the number", rows: [STALE_CHILD, { pid: 100, ppid: 1, command: "x", startedMs: 51 }], said: "ended" },
    { what: "has no known start", rows: [STALE_CHILD, { pid: 100, ppid: 1, command: "x", startedMs: null }], said: null },
  ])("says $said when the root $what", async ({ rows, said }) => {
    listing(...rows);
    expect(await listWindowsProcesses([100], 50)).toBe(said);
  });

  it("says nothing when only some of the roots run, and that all have ended for none, without asking", async () => {
    listing({ pid: 100, ppid: 1, command: "cmd", startedMs: 50 });
    expect(await listWindowsProcesses([100, 200], 50)).toBeNull();
    answered.mockClear();
    expect(await listWindowsProcesses([], 50)).toBe("ended");
    expect(answered).not.toHaveBeenCalled();
  });

  it("is null when Windows could not be asked", async () => {
    answered.mockResolvedValueOnce(null);
    expect(await listWindowsProcesses([100], 50)).toBeNull();
  });
});

describe.runIf(process.platform === "win32")("listWindowsProcesses on Windows", () => {
  it("lists this process under its parent, with its command line and start", async () => {
    const listed = await listWindowsProcesses([process.pid], Date.now());
    const own = (Array.isArray(listed) ? listed : []).find((row) => row.pid === process.pid);
    expect(own).toMatchObject({ ppid: process.ppid, image: path.basename(process.execPath) });
    expect(own?.command).toContain("node");
    expect(Math.abs((own?.startedMs ?? 0) - performance.timeOrigin)).toBeLessThan(30_000);
  }, 60_000);
});
