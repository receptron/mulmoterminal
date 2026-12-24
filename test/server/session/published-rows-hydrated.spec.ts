// @vitest-environment node
// The server listens once what a published row says has been read: a memo that is not read yet would be published as none (#4230).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { takeScratchHome } from "../../support/scratchHome";

const home = takeScratchHome("published-rows-");
const ID = "11111111-2222-4333-8444-555555555561";
const file = path.join(home.path, ".mulmoterminal", "session-memos.jsonl");
const LINES_BEFORE = 20_000;
mkdirSync(path.dirname(file), { recursive: true });
const line = (id: string, text: string): string => `${JSON.stringify({ id, text })}\n`;
writeFileSync(file, line("11111111-2222-4333-8444-555555555562", "another").repeat(LINES_BEFORE) + line(ID, "release check"));
afterAll(() => home.release());

it("has read every memo", async () => {
  const { publishedRowsHydrated, sessionMemos } = await import("../../../server/session/registry.js");
  await publishedRowsHydrated;
  expect(sessionMemos.get(ID)).toBe("release check");
});
