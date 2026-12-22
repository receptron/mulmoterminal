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
// How long a background task excuses the person. A CI watch that reported back has its real length instead;
// anything else may be a server left running all day.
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

export const newConversation = () => ({ links: [], asked: [], ci: [], tasks: [], replies: [], tools: new Map(), last: null });

function endTool(conversation, id, at) {
  const tool = conversation.tools.get(id);
  if (!tool) return;
  if (ASKING_TOOLS.has(tool.name)) conversation.asked.push([tool.at, at]);
  else if (CI_WAIT.test(tool.command)) conversation.ci.push([tool.at, at]);
  if (tool.background) conversation.tasks.push({ id, at: tool.at, end: null, isCi: CI_WAIT.test(tool.command) });
  conversation.tools.delete(id);
}

function endBackground(conversation, text, at) {
  const id = /<tool-use-id>([^<]+)</.exec(text)?.[1];
  const task = conversation.tasks.find((started) => started.id === id && started.end === null);
  if (task) task.end = at;
}

/** A reply that could be a stock answer: one short line. Anything else is not kept at all. */
function stockReply(text) {
  const whole = text.trim();
  return whole === "" || whole.length > REPLY_LENGTH || /[\r\n]/.test(whole) ? null : whole.replace(/\d+/g, "N");
}

function humanReply(conversation, entry, at) {
  const from = conversation.last;
  if (from === null || at <= from) return;
  conversation.replies.push({ from, at, accepted: entry.promptSource === "suggestion_accepted", text: stockReply(textOf(entry)) });
}

const busyWith = ({ at, end, isCi }) => [at, isCi && end !== null ? end : Math.min(end ?? Infinity, at + BACKGROUND_LIMIT_MS)];

/** What a whole conversation waited for. Only its end tells how long a background task ran, and while one
 *  did, or CI was watched, the agent was waiting for that and not for the person, even with a question open. */
function waitsOf(conversation) {
  const busy = [...conversation.tasks.map(busyWith), ...conversation.ci];
  const watched = conversation.tasks.filter(({ isCi, end }) => isCi && end !== null).map(({ at, end }) => [at, end]);
  const replies = conversation.replies.map((reply) => ({ ...reply, waits: without([reply.from, reply.at], busy) }));
  const asked = conversation.asked.flatMap((span) => without(span, busy));
  return { human: [...asked, ...replies.flatMap(({ waits }) => waits)], ci: [...conversation.ci, ...watched], replies };
}

/** What arrived while the agent was working is written as an attachment and nowhere else. Nobody was being
 *  waited for then. */
function foldQueued(conversation, queued, at) {
  const text = textOf({ message: { content: queued.prompt } });
  if (queued.commandMode === "task-notification") endBackground(conversation, text, at);
  if (queued.commandMode === "prompt" && queued.origin?.kind === "human") {
    conversation.replies.push({ from: at, at, accepted: false, text: stockReply(text) });
  }
}

/** Fold one transcript entry, in file order. What came at or after `until` is not known yet. */
export function foldEntry(conversation, entry, repo, until = Infinity) {
  const at = Date.parse(entry.timestamp ?? "");
  if (Number.isNaN(at) || at >= until || entry.isSidechain) return conversation;
  if (entry.type === "pr-link") {
    if (String(entry.prRepository).toLowerCase() === repo.toLowerCase()) conversation.links.push({ at, number: entry.prNumber });
    return conversation;
  }
  if (entry.type === "attachment" && entry.attachment?.type === "queued_command") foldQueued(conversation, entry.attachment, at);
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
    if (entry.origin?.kind === "task-notification") endBackground(conversation, textOf(entry), at);
    if (entry.origin?.kind === "human") humanReply(conversation, entry, at);
  }
  conversation.last = at;
  return conversation;
}

