// Bridges the collection plugin's chat capabilities to MulmoTerminal's terminal.
// The plugin calls startChat(prompt, role) / startNewChatDraft(prompt) from contexts
// with no active chat (the collections index "create" button, a collection/record
// action like Repair, the new-collection template cards, a custom view's chat button).
// We spawn a fresh terminal session via the server's spawnBackgroundChat, and — unless
// `hidden` — place it as a GRID CELL (useSpawnedChat), bringing the grid on screen if an overlay
// is over it.
//
// This function is the ONE choke point for every programmatically started chat, which is
// why the grid/single-view decision is made here rather than at each call site: the
// collection UI reaches it through the plugin's two capabilities (collectionUi.ts), and a
// custom view reaches those through the plugin from inside its iframe.
//
// `hidden` defaults to false: a collection action's chat is something the user should
// watch, so we surface it. A hidden=true caller is placing the session itself (or is a
// real background worker) and gets only the id back.
// `draft` (startNewChatDraft) prefills the prompt in claude's input box WITHOUT
// submitting, so the user can review / edit before pressing Enter; without it the
// prompt is auto-sent as claude's first turn (startChat / actions).

import { ref, watch } from "vue";
import { activeCollectionProjectId } from "./collectionSurface";
import { asTerminalAgent, type TerminalAgent } from "../../common/sessionAgent";
import { placeSpawnedChat, type SpawnedChatRequest } from "./useSpawnedChat";
import { currentCollectionChatKey, currentCollectionSlug } from "./useCollectionBrowse";
import { activateCollectionChat, dropCollectionChat, holdCollectionChat, tabChoices } from "./collectionChatSessions";
import { noteShown, onScreenNow, stillOnScreen, type OnScreen } from "./onScreen";
import { seedCollectionCanvas } from "./seedCollectionCanvas";
import { holdChatDraft } from "./chatDrafts";
import { officeMode } from "./officeMode";
import { parseCollectionSlashSeed } from "../../common/collectionSeed";
import { isRecord } from "../../common/isRecord";
import { sanitizeDefaultAgent } from "../../common/defaultAgent";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";

export type Agent = TerminalAgent;

// Which agent a collection action / chat spawns. Bound to the "Launch with" dropdown in the
// collection browser (CollectionsBrowseOverlay); persisted in localStorage so the choice
// survives reloads.
const LAUNCH_AGENT_KEY = "mt-launch-agent";
const saved = localStorage.getItem(LAUNCH_AGENT_KEY);
export const launchAgent = ref<Agent>(asTerminalAgent(saved));
watch(launchAgent, (agent) => localStorage.setItem(LAUNCH_AGENT_KEY, agent));

/** Seed the picker from the configured default agent (#2082) — ONLY for a browser that has never
 *  chosen. A remembered choice is the user's own and outranks the config.
 *
 *  localStorage is RE-READ here rather than reusing `saved`, which is captured at module load. The
 *  config arrives over HTTP, and in that gap the user can open the picker and choose — the watch
 *  above has already written that to localStorage, so it is the live answer while `saved` is a
 *  stale one. Using the stale value overwrote a choice the user had just made, which is the
 *  opposite of what this function's own first sentence promises (Codex round 5 of #2084). */
export const seedLaunchAgentFromConfig = (configured: unknown): void => {
  const agent = sanitizeDefaultAgent(configured);
  if (agent === null || localStorage.getItem(LAUNCH_AGENT_KEY) !== null) return;
  launchAgent.value = agent;
};

/** A session this module started. The agent travels WITH the id because a spawn is not always
 *  Claude — `launchAgent` decides, and a caller that reads that toggle again to find out has two
 *  sources for one fact. Anything attaching to the session needs both: the wrong agent reconnects
 *  to the wrong endpoint. */
export interface SpawnedChat {
  id: string;
  agent: Agent;
}

/** Spawn a new chat seeded with `prompt`; when not hidden, make it visible. With
 *  `draft`, the prompt is prefilled in the input box but NOT submitted. Returns what was spawned
 *  (null if nothing was) — `hidden` callers need it to put the session somewhere of their own,
 *  since suppressing the opener otherwise leaves them no handle on what they started. */
