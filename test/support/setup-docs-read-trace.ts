// On a docs-only pull request CI runs only the specs in DOCS_READING_SPECS_FILE. This keeps that
// list honest: a spec that reads a file in the docs-only scope and is not on it fails here, on the
// code PR that adds it, instead of silently skipping the docs PR that would have broken it.
import fs from "node:fs";
import path from "node:path";
import { afterAll, expect } from "vitest";
import { installDocsReadTrace, recordedDocsReads, REPO_ROOT, resetDocsReads } from "./docsReadTrace";
import { judgeSpec, mayImportDocs, parseSpecList, toRepoRelative } from "./docsScope";
import { runsDocsReadTrace } from "./docsTraceRun";

export const DOCS_READING_SPECS_FILE = "test/docs-reading-specs.txt";

// Only a full Linux CI run can say an entry reads nothing: elsewhere a platform skip or a `-t`
// filter would make a real reader look stale. vitest.config.ts loads this file only on such a run.
const CHECK_STALE = runsDocsReadTrace(process.platform, process.env);

const listedSpecs = new Set(parseSpecList(fs.readFileSync(path.join(REPO_ROOT, DOCS_READING_SPECS_FILE), "utf8")));

// At evaluation, not in beforeAll: a spec that reads its docs at module scope does so during
// collection, which runs before any beforeAll.
installDocsReadTrace();
resetDocsReads();

const SHOWN_PATHS = 3;
const summarize = (docsPaths: readonly string[]): string => {
  const shown = docsPaths.slice(0, SHOWN_PATHS).join(", ");
  return docsPaths.length > SHOWN_PATHS ? `${shown} and ${docsPaths.length - SHOWN_PATHS} more` : shown;
};

const specImportedDocsPaths = async (specAbsolute: string): Promise<string[]> => {
  const source = fs.readFileSync(specAbsolute, "utf8");
  if (!mayImportDocs(source)) return [];
  const { importedDocsPaths } = await import("./docsImports");
  return importedDocsPaths(source, specAbsolute, REPO_ROOT);
};

afterAll(async () => {
  const specAbsolute = expect.getState().testPath ?? "";
  const specRelative = toRepoRelative(specAbsolute, REPO_ROOT);
  if (specRelative === undefined) return;
  const imported = await specImportedDocsPaths(specAbsolute);
  const verdict = judgeSpec({
    isListed: listedSpecs.has(specRelative),
    docsPaths: [...new Set([...recordedDocsReads(), ...imported])],
    checkStale: CHECK_STALE,
  });
  if (verdict.kind === "unlisted-reader") {
    throw new Error(
      `${specRelative} reads files a docs-only PR can change (${summarize(verdict.docsPaths)}). Add it to ${DOCS_READING_SPECS_FILE} so it still runs on those PRs.`,
    );
  }
  if (verdict.kind === "stale-entry") {
    throw new Error(`${specRelative} is listed in ${DOCS_READING_SPECS_FILE} but read no docs-scope file. Remove it from the list.`);
  }
});
