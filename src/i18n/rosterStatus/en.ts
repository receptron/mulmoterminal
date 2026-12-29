export const rosterStatusEn = {
  /** The roster's one-word summary of a row. */
  attention: {
    working: "running",
    blocked: "waiting",
    done: "done",
    idle: "idle",
    background: "background",
  },
  /** How hard a working roster row is working (#4387). */
  burner: {
    simmer: "Simmering: only background work is left",
    cook: "Cooking: the agent is working",
    burn: "Burning: many agents at once, or high CPU for a while",
    withAgents: "{level} ({count} agents active in the last minute)",
  },
  /** One burner per project above the roster (#4387). */
  stove: {
    label: "Projects",
    needsYou: "waiting for you",
  },
};
