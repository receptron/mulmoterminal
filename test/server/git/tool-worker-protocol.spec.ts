// @vitest-environment node
import { describe, it, expect } from "vitest";
import { isToolWorkerReply, isToolWorkerRequest } from "../../../server/git/tool-worker-protocol.js";

const RUN = { kind: "run", id: 1, bin: "git", args: ["status"], opts: { timeoutMs: 1000 } };

describe("isToolWorkerRequest", () => {
  it.each([
    ["a run", RUN],
    ["a run with every option", { ...RUN, opts: { cwd: "/r", env: { A: "1", B: undefined }, timeoutMs: 5, maxStdoutBytes: 10 } }],
    ["a cancel", { kind: "cancel", id: 7 }],
  ])("accepts %s", (_label, value) => {
    expect(isToolWorkerRequest(value)).toBe(true);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a string", "run"],
    ["no id", { kind: "cancel" }],
    ["a fractional id", { kind: "cancel", id: 1.5 }],
    ["an unknown kind", { kind: "kill", id: 1 }],
    ["a run without args", { ...RUN, args: undefined }],
    ["a run with a non-string arg", { ...RUN, args: ["a", 1] }],
    ["a run without a bin", { ...RUN, bin: undefined }],
    ["a run without options", { ...RUN, opts: undefined }],
    ["a run without a timeout", { ...RUN, opts: {} }],
    ["a run with a numeric cwd", { ...RUN, opts: { timeoutMs: 1, cwd: 3 } }],
    ["a run with a non-string env value", { ...RUN, opts: { timeoutMs: 1, env: { A: 1 } } }],
    ["a run with a string limit", { ...RUN, opts: { timeoutMs: 1, maxStdoutBytes: "9" } }],
  ])("rejects %s", (_label, value) => {
    expect(isToolWorkerRequest(value)).toBe(false);
  });
});

describe("isToolWorkerReply", () => {
  const run = { end: "exit", code: 0, stdout: "x", stderr: "" };
  it.each([
    ["an exit", { id: 1, run }],
    ["a timeout with no code", { id: 2, run: { ...run, end: "timeout", code: null } }],
  ])("accepts %s", (_label, value) => {
    expect(isToolWorkerReply(value)).toBe(true);
  });

  it.each([
    ["the ready note", { ready: true }],
    ["no run", { id: 1 }],
    ["an unknown end", { id: 1, run: { ...run, end: "crash" } }],
    ["a string code", { id: 1, run: { ...run, code: "0" } }],
    ["no stderr", { id: 1, run: { end: "exit", code: 0, stdout: "" } }],
    ["a string id", { id: "1", run }],
  ])("rejects %s", (_label, value) => {
    expect(isToolWorkerReply(value)).toBe(false);
  });
});
