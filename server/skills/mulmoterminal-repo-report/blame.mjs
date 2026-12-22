// Who wrote the lines a pull request replaced, from GitHub's line history at the commit it was based on.
// Of the diffs, only the replaced lines are kept, and those are never printed.
import { codeFiles } from "./figures.mjs";
import { BUG_MARKS, callGh, explained, isMarkedBug } from "./github.mjs";
import { replacedLines } from "./repairs.mjs";

const AT_ONCE = 6;
const FILES_PER_CALL = 10;
const ITEMS_PER_CALL = 25;

const HOST = ["api", "--hostname", "github.com"];
// Every open branch that holds the commit counts too, so there can be many.
const ASSOCIATED = "associatedPullRequests(first:100){totalCount nodes{number title mergedAt repository{nameWithOwner}}}";

const chunks = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

async function mapAtOnce(items, work) {
  const results = [];
  const waiting = items.entries();
  const worker = async () => {
    for (const [index, item] of waiting) results[index] = await work(item);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

async function answerOf({ signal, gh }, args) {
  const text = await gh([...HOST, ...args], signal);
  try {
    return JSON.parse(text);
  } catch {
    // The parser's message quotes the text, which can be code.
    throw new Error("GitHub's answer was not complete");
  }
}

const typeOf = (key, value) => {
  if (key === "at") return "GitObjectID!";
  return typeof value === "number" ? "Int!" : "String!";
};

/** One GraphQL call with an alias per item, the items passed as variables: a path may hold any character. */
async function askEach(asked, items, { fixed = {}, wrap, field }) {
  const [owner, name] = asked.repo.split("/");
  const variables = { owner, name, ...fixed, ...Object.fromEntries(items.map((item, index) => [`v${String(index)}`, item])) };
  const declared = Object.entries(variables).map(([key, value]) => `$${key}:${typeOf(key, value)}`);
  const aliased = items.map((_, index) => {
    const variable = `$v${String(index)}`;
    return `a${String(index)}:${field(variable)}`;
  });
  const query = `query(${declared.join(",")}){repository(owner:$owner,name:$name){${wrap(aliased.join(" "))}}}`;
  const args = [
    "graphql",
    "-f",
    `query=${query}`,
    ...Object.entries(variables).flatMap(([key, value]) => [typeof value === "number" ? "-F" : "-f", `${key}=${value}`]),
  ];
  return (await answerOf(asked, args)).data.repository;
}

async function blamed(asked, at, files) {
  const answers = [];
  for (const part of chunks(files, FILES_PER_CALL)) {
    const { object } = await askEach(
      asked,
      part.map(({ path }) => path),
      {
        fixed: { at },
        wrap: (fields) => `object(oid:$at){... on Commit{${fields}}}`,
        field: (path) => `blame(path:${path}){ranges{startingLine endingLine commit{oid}}}`,
      },
    );
    answers.push(...part.map((_, index) => object[`a${String(index)}`].ranges));
  }
  return files.flatMap(({ path, lines }, index) =>
    lines.map(({ at: line, text }) => ({
      path,
      text,
      commit: answers[index].find((range) => range.startingLine <= line && line <= range.endingLine).commit.oid,
    })),
  );
}

async function linesReplacedBy(asked, { baseId, headId }) {
  // One commit is enough: the first page has the files whatever its size.
  const compared = await answerOf(asked, [`repos/${asked.repo}/compare/${baseId}...${headId}?per_page=1`]);
  const known = new Set(codeFiles({ files: compared.files.map((file) => file.filename) }));
  const replaced = replacedLines(compared.files.filter((file) => known.has(file.filename)));
  if (replaced === null) throw new Error("GitHub left out the diff of a large file");
  return blamed(asked, compared.merge_base_commit.sha, replaced);
}

/** A commit can be in several PRs of a stack. The one merged first brought it in. */
function writerOf(commit, repo) {
  const [first] = commit.associatedPullRequests.nodes
    .filter((pr) => pr.mergedAt && pr.repository.nameWithOwner.toLowerCase() === repo.toLowerCase())
    .toSorted((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt));
  return first ? { number: first.number, title: first.title, mergedAt: Date.parse(first.mergedAt) } : null;
}

/** A commit GitHub does not answer for, or that is in more PRs than were read, is left out. */
async function writersOf(asked, commits) {
  const answer = await askEach(asked, commits, { wrap: (fields) => fields, field: (id) => `object(expression:${id}){... on Commit{${ASSOCIATED}}}` });
  const isWhole = ([, found]) => found !== null && found.associatedPullRequests.totalCount <= found.associatedPullRequests.nodes.length;
  return commits
    .map((commit, index) => [commit, answer[`a${String(index)}`]])
    .filter(isWhole)
    .map(([commit, found]) => [commit, writerOf(found, asked.repo)]);
}

async function bugMarksOf(asked, numbers) {
  const answer = await askEach(asked, numbers, { wrap: (fields) => fields, field: (number) => `pullRequest(number:${number}){${BUG_MARKS}}` });
  return numbers.map((number, index) => [number, isMarkedBug(answer[`a${String(index)}`])]);
}

/** What `work` finds for each item, asked in parts. Many fixes share a part, so when one fails each half gets one more try. */
async function lookUp(items, work) {
  const inHalves = async (part) => (await Promise.all(chunks(part, Math.ceil(part.length / 2)).map(work))).flatMap((half) => half ?? []);
  const answers = await mapAtOnce(chunks([...new Set(items)], ITEMS_PER_CALL), async (part) => (await work(part)) ?? inHalves(part));
  return new Map(answers.flat());
}

/** Every replaced line with the PR that last wrote it, by PR number. A PR that cannot be read is null and does not
 *  stop the others: a base commit can be gone, and a very large file has no history GitHub will give. */
export async function readReplacedLines({ repo, prs, signal, gh = callGh }) {
  const asked = { repo, signal, gh };
  const problems = [];
  const orNull = (work) => async (item) => {
    try {
      return await work(item);
    } catch (err) {
      if (signal?.aborted) throw err;
      problems.push(explained(err, repo).message);
      return null;
    }
  };
  const found = await mapAtOnce(
    prs,
    orNull((pr) => linesReplacedBy(asked, pr)),
  );
  const commits = found.flatMap((lines) => (lines ?? []).map(({ commit }) => commit));
  const writers = await lookUp(
    commits,
    orNull((part) => writersOf(asked, part)),
  );
  const numbers = [...writers.values()].flatMap((writer) => (writer ? [writer.number] : []));
  const marks = await lookUp(
    numbers,
    orNull((part) => bugMarksOf(asked, part)),
  );
  const isKnown = ({ commit }) => writers.get(commit) === null || marks.has(writers.get(commit)?.number);
  const withWriter = ({ path, text, commit }) => {
    const writer = writers.get(commit);
    return { path, text, writer: writer && { ...writer, bugLabel: marks.get(writer.number) } };
  };
  const withWriters = (lines) => (lines?.every(isKnown) ? lines.map(withWriter) : null);
  const read = new Map(prs.map((pr, index) => [pr.number, withWriters(found[index])]));
  const isAllRead = [...read.values()].every((lines) => lines !== null);
  return { read, problem: isAllRead ? null : (problems[0] ?? "GitHub did not say who wrote some of the lines") };
}
