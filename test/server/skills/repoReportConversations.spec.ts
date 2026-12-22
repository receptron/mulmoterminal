// @vitest-environment node
// The bottleneck report's optional layer (#4204): what local Claude Code conversations waited for, and how
// little of them is let out.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { conversationFigures, foldEntry, newConversation, readConversations } from "../../../server/skills/mulmoterminal-repo-report/conversations.mjs";
import { event, h, pr } from "../../helpers/repoReport";

describe("the conversations layer", () => {
  const REPO = "octo/hello";
  const at = (hours: number): string => new Date(h(hours)).toISOString();
  const link = (hours: number, number = 1): unknown => ({ type: "pr-link", timestamp: at(hours), prNumber: number, prRepository: "Octo/Hello" });
  const says = (hours: number): unknown => ({ type: "assistant", timestamp: at(hours), message: { content: [{ type: "text", text: "done" }] } });
  const runs = (hours: number, id: string, command: string, background = false): unknown => ({
    ...{ type: "assistant", timestamp: at(hours) },
    message: { content: [{ type: "tool_use", id, name: "Bash", input: { command, run_in_background: background } }] },
  });
  const result = (hours: number, id: string): unknown => ({
    type: "user",
    timestamp: at(hours),
    message: { content: [{ type: "tool_result", tool_use_id: id }] },
  });
  const human = (hours: number, text: string, promptSource = "typed"): unknown => ({
    ...{ type: "user", timestamp: at(hours), origin: { kind: "human" }, promptSource },
    message: { content: text },
  });
  const window = { since: h(0), until: h(100) };
  const figures = (entries: unknown[]) =>
    conversationFigures([pr()], [entries.reduce<object>((conversation, entry) => foldEntry(conversation, entry, REPO), newConversation())], window);

  it("splits the open time into the person, CI and the rest", () => {
    const entries = [link(0), says(1), human(4, "merge it"), runs(4, "a", "gh pr checks 1 --watch"), result(6, "a")];
    expect(figures(entries)).toMatchObject({ prsMatched: 1, openHours: 10, waitingForPersonHours: 3, waitingForCiHours: 2, agentAndUnclassifiedHours: 5 });
  });

  it("does not blame the person for a message sent while a background task ran", () => {
    const answer = figures([link(0), runs(1, "a", "yarn test", true), result(1, "a"), human(1.5, "how is it going?")]);
    expect(answer).toMatchObject({ waitingForPersonHours: 0, replies: { count: 1, medianWaitMinutes: null } });
  });

  it("counts replies typed again and again, numbers aside, and accepted suggestions", () => {
    const entries = [
      link(0),
      ...[1, 2, 3].flatMap((n) => [says(n), human(n + 0.5, `merge #${String(n)}`, "suggestion_accepted")]),
      says(5),
      human(6, "a secret"),
    ];
    expect(figures(entries)?.replies).toMatchObject({ count: 4, acceptedSuggestions: 3, repeated: [{ text: "merge #N", count: 3 }] });
  });

  it("counts the person only after a background task that never reported has had its hour", () => {
    const answer = figures([link(0), runs(1, "a", "yarn test", true), result(1, "a"), human(9, "well?")]);
    expect(answer).toMatchObject({ waitingForPersonHours: 7, replies: { medianWaitMinutes: 420 } });
  });

  it("reports nothing typed outside the PR's life, and no line taken from a longer message", () => {
    const later = [11, 12, 13].flatMap((n) => [says(n), human(n + 0.5, "private")]);
    const headings = [1, 2, 3].flatMap((n) => [says(n), human(n + 0.5, `private heading\nbody ${String(n)}`)]);
    expect(figures([link(0), ...headings, ...later])?.replies).toMatchObject({ count: 3, repeated: [] });
    const twice = [1, 2].flatMap((n) => [says(n), human(n + 0.5, "private")]);
    expect(figures([link(0), ...twice])?.replies).toMatchObject({ count: 2, repeated: [] });
    const typed = (length: number): unknown => figures([link(0), ...[1, 2, 3].flatMap((n) => [says(n), human(n + 0.5, "x".repeat(length))])])?.replies.repeated;
    expect([typed(41), typed(40)]).toEqual([[], [{ text: "x".repeat(40), count: 3 }]]);
  });

  it("does not count the person while the PR was closed", () => {
    const events = [event("closed", h(2), "ann"), event("reopened", h(8), "ann")];
    const conversation = [link(0), says(1), human(9, "go")].reduce<object>((folded, entry) => foldEntry(folded, entry, REPO), newConversation());
    expect(conversationFigures([pr({ events })], [conversation], window)).toMatchObject({
      ...{ openHours: 4, waitingForPersonHours: 2 },
      replies: { medianWaitMinutes: 120 },
    });
  });

  const notified = (hours: number, id: string): unknown => ({
    ...{ type: "user", timestamp: at(hours), origin: { kind: "task-notification" } },
    message: { content: `<task-notification><tool-use-id>${id}</tool-use-id></task-notification>` },
  });

  it("gives a background CI watch its real length, though someone wrote before it reported", () => {
    const watch = [link(0), runs(1, "a", "gh pr checks 1 --watch", true), result(1, "a"), human(3, "well?"), notified(4, "a")];
    expect(figures(watch)).toMatchObject({ waitingForCiHours: 3, waitingForPersonHours: 0, replies: { count: 1, medianWaitMinutes: null } });
  });

  it("reads what arrived while the agent was working, which is written as an attachment", () => {
    const queued = (hours: number, prompt: string, commandMode: string, kind: string): unknown => ({
      ...{ type: "attachment", timestamp: at(hours) },
      attachment: { type: "queued_command", commandMode, prompt, origin: { kind } },
    });
    const done = queued(4, "<task-notification><tool-use-id>a</tool-use-id></task-notification>", "task-notification", "task-notification");
    const typed = [5, 6, 7].map((hours) => queued(hours, "go on", "prompt", "human"));
    const peer = queued(8, "go on", "prompt", "peer");
    const watch = [link(0), runs(1, "a", "gh pr checks 1 --watch", true), result(1, "a"), human(3, "well?"), done, ...typed, peer];
    expect(figures(watch)).toMatchObject({
      ...{ waitingForCiHours: 3, waitingForPersonHours: 0 },
      replies: { count: 4, medianWaitMinutes: null, repeated: [{ text: "go on", count: 3 }] },
    });
  });

  it("leaves a question nobody has answered in the rest", () => {
    const asks = { type: "assistant", timestamp: at(1), message: { content: [{ type: "tool_use", id: "q", name: "AskUserQuestion", input: {} }] } };
    expect(figures([link(0), asks])).toMatchObject({ waitingForPersonHours: 0, agentAndUnclassifiedHours: 10 });
    expect(figures([link(0), asks, result(4, "q")])).toMatchObject({ waitingForPersonHours: 3 });
    const watch = runs(0.5, "a", "gh pr checks 1 --watch", true);
    const during = [link(0), watch, result(0.5, "a"), asks, notified(3, "a"), result(4, "q")];
    expect(figures(during)).toMatchObject({ waitingForPersonHours: 1, waitingForCiHours: 2.5 });
    const together = [link(0), asks, runs(1, "a", "gh pr checks 1 --watch"), result(3, "a"), result(4, "q")];
    expect(figures(together)).toMatchObject({ waitingForPersonHours: 1, waitingForCiHours: 2 });
  });

  it("does not let a server left running excuse the person all day", () => {
    const server = [link(0), runs(1, "a", "yarn dev", true), result(1, "a"), human(9, "well?"), notified(9.5, "a")];
    expect(figures(server)).toMatchObject({ waitingForPersonHours: 7 });
  });

  it("measures only the part of a wait inside the period", () => {
    const conversation = [link(0), says(1), human(12, "go")].reduce<object>((folded, entry) => foldEntry(folded, entry, REPO), newConversation());
    const open = pr({ endAt: null, mergedAt: null });
    expect(conversationFigures([open], [conversation], { since: h(11), until: h(13) })).toMatchObject({
      ...{ waitingForPersonHours: 1 },
      replies: { medianWaitMinutes: 60 },
    });
  });

  it("knows nothing said after a past period's end", () => {
    const upTo = (entries: unknown[]): unknown => {
      const conversation = entries.reduce<object>((folded, entry) => foldEntry(folded, entry, REPO, h(10)), newConversation());
      return conversationFigures([pr()], [conversation], { since: h(0), until: h(10) });
    };
    expect(upTo([link(0), says(1), human(12, "go")])).toEqual(upTo([link(0), says(1)]));
  });

  it("does not take another repository's PR of the same number for this one's", () => {
    const foreign = { type: "pr-link", timestamp: at(0), prNumber: 1, prRepository: "octo/other" };
    expect(figures([link(0, 2), foreign, says(1), human(3, "go")])).toBeNull();
  });

  it("is absent when no conversation opened a measured PR", () => {
    expect(figures([says(1), human(2, "x")])).toBeNull();
    expect(figures([link(9), says(1)])).toBeNull();
  });

  describe("on disk", () => {
    let root: string;
    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), "mt-report-"));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));
    const write = (folder: string, text: string): void => {
      mkdirSync(path.join(root, folder), { recursive: true });
      writeFileSync(path.join(root, folder, "a.jsonl"), text);
    };

    it("reads the repository's conversations past a damaged line, and no other's", async () => {
      write("-work", `${JSON.stringify(link(0))}\n{"broken\n${JSON.stringify(says(1))}\n${JSON.stringify(human(2, "go"))}\n`);
      write("-other", `${JSON.stringify({ ...(link(0) as object), prRepository: "octo/other" })}\n`);
      write("-private-tmp-probe", `${JSON.stringify(link(0))}\n`);
      const found = await readConversations(REPO, 0, { root });
      expect(found).toHaveLength(1);
      expect(conversationFigures([pr()], found, window)).toMatchObject({ waitingForPersonHours: 1 });
    });

    it("skips a line too long to be one, wherever in it the limit falls, and reads on", async () => {
      const limit = 32 * 1024 * 1024;
      write(
        "-work",
        `${JSON.stringify(link(0))}\n${JSON.stringify(says(1))}\n${JSON.stringify(human(2, "x".repeat(limit)))}\n${JSON.stringify(human(4, "go"))}\n`,
      );
      const found = await readConversations(REPO, 0, { root });
      expect(conversationFigures([pr()], found, window)).toMatchObject({ waitingForPersonHours: 3, replies: { count: 1 } });
    });

    it("reads a past period up to its end, and nothing once stopped", async () => {
      write("-work", `${JSON.stringify(link(0))}\n${JSON.stringify(says(1))}\n${JSON.stringify(human(4, "go"))}\n`);
      const found = await readConversations(REPO, 0, { root, until: h(3) });
      expect(conversationFigures([pr()], found, window)).toMatchObject({ waitingForPersonHours: 0 });
      expect(await readConversations(REPO, 0, { root, signal: AbortSignal.abort() })).toEqual([]);
    });

    it("follows no link out of the folder", async () => {
      write("-work", "");
      const outside = path.join(root, "outside.jsonl");
      writeFileSync(outside, `${JSON.stringify(link(0))}\n`);
      symlinkSync(outside, path.join(root, "-work", "b.jsonl"));
      expect(await readConversations(REPO, 0, { root })).toEqual([]);
    });

    it("finds none where Claude Code never ran", async () => {
      expect(await readConversations(REPO, 0, { root: path.join(root, "missing") })).toEqual([]);
    });
  });
});
