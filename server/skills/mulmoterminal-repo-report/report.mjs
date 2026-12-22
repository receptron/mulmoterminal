// One run: read, compute, and hand back what `collect.mjs` prints. The readers are passed in.
import { lastCommitOf } from "./ci.mjs";
import { conversationFigures } from "./conversations.mjs";
import { couplingOf } from "./coupling.mjs";
import { figuresFrom, measure } from "./figures.mjs";
import { repairFigures, repairsToTrace } from "./repairs.mjs";

const MAX_OPEN = 200;

const iso = (at) => (at === null ? null : new Date(at).toISOString());

function lastCommit(pr) {
  const commit = lastCommitOf(pr);
  const dated = ({ name, triggered, start, end, result }) => ({ name, triggered: iso(triggered), start: iso(start), end: iso(end), result });
  return commit && { id: commit.id, at: iso(commit.at), checks: commit.checks.map(dated) };
}

const detailOf = ({ pr, segments }) => ({
  ...{ number: pr.number, title: pr.title, author: pr.author, createdAt: iso(pr.createdAt), mergedAt: iso(pr.mergedAt), size: pr.size },
  ...{ files: pr.files, incomplete: pr.cut },
  lastCommit: lastCommit(pr),
  turns: segments.map(({ from, to, turn, login }) => ({ from: iso(from), to: iso(to), turn, login })),
});

async function readAll(asked, { readPullRequests, readConversations, onPage }) {
  const stop = new AbortController();
  const { repo, since, until, isLive, bots, max } = asked;
  const common = { repo, since, until, isLive, bots, signal: stop.signal };
  const skipped = [];
  try {
    const [ended, open, found] = await Promise.all([
      readPullRequests({ ...common, states: ["MERGED", "CLOSED"], max, onPage }),
      readPullRequests({ ...common, states: ["OPEN"], max: MAX_OPEN }),
      asked.conversations ? readConversations(repo, since, { until, signal: stop.signal, onSkipped: (file) => skipped.push(file) }) : [],
    ]);
    return { ended, open, found, skipped: skipped.length };
  } catch (err) {
    stop.abort();
    throw err;
  }
}

/** { figures, detail }: the figures to print and the facts per PR. */
export async function report(asked, readers) {
  const { ended, open, found, skipped } = await readAll(asked, readers);
  const window = { since: ended.coveredSince, until: asked.until };
  if (window.since >= window.until) throw new Error(`${String(asked.max)} pull requests did not reach back to the period: raise --max`);
  const prs = [...new Map([...open.prs, ...ended.prs].map((pr) => [pr.number, pr])).values()];
  const measured = measure(prs, window);
  const repairs = repairsToTrace(measured.people, window);
  const lineHistory = await readers.readReplacedLines({ repo: asked.repo, prs: repairs.traced });
  const conversations = conversationFigures(measured.people, found, window);
  const figures = {
    ...{ repo: asked.repo, since: iso(window.since), until: iso(window.until), askedSince: iso(asked.since) },
    ...{ stoppedAtMax: window.since > asked.since, openPrsNotRead: open.notRead, namedAsBots: asked.bots },
    ...figuresFrom(measured, window),
    repairs: repairFigures(repairs, lineHistory),
    coupling: couplingOf(measured.people, window),
    conversations: conversations && { ...conversations, filesTooLargeToRead: skipped },
  };
  return { figures, detail: measured.turns.map(detailOf) };
}
