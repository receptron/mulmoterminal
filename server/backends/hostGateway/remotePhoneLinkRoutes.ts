// POST /api/remote-hosts/phone-link and /phone-link/disconnect (#3897): connect or disconnect the
// phone link of every remote host the user opted in with `phoneLink`, from this server.
//
// The session carries a refresh token, so it goes only to a host config.json opts in (read here, not
// taken from the page), and never through the generic gateway, which keeps /api/remote-host/* off
// its forwarded list. The remote's own session blob in its answer is not passed back.
import type { Express, Request, Response } from "express";
import { isRecord } from "../../../common/isRecord.js";
import { REMOTE_PHONE_LINK_DISCONNECT_ROUTE, REMOTE_PHONE_LINK_ROUTE, type PhoneLinkHostResult } from "../../../common/remotePhoneLink.js";
import type { RemoteHost } from "./remoteHostsConfig.js";
import { phoneLinkStep } from "./phoneLinkStep.js";
import { remoteTokenHeaders } from "./remoteToken.js";

const STATUS_TIMEOUT_MS = 3000;
// A reconnect signs in to Firebase on the remote, so it is given as long as the toolbar's own.
const LINK_TIMEOUT_MS = 30000;

export interface RemoteAnswer {
  status: number;
  body: unknown;
}

export type RemoteCall = (
  url: string,
  init: { method: "GET" | "POST"; body?: unknown },
  signal: AbortSignal,
  headers: Record<string, string>,
) => Promise<RemoteAnswer>;

// A redirect would leave the loopback origin the config was checked for, so it is not followed.
export const remoteCall: RemoteCall = async (url, init, signal, headers) => {
  const json = init.body === undefined ? {} : { "content-type": "application/json" };
  const answer = await fetch(url, {
    method: init.method,
    signal,
    redirect: "error",
    headers: { ...headers, ...json },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const body: unknown = await answer.json().catch(() => null);
  return { status: answer.status, body };
};

export interface RemotePhoneLinkDeps {
  remoteHosts: () => RemoteHost[];
  call?: RemoteCall;
}

async function callWithin(
  call: RemoteCall,
  host: RemoteHost,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
  timeoutMs: number,
): Promise<RemoteAnswer> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    return await call(`${host.origin}${path}`, init, abort.signal, remoteTokenHeaders(host));
  } finally {
    clearTimeout(timer);
  }
}

const errorOf = (answer: RemoteAnswer): string =>
  isRecord(answer.body) && typeof answer.body.error === "string" ? answer.body.error : `answered ${answer.status}`;

const failed = (host: RemoteHost, error: string): PhoneLinkHostResult => ({ id: host.id, result: "failed", error });

async function linkHost(call: RemoteCall, host: RemoteHost, session: string): Promise<PhoneLinkHostResult> {
  const statusAnswer = await callWithin(call, host, "/api/remote-host/status", { method: "GET" }, STATUS_TIMEOUT_MS);
  if (statusAnswer.status !== 200) return failed(host, errorOf(statusAnswer));
  const step = phoneLinkStep(statusAnswer.body);
  if (step === "unreadable") return failed(host, "did not report its phone link");
  if (step !== "reconnect") return { id: host.id, result: step };
  const linkAnswer = await callWithin(call, host, "/api/remote-host/reconnect", { method: "POST", body: { session } }, LINK_TIMEOUT_MS);
  return linkAnswer.status === 200 ? { id: host.id, result: "linked" } : failed(host, errorOf(linkAnswer));
}

async function unlinkHost(call: RemoteCall, host: RemoteHost): Promise<PhoneLinkHostResult> {
  const answer = await callWithin(call, host, "/api/remote-host/disconnect", { method: "POST" }, STATUS_TIMEOUT_MS);
  return answer.status === 200 ? { id: host.id, result: "disconnected" } : failed(host, errorOf(answer));
}

// One host failing, or never answering, does not stop the others.
const settle = async (host: RemoteHost, attempt: () => Promise<PhoneLinkHostResult>): Promise<PhoneLinkHostResult> =>
  attempt().catch((err: unknown) => failed(host, `did not answer: ${err instanceof Error ? err.message : String(err)}`));

const optedIn = (deps: RemotePhoneLinkDeps): RemoteHost[] => deps.remoteHosts().filter((host) => host.phoneLink === true);

// One host's link and unlink run in the order they arrived, across every tab and caller: a link
// round paused between the remote's status and its reconnect must not land after a Disconnect.
type HostQueue = (id: string, work: () => Promise<PhoneLinkHostResult>) => Promise<PhoneLinkHostResult>;

function hostQueue(): HostQueue {
  const tails = new Map<string, Promise<PhoneLinkHostResult>>();
  return (id, work) => {
    const run = (tails.get(id) ?? Promise.resolve(null)).then(work);
    tails.set(id, run);
    void run.then(() => {
      if (tails.get(id) === run) tails.delete(id);
    });
    return run;
  };
}

export function mountRemotePhoneLinkRoutes(app: Express, deps: RemotePhoneLinkDeps): void {
  const call = deps.call ?? remoteCall;
  const inTurn = hostQueue();

  app.post(REMOTE_PHONE_LINK_ROUTE, async (req: Request, res: Response) => {
    const session = isRecord(req.body) && typeof req.body.session === "string" ? req.body.session : "";
    if (!session) {
      res.status(400).json({ error: "session is required" });
      return;
    }
    const hosts = await Promise.all(optedIn(deps).map((host) => inTurn(host.id, () => settle(host, () => linkHost(call, host, session)))));
    res.json({ hosts });
  });

  app.post(REMOTE_PHONE_LINK_DISCONNECT_ROUTE, async (_req: Request, res: Response) => {
    const hosts = await Promise.all(optedIn(deps).map((host) => inTurn(host.id, () => settle(host, () => unlinkHost(call, host)))));
    res.json({ hosts });
  });
}
