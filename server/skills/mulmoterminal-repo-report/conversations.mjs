// The optional layer: what the Claude Code conversations on this machine were waiting for while the
// PRs they opened were open. Everything is read locally. The one text kept is the few short replies
// typed again and again.
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { median, round1, totalMs, unionWithin } from "./intervals.mjs";

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const LONG_GAP_MS = 4 * HOUR_MS;
// A background task that never reported back stops counting as running after this.
const BACKGROUND_LIMIT_MS = HOUR_MS;
// `gh pr create` and the conversation's own record of the link are moments apart.
const LINK_SLACK_MS = 3 * MINUTE_MS;
const READERS = 8;
const REPLY_LENGTH = 40;
const REPLY_REPEATS = 3;
const REPLY_LIMIT = 15;
const CI_WAIT = /\bgh (?:pr checks|run (?:watch|view|list))\b|\bglab ci\b|check-runs|actions\/runs/;
const ASKING_TOOLS = new Set(["AskUserQuestion", "ExitPlanMode"]);
// Conversations held in a temporary directory are experiments, and there can be tens of thousands.
const TEMPORARY = /^-(?:private-)?(?:tmp|var-folders)-/;

const blocksOf = (entry) => (Array.isArray(entry.message?.content) ? entry.message.content : []);
const textOf = (entry) =>
  typeof entry.message?.content === "string"
    ? entry.message.content
    : blocksOf(entry)
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join(" ");

export const newConversation = () => ({ links: [], human: [], ci: [], replies: [], tools: new Map(), background: new Map(), last: null });

function endTool(conversation, id, at) {
  const tool = conversation.tools.get(id);
  if (!tool) return;
  if (ASKING_TOOLS.has(tool.name)) conversation.human.push([tool.at, at]);
  else if (CI_WAIT.test(tool.command)) conversation.ci.push([tool.at, at]);
  if (tool.background) conversation.background.set(id, tool);
  conversation.tools.delete(id);
}

function endBackground(conversation, entry, at) {
  const id = /<tool-use-id>([^<]+)</.exec(textOf(entry))?.[1];
  const tool = id === undefined ? undefined : conversation.background.get(id);
  if (tool && CI_WAIT.test(tool.command)) conversation.ci.push([tool.at, at]);
  conversation.background.delete(id);
}

function humanReply(conversation, entry, at) {
  const from = conversation.last;
  if (from === null || at <= from) return;
  const busy = [...conversation.background.values()].some((tool) => from - tool.at < BACKGROUND_LIMIT_MS);
  // With a background task still running, the agent was waiting for that and not for the person.
  if (!busy) conversation.human.push([from, at]);
  conversation.replies.push({ at, waited: busy ? null : at - from, accepted: entry.promptSource === "suggestion_accepted", text: textOf(entry) });
}

/** Fold one transcript entry, in file order. */
export function foldEntry(conversation, entry, repo) {
  const at = Date.parse(entry.timestamp ?? "");
  if (Number.isNaN(at) || entry.isSidechain) return conversation;
  if (entry.type === "pr-link") {
    if (String(entry.prRepository).toLowerCase() === repo.toLowerCase()) conversation.links.push({ at, number: entry.prNumber });
    return conversation;
  }
  if (!["user", "assistant", "system"].includes(entry.type)) return conversation;
  if (entry.type === "assistant") {
    blocksOf(entry)
      .filter((block) => block.type === "tool_use")
      .forEach((block) =>
        conversation.tools.set(block.id, {
          at,
          name: block.name,
          command: String(block.input?.command ?? ""),
          background: block.input?.run_in_background === true,
        }),
      );
  }
  if (entry.type === "user") {
    blocksOf(entry)
      .filter((block) => block.type === "tool_result")
      .forEach((block) => endTool(conversation, block.tool_use_id, at));
    if (entry.origin?.kind === "task-notification") endBackground(conversation, entry, at);
    if (entry.origin?.kind === "human") humanReply(conversation, entry, at);
  }
  conversation.last = at;
  return conversation;
}

async function mentions(file, needle) {
  const overlap = needle.length - 1;
  let tail = "";
  for await (const chunk of createReadStream(file, { encoding: "latin1", highWaterMark: 1 << 20 })) {
    if ((tail + chunk).toLowerCase().includes(needle)) return true;
    tail = chunk.slice(-overlap);
  }
  return false;
}

async function readConversation(file, repo) {
  if (!(await mentions(file, `"prrepository":"${repo.toLowerCase()}"`))) return null;
  const conversation = newConversation();
  for await (const line of createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity })) {
    try {
      foldEntry(conversation, JSON.parse(line), repo);
    } catch {
      // A line still being written, or damaged, loses only itself.
    }
  }
  return conversation;
}

