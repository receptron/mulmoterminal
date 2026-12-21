// @vitest-environment node
import { describe, it, expect } from "vitest";
import { reclaimUnansweringPsmuxSession, type PsmuxReclaimCell, type PsmuxReclaimDeps } from "../../../../server/infra/process/psmuxReclaim";
import type { PsmuxRead } from "../../../../server/infra/process/psmuxUnanswering";

const ID = "e0236bf0-51de-495a-8a7c-17f702ffd4df";
const NAME = `mt-${ID}`;
const RECORD = "4242:133790000000000000";
const SILENT: PsmuxRead = { status: 0, stdout: "", stderr: "" };
const ANSWER: PsmuxRead = { status: 0, stdout: `${NAME}\n`, stderr: "" };
const ERROR: PsmuxRead = { status: 1, stdout: "", stderr: "psmux: can't find session" };

interface Script {
  exists?: boolean;
  reads?: PsmuxRead[];
  pidFiles?: (string | null)[];
  creationTime?: string | null;
  endStatus?: number | null;
}

/** A cell that is connected and authorized; authorization is logged and answered asynchronously. */
function cell(log: string[], overrides: Partial<PsmuxReclaimCell> = {}): PsmuxReclaimCell {
  return {
    authorized: async () => (log.push("authorize"), true),
    connected: () => true,
    ...overrides,
  };
}

function harness(script: Script) {
  const log: string[] = [];
  const reads = [...(script.reads ?? [SILENT, SILENT])];
  const pidFiles = [...(script.pidFiles ?? [RECORD, RECORD])];
  const deps: PsmuxReclaimDeps = {
    hasSession: async () => (log.push("has-session"), script.exists ?? true),
    readSessionName: async () => (log.push("read"), reads.shift() ?? SILENT),
    readPidFile: async () => (log.push("pid-file"), pidFiles.length > 1 ? (pidFiles.shift() ?? null) : (pidFiles[0] ?? null)),
    processCreationTime: async (pid) => (log.push(`creation ${pid}`), script.creationTime === undefined ? "133790000000000000" : script.creationTime),
    endProcessTree: async (pid) => (log.push(`end ${pid}`), script.endStatus === undefined ? 0 : script.endStatus),
    sessionName: (id) => `mt-${id}`,
    warn: (message) => log.push(`warn ${message}`),
  };
  return { deps, log, ended: () => log.filter((entry) => entry.startsWith("end ")) };
}

describe("reclaimUnansweringPsmuxSession", () => {
  it("ends a silent server whose recorded identity still holds", async () => {
    const { deps, log, ended } = harness({});
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe("ended");
    expect(ended()).toEqual(["end 4242"]);
    // The pid file is read before the probes and again just before acting on it.
    // Authorization may wait, so it comes before the identity checks that the end relies on.
    expect(log.filter((entry) => !entry.startsWith("warn"))).toEqual([
      "has-session",
      "pid-file",
      "read",
      "read",
      "authorize",
      "pid-file",
      "creation 4242",
      "end 4242",
    ]);
  });

  it("asks nothing more of a session has-session does not find", async () => {
    const { deps, log } = harness({ exists: false });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe("absent");
    expect(log).toEqual(["has-session"]);
  });

  it("leaves an answering server after one read", async () => {
    const { deps, log, ended } = harness({ reads: [ANSWER] });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe("answering");
    expect(log.filter((entry) => entry === "read")).toHaveLength(1);
    expect(ended()).toEqual([]);
  });

  it("leaves a server that answers the second read", async () => {
    const { deps, log, ended } = harness({ reads: [SILENT, ANSWER] });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe("answering");
    expect(ended()).toEqual([]);
  });

  it.each([
    ["an error answer", [ERROR]],
    ["a wrong name", [{ status: 0, stdout: "mt-other\n", stderr: "" }]],
    ["silence, then an error", [SILENT, ERROR]],
  ])("ends nothing on %s", async (_label, reads) => {
    const { deps, log, ended } = harness({ reads });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe("inconclusive");
    expect(ended()).toEqual([]);
  });

  it.each([
    ["no pid file", [null], "no-identity"],
    ["a bare pid", ["4242"], "no-identity"],
    ["a pid file rewritten during the probes", [RECORD, "4343:133790000000000099"], "replaced"],
    ["a pid file removed during the probes", [RECORD, null], "replaced"],
  ])("ends nothing with %s", async (_label, pidFiles, outcome) => {
    const { deps, log, ended } = harness({ pidFiles });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe(outcome);
    expect(ended()).toEqual([]);
  });

  it.each([
    ["another process now has the pid", "133790000000000001"],
    ["the pid is gone", null],
  ])("ends nothing when %s", async (_label, creationTime) => {
    const { deps, log, ended } = harness({ creationTime });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe("identity-mismatch");
    expect(ended()).toEqual([]);
  });

  it("ends nothing once the cell that asked has left, and checks that after the identity", async () => {
    const { deps, log, ended } = harness({});
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log, { connected: () => !log.includes("creation 4242") }))).toBe("abandoned");
    expect(ended()).toEqual([]);
  });

  it("asks nothing more of a cell that has already left", async () => {
    const { deps, log, ended } = harness({});
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log, { connected: () => false }))).toBe("abandoned");
    expect(log).not.toContain("authorize");
    expect(log.filter((entry) => entry === "pid-file")).toHaveLength(1);
    expect(log.some((entry) => entry.startsWith("creation"))).toBe(false);
    expect(ended()).toEqual([]);
  });

  it("ends nothing for a cell whose asynchronous authorization is refused", async () => {
    const { deps, log, ended } = harness({});
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log, { authorized: () => Promise.resolve(false) }))).toBe("refused");
    expect(ended()).toEqual([]);
  });

  it("ends nothing while the authorization is pending", async () => {
    const { deps, log, ended } = harness({});
    const answers: ((answer: boolean) => void)[] = [];
    const pending = reclaimUnansweringPsmuxSession(ID, deps, cell(log, { authorized: () => new Promise((resolve) => answers.push(resolve)) }));
    await new Promise((resolve) => setImmediate(resolve));
    expect(ended()).toEqual([]);
    expect(answers).toHaveLength(1);
    answers[0]?.(true);
    expect(await pending).toBe("ended");
  });

  it("ends nothing for a cell that leaves while it is being authorized", async () => {
    const { deps, log, ended } = harness({});
    let connected = true;
    const leaving = cell(log, { connected: () => connected, authorized: async () => ((connected = false), true) });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, leaving)).toBe("abandoned");
    expect(ended()).toEqual([]);
  });

  it.each([
    ["its pid is reused", { creationTime: "133790000000000001" }, "identity-mismatch"],
    ["its server is replaced", { pidFiles: [RECORD, "4343:133790000000000099"] }, "replaced"],
  ])("ends nothing when, during the authorization, %s", async (_label, script, outcome) => {
    const { deps, log, ended } = harness(script);
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe(outcome);
    expect(log.indexOf("authorize")).toBeLessThan(log.lastIndexOf("pid-file"));
    expect(ended()).toEqual([]);
  });

  it.each([1, null])("reports an attempt that exited %s as failed", async (endStatus) => {
    const { deps, log } = harness({ endStatus });
    expect(await reclaimUnansweringPsmuxSession(ID, deps, cell(log))).toBe("end-failed");
    expect(log.some((entry) => entry.startsWith("warn") && entry.includes("end-failed"))).toBe(true);
  });
});
