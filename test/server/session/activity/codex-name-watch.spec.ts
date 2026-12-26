// @vitest-environment node
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SessionNameEvent } from "../../../../common/sessionNameChannel";
import { CODEX_NAME_POLL_MS, CODEX_NAME_REPEAT_PASSES, createCodexNameCheck, startCodexNameWatch } from "../../../../server/session/activity/codex-name-watch";
import { ptys } from "../../../../server/session/registry";
import { accountSessions } from "../../../../server/session/accounts/account-sessions";
import { accountSessionKey } from "../../../../server/session/accounts/account-log";
import { setAccountsProvider } from "../../../../server/session/session-home";
import { fakePtyEntry } from "../../../helpers/fakePtyEntry";

function fixture(initial: Record<string, string | null | undefined>) {
  const names = new Map(Object.entries(initial));
  const told: SessionNameEvent[] = [];
  const check = createCodexNameCheck({
    runningIds: () => [...names.keys()],
    nameOf: async (id) => names.get(id),
    publish: (event) => void told.push(event),
  });
  /** What one pass tells. */
  const pass = async (): Promise<SessionNameEvent[]> => {
    told.length = 0;
    await check();
    return [...told];
  };
  return { names, pass };
}

describe("createCodexNameCheck", () => {
  it("tells each session once, one without a name too, and again only when it changes", async () => {
    const { names, pass } = fixture({ a: "first", b: null });
    expect(await pass()).toEqual([
      { sessionId: "a", name: "first" },
      { sessionId: "b", name: null },
    ]);
    expect(await pass()).toEqual([]);
    names.set("a", "second").set("b", "named later");
    expect(await pass()).toEqual([
      { sessionId: "a", name: "second" },
      { sessionId: "b", name: "named later" },
    ]);
  });

  it("tells a removed name as null", async () => {
    const { names, pass } = fixture({ a: "first" });
    await pass();
    names.set("a", null);
    expect(await pass()).toEqual([{ sessionId: "a", name: null }]);
    expect(await pass()).toEqual([]);
  });

  it("takes an unreadable index for no news, not for a removed name", async () => {
    const { names, pass } = fixture({ a: "first" });
    await pass();
    names.set("a", undefined);
    expect(await pass()).toEqual([]);
    names.set("a", "first");
    expect(await pass()).toEqual([]);
  });

  // A cell that read a name in between, or was not listening yet, has nothing else to correct it.
  it("tells every name again at intervals, unchanged ones too", async () => {
    const { pass } = fixture({ a: "first", b: null });
    const everything = [
      { sessionId: "a", name: "first" },
      { sessionId: "b", name: null },
    ];
    expect(await pass()).toEqual(everything);
    for (let quiet = 1; quiet < CODEX_NAME_REPEAT_PASSES; quiet += 1) expect(await pass()).toEqual([]);
    expect(await pass()).toEqual(everything);
  });
});

describe("startCodexNameWatch", () => {
  const DEFAULT_LOGIN = "11111111-aaaa-4aaa-8aaa-111111111111";
  const SECOND_LOGIN = "22222222-aaaa-4aaa-8aaa-222222222222";
  const CLAUDE = "33333333-aaaa-4aaa-8aaa-333333333333";
  const ALL = [DEFAULT_LOGIN, SECOND_LOGIN, CLAUDE];
  let home = "";
  let second = "";

  const appendName = (codexHome: string, id: string, name: string): Promise<void> =>
    fs.appendFile(path.join(codexHome, "session_index.jsonl"), `${JSON.stringify({ id, thread_name: name })}\n`);

  beforeEach(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), "mt-codex-name-watch-"));
    second = path.join(home, "second-login");
    vi.stubEnv("CODEX_HOME", path.join(home, ".codex"));
    await Promise.all([fs.mkdir(path.join(home, ".codex")), fs.mkdir(second)]);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(async () => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    setAccountsProvider(() => []);
    ALL.forEach((id) => ptys.delete(id));
    accountSessions.delete(accountSessionKey("codex", SECOND_LOGIN));
    await fs.rm(home, { recursive: true, force: true });
  });

  it("tells the running codex sessions' names, each from its own login, and goes on telling", async () => {
    ptys.set(DEFAULT_LOGIN, fakePtyEntry({ agent: "codex" }));
    ptys.set(SECOND_LOGIN, fakePtyEntry({ agent: "codex" }));
    ptys.set(CLAUDE, fakePtyEntry({ agent: "claude" }));
    accountSessions.set(accountSessionKey("codex", SECOND_LOGIN), { agent: "codex", sessionId: SECOND_LOGIN, accountId: "work", home: second });
    await Promise.all(ALL.map((id) => appendName(path.join(home, ".codex"), id, `default ${id}`)));
    await appendName(second, SECOND_LOGIN, "second");
    // What looking for the default session's rollout in every home would find instead of its own login:
    // the walk a running session must not pay for on every pass.
    setAccountsProvider(() => [{ id: "work", agent: "codex", label: "Work", home: second }]);
    const day = path.join(second, "sessions", "2026", "12", "27");
    await fs.mkdir(day, { recursive: true });
    await fs.writeFile(path.join(day, `rollout-2026-12-27T00-00-00-${DEFAULT_LOGIN}.jsonl`), "{}\n");
    await appendName(second, DEFAULT_LOGIN, "found by looking for a rollout");
    const told: SessionNameEvent[] = [];
    startCodexNameWatch((event) => void told.push(event));

    await vi.advanceTimersByTimeAsync(CODEX_NAME_POLL_MS);
    await vi.waitFor(() => expect(told).toHaveLength(2));
    expect(told).toContainEqual({ sessionId: DEFAULT_LOGIN, name: `default ${DEFAULT_LOGIN}` });
    expect(told).toContainEqual({ sessionId: SECOND_LOGIN, name: "second" });

    await appendName(second, SECOND_LOGIN, "renamed");
    await vi.advanceTimersByTimeAsync(CODEX_NAME_POLL_MS);
    await vi.waitFor(() => expect(told).toHaveLength(3), { timeout: 2 * CODEX_NAME_POLL_MS });
    expect(told[2]).toEqual({ sessionId: SECOND_LOGIN, name: "renamed" });
  });
});
