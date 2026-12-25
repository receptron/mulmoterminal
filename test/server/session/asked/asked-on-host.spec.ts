// @vitest-environment node
// The questions on this server's own disk and terminals (#4229).
import { mkdtempSync } from "node:fs";
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DialogHook } from "../../../../server/session/activity/open-dialogs.js";
import type { KeyRoute } from "../../../../server/infra/process/tmux-key-route.js";
import { createTerminalInputSender } from "../../../../server/backends/remoteHost/terminalInput.js";

const home = vi.hoisted(() => ({ dir: "" }));
vi.mock("../../../../server/config/env.js", async (original) => {
  home.dir = mkdtempSync(path.join(tmpdir(), "asked-home-"));
  return { ...(await original<object>()), MULMOTERMINAL_HOME: home.dir, BIND_HOST: "::1", PORT: 34999 };
});
/** Written out: the questions of a server that listens there are in it already. */
const ASKED_FILE = "asked-questions-34999-__1.json";
const OPEN_ROUTE: KeyRoute = { pane: { inMode: false, inputOff: false }, clients: [{ pid: process.pid, readonly: false, keyTable: "root" }] };
const pane = vi.hoisted((): { route: KeyRoute; alone: boolean[]; startedHere: boolean[]; held: () => Promise<string[] | null> } => ({
  route: { pane: null, clients: null },
  alone: [],
  startedHere: [],
  held: async () => [],
}));
vi.mock("../../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<object>()),
  tmuxKeyRouteNow: () => pane.route,
  tmuxAgentPaneAlone: () => pane.alone.shift() ?? true,
  tmuxStartedHere: () => pane.startedHere.shift() ?? true,
  tmuxHeldIfInstalled: () => pane.held(),
}));
vi.mock("../../../../server/session/registry.js", async (original) => ({
  ...(await original<typeof import("../../../../server/session/registry.js")>()),
  persistActivityState: () => undefined,
}));

const { activity, ptys } = await import("../../../../server/session/registry.js");
const { noteDialogHook } = await import("../../../../server/session/activity/dialog-record.js");
const { askedQuestionsFile, askedQuestions, forgetQuestionOf, forgetQuestionsOfClosed } = await import("../../../../server/session/asked/asked-on-host.js");
const { perServerFile } = await import("../../../../server/infra/fs/saved-map.js");
const { createAskedQuestions } = await import("../../../../server/session/asked/asked-questions.js");
const { forgetClearedTranscript, markTranscriptCleared } = await import("../../../../server/session/transcript/cleared-transcripts.js");
const { rememberSessionClosed } = await import("../../../../server/session/closed-sessions.js");
const { forgetAgentStartup, noteAgentStarted } = await import("../../../../server/session/agent-startup.js");
const { whenSessionStatePersisted } = await import("../../../../server/session/reaping/persist-drain.js");
const { forgetUserInputClock, noteInput, noteOtherWrite, writeAnswerKey } = await import("../../../../server/session/write-to-session.js");
const { typingInto } = await import("../../../../server/session/asked/type-answer.js");
const { takesAnswersOnHost, typingOnHost } = await import("../../../../server/routes/ask-user-on-host.js");

type Entry = NonNullable<ReturnType<typeof ptys.get>>;
const isEntry = (value: unknown): value is Entry => typeof value === "object" && value !== null;
const ID = "11111111-2222-4333-8444-5555555555cc";
const OPEN = { write: () => undefined, pid: process.pid, _writable: true };
const attach = (agent: string, term: object = OPEN): void => {
  const entry: unknown = { agent, cwd: "/w", active: false, term };
  if (isEntry(entry)) ptys.set(ID, entry);
};

const REQUEST = {
  decision: "Which?",
  background: "x",
  options: [
    { label: "Left", consequence: "x" },
    { label: "Right", consequence: "y" },
  ],
  recommended: 0,
  reason: "x",
  figure: null,
};

