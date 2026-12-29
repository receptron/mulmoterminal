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
  /** False for a program the user started (a shell, a launcher, a command): it reads as working for as long as it is open. */
  isAgent: boolean;
  status: AttentionStatus;
  inBackground: boolean;
  activeAgents: number;
  heatLevel: HeatLevel;
}

const BURN_AGENTS = 5;
const BURN_HEAT: HeatLevel = 3;

const levelOf = ({ isAgent, inBackground, activeAgents, heatLevel }: SessionEffort): BurnerLevel | null => {
  // First: many background agents are many agents, though the main turn is over.
  if (activeAgents >= BURN_AGENTS || heatLevel >= BURN_HEAT) return "burn";
  if (!isAgent) return null;
  return inBackground ? "simmer" : "cook";
};

/** Null where there is no flame to show, and the status dot stays: a session that is not working, and an open program that is not hot. */
export const burnerOf = (effort: SessionEffort): Burner | null => {
  const level = effort.status === "working" ? levelOf(effort) : null;
  return level && { level, agents: effort.activeAgents };
};

/** The part of the effort a cell's own connection reports. */
export const effortOfView = (view: { activeAgents: number; heatLevel: HeatLevel } | undefined): Pick<SessionEffort, "activeAgents" | "heatLevel"> => ({
  activeAgents: view?.activeAgents ?? 0,
  heatLevel: view?.heatLevel ?? 0,
});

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
