#!/usr/bin/env node
// node collect.mjs <owner/repo> [--days 30] [--until YYYY-MM-DD] [--max 300] [--bot <login>]… [--no-conversations]
// Prints the figures as JSON; the facts per PR go to the file named by `detailFile`.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { askedFor } from "./arguments.mjs";
import { readReplacedLines } from "./blame.mjs";
import { readConversations } from "./conversations.mjs";
import { readPullRequests } from "./github.mjs";
import { report } from "./report.mjs";

const say = (text) => process.stderr.write(`${text}\n`);

async function saved(detail) {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "mulmoterminal-repo-report-")), "pull-requests.json");
  await writeFile(file, JSON.stringify(detail, null, 1));
  return file;
}

async function main() {
  const onPage = (count) => say(`read ${count} finished pull requests…`);
  const readLines = (wanted) => {
    say(`looking up who wrote the lines that ${wanted.prs.length} fixes replaced…`);
    return readReplacedLines(wanted);
  };
  const readers = { readPullRequests, readConversations, readReplacedLines: readLines, onPage };
  const { figures, detail } = await report(askedFor(process.argv.slice(2), Date.now()), readers);
  process.stdout.write(`${JSON.stringify({ detailFile: await saved(detail), ...figures }, null, 1)}\n`);
}

main().catch((err) => {
  say(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