describe("the file", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "asked-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("is one for each address, since servers can share a home, and one that any system can name", () => {
    const names = ["127.0.0.1", "::1", "0.0.0.0"].flatMap((host) =>
      [34567, 34568].map((port) => path.basename(perServerFile("/home/me/.mulmoterminal", "asked-questions", host, port))),
    );
    expect(names[0]).toBe("asked-questions-34567.json");
    expect(new Set(names).size).toBe(names.length);
    names.forEach((name) => expect(name).toMatch(/^[\w.-]+$/));
    expect(path.basename(perServerFile("/h", "asked-questions", "::1", 34999))).toBe(ASKED_FILE);
  });
  it("is waited for when the server stops", async () => {
    const idle = vi.spyOn(askedQuestions, "idle");
    expect(idle).not.toHaveBeenCalled();
    await whenSessionStatePersisted();
    expect(idle).toHaveBeenCalledTimes(1);
  });
  it("reads what it wrote, and nothing where there is none", async () => {
    const file = askedQuestionsFile(path.join(dir, "asked.json"));
    expect(await file.read()).toBeNull();
    await file.write([]);
    expect(await file.read()).toEqual([]);
  });
  it("gives a new server the questions of the last, whole", async () => {
    const start = () => createAskedQuestions(askedQuestionsFile(path.join(dir, "asked.json")));
    const last = start();
    const request = { ...REQUEST, decision: "どちら? \u{20000}", figure: { mermaid: "graph LR; A-->B", caption: "A, then B" } };
    const question = await last.ask(ID, request);
    await last.settle({ session: ID, id: question?.id ?? "", attempts: 0 }, async () => "undelivered");
    expect(await start().all()).toEqual([{ ...question, ...request, status: "undelivered", attempts: 1 }]);
  });
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("does not take one it cannot reach for none", async () => {
    await writeFile(path.join(dir, "asked.json"), "[]");
    await chmod(dir, 0o000);
    await expect(askedQuestionsFile(path.join(dir, "asked.json")).read()).rejects.toThrow("EACCES");
    await chmod(dir, 0o700);
  });
  it("sets aside one that is no JSON, with what is in it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await writeFile(path.join(dir, "asked.json"), "[{ half");
    expect(await askedQuestionsFile(path.join(dir, "asked.json")).read()).toBeNull();
    const [aside, ...others] = await readdir(dir);
    expect([aside?.startsWith("asked.json.unreadable-"), others]).toEqual([true, []]);
    expect(await readFile(path.join(dir, aside ?? ""), "utf8")).toBe("[{ half");
  });
});

