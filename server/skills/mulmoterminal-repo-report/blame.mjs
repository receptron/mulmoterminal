// Who wrote the lines a pull request replaced, from GitHub's line history at the commit it was based on.
// Of the diffs, only the replaced lines are kept, and those are never printed.
import { codeFiles } from "./figures.mjs";
import { BUG_MARKS, callGh, explained, isMarkedBug } from "./github.mjs";
import { canPrecede, replacedLines } from "./repairs.mjs";

const AT_ONCE = 6;
const FILES_PER_CALL = 10;
const ITEMS_PER_CALL = 25;
const ITEMS_PER_RETRY = 10;

const HOST = ["api", "--hostname", "github.com"];
// Every open branch that holds the commit counts too, so there can be many. The name asked for can be one the repository had before.
const ASSOCIATED = "repository{nameWithOwner} associatedPullRequests(first:100){totalCount nodes{number title mergedAt repository{nameWithOwner}}}";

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

/** When GitHub cannot answer for one item of a query, `gh` fails and still prints what it has for the others. */
async function printedBy({ signal, gh }, args) {
  try {
    return await gh([...HOST, ...args], signal);
  } catch (err) {
    if (signal?.aborted || !/"data":\s*\{\s*"repository":\s*\{/.test(err.stdout ?? "")) throw err;
    return err.stdout;
  }
}

async function answerOf(asked, args) {
  const text = await printedBy(asked, args);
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

/** The aliases an error is about. Any part of their answer can be missing. One that names none leaves nothing to rely on. */
function failedAliases(errors) {
  return new Set(
    errors.map(({ path, message }) => {
      const alias = (path ?? []).find((step) => /^a\d+$/.test(step));
      if (alias === undefined) throw new Error(String(message));
      return alias;
    }),
  );
}

/** One GraphQL call with an alias per item, the items passed as variables: a path may hold any character. The answers are in
 *  the order of the items, null for one GitHub could not answer in full. `at` asks for fields of that commit. */
async function askEach(asked, items, field, at) {
  const [owner, name] = asked.repo.split("/");
  const variables = { owner, name, ...(at && { at }), ...Object.fromEntries(items.map((item, index) => [`v${String(index)}`, item])) };
  const declared = Object.entries(variables).map(([key, value]) => `$${key}:${typeOf(key, value)}`);
  const aliased = items.map((_, index) => {
    const variable = `$v${String(index)}`;
    return `a${String(index)}:${field(variable)}`;
  });
  const fields = at ? `object(oid:$at){... on Commit{${aliased.join(" ")}}}` : aliased.join(" ");
  const query = `query(${declared.join(",")}){repository(owner:$owner,name:$name){${fields}}}`;
  const passed = Object.entries(variables).flatMap(([key, value]) => [typeof value === "number" ? "-F" : "-f", `${key}=${value}`]);
  const { data, errors = [] } = await answerOf(asked, ["graphql", "-f", `query=${query}`, ...passed]);
  const failed = failedAliases(errors);
  const answers = at ? data.repository.object : data.repository;
  return items.map((_, index) => (failed.has(`a${String(index)}`) ? null : (answers?.[`a${String(index)}`] ?? null)));
}

async function blamed(asked, at, files) {
  const histories = [];
  for (const part of chunks(files, FILES_PER_CALL)) {
    const paths = part.map(({ path }) => path);
    histories.push(...(await askEach(asked, paths, (path) => `blame(path:${path}){ranges{startingLine endingLine commit{oid}}}`, at)));
  }
  if (histories.includes(null)) throw new Error("GitHub gave no line history for a file");
  return files.flatMap(({ path, lines }, index) =>
    lines.map(({ at: line, text }) => ({
      path,
      text,
      commit: histories[index].ranges.find((range) => range.startingLine <= line && line <= range.endingLine).commit.oid,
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

/** A commit can be in several PRs of a stack. The one merged first brought it in. Merging the top of a stack merges those
 *  below it in the same second: then it is the one opened first. */
function writerOf(commit) {
  const [first] = commit.associatedPullRequests.nodes
    .filter((pr) => pr.mergedAt && pr.repository.nameWithOwner === commit.repository.nameWithOwner)
    .toSorted((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt) || a.number - b.number);
  return first ? { number: first.number, title: first.title, mergedAt: Date.parse(first.mergedAt) } : null;
}

/** A commit GitHub does not answer for, or that is in more PRs than were read, is left out. */
async function writersOf(asked, commits) {
  const answers = await askEach(asked, commits, (id) => `object(expression:${id}){... on Commit{${ASSOCIATED}}}`);
  const isWhole = ([, found]) => found !== null && found.associatedPullRequests.totalCount <= found.associatedPullRequests.nodes.length;
  return commits
    .map((commit, index) => [commit, answers[index]])
    .filter(isWhole)
    .map(([commit, found]) => [commit, writerOf(found)]);
}

async function bugMarksOf(asked, numbers) {
  const answers = await askEach(asked, numbers, (number) => `pullRequest(number:${number}){${BUG_MARKS}}`);
  return numbers
    .map((number, index) => [number, answers[index]])
    .filter(([, found]) => found !== null)
    .map(([number, found]) => [number, isMarkedBug(found)]);
}

/** What `work` finds for each item. Many fixes share a call, so what is missing after a first pass is asked for once more in smaller parts. */
async function lookUp(items, work, orNull) {
  const pass = async (wanted, size, onError) => (await mapAtOnce(chunks(wanted, size), orNull(work, onError))).flatMap((part) => part ?? []);
  const wanted = [...new Set(items)];
  const first = new Map(await pass(wanted, ITEMS_PER_CALL, () => {}));
  const missing = wanted.filter((item) => !first.has(item));
  return new Map([...first, ...(await pass(missing, ITEMS_PER_RETRY))]);
}

/** Every replaced line with the PR that last wrote it, if that can precede the repair, by PR number. A PR that cannot be read is null and does not
 *  stop the others: a base commit can be gone, and a very large file has no history GitHub will give. */
export async function readReplacedLines({ repo, prs, signal, gh = callGh }) {
  const asked = { repo, signal, gh };
  const problems = [];
  const keep = (err) => problems.push(explained(err, repo).message);
  const orNull =
    (work, onError = keep) =>
    async (item) => {
      try {
        return await work(item);
      } catch (err) {
        if (signal?.aborted) throw err;
        onError(err);
        return null;
      }
    };
  const found = await mapAtOnce(
    prs,
    orNull((pr) => linesReplacedBy(asked, pr)),
  );
  const commits = found.flatMap((lines) => (lines ?? []).map(({ commit }) => commit));
  const writers = await lookUp(commits, (part) => writersOf(asked, part), orNull);
  const before = (pr, commit) => {
    const writer = writers.get(commit);
    return writer && canPrecede(writer, pr) ? writer : null;
  };
  const numbers = prs.flatMap((pr, index) => (found[index] ?? []).flatMap(({ commit }) => before(pr, commit)?.number ?? []));
  const marks = await lookUp(numbers, (part) => bugMarksOf(asked, part), orNull);
  const withWriter = (pr, { path, text, commit }) => {
    const writer = before(pr, commit);
    return { path, text, writer: writer && { ...writer, bugLabel: marks.get(writer.number) } };
  };
  const isKnown = (pr, { commit }) => writers.has(commit) && (before(pr, commit) === null || marks.has(before(pr, commit).number));
  const withWriters = (pr, lines) => (lines?.every((line) => isKnown(pr, line)) ? lines.map((line) => withWriter(pr, line)) : null);
  const read = new Map(prs.map((pr, index) => [pr.number, withWriters(pr, found[index])]));
  const isAllRead = [...read.values()].every((lines) => lines !== null);
  return { read, problem: isAllRead ? null : (problems[0] ?? "GitHub did not say who wrote some of the lines") };
}
