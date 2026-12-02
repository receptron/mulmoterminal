// Which agents' conversations the host can read from their own logs.
//
// In `common/` because the browser decides from it too: a cell offers its conversation (#3650) only
// for an agent the pane can actually show, and asking the host first would put a request behind
// every wheel gesture. The server still derives its answer from the readers it has wired
// (`hasReader` in server/session/transcript/transcript-view-read.ts), and a spec pins this list to
// that answer for every agent, so wiring a reader without adding it here goes red.
import type { SessionAgent } from "./sessionAgent.js";

export const TRANSCRIPT_READABLE_AGENTS = ["claude", "codex", "grok", "antigravity", "cursor", "copilot", "muse"] as const satisfies readonly SessionAgent[];

export const hasTranscriptReader = (agent: SessionAgent): boolean => TRANSCRIPT_READABLE_AGENTS.some((readable) => readable === agent);
