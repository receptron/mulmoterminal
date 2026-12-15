// @vitest-environment node
//
// The rules agy and cursor now share. Their own specs pin what an ENTRY looks like; this one pins
// the half neither of them owns any more, over generated keys rather than the handful a hand-written
// case would think of — which is the point, because the keys that break this are the ones nobody
// types (`__proto__` arrives only out of `JSON.parse`, never out of an object literal).
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TOOL_GROUPS, toolGroupServerId, type ToolGroup } from "../../../../common/toolGroups.js";
import { OUR_GUI_SERVER_IDS } from "../../../../server/agents/mcp/gui-mcp-bridge.js";
import { mcpConfigFileAfter, mergeOurMcpServers, readMcpConfigFile, type McpConfigFile } from "../../../../server/agents/mcp/mcp-config-file.js";

const entry = (group: ToolGroup) => ({ command: "node", args: ["--group", group] });

// Keys a user's file can really carry. The first six are the ones that resolve through
// Object.prototype if a merge uses `merged[id] = …`; the rest are ordinary.
const HOSTILE_KEYS = ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty", "valueOf"];
const PLAIN_KEYS = ["their-server", "z-last", "A-first", "a b", "0"];
const USER_KEYS = [...HOSTILE_KEYS, ...PLAIN_KEYS];

// Built the way a real one is — parsed from text — so `__proto__` is an OWN property here too.
const userFile = (keys: readonly string[]): Record<string, unknown> => {
  const fields = keys.map((key, i) => `${JSON.stringify(key)}:{"mine":${i}}`);
  return JSON.parse(`{${fields.join(",")}}`);
};

describe("mergeOurMcpServers", () => {
  it("keeps every entry the user owns, whatever the key is", () => {
    const merged = mergeOurMcpServers(userFile(USER_KEYS), [], entry);
    USER_KEYS.forEach((key, i) => {
      expect(Object.prototype.hasOwnProperty.call(merged, key), `${key} survived as an own property`).toBe(true);
      expect(Object.getOwnPropertyDescriptor(merged, key)?.value).toEqual({ mine: i });
    });
  });

  it("writes exactly the groups given, through the caller's own entry shape", () => {
    const merged = mergeOurMcpServers({}, TOOL_GROUPS, entry);
    expect(Object.keys(merged)).toEqual(TOOL_GROUPS.map(toolGroupServerId));
    TOOL_GROUPS.forEach((group) => expect(merged[toolGroupServerId(group)]).toEqual(entry(group)));
  });

  // A group switched OFF must leave no entry behind — the file is rewritten, not added to.
  it("drops every id of ours that is not in this call's groups", () => {
    const stale = Object.fromEntries([...OUR_GUI_SERVER_IDS].map((id) => [id, { stale: true }]));
    const kept = [TOOL_GROUPS[0]];
    const merged = mergeOurMcpServers({ ...stale, mine: { keep: true } }, kept, entry);
    expect(Object.keys(merged)).toEqual(["mine", toolGroupServerId(TOOL_GROUPS[0])]);
  });

  // Insertion order, with one caveat that is JavaScript's and not ours: an integer-like key such as
  // "0" is enumerated FIRST whatever order it was set in, so the named keys here avoid one.
  it("puts the user's entries first, in their own order, then ours in group order", () => {
    const named = PLAIN_KEYS.filter((key) => !/^\d+$/.test(key));
    const groups = [...TOOL_GROUPS].reverse();
    const merged = mergeOurMcpServers(userFile(named), groups, entry);
    expect(Object.keys(merged)).toEqual([...named, ...groups.map(toolGroupServerId)]);
  });

  it("does not mutate the map it was given", () => {
    const existing = userFile(PLAIN_KEYS);
    const before = JSON.stringify(existing);
    mergeOurMcpServers(existing, TOOL_GROUPS, entry);
    expect(JSON.stringify(existing)).toBe(before);
  });
});

// Named by absolute path, not found on PATH; Node has no mkfifo of its own.
const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => fs.existsSync(candidate));