async function* chunksOf(file, encoding, signal) {
  const handle = await open(file, OPEN_FLAGS);
  try {
    if (!(await handle.stat()).isFile()) return;
    // A transcript can grow while it is read, so the limit is on the reading too.
    const stream = handle.createReadStream({ encoding, highWaterMark: CHUNK_BYTES, end: MAX_FILE_BYTES, autoClose: false });
    for await (const chunk of stream) {
      if (signal?.aborted) return;
      yield chunk;
    }
  } finally {
    await handle.close();
  }
}

/** The lines of a file, without any longer than MAX_LINE_LENGTH. */
async function* linesOf(file, signal) {
  let rest = "";
  let isTooLong = false;
  for await (const chunk of chunksOf(file, "utf8", signal)) {
    const [first, ...others] = chunk.split("\n");
    isTooLong ||= rest.length + first.length > MAX_LINE_LENGTH;
    rest = isTooLong ? "" : rest + first;
    if (others.length > 0) {
      if (!isTooLong) yield rest;
      yield* others.slice(0, -1);
      rest = others.at(-1);
      isTooLong = false;
    }
  }
  if (!isTooLong && rest !== "") yield rest;
}

async function mentions(file, needle, signal) {
  const overlap = needle.length - 1;
  let tail = "";
  for await (const chunk of chunksOf(file, "latin1", signal)) {
    const text = (tail + chunk).toLowerCase();
    if (text.includes(needle)) return true;
    tail = text.slice(-overlap);
  }
  return false;
}

async function readConversation(file, { repo, until, signal }) {
  if (!(await mentions(file, `"prrepository":"${repo.toLowerCase()}"`, signal))) return null;
  const conversation = newConversation();
  for await (const line of linesOf(file, signal)) {
    try {
      foldEntry(conversation, JSON.parse(line), repo, until);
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
export async function readConversations(repo, since, { root = defaultRoot(), until = Infinity, signal, onSkipped = () => {} } = {}) {
  return pooled(await transcriptFiles(root, signal), signal, async (file) => {
    const { mtimeMs, size } = await lstat(file);
    if (mtimeMs < since) return null;
    if (size <= MAX_FILE_BYTES) return readConversation(file, { repo, until, signal });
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

/** What was typed while a PR of that conversation was open, and how much of the wait for it fell in that
 *  time. The rest of the conversation is about something else. */
function repliesDuring(spans, window) {
  const opened = new Map();
  spans.forEach(({ waits, open }) => opened.set(waits, [...(opened.get(waits) ?? []), ...open]));
  return [...opened].flatMap(([{ replies }, spansOpen]) => {
    const open = unionWithin(spansOpen, window.since, window.until);
    return replies
      .filter(({ at }) => open.some(([from, to]) => at >= from && at < to))
      .map((reply) => ({ ...reply, waited: totalMs(open.flatMap(([from, to]) => unionWithin(reply.waits, from, to))) }));
  });
}

function spanOf(pr, waits, window) {
  const open = unionWithin(openSpansOf(pr, window.until), window.since, window.until);
  const during = (all) => open.flatMap(([from, to]) => unionWithin(all, from, to));
  const human = during(waits.human);
  const ci = totalMs(during([...waits.human, ...waits.ci])) - totalMs(human);
  return { number: pr.number, title: pr.title, waits, open, human, ci };
}

const hours = (value) => round1(value / HOUR_MS);

/** Null when no measured PR was opened from a conversation on this machine. */
export function conversationFigures(prs, conversations, window) {
  const openers = openersOf(prs, conversations);
  if (openers.size === 0) return null;
  const waitsBy = new Map([...new Set(openers.values())].map((conversation) => [conversation, waitsOf(conversation)]));
  const spans = prs.filter((pr) => openers.has(pr.number)).map((pr) => spanOf(pr, waitsBy.get(openers.get(pr.number)), window));
  const human = spans.flatMap((span) => span.human);
  const long = human.filter(([from, to]) => to - from > LONG_GAP_MS);
  const open = spans.reduce((sum, span) => sum + totalMs(span.open), 0);
  const ci = spans.reduce((sum, span) => sum + span.ci, 0);
  const replies = repliesDuring(spans, window);
  const waits = replies.map(({ waited }) => waited).filter((waited) => waited > 0);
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
