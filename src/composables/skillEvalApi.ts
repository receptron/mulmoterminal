// The Skills viewer's side of a skill evaluation (#3438): what is set up for a skill and its runs,
// starting and stopping a run, and starting the cell that drafts the test tasks with the user.
import type { SkillSource } from "../../common/skillCatalog";
import { skillEvalOverviewSchema, type SkillEvalOverview, type SkillEvalRunMode } from "../../common/skillEval";
import { z } from "zod";
import { markKey, skillEvalMarkEntrySchema, type SkillEvalMark } from "../../common/skillEvalMark";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";

/** The request fields that name a skill, as the catalog routes take them. */
export function skillFields(source: SkillSource, slug: string): Record<string, string> {
  if (source.scope === "plugin") return { slug, plugin: source.plugin };
  return source.scope === "project" ? { slug, dir: source.dir } : { slug };
}

const post = (body: Record<string, unknown>): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Null when it could not be read. */
export async function loadSkillEval(source: SkillSource, slug: string): Promise<SkillEvalOverview | null> {
  try {
    const res = await fetchWithTimeout(`/api/skill-evals?${new URLSearchParams(skillFields(source, slug)).toString()}`);
    if (!res.ok) return null;
    const parsed = skillEvalOverviewSchema.safeParse(await jsonBody(res));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type SkillEvalStartResult = { kind: "started"; id: string } | { kind: "busy" } | { kind: "failed"; error: string };

/** Measures the skill as it is, or with `improve`, an improvement written from its last measurement (#3448). */
const START_PATH: Record<SkillEvalRunMode, string> = {
  measure: "/api/skill-evals/runs",
  improve: "/api/skill-evals/improve",
  ladder: "/api/skill-evals/ladder",
};

export async function startSkillEvalRun(source: SkillSource, slug: string, mode: SkillEvalRunMode = "measure"): Promise<SkillEvalStartResult> {
  try {
    const res = await fetchWithTimeout(START_PATH[mode], post(skillFields(source, slug)));
    if (res.status === 409) return { kind: "busy" };
    const answer = await jsonBody(res);
    if (res.ok && typeof answer.id === "string") return { kind: "started", id: answer.id };
    return { kind: "failed", error: typeof answer.error === "string" ? answer.error : "" };
  } catch {
    return { kind: "failed", error: "" };
  }
}

export async function stopSkillEvalRun(runId: string): Promise<boolean> {
  try {
    return (await fetchWithTimeout(`/api/skill-evals/runs/${encodeURIComponent(runId)}/stop`, post({}))).ok;
  } catch {
    return false;
  }
}

/** The id of the Claude cell that drafts the test tasks, or null when it could not be started. */
/** Opens the cell that drafts the tasks, talking in `language`, the screen's locale. */
export async function startSkillEvalAuthoring(
  source: SkillSource,
  slug: string,
  language: string,
): Promise<{ chatId: string; cwd: string | undefined } | null> {
  try {
    const res = await fetchWithTimeout("/api/skill-evals/author", post({ ...skillFields(source, slug), language }), SLOW_COMMAND_TIMEOUT_MS);
    const answer = await jsonBody(res);
    if (!res.ok || typeof answer.chatId !== "string") return null;
    return { chatId: answer.chatId, cwd: typeof answer.cwd === "string" ? answer.cwd : undefined };
  } catch {
    return null;
  }
}

export type SkillEvalAdoptResult = { kind: "adopted"; backup: string } | { kind: "changed" } | { kind: "failed"; error: string };

/** Writes a measured improvement over the skill's SKILL.md, keeping the text it replaces (#3448). */
export async function adoptSkillEvalCandidate(source: SkillSource, slug: string, runId: string): Promise<SkillEvalAdoptResult> {
  try {
    const res = await fetchWithTimeout("/api/skill-evals/adopt", post({ ...skillFields(source, slug), runId }));
    if (res.status === 409) return { kind: "changed" };
    const answer = await jsonBody(res);
    if (res.ok && typeof answer.backup === "string") return { kind: "adopted", backup: answer.backup };
    return { kind: "failed", error: typeof answer.error === "string" ? answer.error : "" };
  } catch {
    return { kind: "failed", error: "" };
  }
}

const marksAnswerSchema = z.object({ marks: z.array(skillEvalMarkEntrySchema) });

/** Each evaluated skill's mark, by `markKey` (#3467); null when they could not be read, so the list shows none. */
export async function loadSkillEvalMarks(): Promise<ReadonlyMap<string, SkillEvalMark> | null> {
  try {
    const res = await fetchWithTimeout("/api/skill-evals/marks", {}, SLOW_COMMAND_TIMEOUT_MS);
    if (!res.ok) return null;
    const parsed = marksAnswerSchema.safeParse(await jsonBody(res));
    return parsed.success ? new Map(parsed.data.marks.map((entry) => [markKey(entry.id, entry.projectDir), entry.mark])) : null;
  } catch {
    return null;
  }
}
