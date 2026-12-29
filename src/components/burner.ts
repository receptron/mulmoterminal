// How hard a working session is working, as the flame its roster row shows (#4387).
import type { AttentionStatus } from "./attentionStatus";
import type { HeatLevel } from "../../common/playfulEffects";

export type BurnerLevel = "simmer" | "cook" | "burn";

export interface Burner {
  level: BurnerLevel;
  /** Agents that sent a prompt or tool hook lately, the main one included. */
  agents: number;
}

export interface SessionEffort {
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

/** Null for a row that is not working: it keeps its status dot. */
export const burnerOf = (effort: SessionEffort): Burner | null =>
  effort.status === "working" ? { level: levelOf(effort), agents: effort.activeAgents } : null;

/** The number is shown only when it says more than "an agent is working". */
export const showsAgentCount = (burner: Burner): boolean => burner.agents > 1;

export const BURNER_LEVEL_KEY: Record<BurnerLevel, string> = {
  simmer: "status.burner.simmer",
  cook: "status.burner.cook",
  burn: "status.burner.burn",
};
