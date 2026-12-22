#!/usr/bin/env node
// node collect.mjs <owner/repo> [--days 30] [--until YYYY-MM-DD] [--max 300] [--no-conversations]
// Prints the figures as JSON; the facts per PR go to the file named by `detailFile`.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { askedFor } from "./arguments.mjs";
import { conversationFigures, readConversations } from "./conversations.mjs";
import { figuresOf, windowTurns } from "./figures.mjs";
import { readPullRequests } from "./github.mjs";

const MAX_OPEN = 100;

const say = (text) => process.stderr.write(`${text}\n`);
const iso = (at) => (at === null ? null : new Date(at).toISOString());

async function saveDetail(prs, window) {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "mulmoterminal-repo-report-")), "pull-requests.json");
  const detail = windowTurns(prs, window).map(({ pr, segments }) => ({
    ...{ number: pr.number, title: pr.title, author: pr.author, createdAt: iso(pr.createdAt), mergedAt: iso(pr.mergedAt), size: pr.size, files: pr.files },
    turns: segments.map(({ from, to, turn, login }) => ({ from: iso(from), to: iso(to), turn, login })),
  }));
  await writeFile(file, JSON.stringify(detail, null, 1));
  return file;
}

async function main() {
  const asked = askedFor(process.argv.slice(2), Date.now());
  const onPage = (count) => say(`read ${count} finished pull requests…`);
  const [ended, open, found] = await Promise.all([
    readPullRequests(asked.repo, { states: ["MERGED", "CLOSED"], since: asked.since, max: asked.max, onPage }),
    readPullRequests(asked.repo, { states: ["OPEN"], since: 0, max: MAX_OPEN }),
    asked.conversations ? readConversations(asked.repo, asked.since) : [],
  ]);
  const window = { since: ended.coveredSince, until: asked.until };
  const byNumber = new Map([...open.prs, ...ended.prs].map((pr) => [pr.number, pr]));
  const prs = [...byNumber.values()].filter((pr) => pr.createdAt < window.until && (pr.endAt === null || pr.endAt >= window.since));
  const figures = {
    ...{ repo: asked.repo, since: iso(window.since), until: iso(window.until), askedSince: iso(asked.since) },
    ...{ stoppedAtMax: ended.coveredSince > asked.since, detailFile: await saveDetail(prs, window) },
    ...figuresOf(prs, window),
    conversations: conversationFigures(prs, found, window),
  };
  process.stdout.write(`${JSON.stringify(figures, null, 1)}\n`);
}

main().catch((err) => {
  say(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