describe("typing an answer", () => {
  let written: string[];
  let screen: string;
  let takesKeys: boolean[];
  let whileReadingScreen: (() => void)[];
  const writes = vi.fn<(session: string, chunk: string) => boolean>();
  const told = (session: string, chunk: string) => (writes(session, chunk) ? "written" : "refused");
  // As the chat's, whose own writes are counted with everybody's.
  const counted = (session: string, chunk: string) => {
    noteOtherWrite(session);
    return told(session, chunk);
  };
  const answering = () => {
    const sender = createTerminalInputSender({ writeToSession: counted, scheduleSubmit: (submit) => submit() });
    return typingInto(
      typingOnHost(
        sender,
        async () => {
          whileReadingScreen.shift()?.();
          return screen;
        },
        () => takesKeys.shift() ?? true,
      ),
      ID,
    );
  };
  const typed = () => answering()("one\ntwo");
  beforeEach(() => {
    written = [];
    takesKeys = [];
    whileReadingScreen = [];
    screen = "❯ 1. Yes\n  2. No";
    writes.mockReset().mockImplementation((_session, chunk) => written.push(chunk) > 0);
    attach("claude");
  });
  afterEach(async () => {
    ptys.delete(ID);
    activity.delete(ID);
    forgetUserInputClock(ID);
    await forgetClearedTranscript(ID);
  });

  it("types into a tmux terminal only while the agent is alone in it and reports to this server", async () => {
    const entry: unknown = { agent: "claude", cwd: "/w", active: false, tmux: true, term: OPEN };
    if (isEntry(entry)) ptys.set(ID, entry);
    pane.route = OPEN_ROUTE;
    const sender = createTerminalInputSender({ writeToSession: told, scheduleSubmit: (submit) => submit() });
    const send = (alone: boolean[] = [], startedHere: boolean[] = []) => {
      Object.assign(pane, { alone, startedHere });
      return typingInto(
        typingOnHost(sender, async () => ""),
        ID,
      )("left");
    };
    expect(await send([false])).toBe("undelivered");
    expect(await send([], [false])).toBe("undelivered");
    expect(written).toEqual([]);
    expect(await send([true, false])).toBe("unknown");
    expect(await send([], [true, false])).toBe("unknown");
    expect(written).toHaveLength(2);
    expect(await send()).toBe("sent");
    pane.route = { pane: null, clients: null };
  });
  it("pastes the lines and submits them", async () => {
    expect(await typed()).toBe("sent");
    expect(written).toEqual(["\u001b[200~one\ntwo\u001b[201~", "\r"]);
  });
  it("does not say it was sent when the terminal went before its Enter", async () => {
    writes.mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(await typed()).toBe("unknown");
  });
  it("withholds the Enter once anything else was typed after its paste, and counts its own paste as none", async () => {
    const sender = (meanwhile: () => void) =>
      createTerminalInputSender({
        writeToSession: (session, chunk) => {
          noteOtherWrite(session);
          return told(session, chunk);
        },
        scheduleSubmit: (submit) => {
          meanwhile();
          submit();
        },
      });
    const send = (meanwhile: () => void) =>
      typingInto(
        typingOnHost(
          sender(meanwhile),
          async () => screen,
          () => true,
        ),
        ID,
      )("left");
    noteInput(ID, "a draft");
    expect(await send(() => undefined)).toBe("sent");
    written = [];
    expect(await send(() => noteInput(ID, "\u007f"))).toBe("unknown");
    expect(await send(() => writeAnswerKey(ID, "1"))).toBe("unknown");
    expect(written).toEqual(["\u001b[200~left\u001b[201~", "\u001b[200~left\u001b[201~"]);
    // The terminal answering a query of the program's is nobody typing.
    expect(await send(() => noteInput(ID, "\u001b[?1;2c"))).toBe("sent");
  });
  it("does not say it was sent when the terminal had closed by its Enter, whose failure is reported to nobody", async () => {
    const closing = { ...OPEN };
    attach("claude", closing);
    writes.mockImplementation((_session, chunk) => {
      if (chunk === "\r") closing._writable = false;
      return true;
    });
    expect(await typed()).toBe("unknown");
    expect(await typed()).toBe("undelivered");
  });
  it("waits for a terminal that is heard to have closed only after its Enter", async () => {
    const closing = { ...OPEN };
    attach("claude", closing);
    writes.mockImplementation((_session, chunk) => {
      if (chunk === "\r") setTimeout(() => (closing._writable = false), 20);
      return true;
    });
    expect(await typed()).toBe("unknown");
  });
  it("types nothing into a conversation that did not ask, and withholds the Enter when it changes after the paste", async () => {
    const leave = () => void markTranscriptCleared(ID, "/w");
    vi.spyOn(Date, "now").mockReturnValueOnce(1).mockReturnValueOnce(2);
    const sender = createTerminalInputSender({ writeToSession: told, scheduleSubmit: (submit) => submit() });
    const type = typingInto(
      typingOnHost(
        sender,
        async () => screen,
        () => true,
      ),
      ID,
    );
    leave();
    expect(await type("left")).toBe("undelivered");
    expect(written).toEqual([]);
    writes.mockImplementation((_session, chunk) => {
      leave();
      return written.push(chunk) > 0;
    });
    expect(await typed()).toBe("unknown");
    expect(written).toHaveLength(1);
  });
  it("types nothing where tmux keeps the keys, and does not say it was sent when it began to before the Enter", async () => {
    takesKeys = [false];
    expect(await typed()).toBe("undelivered");
    expect(written).toEqual([]);
    takesKeys = [true, false];
    expect(await typed()).toBe("unknown");
    expect(written).toHaveLength(1);
  });
  it("takes a tmux terminal that cannot be asked for one that keeps the keys", async () => {
    const entry: unknown = { agent: "claude", cwd: "/w", active: false, tmux: true, term: OPEN };
    if (isEntry(entry)) ptys.set(ID, entry);
    const sender = createTerminalInputSender({ writeToSession: told, scheduleSubmit: (submit) => submit() });
    expect(
      await typingInto(
        typingOnHost(sender, async () => ""),
        ID,
      )("hello"),
    ).toBe("undelivered");
    expect(written).toEqual([]);
  });
  it("types nothing into the agent's startup screen", async () => {
    screen = "";
    noteAgentStarted(ID, false, true);
    expect(await typed()).toBe("undelivered");
    forgetAgentStartup(ID);
    expect(await typed()).toBe("sent");
  });
  it("types nothing after an Enter that may not have reached the startup screen", async () => {
    screen = "";
    const entry = ptys.get(ID);
    if (entry) ptys.set(ID, { ...entry, tmux: true });
    noteAgentStarted(ID, false, true);
    noteInput(ID, "\r");
    expect(await typed()).toBe("undelivered");
    forgetAgentStartup(ID);
  });
  it("types nothing over a dialog that opened while the screen was read for the startup screen", async () => {
    screen = "\u276f \n  ? for shortcuts";
    const entry = ptys.get(ID);
    if (entry) ptys.set(ID, { ...entry, tmux: true });
    noteAgentStarted(ID, false, true);
    noteInput(ID, "\r");
    whileReadingScreen = [() => noteDialogHook(ID, { event: "PermissionRequest", at: Date.now(), toolName: "Bash", toolInput: { command: "ls" } })];
    expect(await typed()).toBe("undelivered");
    expect(written).toEqual([]);
    forgetAgentStartup(ID);
  });
  it("types nothing over a permission prompt, whatever other call has ended since", async () => {
    noteDialogHook(ID, { event: "PermissionRequest", at: Date.now(), toolName: "Bash", toolInput: { command: "ls" } });
    noteDialogHook(ID, { event: "PostToolUse", at: Date.now(), toolName: "Read", toolInput: {}, toolUseId: "other" });
    expect(await typed()).toBe("undelivered");
    expect(written).toEqual([]);
  });
  // Everything that can come between, at every moment it can.
  describe("when it comes between an answer and its Enter", () => {
    const LATER_MS = 60_000;
    const dialog = (over: Partial<DialogHook> & Pick<DialogHook, "event">) => noteDialogHook(ID, { at: Date.now() + LATER_MS, ...over });
    const question = (agentId?: string) => dialog({ event: "PreToolUse", toolName: "AskUserQuestion", toolInput: {}, toolUseId: "q1", agentId });
    const permission = (agentId?: string) => dialog({ event: "PermissionRequest", toolName: "Bash", toolInput: { command: "ls" }, agentId });
    // It would go to somebody else, or nobody.
    const RECIPIENTS: [string, () => unknown][] = [
      ["another terminal", () => attach("claude", { ...OPEN })],
      ["a shell", () => attach("shell")],
      ["the end of the terminal", () => ptys.delete(ID)],
      ["another conversation", () => markTranscriptCleared(ID, "/w")],
    ];
    const CHANGES: [string, () => unknown][] = [
      ...RECIPIENTS,
      ["a question", () => question()],
      ["a permission prompt", () => permission()],
      ["a form", () => dialog({ event: "Notification", notificationType: "elicitation_dialog" })],
      ["a subagent's question", () => question("sub")],
      ["a subagent's permission prompt", () => permission("sub")],
      ["another prompt in place of the older", () => permission("old")],
      [
        "a question, under a newer dialog that is gone",
        () => {
          question();
          dialog({ event: "PermissionRequest", at: 1, toolName: "Bash", toolInput: {}, agentId: "old" });
        },
      ],
      ["the dialogs of two subagents", () => ["one", "two"].forEach((agent) => question(agent))],
      ["a startup screen", () => noteAgentStarted(ID, false, true)],
      ["tmux keeping the keys", () => takesKeys.push(...Array(9).fill(false))],
    ];
    const nothing = () => undefined;
    const MOMENTS: [string, (change: () => unknown) => unknown, "undelivered" | "unknown"][] = [
      ["before it is typed", (change) => change(), "undelivered"],
      ["while the screen is read for it", (change) => (whileReadingScreen = [change]), "undelivered"],
      [
        "once it is pasted",
        (change) =>
          writes.mockImplementation((_session, chunk) => {
            if (chunk !== "\r") change();
            return written.push(chunk) > 0;
          }),
        "unknown",
      ],
      ["while the screen is read for its Enter", (change) => (whileReadingScreen = [nothing, change]), "unknown"],
    ];
    // A subagent's older dialog is on record and gone from the screen, so the screen is read each time.
    beforeEach(() => {
      noteDialogHook(ID, { event: "PermissionRequest", at: Date.now(), toolName: "Bash", toolInput: { command: "old" }, agentId: "old" });
      noteOtherWrite(ID);
      screen = "❯ ";
    });
    afterEach(() => forgetAgentStartup(ID));

    it("nothing: it is typed and submitted", async () => {
      expect(await typed()).toBe("sent");
      expect(written).toHaveLength(2);
    });
    it("the older dialog still shows: nothing is typed", async () => {
      screen = "❯ 1. Yes\n  2. No";
      expect(await typed()).toBe("undelivered");
      expect(written).toEqual([]);
    });
    it.each(RECIPIENTS)("right after its Enter, or a little later, %s leaves it unknown whether it arrived", async (_what, change) => {
      for (const soon of [(act: () => unknown) => act(), (act: () => unknown) => setTimeout(act, 20)]) {
        attach("claude");
        written = [];
        writes.mockImplementation((_session, chunk) => {
          if (chunk === "\r") soon(change);
          return written.push(chunk) > 0;
        });
        expect(await typed()).toBe("unknown");
        expect(written).toHaveLength(2);
      }
    });
    // What is typed before the paste is emptied out by the sender. After it, the Enter would submit both.
    it.each(MOMENTS.map(([when, at, outcome]) => [when, at, outcome === "unknown" ? "unknown" : "sent"] as const))(
      "%s, the user's own typing gives %3$s",
      async (_when, at, outcome) => {
        for (const type of [() => noteInput(ID, "x"), () => writeAnswerKey(ID, "1")]) {
          written = [];
          whileReadingScreen = [];
          writes.mockImplementation((_session, chunk) => written.push(chunk) > 0);
          const send = answering();
          at(type);
          expect(await send("left")).toBe(outcome);
          expect(written).toHaveLength(outcome === "sent" ? 2 : 1);
        }
      },
    );
    describe.each(MOMENTS)("%s", (_when, at, outcome) => {
      it.each(CHANGES)("%s stops it", async (_what, change) => {
        const type = answering();
        at(change);
        expect(await type("left")).toBe(outcome);
        expect(written).toEqual(outcome === "unknown" ? ["\u001b[200~left\u001b[201~"] : []);
      });
    });
  });
  it("types nothing into a shell, or where nothing is attached", async () => {
    attach("shell");
    expect(await typed()).toBe("undelivered");
    ptys.delete(ID);
    expect(await typed()).toBe("undelivered");
    expect(written).toEqual([]);
  });
});