/** Place a spawned chat as a grid cell, and file it under the collection it was started from.
 *
 *  It is an ordinary cell either way; the collection is a second place to SEE it from (the pane
 *  there shows it by having the grid teleport that cell). What the collection changes is where the
 *  reader is left: `reveal: false` places the cell without taking the screen to the grid (#2001).
 *
 *  Unfiled again if the grid could not take it — a full grid leaves the session waiting with no
 *  cell, and a tab pointing at a cell that does not exist is worse than no tab.
 *
 *  Where the user has gone to another conversation or screen since they asked, it is placed without being shown. */
function placeChat(request: SpawnedChatRequest, { filingKey, screen, tabChoice }: AskedFrom): void {
  if (filingKey) holdCollectionChat(filingKey, request, { show: false });
  const here = stillOnScreen(screen);
  const placed = placeSpawnedChat(here ? request : { ...request, aside: true }, { reveal: here && !filingKey });
  if (placed && here) noteShown();
  if (!filingKey) return;
  // In a pane the user has left, it is waiting for them. In the one they are at, it leaves them what they opened.
  const mayTurnTab = tabChoice === tabChoices(filingKey) && (here || currentCollectionChatKey() !== filingKey);
  if (!placed) dropCollectionChat(filingKey, request.id);
  else if (mayTurnTab) activateCollectionChat(filingKey, request.id);
}

/** Where the user was when they asked for a chat. */
export interface AskedFrom {
  /** The collection it is filed under, if it was asked for from one. */
  filingKey: string | null;
  screen: OnScreen;
  /** How often a chat had been chosen in that collection's pane. */
  tabChoice: number;
}

export const askedFromHere = (): AskedFrom => {
  const filingKey = currentCollectionChatKey();
  return { filingKey, screen: onScreenNow(), tabChoice: tabChoices(filingKey) };
};

/** Which collection a chat is ABOUT, for the mark its cell wears (#2020).
 *
 *  The SEED first, and that is what reaches the cases the route cannot see: a collection or record
 *  ACTION builds `/<slug> …` (buildCollectionActionSeedPrompt), and those are pressed from a Canvas
 *  card as often as from the open browser — where the path is /terminals and
 *  `currentCollectionSlug()` is null. Where there is no slash seed, the collection on screen is the
 *  answer.
 *
 *  WHAT THIS DOES NOT REACH, stated because the two sources above look exhaustive and are not: the
 *  plugin's `startChat(prompt)` capability carries ONLY the prompt, so a view calling it with prose
 *  of its own gives the host no slug at all (collectionUi.ts). The full-screen browser is fine —
 *  the route answers — but the two NON-ROUTER surfaces are not:
 *
 *   - the Collections PANE beside a cell knows its collection (it registers a nav surface whose
 *     `routeSlug()` reads its own state) and this function does not ask it. Wiring that is not the
 *     one-liner it looks like: `activeCollectionNavSurface()` deliberately falls THROUGH a
 *     scope-only surface to the nav beneath it, so a Canvas card open over a pane would be marked
 *     with the PANE's collection — a wrong mark, which is worse than none. It needs an accessor
 *     with different semantics from the one navigation wants.
 *   - a CANVAS card genuinely cannot answer: it registers a scope-only surface on purpose, because
 *     a canvas that took navigation would swallow the links inside its cards.
 *
 *  Neither is closed here; both cost a MISSING mark, never a wrong one, which is the same bargain
 *  every other miss in this function makes.
 *
 *  Neither source is trusted to name a real collection: `/deep-research` parses exactly like a
 *  collection seed, and so does a FEED's slug. The server resolves the slug against the project's
 *  own collections — refusing anything whose source is not one (`resolveSpawnCollection`) — and
 *  records nothing when it finds none, so a miss costs a mark rather than showing a wrong one. */
function chatCollectionSlug(message: string, askedOf: string | undefined): string | null {
  return parseCollectionSlashSeed(message)?.slug ?? askedOf ?? currentCollectionSlug();
}

interface SpawnAsk {
  message: string;
  agent: Agent;
  draft: boolean;
  /** Ask the host to type nothing and leave the draft with this page. */
  draftInChat: boolean;
  project: string | null;
  /** The collection whose action it is, when the caller knows. */
  collection: string | undefined;
  hidden: boolean;
}

