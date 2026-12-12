import { describe, expect, it } from "vitest";
import {
  checkDataSourceKeyInput,
  dataSourceKeyOrigin,
  dataSourceKeyStatuses,
  MAX_DATA_SOURCE_KEY_CHARS,
  parseStoredDataSourceKeys,
  resolveDataSourceKey,
  withDataSourceKey,
} from "../../common/dataSourceKeys";
import { DATA_SOURCES, isDataSourceId } from "../../common/dataSources";

describe("resolveDataSourceKey / dataSourceKeyOrigin", () => {
  const cases: [string | undefined, string | undefined, string | null, string][] = [
    ["env-key", "saved-key", "env-key", "env"],
    ["  env-key  ", undefined, "env-key", "env"],
    [undefined, "saved-key", "saved-key", "settings"],
    ["", "saved-key", "saved-key", "settings"],
    ["   ", "saved-key", "saved-key", "settings"],
    [undefined, undefined, null, "none"],
    ["", "", null, "none"],
    [" ", "  ", null, "none"],
  ];
  it.each(cases)("env %j, saved %j -> %j from %s", (env, saved, key, origin) => {
    expect(resolveDataSourceKey(env, saved)).toBe(key);
    expect(dataSourceKeyOrigin(env, saved)).toBe(origin);
  });
});

describe("dataSourceKeyStatuses", () => {
  it("lists every source in order, reading each one's own env var", () => {
    expect(dataSourceKeyStatuses({ ESTAT_APP_ID: "x" }, {})).toEqual([
      { id: "estat", origin: "env", saved: false },
      { id: "edinet", origin: "none", saved: false },
      { id: "gbiz", origin: "none", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
    expect(dataSourceKeyStatuses({ EDINET_API_KEY: "x" }, {})).toEqual([
      { id: "estat", origin: "none", saved: false },
      { id: "edinet", origin: "env", saved: false },
      { id: "gbiz", origin: "none", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
    expect(dataSourceKeyStatuses({ GBIZINFO_API_TOKEN: "x" }, {})).toEqual([
      { id: "estat", origin: "none", saved: false },
      { id: "edinet", origin: "none", saved: false },
      { id: "gbiz", origin: "env", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
    expect(dataSourceKeyStatuses({}, { estat: "y" })).toEqual([
      { id: "estat", origin: "settings", saved: true },
      { id: "edinet", origin: "none", saved: false },
      { id: "gbiz", origin: "none", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
    expect(dataSourceKeyStatuses({}, {})).toEqual(DATA_SOURCES.map((source) => ({ id: source.id, origin: "none", saved: false })));
  });
  it("ignores an unrelated env var", () => {
    expect(dataSourceKeyStatuses({ OTHER_KEY: "x" }, {})).toEqual([
      { id: "estat", origin: "none", saved: false },
      { id: "edinet", origin: "none", saved: false },
      { id: "gbiz", origin: "none", saved: false },
      { id: "houjin", origin: "none", saved: false },
      { id: "fred", origin: "none", saved: false },
      { id: "sec", origin: "none", saved: false },
    ]);
  });
});

describe("parseStoredDataSourceKeys", () => {
  it("keeps known sources with a non-empty string", () => {
    expect(parseStoredDataSourceKeys({ estat: "abc" })).toEqual({ estat: "abc" });
  });
  it.each([null, undefined, 42, "text", [], ["estat"], true])("reads %j as empty", (parsed) => {
    expect(parseStoredDataSourceKeys(parsed)).toEqual({});
  });
  it("drops unknown ids, empty strings and non-strings", () => {
    expect(parseStoredDataSourceKeys({ estat: "", unknown: "x" })).toEqual({});
    expect(parseStoredDataSourceKeys({ estat: 123 })).toEqual({});
    expect(parseStoredDataSourceKeys({ estat: { value: "x" } })).toEqual({});
  });
});

describe("checkDataSourceKeyInput", () => {
  it("accepts a key and trims its ends", () => {
    expect(checkDataSourceKeyInput("  abc123  ")).toEqual({ ok: true, value: "abc123" });
    expect(checkDataSourceKeyInput("a".repeat(MAX_DATA_SOURCE_KEY_CHARS))).toEqual({ ok: true, value: "a".repeat(MAX_DATA_SOURCE_KEY_CHARS) });
  });
  it.each([undefined, null, 12, {}, [], true])("refuses %j as not a string", (value) => {
    expect(checkDataSourceKeyInput(value)).toEqual({ ok: false, error: "key must be a string" });
  });
  it.each(["", "   ", "\n\t"])("refuses %j as empty", (value) => {
    expect(checkDataSourceKeyInput(value)).toEqual({ ok: false, error: "key is empty" });
  });
  it("refuses a key over the limit", () => {
    expect(checkDataSourceKeyInput("a".repeat(MAX_DATA_SOURCE_KEY_CHARS + 1)).ok).toBe(false);
  });
  it.each(["ab cd", "ab\ncd", "ab\tcd", "ab\u0000cd", "ab\u007fcd"])("refuses an inner break in %j", (value) => {
    expect(checkDataSourceKeyInput(value)).toEqual({ ok: false, error: "key contains a space or a control character" });
  });
  it("never repeats the value in an error", () => {
    const secret = `secret ${"z".repeat(10)}`;
    const answer = checkDataSourceKeyInput(secret);
    expect(answer.ok).toBe(false);
    expect(JSON.stringify(answer)).not.toContain("zzzzzzzzzz");
  });
});

describe("withDataSourceKey", () => {
  it("sets and removes without touching the input", () => {
    const before = { estat: "old" } as const;
    expect(withDataSourceKey(before, "estat", "new")).toEqual({ estat: "new" });
    expect(withDataSourceKey(before, "estat", null)).toEqual({});
    expect(before).toEqual({ estat: "old" });
  });
  it("removing an absent key leaves an empty set", () => {
    expect(withDataSourceKey({}, "estat", null)).toEqual({});
  });
});

describe("isDataSourceId", () => {
  it.each([
    ["estat", true],
    ["ESTAT", false],
    ["", false],
    [null, false],
    [1, false],
    ["toString", false],
  ])("%j -> %s", (value, expected) => {
    expect(isDataSourceId(value)).toBe(expected);
  });
});
