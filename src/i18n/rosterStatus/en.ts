export const rosterStatusEn = {
  /** The roster's one-word summary of a row. */
  attention: {
    working: "running",
    blocked: "waiting",
    done: "done",
    idle: "idle",
    background: "background",
  },
  /** A session that reads as running and has gone quiet (#4387). */
  quiet: "Nothing reported for {minutes} minutes or more. It may be stuck, or waiting for something long such as a build.",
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
    /** Projects, on the stove's own heading. */
    waiting: "{count} waiting for you",
    /** Of one project, on its burner; never said for one. */
    sessions: "{count} sessions",
  },
};