describe("readMcpConfigFile", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-config-file-"));
  let seq = 0;
  // A fresh name per call so one case cannot read another's file.
  const withBody = (body: string): McpConfigFile | null => {
    const file = path.join(dir, `f${seq++}.json`);
    fs.writeFileSync(file, body, "utf8");
    return readMcpConfigFile(file);
  };

  it("reads no file as empty — there is nothing of the user's to lose", () => {
    expect(readMcpConfigFile(path.join(dir, "absent.json"))).toEqual({ root: {}, servers: {} });
    expect(readMcpConfigFile(path.join(dir, "absent-dir", "mcp.json"))).toEqual({ root: {}, servers: {} });
  });

  // `null` is the refusal: the caller must leave the file alone rather than rewrite it.
  it.each([
    ["not JSON at all", "{"],
    ["an empty file", ""],
    ["a JSON array", "[]"],
    ["a JSON scalar", "3"],
    ["JSON null", "null"],
    ["mcpServers that is not an object", '{"mcpServers":[]}'],
    ["mcpServers that is null", '{"mcpServers":null}'],
    ["mcpServers that is a string", '{"mcpServers":"x"}'],
  ])("refuses %s, so the caller leaves it alone", (_label, body) => {
    expect(withBody(body)).toBeNull();
  });

  it("reads no mcpServers key as an empty map, keeping the rest of the root", () => {
    expect(withBody('{"custom":true}')).toEqual({ root: { custom: true }, servers: {} });
  });

  it("keeps every top-level field beside the map", () => {
    expect(withBody('{"custom":true,"mcpServers":{"a":{"command":"x"}}}')).toEqual({
      root: { custom: true, mcpServers: { a: { command: "x" } } },
      servers: { a: { command: "x" } },
    });
  });

  it("refuses a directory at the path", () => {
    const sub = path.join(dir, `d${seq++}`);
    fs.mkdirSync(sub);
    expect(readMcpConfigFile(sub)).toBeNull();
  });

  it.skipIf(!mkfifo)("refuses a FIFO without waiting for a writer", () => {
    const fifo = path.join(dir, `fifo${seq++}.json`);
    execFileSync(String(mkfifo), [fifo]);
    expect(readMcpConfigFile(fifo)).toBeNull();
  });

  // The OUTCOME, not the mechanism. The lookup is guarded with `hasOwnProperty`, and nothing here
  // can tell that apart from a plain `in`: `JSON.parse` hands back an object whose prototype is
  // always Object.prototype and puts `__proto__` on it as an OWN key, so an INHERITED `mcpServers`
  // cannot arrive out of a file. What is worth pinning is that a payload shaped like this one does
  // not become the user's server map.
  it("does not mistake an attacker's `__proto__` payload for the server map", () => {
    expect(withBody('{"__proto__":{"mcpServers":{"inherited":1}}}')?.servers).toEqual({});
  });

  it("carries the user's own `__proto__` entry through as an own property", () => {
    const servers = withBody('{"mcpServers":{"__proto__":{"command":"theirs"},"mine":{"command":"x"}}}')?.servers;
    expect(Object.prototype.hasOwnProperty.call(servers ?? {}, "__proto__")).toBe(true);
  });
});

describe("mcpConfigFileAfter", () => {
  it("replaces only the map and keeps every other field, in place", () => {
    const after = mcpConfigFileAfter({ a: 1, mcpServers: { old: 1 }, z: 2 }, { mine: 1 });
    expect(after).toEqual({ a: 1, mcpServers: { mine: 1 }, z: 2 });
    expect(Object.keys(after ?? {})).toEqual(["a", "mcpServers", "z"]);
  });

  it("removes the file only when nothing else was in it", () => {
    expect(mcpConfigFileAfter({}, {})).toBeNull();
    expect(mcpConfigFileAfter({ mcpServers: { ours: 1 } }, {})).toBeNull();
  });

  it("keeps a file that has fields of its own, with an empty map", () => {
    expect(mcpConfigFileAfter({ custom: true, mcpServers: { ours: 1 } }, {})).toEqual({ custom: true, mcpServers: {} });
  });

  it("does not mutate the root it was given", () => {
    const root = { custom: true, mcpServers: { old: 1 } };
    mcpConfigFileAfter(root, { mine: 1 });
    expect(root).toEqual({ custom: true, mcpServers: { old: 1 } });
  });

  it("keeps a root `__proto__` field as an own property", () => {
    const root: Record<string, unknown> = JSON.parse('{"__proto__":{"x":1}}');
    const after = mcpConfigFileAfter(root, { mine: 1 });
    expect(Object.prototype.hasOwnProperty.call(after ?? {}, "__proto__")).toBe(true);
    expect(JSON.parse(JSON.stringify(after))).toEqual(JSON.parse('{"__proto__":{"x":1},"mcpServers":{"mine":1}}'));
  });
});
