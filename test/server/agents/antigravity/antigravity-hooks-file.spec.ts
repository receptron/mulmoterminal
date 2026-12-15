// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  ANTIGRAVITY_HOOK_NAME,
  antigravityHooksFile,
  antigravityHooksFileKind,
  mergeAntigravityHooks,
  ourAntigravityHook,
  syncAntigravityHooks,
} from "../../../../server/agents/antigravity/antigravity-hooks-file.js";
import { antigravityHookCommand } from "../../../../server/agents/antigravity/antigravity-hook.js";

const userHook = { enabled: true, PreToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: "./guard.sh" }] }] };

describe("ourAntigravityHook", () => {
  // The shape agy 1.3.5 accepted. Wrapping a matcher-less event in {"hooks":[…]} made agy drop the
  // whole file, so this pins the handlers as a direct list.
  it("lists each matcher-less event's handlers directly", () => {
    expect(ourAntigravityHook()).toEqual({
      enabled: true,
      PreInvocation: [{ type: "command", command: antigravityHookCommand("PreInvocation"), timeout: 10 }],
      Stop: [{ type: "command", command: antigravityHookCommand("Stop"), timeout: 10 }],
    });
  });
});

describe("mergeAntigravityHooks", () => {
  it("adds ours to an empty file", () => {
    expect(mergeAntigravityHooks({})).toEqual({ [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() });
  });

  it("keeps the user's named hooks and fields untouched", () => {
    const merged = mergeAntigravityHooks({ guard: userHook, future: 1 });
    expect(merged).toEqual({ guard: userHook, future: 1, [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() });
  });

  it("returns null when ours is already current", () => {
    expect(mergeAntigravityHooks({ guard: userHook, [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() })).toBeNull();
  });

  it("replaces an outdated or disabled entry of ours", () => {
    const merged = mergeAntigravityHooks({ [ANTIGRAVITY_HOOK_NAME]: { enabled: false, Stop: [] } });
    expect(merged?.[ANTIGRAVITY_HOOK_NAME]).toEqual(ourAntigravityHook());
  });

  it("refuses anything that is not a JSON object", () => {
    [null, [], "x", 3, true].forEach((existing) => expect(mergeAntigravityHooks(existing)).toBeNull());
  });
});

describe("syncAntigravityHooks", () => {
  let cwd = "";
  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), "agy-hooks-"));
  });
  afterEach(() => fs.rmSync(cwd, { recursive: true, force: true }));

  const read = (): unknown => JSON.parse(fs.readFileSync(antigravityHooksFile(cwd), "utf8"));

  it("creates .agents/hooks.json in a directory that has none", () => {
    syncAntigravityHooks(cwd);
    expect(read()).toEqual({ [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() });
    expect(fs.readdirSync(path.join(cwd, ".agents"))).toEqual(["hooks.json"]);
  });

  it("merges into the user's file and leaves the file alone once current", () => {
    fs.mkdirSync(path.join(cwd, ".agents"));
    fs.writeFileSync(antigravityHooksFile(cwd), JSON.stringify({ guard: userHook }));
    syncAntigravityHooks(cwd);
    expect(read()).toEqual({ guard: userHook, [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() });
    const before = fs.statSync(antigravityHooksFile(cwd)).mtimeMs;
    const text = fs.readFileSync(antigravityHooksFile(cwd), "utf8");
    syncAntigravityHooks(cwd);
    expect(fs.readFileSync(antigravityHooksFile(cwd), "utf8")).toBe(text);
    expect(fs.statSync(antigravityHooksFile(cwd)).mtimeMs).toBe(before);
  });

  // The hook is missing, so a merge IS needed; the number beside it would be rounded by the rewrite.
  it("does not install the hook into a file holding a number a rewrite would change", () => {
    fs.mkdirSync(path.join(cwd, ".agents"));
    const text = '{"guard":{"id":9007199254740993}}';
    fs.writeFileSync(antigravityHooksFile(cwd), text);
    syncAntigravityHooks(cwd);
    expect(fs.readFileSync(antigravityHooksFile(cwd), "utf8")).toBe(text);
  });

  it("does not install the hook into a file that is not UTF-8", () => {
    fs.mkdirSync(path.join(cwd, ".agents"));
    const bytes = Buffer.from("7b226c6162656c223a22e9227d", "hex");
    fs.writeFileSync(antigravityHooksFile(cwd), bytes);
    syncAntigravityHooks(cwd);
    expect(fs.readFileSync(antigravityHooksFile(cwd))).toEqual(bytes);
  });

  it("does not rewrite a file that is not JSON", () => {
    fs.mkdirSync(path.join(cwd, ".agents"));
    fs.writeFileSync(antigravityHooksFile(cwd), "{ not json");
    syncAntigravityHooks(cwd);
    expect(fs.readFileSync(antigravityHooksFile(cwd), "utf8")).toBe("{ not json");
  });

  it.skipIf(process.platform === "win32")("does not write through a symlinked file", () => {
    const target = path.join(cwd, "elsewhere.json");
    fs.writeFileSync(target, "{}");
    fs.mkdirSync(path.join(cwd, ".agents"));
    fs.symlinkSync(target, antigravityHooksFile(cwd));
    syncAntigravityHooks(cwd);
    expect(fs.readFileSync(target, "utf8")).toBe("{}");
  });

  it.skipIf(process.platform === "win32")("keeps an existing file's mode", () => {
    fs.mkdirSync(path.join(cwd, ".agents"));
    fs.writeFileSync(antigravityHooksFile(cwd), "{}", { mode: 0o600 });
    fs.chmodSync(antigravityHooksFile(cwd), 0o600);
    syncAntigravityHooks(cwd);
    expect(read()).toEqual({ [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() });
    expect(fs.statSync(antigravityHooksFile(cwd)).mode & 0o777).toBe(0o600);
  });

  it("keeps the file out of git status", () => {
    fs.mkdirSync(path.join(cwd, ".git", "info"), { recursive: true });
    syncAntigravityHooks(cwd);
    expect(fs.readFileSync(path.join(cwd, ".git", "info", "exclude"), "utf8")).toContain(".agents/hooks.json");
  });
});

describe("antigravityHooksFileKind", () => {
  const made: string[] = [];
  const scratch = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-agy-kind-"));
    made.push(dir);
    return dir;
  };
  afterEach(() => made.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

  it("answers absent with no file, or no .agents directory", () => {
    const dir = scratch();
    expect(antigravityHooksFileKind(dir)).toBe("absent");
    fs.writeFileSync(path.join(dir, ".agents"), "a file, not a directory");
    expect(antigravityHooksFileKind(dir)).toBe("absent");
  });

  it("answers regular for a plain file", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, ".agents"));
    fs.writeFileSync(antigravityHooksFile(dir), "{}");
    expect(antigravityHooksFileKind(dir)).toBe("regular");
  });

  it.skipIf(process.platform === "win32")("answers other for a link, even to a plain file", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, ".agents"));
    const target = path.join(dir, "real.json");
    fs.writeFileSync(target, "{}");
    fs.symlinkSync(target, antigravityHooksFile(dir));
    expect(antigravityHooksFileKind(dir)).toBe("other");
  });

  // Named by absolute path, not found on PATH; Node has no mkfifo of its own.
  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => fs.existsSync(candidate));
  it.skipIf(!mkfifo)("answers other for a FIFO, which a read would block on", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, ".agents"));
    execFileSync(String(mkfifo), [antigravityHooksFile(dir)]);
    expect(antigravityHooksFileKind(dir)).toBe("other");
  });

  it("answers other for a directory", () => {
    const dir = scratch();
    fs.mkdirSync(antigravityHooksFile(dir), { recursive: true });
    expect(antigravityHooksFileKind(dir)).toBe("other");
  });
});
