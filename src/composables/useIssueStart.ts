// Starting work on an issue from the `/prs` row (#1173): find the repo's clones, ask the server
// to cut the worktree and seed a session in it, and show that session as a grid cell.
//
// The seeding is deliberately NOT done here. A prompt pasted into a cell that has just connected
// races claude's TUI boot and lands in the scrollback instead of the input box — see
// server/session/spawn/draft-injection.ts, which waits for the readiness marker. So the server spawns
// the session with the issue as a `draft` and this side only places the result, exactly as
// startCollectionChat does for the collection plugin.
import { ref } from "vue";
import { i18n } from "../i18n";
import { placeStartedChat } from "./placeStartedChat";
import { onScreenNow } from "./onScreen";
import { currentGitlabHosts } from "./useAppConfig";
import { issueStartPlan, type IssueStartPlan } from "../../common/issueStartPlan";
import { isRecord } from "../../common/isRecord";
import { asTerminalAgent } from "../../common/sessionAgent";
import { currentIssueStartChoice } from "./useIssueStartAgent";
import { useAgentAvailability } from "./useAgentAvailability";
import { parseRepoDirsResponse, type RepoDirs } from "../../common/repoDirs";
import { repoIdentity } from "../../common/repoEntry";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";

// Loaded once per view open, like the PR and issue lists beside it: resolving a directory's remote
// is a `git` call per saved directory, and the answer only changes when the user edits Settings.
const repoDirs = ref<RepoDirs[]>([]);
// While a read is out, the clones held are the last visit's: a Start then could pick a clone that is gone.
const repoDirsReading = ref(false);
let repoDirsRead = 0;
const starting = ref<string | null>(null);
const startError = ref<string | null>(null);

const keyOf = (repo: string, issue: number): string => `${repo}#${issue}`;

export async function loadRepoDirs(): Promise<void> {
  repoDirsRead += 1;
  const read = repoDirsRead;
  repoDirsReading.value = true;
  try {
    const res = await fetchWithTimeout("/api/repo-dirs");
    const dirs = res.ok ? parseRepoDirsResponse(await res.json()) : null;
    if (dirs !== null && read === repoDirsRead) repoDirs.value = dirs;
  } catch {
    // Best-effort: the rows then read as "no clone", which disables the control rather than
    // offering one that cannot work.
    if (read === repoDirsRead) repoDirs.value = [];
  } finally {
    if (read === repoDirsRead) repoDirsReading.value = false;
  }
}

// GitHub treats `Owner/Repo` and `owner/repo` as one repository, and the two spellings arrive from
// different places: `prRepos` is typed by hand, the server's side comes from a remote URL.
export function clonesFor(repo: string): RepoDirs | undefined {
  // Matched on the HOST-QUALIFIED identity: without the host, a GitHub and a GitLab project of the
  // same path would answer for each other. `canonicalRepo` is the other question — what to pass a
  // CLI's `--repo` — and is deliberately not used here.
  const wanted = repoIdentity(repo);
  return repoDirs.value.find((r) => repoIdentity(r.repo) === wanted);
}

export const planFor = (repo: string): IssueStartPlan => issueStartPlan(clonesFor(repo), repo, currentGitlabHosts());

/** Adopt a chosen clone into the loaded answer, and return the name to record it under.
 *
 *  Locally first, rather than waiting on the write or on another `/api/repo-dirs` read: without
 *  this the snapshot still says "several clones, nothing chosen", so the NEXT issue row in the same
 *  repo asked again — the choice only took effect after a reload (Codex review). The directory came
 *  from this repo's own candidate list, so it is already known to be one of them.
 *
 *  The returned name is the entry's own spelling — derived from the remote — so the config is keyed
 *  the way the server reads it rather than however `prRepos` happens to be typed. */
export function rememberClone(repo: string, dir: string): string {
  const entry = clonesFor(repo);
  if (!entry || !entry.dirs.some((d) => d.path === dir)) return repo;
  entry.primary = dir;
  return entry.repo;
}

