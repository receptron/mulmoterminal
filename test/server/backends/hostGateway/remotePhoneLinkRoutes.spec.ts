// @vitest-environment node
import { describe, it, expect } from "vitest";
import express from "express";
import { appRequest } from "../../../helpers/appRequest";
import { parsePhoneLinkResults, REMOTE_PHONE_LINK_DISCONNECT_ROUTE, REMOTE_PHONE_LINK_ROUTE } from "../../../../common/remotePhoneLink";
import type { RemoteHost } from "../../../../server/backends/hostGateway/remoteHostsConfig";
import { mountRemotePhoneLinkRoutes, type RemoteAnswer, type RemoteCall } from "../../../../server/backends/hostGateway/remotePhoneLinkRoutes";
import { REMOTE_TOKEN_HEADER } from "../../../../server/backends/hostGateway/remoteToken";

const SESSION = "parked-session-blob";
const TOKEN = "T".repeat(43);

const host = (id: string, port: number, extra: Partial<RemoteHost> = {}): RemoteHost => ({ id, label: id, origin: `http://127.0.0.1:${port}`, ...extra });
const statusAnswer = (connected: boolean, state = "offline"): RemoteAnswer => ({
  status: 200,
  body: { status: { connected, uid: null }, session: connected ? "the-remotes-own-blob" : null, health: { state, lastError: null, changedAt: 0 } },
});

interface Call {
  url: string;
  method: string;
  body?: unknown;
  headers: Record<string, string>;
}

// Each host answers from its own script, keyed by port; every call is recorded.
function remotes(script: Record<number, Record<string, RemoteAnswer | Error>>) {
  const calls: Call[] = [];
  const call: RemoteCall = async (url, init, _signal, headers) => {
    calls.push({ url, method: init.method, ...(init.body === undefined ? {} : { body: init.body }), headers });
    const { port, pathname } = new URL(url);
    const answer = script[Number(port)]?.[pathname];
    if (answer instanceof Error) throw answer;
    return answer ?? { status: 404, body: { error: "no such route" } };
  };
  return { calls, call };
}

const mount = (hosts: RemoteHost[], call: RemoteCall) => {
  const app = express();
  app.use(express.json());
  mountRemotePhoneLinkRoutes(app, { remoteHosts: () => hosts, call });
  return appRequest(app);
};

