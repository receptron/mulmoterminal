// How hard a working session is working, as the flame its roster row shows (#4387).
import type { AttentionStatus } from "./attentionStatus";
import { hashOf, type HeatLevel, type PlayfulEffects } from "../../common/playfulEffects";

export type BurnerLevel = "simmer" | "cook" | "burn";

export interface Burner {
  level: BurnerLevel;
  /** Agents that sent a prompt or tool hook lately, the main one included. */
  agents: number;
  /** The session it stands for, or null before it has one. */
  sessionId: string | null;
}

export interface SessionEffort {
  sessionId: string | null;
  status: AttentionStatus;
  inBackground: boolean;
  activeAgents: number;
  heatLevel: HeatLevel;
}

const BURN_AGENTS = 5;
const BURN_HEAT: HeatLevel = 3;

const levelOf = ({ inBackground, activeAgents, heatLevel }: SessionEffort): BurnerLevel => {
  // First: many background agents are many agents, though the main turn is over.
  if (activeAgents >= BURN_AGENTS || heatLevel >= BURN_HEAT) return "burn";
  return inBackground ? "simmer" : "cook";
};

/** Null for an agent's session that is not working: it keeps its status dot. */
export const burnerOf = (effort: SessionEffort): Burner | null =>
  effort.status === "working" ? { level: levelOf(effort), agents: effort.activeAgents, sessionId: effort.sessionId } : null;

/** The burner of a program the user started (a shell, a launcher): the strong flame while its CPU is hot, else null.
 *  Its status is not asked. One that is merely open reads as working in its cell and as idle in the roster. */
export const burnerOfProgram = (view: { heatLevel: HeatLevel; sessionEnded: boolean } | undefined, sessionId: string | null): Burner | null =>
  view && !view.sessionEnded && view.heatLevel >= BURN_HEAT ? { level: "burn", agents: 0, sessionId } : null;

/** The part of the effort a cell's own connection reports. */
export const effortOfView = (view: { activeAgents: number; heatLevel: HeatLevel } | undefined): Pick<SessionEffort, "activeAgents" | "heatLevel"> => ({
  activeAgents: view?.activeAgents ?? 0,
  heatLevel: view?.heatLevel ?? 0,
});

const ENMA_ONE_IN = 3;

/** Whether the strong flame has Enma, the king of hell, looking out of it. Drawn from the session's id, so every
 *  view of a session agrees and he does not come and go. He is one of the playful pictures; the flame is not. */
export const showsEnma = ({ level, sessionId }: Burner, playful: PlayfulEffects): boolean =>
  level === "burn" && playful !== "off" && sessionId !== null && hashOf(`${sessionId}#enma`) % ENMA_ONE_IN === 0;

/** The number is shown only when it says more than "an agent is working". */
export const showsAgentCount = (burner: Burner): boolean => burner.agents > 1;

export const BURNER_LEVEL_KEY: Record<BurnerLevel, string> = {
  simmer: "status.burner.simmer",
  cook: "status.burner.cook",
  burn: "status.burner.burn",
};

/** The burner in words, for its tip and for a screen reader. */
export const burnerLabel = (burner: Burner, t: (key: string, named?: Record<string, unknown>) => string): string => {
  const level = t(BURNER_LEVEL_KEY[burner.level]);
  return showsAgentCount(burner) ? t("status.burner.withAgents", { level, count: burner.agents }) : level;
};
