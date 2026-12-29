// @vitest-environment node
import { describe, it, expect } from "vitest";
import { judgeShells, type MachineView } from "../../../../server/session/activity/background-servers.js";

// As measured on Claude Code 2.1.358: claude (10) listens on a port itself, and each background shell (20, 30) holds its own
// output file, as does the command it runs (21, 31).
const output = (pid: number, id: string) => ({ pid, name: `/private/tmp/claude-501/-repo/s1/tasks/${id}.output` });
const machine = (over: Partial<MachineView> = {}): MachineView => ({
  outputs: [output(20, "work"), output(21, "work"), output(30, "server"), output(31, "server")],
  listeners: new Set([10, 31]),
  processes: [
    { pid: 10, ppid: 1 },
    { pid: 20, ppid: 10 },
    { pid: 21, ppid: 20 },
    { pid: 30, ppid: 10 },
    { pid: 31, ppid: 30 },
  ],
  ...over,
});

describe("judgeShells", () => {
  it("tells a server from work, with claude's own port counting for neither", () => {
    expect(judgeShells(["work", "server"], machine())).toEqual({ servers: 1, work: 1, unknown: 0 });
  });

  it("finds a server that sends its own output elsewhere, below the shell that wraps it", () => {
    expect(judgeShells(["server"], machine({ outputs: [output(30, "server")] }))).toEqual({ servers: 1, work: 0, unknown: 0 });
  });

  it("finds a server whose shell is gone, by the output it holds", () => {
    expect(judgeShells(["server"], machine({ outputs: [output(31, "server")], processes: [{ pid: 31, ppid: 1 }] }))).toMatchObject({ servers: 1 });
  });

  it("cannot tell a task that no process is found for", () => {
    expect(judgeShells(["gone"], machine())).toEqual({ servers: 0, work: 0, unknown: 1 });
    expect(judgeShells(["erver"], machine())).toMatchObject({ unknown: 1 });
    expect(judgeShells([""], machine({ outputs: [output(31, "")] }))).toMatchObject({ unknown: 1 });
  });

  it("calls a server that does not listen yet work", () => {
    expect(judgeShells(["server"], machine({ listeners: new Set([10]) }))).toEqual({ servers: 0, work: 1, unknown: 0 });
  });

  it("answers for none", () => {
    expect(judgeShells([], machine())).toEqual({ servers: 0, work: 0, unknown: 0 });
  });
});
