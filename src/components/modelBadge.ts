// What the model badge says: which model a cell is running, and how full its context is.
// The model id and token count come from the transcript (server /api/session/:id); the agent kind
// is known client-side.
import { presetFor } from "./modelOption";
import { formatTokens } from "./cellDisplay";
import type { TerminalAgent } from "../../common/sessionAgent";

// Substring → short label for Claude's model families, matched case-insensitively. Anything else
// (a codex model, a future provider) falls back to the id's tail.
const CLAUDE_FAMILIES = [
  { match: "opus", label: "Opus" },
  { match: "sonnet", label: "Sonnet" },
  { match: "haiku", label: "Haiku" },
  { match: "fable", label: "Fable" },
  { match: "mythos", label: "Mythos" },
];

const MILLION_TOKENS = 1_000_000;
const K200_TOKENS = 200_000;
// Context window per model, an ordered substring list (first hit wins) against the lowercased id.
// The current Claude generation ships a 1M window — Opus 4.6+ and 5, Sonnet 4.6+ and 5, Fable,
// Mythos — so those are listed explicitly; older Opus/Sonnet and every Haiku fall through to the
// 200k entries. Add new 1M ids here when they ship, ahead of the bare-family fallbacks, or the
// fallback claims them and the reading comes out 5x too large (#985).
const CONTEXT_WINDOWS: { match: string; tokens: number }[] = [
  // Every muse model shipped so far is 1M (muse-spark-1.2 measured); the family entry covers the
  // ids beneath it, so there is no per-id row to keep in step.
  { match: "muse", tokens: MILLION_TOKENS },
  { match: "opus-4-6", tokens: MILLION_TOKENS },
  { match: "opus-4-7", tokens: MILLION_TOKENS },
  { match: "opus-4-8", tokens: MILLION_TOKENS },
  { match: "opus-5", tokens: MILLION_TOKENS },
  { match: "sonnet-4-6", tokens: MILLION_TOKENS },
  { match: "sonnet-5", tokens: MILLION_TOKENS },
  { match: "fable", tokens: MILLION_TOKENS },
  { match: "mythos", tokens: MILLION_TOKENS },
  { match: "opus", tokens: K200_TOKENS },
  { match: "sonnet", tokens: K200_TOKENS },
  { match: "haiku", tokens: K200_TOKENS },
];
const PERCENT = 100;

// A Record over TERMINAL_AGENTS rather than a free object: this is what the badge CALLS each agent,
// and an agent missing from it would otherwise badge a session `undefined · <model>`.
const AGENT_NAME: Record<TerminalAgent, string> = {
  claude: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
  grok: "Grok",
  muse: "Muse",
  copilot: "Copilot",
  cursor: "Cursor",
};
export type BadgeAgent = TerminalAgent;

// A trailing qualifier in brackets — agy names a model `Gemini 3.6 Flash (High)`, where `(High)` is
// the reasoning effort. The badge is `whitespace-nowrap flex-none`, so it does not truncate: it
// pushes the rest of the header's chips out instead. Dropped here and kept in the tip, which is
// where this file already puts the full name. Sliced rather than matched: the regex for it
// backtracks super-linearly, and this runs on every model a cell renders.
function withoutTrailingQualifier(name: string): string {
  if (!name.endsWith(")")) return name;
  const open = name.lastIndexOf("(");
  if (open <= 0) return name; // no bracket, or a name that is nothing but one
  return name.slice(0, open).trimEnd() || name;
}

export function shortModelLabel(model: string): string {
  const preset = presetFor(model);
  if (preset) return preset.label;
  const lower = model.toLowerCase();
  const family = CLAUDE_FAMILIES.find((f) => lower.includes(f.match));
  if (family) return family.label;
  return withoutTrailingQualifier(model.split("/").pop() ?? model);
}

function contextWindowTokens(model: string, reported: number | null | undefined): number | null {
  // What the AGENT said, ahead of everything below: codex writes `model_context_window` into its
  // rollout, grok `contextWindowTokens` into its signals and agy the window into its accounting
  // store, and a number the running agent states beats one this file infers from a substring —
  // which is how a 1M model was read against a 200k window and the badge came out 5x too high
  // (#985). Absent means nobody told us, so the table still answers for Claude.
  if (reported && reported > 0) return reported;
  // A preset carries the window its provider publishes, so a session on one shows a real % instead
  // of nothing — the substring list only knows Claude's own families.
  const preset = presetFor(model);
  if (preset?.contextLength) return preset.contextLength;
  const lower = model.toLowerCase();
  const entry = CONTEXT_WINDOWS.find((w) => lower.includes(w.match));
  return entry ? entry.tokens : null;
}

type ContextReading =
  { kind: "measured"; windowTokens: number; percent: number; remainingTokens: number } | { kind: "overflow"; windowTokens: number } | { kind: "no-window" };

// Over 100% is not a measurement: the window is a hard cap, so the only thing an impossible
// percentage tells us is that CONTEXT_WINDOWS has the wrong window for this model. Reported as
// unknown rather than clamped — a precise wrong number gets acted on, and a clamp would hide the
// gap entirely (#985).
function readContext(model: string, contextTokens: number, reportedWindow: number | null | undefined): ContextReading {
  const windowTokens = contextWindowTokens(model, reportedWindow);
  if (windowTokens === null) return { kind: "no-window" };
  // Nothing measured yet — any session before its first turn, and an antigravity one whose
  // accounting store cannot be read. `ctx 0%` would be a reading; there isn't one.
  if (contextTokens <= 0) return { kind: "no-window" };
  const percent = Math.round((contextTokens / windowTokens) * PERCENT);
  return percent > PERCENT
    ? { kind: "overflow", windowTokens }
    : { kind: "measured", windowTokens, percent, remainingTokens: Math.max(0, windowTokens - contextTokens) };
}

// What the chip states about the context: how full it is, or how much is left (#3878).
export const CONTEXT_DISPLAYS = ["percent", "remaining"] as const;
export type ContextDisplay = (typeof CONTEXT_DISPLAYS)[number];

function measuredText(reading: Extract<ContextReading, { kind: "measured" }>, display: ContextDisplay): string {
  return display === "remaining" ? `ctx ${formatTokens(reading.remainingTokens)} left` : `ctx ${reading.percent}%`;
}

function badgeText(label: string, reading: ContextReading, display: ContextDisplay): string {
  if (reading.kind === "measured") return `${label} · ${measuredText(reading, display)}`;
  if (reading.kind === "overflow") return `${label} · ctx ?`;
  return label;
}

function badgeTitle(agent: BadgeAgent, model: string, contextTokens: number, reading: ContextReading): string {
  const head = `${AGENT_NAME[agent]} · ${model} · context ${contextTokens.toLocaleString()}`;
  if (reading.kind === "measured")
    return `${head} / ${reading.windowTokens.toLocaleString()} (${reading.percent}%) tokens · ${reading.remainingTokens.toLocaleString()} left`;
  if (reading.kind === "overflow") return `${head} tokens · more than the ${reading.windowTokens.toLocaleString()} window recorded for this model, so no %`;
  return `${head} tokens`;
}

export type ModelBadge = { text: string; title: string };

// `contextWindow` is the window the agent itself reported, when it reported one — every agent but
// Claude does.
export function modelBadge(
  agent: BadgeAgent,
  model: string,
  contextTokens: number,
  contextWindow?: number | null,
  display: ContextDisplay = "percent",
): ModelBadge {
  const reading = readContext(model, contextTokens, contextWindow);
  return { text: badgeText(shortModelLabel(model), reading, display), title: badgeTitle(agent, model, contextTokens, reading) };
}