describe("who may ask", () => {
  afterEach(() => {
    ptys.delete(ID);
    activity.delete(ID);
  });
  it("is an agent attached here or known by its turns, and no shell", async () => {
    expect(await takesAnswersOnHost(ID)).toBe(false);
    // Held, but no agent has been heard of there: it may be a shell.
    expect(await takesAnswersOnHost(ID, async () => true)).toBe(false);
    noteDialogHook(ID, { event: "PermissionRequest", at: 1, toolName: "Bash", toolInput: {} });
    expect(await takesAnswersOnHost(ID, async () => true)).toBe(true);
    // Its turns are remembered after it has ended, and a call of its may still be on its way.
    expect(await takesAnswersOnHost(ID, async () => false)).toBe(false);
    const shellMeanwhile = async () => {
      attach("shell");
      return true;
    };
    expect(await takesAnswersOnHost(ID, shellMeanwhile)).toBe(false);
    expect(await takesAnswersOnHost(ID)).toBe(false);
    attach("codex");
    expect(await takesAnswersOnHost(ID)).toBe(true);
  });
});

it("drops at the start those of the sessions recorded as closed, one out of sight included, and saves the rest under this server's address", async () => {
  const [closed, hidden, open] = ["a", "b", "c"].map((digit) => ID.slice(0, -2) + digit.repeat(2));
  for (const session of [closed, hidden, open]) await askedQuestions.ask(session ?? "", REQUEST);
  markTranscriptCleared(hidden ?? "", undefined);
  expect(await askedQuestions.of(hidden ?? "")).toBeNull();
  [closed, hidden].forEach((session) => rememberSessionClosed(session ?? ""));
  await forgetQuestionsOfClosed();
  await whenSessionStatePersisted();
  expect(await askedQuestions.sessions()).toEqual([open]);
  const saved: unknown = JSON.parse(await readFile(path.join(home.dir, ASKED_FILE), "utf8"));
  expect(saved).toMatchObject([{ session: open }]);
  await askedQuestions.forget(open ?? "");
});

it("drops the question of a session that tmux no longer holds, unless a terminal is attached to it again", async () => {
  await askedQuestions.ask(ID, REQUEST);
  attach("claude");
  forgetQuestionOf(ID);
  await whenSessionStatePersisted();
  expect(await askedQuestions.of(ID)).not.toBeNull();
  ptys.delete(ID);
  for (const held of [[ID], null]) {
    pane.held = async () => held;
    forgetQuestionOf(ID);
    await whenSessionStatePersisted();
    expect(await askedQuestions.of(ID)).not.toBeNull();
  }
  // tmux takes its time, and a server that stops meanwhile waits for it.
  pane.held = () => new Promise((resolve) => setTimeout(() => resolve([]), 30));
  forgetQuestionOf(ID);
  await whenSessionStatePersisted();
  expect(JSON.parse(await readFile(path.join(home.dir, ASKED_FILE), "utf8"))).toEqual([]);
  expect(await askedQuestions.of(ID)).toBeNull();
});

afterAll(() => rm(home.dir, { recursive: true, force: true }));