const postJson = (request: ReturnType<typeof mount>, route: string, body: unknown) =>
  request(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("POST /api/remote-hosts/phone-link", () => {
  it("hands the session only to an opted-in host whose link is down, with its token", async () => {
    const { calls, call } = remotes({
      1: { "/api/remote-host/status": statusAnswer(false), "/api/remote-host/reconnect": statusAnswer(true, "online") },
      2: { "/api/remote-host/status": statusAnswer(false) },
    });
    const request = mount([host("wsl", 1, { phoneLink: true, token: TOKEN }), host("plain", 2)], call);
    const res = await postJson(request, REMOTE_PHONE_LINK_ROUTE, { session: SESSION });
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(body).toEqual({ hosts: [{ id: "wsl", result: "linked" }] });
    expect(JSON.stringify(body)).not.toContain("the-remotes-own-blob");
    expect(calls.map(({ url, method }) => `${method} ${url}`)).toEqual([
      "GET http://127.0.0.1:1/api/remote-host/status",
      "POST http://127.0.0.1:1/api/remote-host/reconnect",
    ]);
    expect(calls[1]?.body).toEqual({ session: SESSION });
    calls.forEach((sent) => expect(sent.headers[REMOTE_TOKEN_HEADER]).toBe(TOKEN));
  });

  it("does not send the session to a host already linked, or re-subscribing on its own", async () => {
    const { calls, call } = remotes({
      1: { "/api/remote-host/status": statusAnswer(true, "online") },
      2: { "/api/remote-host/status": statusAnswer(false, "reconnecting") },
    });
    const res = await postJson(mount([host("a", 1, { phoneLink: true }), host("b", 2, { phoneLink: true })], call), REMOTE_PHONE_LINK_ROUTE, {
      session: SESSION,
    });
    expect(parsePhoneLinkResults(await res.json())).toEqual([
      { id: "a", result: "already" },
      { id: "b", result: "reconnecting" },
    ]);
    expect(calls.some((sent) => sent.body !== undefined)).toBe(false);
  });

  it("reports a refusing, unreadable or silent host as failed without stopping the others", async () => {
    const { calls, call } = remotes({
      1: { "/api/remote-host/status": { status: 401, body: null } },
      2: { "/api/remote-host/status": { status: 200, body: { error: "remote host not initialized" } } },
      3: { "/api/remote-host/status": new Error("ECONNREFUSED") },
      4: { "/api/remote-host/status": statusAnswer(false), "/api/remote-host/reconnect": { status: 401, body: { error: "session expired" } } },
      5: { "/api/remote-host/status": statusAnswer(false), "/api/remote-host/reconnect": statusAnswer(true) },
    });
    const hosts = [1, 2, 3, 4, 5].map((port) => host(`h${port}`, port, { phoneLink: true }));
    const res = await postJson(mount(hosts, call), REMOTE_PHONE_LINK_ROUTE, { session: SESSION });
    expect(parsePhoneLinkResults(await res.json())).toEqual([
      { id: "h1", result: "failed", error: "answered 401" },
      { id: "h2", result: "failed", error: "did not report its phone link" },
      { id: "h3", result: "failed", error: "did not answer: ECONNREFUSED" },
      { id: "h4", result: "failed", error: "session expired" },
      { id: "h5", result: "linked" },
    ]);
    expect(calls.filter((sent) => sent.body !== undefined).map((sent) => sent.url)).toEqual([
      "http://127.0.0.1:4/api/remote-host/reconnect",
      "http://127.0.0.1:5/api/remote-host/reconnect",
    ]);
  });

  it("refuses a request without a session, and calls no host", async () => {
    const { calls, call } = remotes({});
    const request = mount([host("a", 1, { phoneLink: true })], call);
    const answers = await Promise.all([{}, { session: "" }, { session: 3 }, null].map((body) => postJson(request, REMOTE_PHONE_LINK_ROUTE, body)));
    expect(answers.map((res) => res.status)).toEqual([400, 400, 400, 400]);
    expect(calls).toEqual([]);
  });

  it("answers an empty list when no host is opted in", async () => {
    const { calls, call } = remotes({});
    const res = await postJson(mount([host("a", 1)], call), REMOTE_PHONE_LINK_ROUTE, { session: SESSION });
    expect(await res.json()).toEqual({ hosts: [] });
    expect(calls).toEqual([]);
  });
});

describe("POST /api/remote-hosts/phone-link/disconnect", () => {
  it("disconnects every opted-in host and no other, sending no session", async () => {
    const { calls, call } = remotes({
      1: { "/api/remote-host/disconnect": statusAnswer(false) },
      2: { "/api/remote-host/disconnect": new Error("ECONNREFUSED") },
    });
    const hosts = [host("a", 1, { phoneLink: true }), host("b", 2, { phoneLink: true }), host("c", 3)];
    const res = await postJson(mount(hosts, call), REMOTE_PHONE_LINK_DISCONNECT_ROUTE, {});
    expect(parsePhoneLinkResults(await res.json())).toEqual([
      { id: "a", result: "disconnected" },
      { id: "b", result: "failed", error: "did not answer: ECONNREFUSED" },
    ]);
    expect(calls.map(({ url, method, body }) => [method, url, body])).toEqual([
      ["POST", "http://127.0.0.1:1/api/remote-host/disconnect", undefined],
      ["POST", "http://127.0.0.1:2/api/remote-host/disconnect", undefined],
    ]);
  });
});