// The route answers a failure in one of TWO shapes, and the sentence worth showing lives in a
// different key in each: `{ error }` for a request it would not accept at all (bad repo, a
// directory that is not this repo's clone), and `{ ok: false, reason, detail }` for a step that
// ran and stopped — which is where the one sentence saying what to DO about it lives, e.g. the
// worktree being open in another terminal (#1219). Reading only `error` dropped that on the floor
// and showed "could not start work on acme/web#7" instead.
const failureSentence = (data: unknown): string | null => {
  if (!isRecord(data)) return null;
  if (typeof data.error === "string" && data.error) return data.error;
  return typeof data.detail === "string" && data.detail ? data.detail : null;
};

/** How a start is carried out. The `/github` row takes the defaults; the board sends the issue and
 *  stays where it is (#3179). */
export interface IssueStartOptions {
  /** Send the issue text at once instead of leaving a Claude seed in the input box. */
  run?: boolean;
  /** Switch to the grid to show the new cell. */
  reveal?: boolean;
}

/** Whether the work started. One the full grid has no cell for did, and `startError` says how to get to it. */
async function requestStart(repo: string, issue: number, dir: string, options: IssueStartOptions): Promise<boolean> {
  const asked = onScreenNow();
  // The view's pick (#2226). A null account is left out, which the server reads as the default login.
  const { agent, account } = currentIssueStartChoice();
  if (useAgentAvailability().unavailableAgents.value.has(agent)) {
    startError.value = `${agent} cannot be started on this machine — pick another agent above`;
    return false;
  }
  const res = await fetchWithTimeout(
    "/api/issues/start",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repo, issue, dir, agent, ...(account === null ? {} : { account }), ...(options.run === true ? { run: true } : {}) }),
    },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    startError.value = failureSentence(data) ?? `could not start work on ${repo}#${issue}`;
    return false;
  }
  if (!isRecord(data) || typeof data.sessionId !== "string") {
    startError.value = "the server started nothing";
    return false;
  }
  // `draft` — the issue is typed into the input box and left there. It was written by whoever
  // opened the issue, which is usually not the person about to run it, so the Enter is theirs to
  // press. NOT for a resumed session (#1219): that one was already working on this issue, nothing
  // was typed into it, and claiming otherwise would leave the cell waiting for an Enter that has
  // no draft behind it. Nor for a seed that already RUNS (#2228): only a Claude draft waits, and a
  // reply that does not say (`seedRuns` absent) is from before any other agent could be started.
  //
  // `agent` is the one the server started or found: a resumed session is whatever agent the worktree
  // already held, and placing it as Claude attaches it on Claude's endpoint (#2227). A reply without
  // the field is from before it existed, when every issue session was Claude.
  const placed = placeStartedChat(
    {
      id: data.sessionId,
      agent: asTerminalAgent(data.agent),
      draft: data.outcome !== "resumed" && data.seedRuns !== true,
      ...(data.outcome === "resumed" && typeof data.worktree === "string" ? { resumedIn: data.worktree } : {}),
      ...(options.reveal === false ? { behind: true } : {}),
    },
    asked,
    { reveal: options.reveal !== false },
  );
  if (!placed) startError.value = i18n.global.t("tips.cell.issueStartNoCell", { issue: `${repo}#${issue}` });
  return true;
}

/** Cut the worktree and open the seeded session. `starting` names the row while it is in flight —
 *  a worktree add plus a spawn is slow enough that a second click would otherwise make two. */
export async function startIssueWork(repo: string, issue: number, dir: string, options: IssueStartOptions = {}): Promise<boolean> {
  if (starting.value) return false;
  starting.value = keyOf(repo, issue);
  startError.value = null;
  try {
    return await requestStart(repo, issue, dir, options);
  } catch {
    startError.value = `could not reach the server to start ${repo}#${issue}`;
    return false;
  } finally {
    starting.value = null;
  }
}

export function useIssueStart() {
  return {
    repoDirs,
    repoDirsReading,
    starting,
    startError,
    loadRepoDirs,
    clonesFor,
    planFor,
    startIssueWork,
    rememberClone,
    isStarting: (repo: string, issue: number) => starting.value === keyOf(repo, issue),
  };
}