/** What the host started. `id` is absent when it answered without one. */
interface SpawnAnswer {
  id: string | undefined;
  /** The host typed nothing: the draft is this page's to show. */
  keptHere: boolean;
}

/** Ask the host for the session. Null when it could not be asked, or refused. */
async function spawnChat(ask: SpawnAsk): Promise<SpawnAnswer | null> {
  try {
    const res = await fetchWithTimeout(
      "/api/plugin/spawnBackgroundChat",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        // The chat runs where the collection it was started from lives. Without this a starter
        // or action pressed in a project's Collections pane seeds a prompt full of that project's
        // paths and then opens a terminal standing in the workspace.
        body: JSON.stringify({
          message: ask.message,
          draft: ask.draft,
          // Sent only when asked for, so what the terminals send is what it always was.
          ...(ask.draftInChat ? { draftInChat: true } : {}),
          agent: ask.agent,
          project: ask.project,
          collection: chatCollectionSlug(ask.message, ask.collection),
          // This page shows it. The grid's own search for sessions without a cell may find it first, and must not.
          ...(ask.hidden ? {} : { reveal: false }),
        }),
      },
      SLOW_COMMAND_TIMEOUT_MS,
    );
    if (!res.ok) {
      console.error(`[startChat] spawn failed: HTTP ${res.status}`);
      return null;
    }
    const data: unknown = await res.json();
    const jsonData = isRecord(data) && isRecord(data.jsonData) ? data.jsonData : {};
    return {
      id: typeof jsonData.chatId === "string" ? jsonData.chatId : undefined,
      // Only when the host says it typed nothing: one that does not know the field has typed the
      // draft into the terminal, and the box would hold a second copy of it.
      keptHere: ask.draftInChat && jsonData.draftInChat === true,
    };
  } catch (err) {
    console.error("[startChat] spawn failed", err);
    return null;
  }
}

export async function startCollectionChat(
  prompt: string,
  opts: { hidden?: boolean; draft?: boolean; project?: string | null; collection?: string; askedFrom?: AskedFrom } = {},
): Promise<SpawnedChat | null> {
  const message = prompt.trim();
  if (!message) return null;
  // Where this was asked from, read now rather than after the spawn: the request below is awaited,
  // and moving to another collection meanwhile must not file the chat where you landed. A caller that waited before this
  // says where it was asked from.
  const askedFrom = opts.askedFrom ?? askedFromHere();
  // The CALLER's project when it has one — a chat started from a card belongs to the project that card was made in, not to
  // whatever surface is on screen when the button is pressed. Read once: the canvas is seeded after the spawn.
  const project = opts.project === undefined ? activeCollectionProjectId() : opts.project;
  const agent = launchAgent.value;
  // codex has no editable-draft path (it auto-runs the seed), so a draft only applies to claude.
  const draft = agent === "claude" && opts.draft === true;
  // The office shows the chat this starts as a chat, over the terminal a draft is typed into. So
  // the draft is asked to be left with this page, which puts it in the chat's message box.
  const spawned = await spawnChat({
    message,
    agent,
    draft,
    draftInChat: draft && officeMode.value,
    project,
    collection: opts.collection,
    hidden: opts.hidden === true,
  });
  if (!spawned) return null;
  const chatId = spawned.id;
  const keptHere = spawned.keptHere;
  // hidden=false → place the new session as a grid cell (as the right agent), navigating there
  // if the user is somewhere else. `draft` travels along: the cell must show a prompt waiting in
  // the input box rather than treat it as a turn already running.
  // Before the cell is placed: its message box is filled from this as it mounts.
  if (chatId && keptHere) holdChatDraft(chatId, message);
  if (chatId && !opts.hidden) {
    // Seeded BEFORE placing, and awaited, so the cell can arrive with its Canvas already open
    // rather than rearranging itself under the user a moment later. Both are local requests
    // against a session that already exists. Seeded here for the SAME reason placement is —
    // every collection entry point passes through this one function.
    const canvas = await seedCollectionCanvas(chatId, message, project);
    const request = { id: chatId, agent, draft, canvas };
    placeChat(request, askedFrom);
  }
  // `agent` is what the route was ASKED for, and the route echoes it back in jsonData — so this is
  // the agent the PTY actually runs, not a second reading of the toggle.
  return chatId ? { id: chatId, agent } : null;
}
