// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { museStartIn, readMuseStart } from "../../../../server/agents/muse/muse-start.js";

const event = (kind: string, record: unknown, recorded_at: unknown = 1_796_241_657_616_243) => JSON.stringify({ payload: { kind, record }, recorded_at });

it("reads the process and the time, in milliseconds", () => {
  const head = [event("created", {}), "", event("facts", { pid: 6 }), event("route_facts", { pid: 7, tmux_pane: "$0:@0.%0" })].join("\n");
  expect(museStartIn(head)).toEqual({ pid: 7, recordedAtMs: 1_796_241_657_616.243 });
});

it("takes the process that began it, not one that resumed it", () => {
  expect(museStartIn([event("route_facts", { pid: 7 }, 1000), event("route_facts", { pid: 8 }, 2000)].join("\n"))?.pid).toBe(7);
});

it.each([
  ["an empty log", ""],
  ["a line cut short", event("route_facts", { pid: 7 }).slice(0, -5)],
  ["no such record", event("created", { pid: 7 })],
  ["no pid", event("route_facts", {})],
  ["a pid that is not a number", event("route_facts", { pid: "7" })],
  ["no pid in the first one, though a resume has one", [event("route_facts", {}), event("route_facts", { pid: 8 })].join("\n")],
  ["no time", event("route_facts", { pid: 7 }, null)],
  ["a time that is no number", event("route_facts", { pid: 7 }, 1).replace('"recorded_at":1', '"recorded_at":1e400')],
  ["no record", event("route_facts", null)],
  ["lines that are not records", "[]\nnull\n7"],
])("names none for %s", (_name, head) => {
  expect(museStartIn(head)).toBeNull();
});

it("says that a log cannot be read", async () => {
  expect(await readMuseStart("/nowhere/session.jsonl")).toBeUndefined();
});

it("reads the head of a log and no more", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mt-muse-start-"));
  const startAfter = async (kb: number) => {
    const log = path.join(dir, `${kb}.jsonl`);
    writeFileSync(log, `${event("created", { text: "x".repeat(kb * 1024) })}\n${event("route_facts", { pid: 7 })}\n`);
    return (await readMuseStart(log))?.pid;
  };
  try {
    expect([await startAfter(60), await startAfter(70)]).toEqual([7, undefined]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
