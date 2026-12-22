// Who wrote the lines a pull request replaced, from GitHub's line history at the commit it was based on.
// Of the diffs, only the replaced lines are kept, and those are never printed.
import { codeFiles } from "./figures.mjs";
import { callGh, explained, hasBugLabel } from "./github.mjs";
import { replacedLines } from "./repairs.mjs";

const AT_ONCE = 6;
const FILES_PER_CALL = 10;
const COMMITS_PER_CALL = 25;

const HOST = ["api", "--hostname", "github.com"];
const LABELS = "labels(first:20){nodes{name}}";
const WRITER = `associatedPullRequests(first:5){nodes{number title mergedAt repository{nameWithOwner} ${LABELS} closingIssuesReferences(first:5){nodes{${LABELS}}}}}`;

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

/** One GraphQL call with an alias per item, the items passed as variables: a path may hold any character. */
async function askEach({ repo, signal, gh }, items, { fixed = {}, wrap, field }) {
  const [owner, name] = repo.split("/");
  const variables = { owner, name, ...fixed, ...Object.fromEntries(items.map((item, index) => [`v${String(index)}`, item])) };
  const declared = Object.keys(variables).map((key) => `$${key}:${key === "at" ? "GitObjectID" : "String"}!`);
  const aliased = items.map((_, index) => {
    const variable = `$v${String(index)}`;
    return `a${String(index)}:${field(variable)}`;
  });
  const query = `query(${declared.join(",")}){repository(owner:$owner,name:$name){${wrap(aliased.join(" "))}}}`;
  const args = [...HOST, "graphql", "-f", `query=${query}`, ...Object.entries(variables).flatMap(([key, value]) => ["-f", `${key}=${value}`])];
  return JSON.parse(await gh(args, signal)).data.repository;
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
  const compared = JSON.parse(await asked.gh([...HOST, `repos/${asked.repo}/compare/${baseId}...${headId}?per_page=1`], asked.signal));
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
  if (!first) return null;
  const bugLabel = hasBugLabel(first) || first.closingIssuesReferences.nodes.some(hasBugLabel);
  return { number: first.number, title: first.title, mergedAt: Date.parse(first.mergedAt), bugLabel };
}

async function writersOf(asked, commits) {
  const answer = await askEach(asked, commits, { wrap: (fields) => fields, field: (id) => `object(expression:${id}){... on Commit{${WRITER}}}` });
  return commits.map((commit, index) => [commit, writerOf(answer[`a${String(index)}`], asked.repo)]);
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
  const commits = [...new Set(found.flatMap((lines) => (lines ?? []).map(({ commit }) => commit)))];
  const answers = await mapAtOnce(
    chunks(commits, COMMITS_PER_CALL),
    orNull((part) => writersOf(asked, part)),
  );
  const writers = new Map(answers.flatMap((part) => part ?? []));
  const withWriters = (lines) =>
    lines?.every(({ commit }) => writers.has(commit)) ? lines.map(({ path, text, commit }) => ({ path, text, writer: writers.get(commit) })) : null;
  return { read: new Map(prs.map((pr, index) => [pr.number, withWriters(found[index])])), problem: problems[0] ?? null };
}
