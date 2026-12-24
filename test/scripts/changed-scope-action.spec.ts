// @vitest-environment node
// Runs the changed-scope action's own script, with `git diff` answering from a file.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const ACTION = path.join(REPO_ROOT, ".github/actions/changed-scope/action.yml");
const RUN_INDENT = " ".repeat(8);
// Several times a 64 KiB pipe buffer, which is where an early-exiting reader kills the writer.
const LARGE_COUNT = 6000;

const actionScript = (): string => {
  const [, body] = fs.readFileSync(ACTION, "utf8").split(/^ {6}run: \|\n/m);
  if (body === undefined) throw new Error(`no run block in ${ACTION}`);
  return body
    .split("\n")
    .map((line) => (line.startsWith(RUN_INDENT) ? line.slice(RUN_INDENT.length) : line))
    .join("\n");
};

const files = (count: number, prefix: string, extension: string): string[] =>
  Array.from({ length: count }, (_, i) => `${prefix}/changed-file-${i}${extension}`);

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "changed-scope-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const decide = (changed: readonly string[], options: { event?: string; git?: string } = {}): string => {
  const list = path.join(dir, "changed.txt");
  const output = path.join(dir, "output.txt");
  fs.writeFileSync(list, changed.map((file) => `${file}\n`).join(""));
  fs.writeFileSync(output, "");
  const script = `git() { ${options.git ?? 'cat "$CHANGED_LIST"'}; }\n${actionScript()}`;
  execFileSync("/bin/bash", ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", script], {
    stdio: ["ignore", "ignore", "pipe"],
    env: { ...process.env, EVENT_NAME: options.event ?? "pull_request", BASE_SHA: "base", HEAD_SHA: "head", GITHUB_OUTPUT: output, CHANGED_LIST: list },
  });
  return fs.readFileSync(output, "utf8").trim();
};

describe.skipIf(process.platform === "win32")("the changed-scope action", () => {
  const largeCode = files(LARGE_COUNT, "server/backends", ".ts");
  const largeDocs = files(LARGE_COUNT, "docs/guide/en", ".png");

  it.each([
    ["one code file", ["server/index.ts"]],
    ["code among docs", ["docs/a.md", "server/index.ts", "README.md"]],
    ["a large list of code", largeCode],
    ["a large list of docs with code first", ["server/index.ts", ...largeDocs]],
    ["a large list of docs with code last", [...largeDocs, "server/index.ts"]],
  ])("runs everything for %s", (_label, changed) => expect(decide(changed)).toBe("code=true"));

  it.each([
    ["docs, plans and markdown", ["docs/a.png", "plans/p.html", "README.md", "server/skills/a/SKILL.md"]],
    ["a large list of docs", largeDocs],
  ])("narrows for %s", (_label, changed) => expect(decide(changed)).toBe("code=false"));

  it("runs everything when the event is not a pull request", () => expect(decide(["docs/a.md"], { event: "push" })).toBe("code=true"));
  it("runs everything when the diff cannot be read", () => expect(decide([], { git: "return 128" })).toBe("code=true"));
});
