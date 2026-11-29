// @vitest-environment node
import { describe, it, expect } from "vitest";
import { isRemoteToken, REMOTE_TOKEN_MAX_LENGTH, REMOTE_TOKEN_MIN_LENGTH, tokenMatches } from "../../../../server/backends/hostGateway/remoteToken";
import { planTokenPort } from "../../../../server/backends/hostGateway/tokenPortPlan";

const TOKEN = "a".repeat(REMOTE_TOKEN_MIN_LENGTH);
const MAIN_PORT = 34567;
const GATEWAY_PORT = 34600;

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
    expect(planTokenPort(undefined, null, MAIN_PORT)).toEqual({ kind: "off" });
    expect(planTokenPort(undefined, "  \n", MAIN_PORT)).toEqual({ kind: "off" });
  });
  it("opens with both, reading the token trimmed", () => {
    expect(planTokenPort(GATEWAY_PORT, `${TOKEN}\n`, MAIN_PORT)).toEqual({ kind: "open", port: GATEWAY_PORT, token: TOKEN });
  });
  it("refuses one without the other", () => {
    expect(planTokenPort(undefined, TOKEN, MAIN_PORT).kind).toBe("refuse");
    expect(planTokenPort(GATEWAY_PORT, null, MAIN_PORT).kind).toBe("refuse");
    expect(planTokenPort(GATEWAY_PORT, "", MAIN_PORT).kind).toBe("refuse");
  });
  it("refuses a port that is not one, or is the server's own", () => {
    [0, -1, 65536, 1.5, "34600", null, NaN, MAIN_PORT].forEach((port) => expect(planTokenPort(port, TOKEN, MAIN_PORT).kind).toBe("refuse"));
  });
  it("refuses a token file holding something else", () => {
    ["short", `${TOKEN} ${TOKEN}`, `${TOKEN}=`].forEach((text) => expect(planTokenPort(GATEWAY_PORT, text, MAIN_PORT).kind).toBe("refuse"));
  });
  it("never quotes the token in a reason", () => {
    const plans = [planTokenPort(undefined, TOKEN, MAIN_PORT), planTokenPort(MAIN_PORT, TOKEN, MAIN_PORT), planTokenPort(GATEWAY_PORT, `${TOKEN}=`, MAIN_PORT)];
    plans.forEach((plan) => expect(JSON.stringify(plan)).not.toContain(TOKEN));
  });
});
