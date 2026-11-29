// @vitest-environment node
import { describe, it, expect } from "vitest";
import { isRemoteToken, REMOTE_TOKEN_MAX_LENGTH, REMOTE_TOKEN_MIN_LENGTH, tokenMatches } from "../../../../server/backends/hostGateway/remoteToken";
import { planTokenPort } from "../../../../server/backends/hostGateway/tokenPortPlan";

const TOKEN = "a".repeat(REMOTE_TOKEN_MIN_LENGTH);
const MAIN_PORT = 34567;
const GATEWAY_PORT = 34600;
const BIND = "127.0.0.1";

describe("isRemoteToken", () => {
  it("takes url-safe base64 of a usable length", () => {
    [TOKEN, "A-_9".repeat(REMOTE_TOKEN_MIN_LENGTH / 4), "b".repeat(REMOTE_TOKEN_MAX_LENGTH)].forEach((token) => expect(isRemoteToken(token)).toBe(true));
  });
  it("refuses anything shorter, longer, or not header-safe", () => {
    [
      "",
      "a".repeat(REMOTE_TOKEN_MIN_LENGTH - 1),
      "b".repeat(REMOTE_TOKEN_MAX_LENGTH + 1),
      `${TOKEN} `,
      `${TOKEN}\n`,
      `${TOKEN}=`,
      `${TOKEN}é`,
      undefined,
      null,
      1,
      [TOKEN],
    ].forEach((token) => expect(isRemoteToken(token)).toBe(false));
  });
});

describe("tokenMatches", () => {
  it("matches only the same token", () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
    [undefined, "", `${TOKEN}a`, TOKEN.slice(1), `b${TOKEN.slice(1)}`, [TOKEN], [TOKEN, TOKEN]].forEach((presented) =>
      expect(tokenMatches(presented, TOKEN)).toBe(false),
    );
  });
});

describe("planTokenPort", () => {
  it("is off with neither a port nor a token", () => {
    expect(planTokenPort(undefined, null, MAIN_PORT, BIND)).toEqual({ kind: "off" });
    expect(planTokenPort(undefined, "  \n", MAIN_PORT, BIND)).toEqual({ kind: "off" });
  });
  it("opens with both, reading the token trimmed", () => {
    expect(planTokenPort(GATEWAY_PORT, `${TOKEN}\n`, MAIN_PORT, BIND)).toEqual({ kind: "open", port: GATEWAY_PORT, token: TOKEN, targetHost: BIND });
  });
  it("refuses one without the other", () => {
    expect(planTokenPort(undefined, TOKEN, MAIN_PORT, BIND).kind).toBe("refuse");
    expect(planTokenPort(GATEWAY_PORT, null, MAIN_PORT, BIND).kind).toBe("refuse");
    expect(planTokenPort(GATEWAY_PORT, "", MAIN_PORT, BIND).kind).toBe("refuse");
  });
  it("refuses a port that is not one, or is the server's own", () => {
    [0, -1, 65536, 1.5, "34600", null, NaN, MAIN_PORT].forEach((port) => expect(planTokenPort(port, TOKEN, MAIN_PORT, BIND).kind).toBe("refuse"));
  });
  it("refuses a token file holding something else", () => {
    ["short", `${TOKEN} ${TOKEN}`, `${TOKEN}=`].forEach((text) => expect(planTokenPort(GATEWAY_PORT, text, MAIN_PORT, BIND).kind).toBe("refuse"));
  });
  it("replays to the loopback address the server is bound to", () => {
    [
      ["127.0.0.1", "127.0.0.1"],
      ["::1", "::1"],
      ["[::1]", "::1"],
      ["127.0.0.2", "127.0.0.2"],
    ].forEach(([bindHost, targetHost]) =>
      expect(planTokenPort(GATEWAY_PORT, TOKEN, MAIN_PORT, bindHost)).toEqual({ kind: "open", port: GATEWAY_PORT, token: TOKEN, targetHost }),
    );
  });
  it("refuses a server bound beyond loopback, which the token could not protect", () => {
    ["0.0.0.0", "::", "192.168.1.2", "localhost", ""].forEach((bindHost) =>
      expect(planTokenPort(GATEWAY_PORT, TOKEN, MAIN_PORT, bindHost).kind).toBe("refuse"),
    );
  });
  it("says to write a new token when the file holds an unusable one, and to write one when there is none", () => {
    const reasonOf = (text: string | null) => {
      const plan = planTokenPort(GATEWAY_PORT, text, MAIN_PORT, BIND);
      return plan.kind === "refuse" ? plan.reason : "";
    };
    ["", "short", `${TOKEN}=`].forEach((text) => expect(reasonOf(text)).toContain("remote-token --new"));
    expect(reasonOf(null)).toContain("(run: mulmoterminal remote-token)");
  });
  it("never quotes the token in a reason", () => {
    const plans = [
      planTokenPort(undefined, TOKEN, MAIN_PORT, BIND),
      planTokenPort(MAIN_PORT, TOKEN, MAIN_PORT, BIND),
      planTokenPort(GATEWAY_PORT, `${TOKEN}=`, MAIN_PORT, BIND),
    ];
    plans.forEach((plan) => expect(JSON.stringify(plan)).not.toContain(TOKEN));
  });
});
