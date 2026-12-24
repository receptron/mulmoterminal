// @vitest-environment node
// The office closes a conversation that grew large, which ends its agent: not one that a restart only took to be idle (#4230).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { takeScratchHome } from "../../support/scratchHome";

const home = takeScratchHome("office-presumed-idle-");
const { CLAUDE_CWD } = await import("../../../server/config/env.js");
const { activity, activityStateHydrated } = await import("../../../server/session/registry.js");
await activityStateHydrated;
const { claudeTranscriptFile } = await import("../../../server/session/session-home.js");
const { notePresumedIdle } = await import("../../../server/session/activity/presumed-idle.js");
const { officeDocuments } = await import("../../../server/office/index.js");
const { whenSessionStatePersisted } = await import("../../../server/session/reaping/persist-drain.js");
afterAll(async () => {
  await whenSessionStatePersisted();
  home.release();
});

const ID = "11111111-2222-4333-8444-555555555559";
const REL = "artifacts/documents/plan.md";

const write = (file: string, text: string): void => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

it("leaves a large conversation open while it is only taken to be idle", async () => {
  expect(path.resolve(CLAUDE_CWD).startsWith(path.resolve(home.path))).toBe(true);
  write(path.join(CLAUDE_CWD, REL), "# Plan\n");
  write(claudeTranscriptFile(CLAUDE_CWD, ID), " ".repeat(3 * 1024 * 1024));
  await officeDocuments.noteToolResult(ID, { toolName: "presentDocument", data: { markdown: REL, docPath: REL } }, true);
  const [document] = await officeDocuments.list();
  const about = () => officeDocuments.conversations(document?.id ?? "");
  activity.set(ID, { working: false });
  expect(await about()).toEqual({ open: null, closed: [ID] });
  notePresumedIdle(ID);
  expect(await about()).toEqual({ open: ID, closed: [] });
});
