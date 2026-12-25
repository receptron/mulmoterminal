// @vitest-environment node
import { expect, it } from "vitest";
import { museStartIn, readMuseStart } from "../../../../server/agents/muse/muse-start.js";

const event = (kind: string, record: unknown, recorded_at: unknown = 1_796_241_657_616_243) => JSON.stringify({ payload: { kind, record }, recorded_at });

it("reads the process and the time, in milliseconds", () => {
  const head = [event("created", {}), event("route_facts", { pid: 7, tmux_pane: "$0:@0.%0" })].join("\n");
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
  ["no time", event("route_facts", { pid: 7 }, null)],
  ["a time that is no number", event("route_facts", { pid: 7 }, 1).replace('"recorded_at":1', '"recorded_at":1e400')],
  ["no record", event("route_facts", null)],
  ["lines that are not records", "[]\nnull\n7"],
])("names none for %s", (_name, head) => {
  expect(museStartIn(head)).toBeNull();
});

it("names none for a log that is not there", async () => {
  expect(await readMuseStart("/nowhere/session.jsonl")).toBeNull();
});
