// The optional layer: what the Claude Code conversations on this machine were waiting for while the
// PRs they opened were open. Everything is read locally. The only text kept is one-line replies short
// enough to be a stock answer, and only the ones typed again and again are reported.
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { openSpansOf } from "./history.mjs";
import { median, round1, totalMs, unionWithin, without } from "./intervals.mjs";

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const LONG_GAP_MS = 4 * HOUR_MS;
// A background task that never reported back stops counting as running after this.
const BACKGROUND_LIMIT_MS = HOUR_MS;
// `gh pr create` and the conversation's own record of the link are moments apart.
const LINK_SLACK_MS = 3 * MINUTE_MS;
const READERS = 8;
const CHUNK_BYTES = 1 << 20;
const MAX_FILE_BYTES = 4096 * CHUNK_BYTES;
const MAX_LINE_LENGTH = 32 * CHUNK_BYTES;
// Neither exists on Windows, where a link or a pipe is still caught by the check on the opened file.
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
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

/** A reply that could be a stock answer: one short line. Anything else is not kept at all. */
function stockReply(text) {
  const whole = text.trim();
  return whole === "" || whole.length > REPLY_LENGTH || /[\r\n]/.test(whole) ? null : whole.replace(/\d+/g, "N");
}

function humanReply(conversation, entry, at) {
  const from = conversation.last;
  if (from === null || at <= from) return;
  // With a background task still running, the agent was waiting for that and not for the person.
  const busy = [...conversation.background.values()].map((tool) => [tool.at, tool.at + BACKGROUND_LIMIT_MS]);
  const waits = without([from, at], busy);
  conversation.human.push(...waits);
  const accepted = entry.promptSource === "suggestion_accepted";
  conversation.replies.push({ at, waited: waits.length === 0 ? null : totalMs(waits), accepted, text: stockReply(textOf(entry)) });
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

async function* chunksOf(file, encoding) {
  const handle = await open(file, OPEN_FLAGS);
  try {
    if (!(await handle.stat()).isFile()) return;
    yield* handle.createReadStream({ encoding, highWaterMark: CHUNK_BYTES, autoClose: false });
  } finally {
    await handle.close();
  }
}

/** The lines of a file, without any longer than MAX_LINE_LENGTH. */
async function* linesOf(file) {
  let rest = "";
  let isTooLong = false;
  for await (const chunk of chunksOf(file, "utf8")) {
    const [first, ...others] = chunk.split("\n");
    rest = isTooLong ? "" : rest + first;
    if (others.length > 0) {
      if (!isTooLong) yield rest;
      yield* others.slice(0, -1);
      rest = others.at(-1);
      isTooLong = false;
    }
    isTooLong ||= rest.length > MAX_LINE_LENGTH;
  }
  if (!isTooLong && rest !== "") yield rest;
}

async function mentions(file, needle) {
  const overlap = needle.length - 1;
  let tail = "";
  for await (const chunk of chunksOf(file, "latin1")) {
    const text = (tail + chunk).toLowerCase();
    if (text.includes(needle)) return true;
    tail = text.slice(-overlap);
  }
  return false;
}

async function readConversation(file, repo) {
  if (!(await mentions(file, `"prrepository":"${repo.toLowerCase()}"`))) return null;
  const conversation = newConversation();
  for await (const line of linesOf(file)) {
    try {
      foldEntry(conversation, JSON.parse(line), repo);
    } catch {
      // A line still being written, or damaged, loses only itself.
    }
  }
  return conversation;
}

/** `work` over every item, a few at a time; what fails or is null is left out. */
async function pooled(items, signal, work) {
  const queue = [...items];
  const results = [];
  const worker = async () => {
    for (let item = queue.pop(); item !== undefined && !signal?.aborted; item = queue.pop()) {
      const result = await work(item).catch(() => null);
      if (result !== null) results.push(result);
    }
  };
  await Promise.all(Array.from({ length: READERS }, worker));
  return results;
}

async function transcriptFiles(root, signal) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const folders = entries.filter((entry) => entry.isDirectory() && !TEMPORARY.test(entry.name)).map((entry) => path.join(root, entry.name));
  const listed = await pooled(folders, signal, async (folder) =>
    (await readdir(folder, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
      .map((entry) => path.join(folder, entry.name)),
  );
  return listed.flat();
}

const defaultRoot = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude"), "projects");

/** Every conversation touched since `since` that opened or named a PR of `repo`. Links are not followed. */
export async function readConversations(repo, since, { root = defaultRoot(), signal, onSkipped = () => {} } = {}) {
  return pooled(await transcriptFiles(root, signal), signal, async (file) => {
    const { mtimeMs, size } = await lstat(file);
    if (mtimeMs < since) return null;
    if (size <= MAX_FILE_BYTES) return readConversation(file, repo);
    onSkipped(file);
    return null;
  });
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

function repeatedReplies(replies) {
  const counts = new Map();
  replies.filter(({ text }) => text !== null).forEach(({ text }) => counts.set(text, (counts.get(text) ?? 0) + 1));
  return [...counts]
    .filter(([, count]) => count >= REPLY_REPEATS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, REPLY_LIMIT)
    .map(([text, count]) => ({ text, count }));
}

/** What was typed while a PR of that conversation was open. The rest of it is about something else. */
function repliesDuring(spans) {
  const opened = new Map();
  spans.forEach(({ conversation, open }) => opened.set(conversation, [...(opened.get(conversation) ?? []), ...open]));
  return [...opened].flatMap(([conversation, open]) => conversation.replies.filter(({ at }) => open.some(([from, to]) => at >= from && at < to)));
}

function spanOf(pr, conversation, window) {
  const open = unionWithin(openSpansOf(pr, window.until), window.since, window.until);
  const during = (waits) => open.flatMap(([from, to]) => unionWithin(waits, from, to));
  const human = during(conversation.human);
  const ci = totalMs(during([...conversation.human, ...conversation.ci])) - totalMs(human);
  return { number: pr.number, title: pr.title, conversation, open, human, ci };
}

const hours = (value) => round1(value / HOUR_MS);

/** Null when no measured PR was opened from a conversation on this machine. */
export function conversationFigures(prs, conversations, window) {
  const openers = openersOf(prs, conversations);
  if (openers.size === 0) return null;
  const spans = prs.filter((pr) => openers.has(pr.number)).map((pr) => spanOf(pr, openers.get(pr.number), window));
  const human = spans.flatMap((span) => span.human);
  const long = human.filter(([from, to]) => to - from > LONG_GAP_MS);
  const open = spans.reduce((sum, span) => sum + totalMs(span.open), 0);
  const ci = spans.reduce((sum, span) => sum + span.ci, 0);
  const replies = repliesDuring(spans);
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
