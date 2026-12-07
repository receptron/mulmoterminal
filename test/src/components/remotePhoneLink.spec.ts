import { describe, it, expect, vi, afterEach } from "vitest";
import { linkRemoteHosts, unlinkRemoteHosts, type PostJson } from "../../../src/components/remotePhoneLink";
import { REMOTE_PHONE_LINK_DISCONNECT_ROUTE, REMOTE_PHONE_LINK_ROUTE } from "../../../common/remotePhoneLink";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("linkRemoteHosts", () => {
  it("posts the session to this server's phone-link route and reads the per-host results", async () => {
    const post = vi.fn<PostJson>(async () => ({
      hosts: [
        { id: "wsl", result: "linked" },
        { id: "bad", result: "nonsense" },
      ],
    }));
    expect(await linkRemoteHosts("blob", post)).toEqual([{ id: "wsl", result: "linked" }]);
    expect(post).toHaveBeenCalledWith(REMOTE_PHONE_LINK_ROUTE, { session: "blob" });
  });

  it("logs a failed host and a failed request, and never throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await linkRemoteHosts("blob", async () => ({ hosts: [{ id: "wsl", result: "failed", error: "session expired" }] }));
    expect(await linkRemoteHosts("blob", async () => Promise.reject(new Error("offline")))).toEqual([]);
    expect(await linkRemoteHosts("blob", async () => null)).toEqual([]);
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      "[phone link] remote host wsl: session expired",
      `[phone link] ${REMOTE_PHONE_LINK_ROUTE}: offline`,
    ]);
  });

  it("runs one round at a time: a second call while one is in flight shares it", async () => {
    const release: { now: () => void } = { now: () => undefined };
    const post = vi.fn<PostJson>(
      () =>
        new Promise((resolve) => {
          release.now = () => resolve({ hosts: [{ id: "wsl", result: "already" }] });
        }),
    );
    const first = linkRemoteHosts("blob", post);
    const second = linkRemoteHosts("blob", post);
    release.now();
    expect(await first).toEqual(await second);
    expect(post).toHaveBeenCalledTimes(1);
    await linkRemoteHosts("blob", async () => ({ hosts: [] }));
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe("unlinkRemoteHosts", () => {
  it("waits for a link round this page already started", async () => {
    const order: string[] = [];
    const release: { now: () => void } = { now: () => undefined };
    const post = vi.fn<PostJson>(async (url) => {
      order.push(`${url} sent`);
      if (url === REMOTE_PHONE_LINK_ROUTE) {
        await new Promise<void>((resolve) => {
          release.now = resolve;
        });
      }
      order.push(`${url} answered`);
      return { hosts: [] };
    });
    const linking = linkRemoteHosts("blob", post);
    const unlinking = unlinkRemoteHosts(post);
    await Promise.resolve();
    expect(order).toEqual([`${REMOTE_PHONE_LINK_ROUTE} sent`]);
    release.now();
    await Promise.all([linking, unlinking]);
    expect(order).toEqual([
      `${REMOTE_PHONE_LINK_ROUTE} sent`,
      `${REMOTE_PHONE_LINK_ROUTE} answered`,
      `${REMOTE_PHONE_LINK_DISCONNECT_ROUTE} sent`,
      `${REMOTE_PHONE_LINK_DISCONNECT_ROUTE} answered`,
    ]);
  });

  it("posts to the disconnect route with no session", async () => {
    const post = vi.fn<PostJson>(async () => ({ hosts: [{ id: "wsl", result: "disconnected" }] }));
    expect(await unlinkRemoteHosts(post)).toEqual([{ id: "wsl", result: "disconnected" }]);
    expect(post).toHaveBeenCalledWith(REMOTE_PHONE_LINK_DISCONNECT_ROUTE, {});
  });
});
