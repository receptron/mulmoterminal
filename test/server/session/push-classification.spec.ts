// @vitest-environment node
// The durable answers the Web Push gate reads, and why they are read together.
//
// A scheduled session survives a server restart in tmux, so its turn finishing moments after boot
// is the ORDINARY case here. Read separately during that window, `background` can hydrate before
// `userScheduled` — and (background: true, userScheduled: false) is exactly "a background session
// that is not the user's task", so the push is suppressed for the one run that most needs it
// (Codex, PR #1196).
import { describe, it, expect, vi, beforeEach } from "vitest";

import { mockedFileName } from "../../support/mockFsPath.js";

const ID = "11111111-1111-1111-1111-111111111111";

// Hydration reads through this. The user-scheduled log is answered LATE on purpose: that is the
// ordering the bug needs, and an immediate answer would let a non-awaiting implementation pass.
let slowLog = "";
// The notify:false log. Late only in its own test, so it never covers for a missing await on the
// user-scheduled log in the others.
let quietLog = "";
let quietDelay_ms = 0;
const QUIET_LOG_LATE_MS = 20;
// What reading the user-scheduled log throws, if anything.
let logError: Error | null = null;
vi.mock("node:fs", () => {
  const promises = {
    readFile: vi.fn(async (file: unknown) => {
      const name = mockedFileName(file);
      if (name === "background-sessions.json") return ID;
      if (name === "quiet-sessions.json") {
        await new Promise((resolve) => setTimeout(resolve, quietDelay_ms));
        return quietLog;
      }
      if (name === "user-scheduled-sessions.json") {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (logError) throw logError;
        return slowLog;
      }
      return "";
    }),
    appendFile: vi.fn(async () => undefined),
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
  };
  // The user-scheduled log only, as the agy spawner reads it.
  const readFileSync = vi.fn((file: unknown) => {
    if (mockedFileName(file) !== "user-scheduled-sessions.json") return "";
    if (logError) throw logError;
    return slowLog;
  });
  return { promises, readFileSync, default: { promises, readFileSync } };
});

beforeEach(() => {
  vi.clearAllMocks();
  logError = null;
  quietLog = "";
  quietDelay_ms = 0;
});

describe("pushClassification", () => {
  it("waits for the SLOWER log before answering", async () => {
    // Asked immediately, as a turn finishing right after boot would. Without the await this reads
    // the half-hydrated state and reports the session as a background worker that nobody
    // scheduled — which is the combination that silences it.
    slowLog = ID;
    vi.resetModules();
    const { pushClassification } = await import("../../../server/session/registry.js");

    expect(await pushClassification(ID)).toEqual({ background: true, userScheduled: true, quiet: false });
  });

  it("still reports a background session that really was not scheduled", async () => {
    // The rule it protects has to keep working: a collection's refresh stays silenced.
    slowLog = "";
    vi.resetModules();
    const { pushClassification } = await import("../../../server/session/registry.js");

    expect(await pushClassification(ID)).toEqual({ background: true, userScheduled: false, quiet: false });
  });

  it("says neither for an ordinary session", async () => {
    slowLog = "";
    vi.resetModules();
    const { pushClassification } = await import("../../../server/session/registry.js");

    expect(await pushClassification("22222222-2222-2222-2222-222222222222")).toEqual({ background: false, userScheduled: false, quiet: false });
  });

  it("waits for the notify:false log too (#4046)", async () => {
    quietLog = ID;
    quietDelay_ms = QUIET_LOG_LATE_MS;
    vi.resetModules();
    const { pushClassification } = await import("../../../server/session/registry.js");

    expect((await pushClassification(ID)).quiet).toBe(true);
  });
});

// A reattach asks the log again: another server on this home may have marked a run since boot.
describe("refreshUserScheduledSessions", () => {
  const failure = (code: string) => Object.assign(new Error(code), { code });

  it("learns a run marked after boot", async () => {
    slowLog = "";
    vi.resetModules();
    const registry = await import("../../../server/session/registry.js");
    await registry.userScheduledSessionsHydrated;
    slowLog = ID;
    expect(await registry.refreshUserScheduledSessions()).toBe(true);
    expect(registry.isUserScheduledSession(ID)).toBe(true);
  });

  it("reads a missing log as no runs, and an unreadable one as unknown", async () => {
    vi.resetModules();
    const registry = await import("../../../server/session/registry.js");
    logError = failure("ENOENT");
    expect(await registry.refreshUserScheduledSessions()).toBe(true);
    logError = failure("EACCES");
    expect(await registry.refreshUserScheduledSessions()).toBe(false);
  });

  // The agy spawner must decide before its spawn returns, so it reads the same log synchronously.
  it("reads the same log synchronously, with the same answers", async () => {
    vi.resetModules();
    const registry = await import("../../../server/session/registry.js");
    logError = failure("EACCES");
    expect(registry.refreshUserScheduledSessionsSync()).toBe(false);
    logError = failure("ENOENT");
    expect(registry.refreshUserScheduledSessionsSync()).toBe(true);
    logError = null;
    slowLog = ID;
    expect(registry.refreshUserScheduledSessionsSync()).toBe(true);
    expect(registry.isUserScheduledSession(ID)).toBe(true);
  });
});
