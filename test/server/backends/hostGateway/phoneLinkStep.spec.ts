// @vitest-environment node
import { describe, it, expect } from "vitest";
import { phoneLinkStep } from "../../../../server/backends/hostGateway/phoneLinkStep";

const answer = (connected: unknown, state?: unknown) => ({
  status: { connected, uid: null },
  session: null,
  ...(state === undefined ? {} : { health: { state, lastError: null, changedAt: 0 } }),
});

describe("phoneLinkStep", () => {
  it("leaves a connected link alone, whatever its health says", () => {
    ["online", "reconnecting", "offline", undefined].forEach((state) => expect(phoneLinkStep(answer(true, state))).toBe("already"));
  });

  it("leaves a link the remote is re-subscribing by itself", () => {
    expect(phoneLinkStep(answer(false, "reconnecting"))).toBe("reconnecting");
  });

  it("reconnects a link that is down", () => {
    expect(phoneLinkStep(answer(false, "offline"))).toBe("reconnect");
    expect(phoneLinkStep(answer(false, "online"))).toBe("reconnect");
    expect(phoneLinkStep(answer(false))).toBe("reconnect");
    expect(phoneLinkStep({ status: { connected: false }, health: "reconnecting" })).toBe("reconnect");
  });

  it("sends nothing on an answer that is not a status", () => {
    [null, undefined, "x", 3, [], {}, { status: null }, { status: {} }, { status: { connected: "false" } }, { error: "remote host not initialized" }].forEach(
      (bad) => expect(phoneLinkStep(bad)).toBe("unreadable"),
    );
  });
});
