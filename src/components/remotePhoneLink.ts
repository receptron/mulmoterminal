// Ask this server to connect, or disconnect, the phone link of the remote hosts opted in with
// `phoneLink` (#3897). The server decides which hosts; the page only hands over its parked session.
// A failure is logged, not shown: the toolbar reports this machine's link, and a remote's link
// failing must not read as this one failing.
import { parsePhoneLinkResults, REMOTE_PHONE_LINK_DISCONNECT_ROUTE, REMOTE_PHONE_LINK_ROUTE, type PhoneLinkHostResult } from "../../common/remotePhoneLink";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";

export type PostJson = (url: string, body: unknown) => Promise<unknown>;

const postJson: PostJson = async (url, body) => {
  const res = await fetchWithTimeout(
    url,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  return res.ok ? res.json() : null;
};

const reportFailures = (results: PhoneLinkHostResult[]): PhoneLinkHostResult[] => {
  results.filter((host) => host.result === "failed").forEach((host) => console.warn(`[phone link] remote host ${host.id}: ${host.error ?? "failed"}`));
  return results;
};

async function send(url: string, body: unknown, post: PostJson): Promise<PhoneLinkHostResult[]> {
  try {
    return reportFailures(parsePhoneLinkResults(await post(url, body)));
  } catch (err) {
    console.warn(`[phone link] ${url}: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

// A self-heal fires on load, on tab return and on every server reconnect; one round at a time is enough.
let linking: Promise<PhoneLinkHostResult[]> | null = null;

export function linkRemoteHosts(session: string, post: PostJson = postJson): Promise<PhoneLinkHostResult[]> {
  if (linking) return linking;
  linking = send(REMOTE_PHONE_LINK_ROUTE, { session }, post).finally(() => {
    linking = null;
  });
  return linking;
}

// A Disconnect goes after a link round this page already started; the server keeps that order per host.
export async function unlinkRemoteHosts(post: PostJson = postJson): Promise<PhoneLinkHostResult[]> {
  await linking;
  return send(REMOTE_PHONE_LINK_DISCONNECT_ROUTE, {}, post);
}