async function transcriptFiles(root, since) {
  const folders = (await readdir(root).catch(() => [])).filter((name) => !TEMPORARY.test(name));
  const listed = await Promise.all(
    folders.map(async (folder) => {
      const names = await readdir(path.join(root, folder)).catch(() => []);
      return names.filter((name) => name.endsWith(".jsonl")).map((name) => path.join(root, folder, name));
    }),
  );
  const dated = await Promise.all(listed.flat().map(async (file) => ({ file, mtime: (await stat(file).catch(() => null))?.mtimeMs ?? 0 })));
  return dated.filter(({ mtime }) => mtime >= since).map(({ file }) => file);
}

/** Every conversation touched since `since` that opened or named a PR of `repo`. */
export async function readConversations(repo, since, root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude"), "projects")) {
  const files = await transcriptFiles(root, since);
  const found = [];
  const reader = async () => {
    for (let file = files.pop(); file !== undefined; file = files.pop()) {
      const conversation = await readConversation(file, repo).catch(() => null);
      if (conversation) found.push(conversation);
    }
  };
  await Promise.all(Array.from({ length: READERS }, reader));
  return found;
}

/** PR number → the conversation that opened it: the one that recorded the link closest to its creation. */
export function openersOf(prs, conversations) {
  const created = new Map(prs.map((pr) => [pr.number, pr.createdAt]));
  const best = new Map();
  conversations.forEach((conversation) =>
    conversation.links.forEach(({ at, number }) => {
      const distance = Math.abs(at - (created.get(number) ?? Infinity));
      if (distance <= LINK_SLACK_MS && distance < (best.get(number)?.distance ?? Infinity)) best.set(number, { distance, conversation });
    }),
  );
  return new Map([...best].map(([number, { conversation }]) => [number, conversation]));
}

const normalized = (text) => text.trim().split("\n")[0].replace(/\d+/g, "N");

function repeatedReplies(replies) {
  const counts = new Map();
  replies
    .map((reply) => normalized(reply.text))
    .filter((text) => text !== "" && text.length <= REPLY_LENGTH)
    .forEach((text) => counts.set(text, (counts.get(text) ?? 0) + 1));
  return [...counts]
    .filter(([, count]) => count >= REPLY_REPEATS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, REPLY_LIMIT)
    .map(([text, count]) => ({ text, count }));
}

const hours = (value) => round1(value / HOUR_MS);

/** Null when no measured PR was opened from a conversation on this machine. */
export function conversationFigures(prs, conversations, window) {
  const openers = openersOf(prs, conversations);
  if (openers.size === 0) return null;
  const spans = prs
    .filter((pr) => openers.has(pr.number))
    .map((pr) => {
      const conversation = openers.get(pr.number);
      const from = Math.max(pr.createdAt, window.since);
      const to = Math.min(pr.endAt ?? window.until, window.until);
      const human = unionWithin(conversation.human, from, to);
      const waited = unionWithin([...conversation.human, ...conversation.ci], from, to);
      return { number: pr.number, title: pr.title, open: Math.max(0, to - from), human, ci: totalMs(waited) - totalMs(human) };
    });
  const human = spans.flatMap((span) => span.human);
  const long = human.filter(([from, to]) => to - from > LONG_GAP_MS);
  const open = spans.reduce((sum, span) => sum + span.open, 0);
  const ci = spans.reduce((sum, span) => sum + span.ci, 0);
  const replies = [...new Set(openers.values())].flatMap((conversation) => conversation.replies).filter(({ at }) => at >= window.since && at <= window.until);
  const waits = replies.flatMap(({ waited }) => (waited === null ? [] : [waited]));
  return {
    prsMatched: spans.length,
    openHours: hours(open),
    waitingForPersonHours: hours(totalMs(human)),
    waitingForPersonWallClockHours: hours(totalMs(unionWithin(human, window.since, window.until))),
    waitingForPersonInGapsOver4hHours: hours(totalMs(long)),
    waitingForCiHours: hours(ci),
    agentAndUnclassifiedHours: hours(open - totalMs(human) - ci),
    longestWaitsForPerson: spans
      .map(({ number, title, human: mine }) => ({ number, title, hours: hours(totalMs(mine)) }))
      .sort((a, b) => b.hours - a.hours)
      .slice(0, REPLY_LIMIT)
      .filter((entry) => entry.hours > 0),
    replies: {
      ...{ count: replies.length, acceptedSuggestions: replies.filter((reply) => reply.accepted).length },
      medianWaitMinutes: waits.length === 0 ? null : round1(median(waits) / MINUTE_MS),
      repeated: repeatedReplies(replies),
    },
  };
}
