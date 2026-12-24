// @vitest-environment node
// What has happened is written once it can be (#4308), and only once.
import { beforeEach, expect, it, vi } from "vitest";
import { createSavedMap, type SavedMap } from "../../../../server/infra/fs/saved-map.js";

const write = vi.fn<(records: readonly string[]) => Promise<void>>();
let map: SavedMap<string>;

beforeEach(() => {
  write.mockReset().mockResolvedValue(undefined);
  map = createSavedMap<string>({ file: { read: async () => null, write }, restore: () => new Map(), unsaved: "not saved" });
});

const nothing = (): void => undefined;

it("writes what it could not with the next record, and then no more", async () => {
  vi.spyOn(console, "warn").mockImplementation(nothing);
  write.mockRejectedValueOnce(new Error("no space")).mockRejectedValueOnce(new Error("no space"));
  await map.record((records) => void records.set("a", "one"));
  await map.record(nothing);
  await map.record(nothing);
  await map.record(nothing);
  expect(write.mock.calls).toEqual([[["one"]], [["one"]], [["one"]]]);
});

it("has written it with a change made since", async () => {
  vi.spyOn(console, "warn").mockImplementation(nothing);
  write.mockRejectedValueOnce(new Error("no space"));
  await map.record((records) => void records.set("a", "one"));
  await map.change((records) => void records.set("b", "two"));
  await map.record(nothing);
  expect(write.mock.calls).toEqual([[["one"]], [["one", "two"]]]);
});

it("answers what it holds this moment, and nothing before it was read", async () => {
  expect(map.now().size).toBe(0);
  const changing = map.change((records) => void records.set("a", "one"));
  expect(map.now().size).toBe(0);
  await changing;
  expect([...map.now()]).toEqual([["a", "one"]]);
});
