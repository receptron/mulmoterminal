import { describe, it, expect } from "vitest";
import { sameRunCommand, type RunCommand } from "../../../src/components/runCommand";

const script = (over: Partial<Extract<RunCommand, { source: "script" }>> = {}): RunCommand => ({
  source: "script",
  index: 0,
  label: "build",
  cwd: "/w",
  ...over,
});
const button = (over: Partial<Extract<RunCommand, { source: "button" }>> = {}): RunCommand => ({
  source: "button",
  buttonId: "deploy",
  label: "Deploy",
  cwd: "/w",
  session: null,
  agent: "claude",
  model: null,
  ...over,
});

describe("sameRunCommand", () => {
  it("matches a script by index and directory, not by label", () => {
    expect(sameRunCommand(script(), script({ label: "renamed" }))).toBe(true);
    expect(sameRunCommand(script(), script({ index: 1 }))).toBe(false);
    expect(sameRunCommand(script(), script({ cwd: "/other" }))).toBe(false);
    expect(sameRunCommand(script(), script({ cwd: null }))).toBe(false);
  });

  it("matches a button on everything the server resolves it against", () => {
    expect(sameRunCommand(button(), button({ label: "renamed" }))).toBe(true);
    expect(sameRunCommand(button(), button({ buttonId: "test" }))).toBe(false);
    expect(sameRunCommand(button(), button({ cwd: "/other" }))).toBe(false);
    expect(sameRunCommand(button(), button({ session: "11111111-2222-4333-8444-555555555555" }))).toBe(false);
    expect(sameRunCommand(button(), button({ agent: "codex" }))).toBe(false);
    expect(sameRunCommand(button(), button({ model: "opus" }))).toBe(false);
  });

  it("never matches a script with a button", () => {
    expect(sameRunCommand(script(), button())).toBe(false);
    expect(sameRunCommand(button(), script())).toBe(false);
  });

  it("matches no command only with no command", () => {
    expect(sameRunCommand(null, null)).toBe(true);
    expect(sameRunCommand(null, script())).toBe(false);
    expect(sameRunCommand(button(), null)).toBe(false);
  });
});
