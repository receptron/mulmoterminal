import { describe, it, expect } from "vitest";

import { filterPresetChips } from "../../../src/components/presetFilter";
import type { CwdPreset } from "../../../src/components/presets";

const chip = (label: string, path: string): CwdPreset => ({ label, path });
const CHIPS = [
  chip("WORKSPACE", "/home/me/ws"),
  chip("api", "/home/me/work/clients/acme/api"),
  chip("api", "/home/me/oss/api"),
  chip("web", "/home/me/work/web"),
  chip("ドキュメント", "/home/me/ドキュメント"),
  chip("tool", "C:\\Users\\me\\Work\\tool"),
];
const pathsOf = (chips: CwdPreset[]): string[] => chips.map((c) => c.path);

describe("filterPresetChips", () => {
  it("keeps every chip for a blank query", () => {
    expect(filterPresetChips(CHIPS, "")).toEqual(CHIPS);
    expect(filterPresetChips(CHIPS, "  \t ")).toEqual(CHIPS);
  });

  it("matches the label, ignoring case", () => {
    expect(pathsOf(filterPresetChips(CHIPS, "WEB"))).toEqual(["/home/me/work/web"]);
    expect(pathsOf(filterPresetChips(CHIPS, "workspace"))).toEqual(["/home/me/ws"]);
  });

  it("matches the path, so a parent folder narrows to the projects under it", () => {
    expect(pathsOf(filterPresetChips(CHIPS, "clients"))).toEqual(["/home/me/work/clients/acme/api"]);
    expect(pathsOf(filterPresetChips(CHIPS, "work/"))).toEqual(["/home/me/work/clients/acme/api", "/home/me/work/web", "C:\\Users\\me\\Work\\tool"]);
  });

  it("needs every word, in any order, across the label and the path", () => {
    expect(pathsOf(filterPresetChips(CHIPS, "api oss"))).toEqual(["/home/me/oss/api"]);
    expect(pathsOf(filterPresetChips(CHIPS, "oss api"))).toEqual(["/home/me/oss/api"]);
    expect(pathsOf(filterPresetChips(CHIPS, "api web"))).toEqual([]);
    expect(pathsOf(filterPresetChips(CHIPS, "workspace ws"))).toEqual(["/home/me/ws"]);
    expect(pathsOf(filterPresetChips(CHIPS, "ws workspace"))).toEqual(["/home/me/ws"]);
  });

  it("reads \\ and / alike, in the query and in the path", () => {
    expect(pathsOf(filterPresetChips(CHIPS, "work/tool"))).toEqual(["C:\\Users\\me\\Work\\tool"]);
    expect(pathsOf(filterPresetChips(CHIPS, "work\\tool"))).toEqual(["C:\\Users\\me\\Work\\tool"]);
    expect(pathsOf(filterPresetChips(CHIPS, "work\\web"))).toEqual(["/home/me/work/web"]);
  });

  it("does not match across the label and the path as one string", () => {
    expect(filterPresetChips([chip("web", "/x/y")], "web/x")).toEqual([]);
  });

  it("matches non-latin names", () => {
    expect(pathsOf(filterPresetChips(CHIPS, "ドキュ"))).toEqual(["/home/me/ドキュメント"]);
  });

  it("treats regular-expression characters as text", () => {
    expect(pathsOf(filterPresetChips([chip("a.b", "/a.b"), chip("axb", "/axb")], "a.b"))).toEqual(["/a.b"]);
    expect(filterPresetChips(CHIPS, "(")).toEqual([]);
  });

  it("keeps the order, keeps extra fields, and never mutates the list", () => {
    const launch = CHIPS.map((c, i) => ({ ...c, isWorkspace: i === 0 }));
    const copy = launch.map((c) => ({ ...c }));
    const kept = filterPresetChips(launch, "me");
    expect(kept).toEqual(launch);
    expect(kept).not.toBe(launch);
    expect(kept[0]?.isWorkspace).toBe(true);
    expect(launch).toEqual(copy);
  });
});
