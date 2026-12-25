// @vitest-environment node
import { describe, it, expect } from "vitest";
import { listWindowsProcesses, parseWindowsProcesses } from "../../../../server/infra/process/windows-process-list.js";

const parse = (rows: unknown) => parseWindowsProcesses(JSON.stringify(rows));

describe("parseWindowsProcesses", () => {
  it("keeps each process with its parent and command line, null for one that may not be read", () => {
    const rows = [
      { pid: 4640, ppid: 4, command: null, startedMs: 100 },
      { pid: 8580, ppid: 4640, command: '"C:\\Windows\\System32\\cmd.exe" /c codex', startedMs: 200 },
    ];
    expect(parse(rows)).toEqual([
      { pid: 4640, ppid: 4, command: null, startedMs: 100 },
      { pid: 8580, ppid: 4640, command: '"C:\\Windows\\System32\\cmd.exe" /c codex', startedMs: 200 },
    ]);
  });

  it.each([
    { what: "older than its child", parentMs: 100, childMs: 200, ppid: 10 },
    { what: "of the same moment", parentMs: 200, childMs: 200, ppid: 10 },
    { what: "younger than its child, so another that got the number", parentMs: 201, childMs: 200, ppid: 0 },
    { what: "of an unknown start", parentMs: null, childMs: 200, ppid: 10 },
    { what: "started, and the child's start unknown", parentMs: 100, childMs: null, ppid: 10 },
  ])("answers $ppid for a parent $what", ({ parentMs, childMs, ppid }) => {
    const rows = [
      { pid: 10, ppid: 1, command: "a", startedMs: parentMs },
      { pid: 20, ppid: 10, command: "b", startedMs: childMs },
    ];
    expect(parse(rows)?.find((row) => row.pid === 20)?.ppid).toBe(ppid);
  });

  it("drops a row without its numbers", () => {
    expect(parse([null, "x", { pid: "1", ppid: 2 }, { pid: 1 }, { pid: 3, ppid: 2 }])).toEqual([{ pid: 3, ppid: 2, command: null, startedMs: null }]);
  });

  it.each(["", "not json", "{}", "null"])("answers null for an output that is no listing (%j)", (stdout) => {
    expect(parseWindowsProcesses(stdout)).toBeNull();
  });
});

describe.runIf(process.platform === "win32")("listWindowsProcesses on Windows", () => {
  it("lists this process under its parent, with its command line and start", async () => {
    const own = (await listWindowsProcesses())?.find((row) => row.pid === process.pid);
    expect(own).toMatchObject({ ppid: process.ppid });
    expect(own?.command).toContain("node");
    expect(Math.abs((own?.startedMs ?? 0) - performance.timeOrigin)).toBeLessThan(30_000);
  }, 60_000);
});
