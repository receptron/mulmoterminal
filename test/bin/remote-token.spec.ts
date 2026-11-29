// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runRemoteToken } from "../../bin/remote-token.js";

const OWNER_ONLY = 0o600;
const WORLD_READABLE = 0o644;
const EXISTING = "e".repeat(43);

let home = "";
let savedHome: string | undefined;
const tokenFile = () => path.join(home, ".mulmoterminal", "remote-token");
const modeOf = (file: string) => statSync(file).mode & 0o777;

beforeEach(() => {
  savedHome = process.env.HOME;
  home = mkdtempSync(path.join(tmpdir(), "remote-token-"));
  process.env.HOME = home;
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  process.env.HOME = savedHome;
  vi.restoreAllMocks();
});

const writeExisting = (mode: number) => {
  mkdirSync(path.dirname(tokenFile()), { recursive: true });
  writeFileSync(tokenFile(), `${EXISTING}\n`, { mode });
};

describe.skipIf(process.platform === "win32")("mulmoterminal remote-token", () => {
  it("writes a new token readable by the owner only", async () => {
    await runRemoteToken([]);
    expect(readFileSync(tokenFile(), "utf8").trim()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(modeOf(tokenFile())).toBe(OWNER_ONLY);
  });

  it("shows an existing token as it is, and narrows a file anyone could read", async () => {
    writeExisting(WORLD_READABLE);
    await runRemoteToken([]);
    expect(readFileSync(tokenFile(), "utf8").trim()).toBe(EXISTING);
    expect(modeOf(tokenFile())).toBe(OWNER_ONLY);
  });

  it("replaces an existing token with --new, owner only", async () => {
    writeExisting(WORLD_READABLE);
    await runRemoteToken(["--new"]);
    expect(readFileSync(tokenFile(), "utf8").trim()).not.toBe(EXISTING);
    expect(modeOf(tokenFile())).toBe(OWNER_ONLY);
  });
});
