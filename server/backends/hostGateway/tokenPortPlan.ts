// Whether this server opens a token port for a gateway (#3620), from `gatewayPort` in config.json and
// the contents of ~/.mulmoterminal/remote-token. Pure.
//
// Both or neither: a port with no token would be a second door with no lock, and a token with no port
// locks nothing, so either alone is reported and nothing is opened.
import { isRemoteToken } from "./remoteToken.js";

const PORT_MAX = 65535;

export type TokenPortPlan = { kind: "off" } | { kind: "open"; port: number; token: string } | { kind: "refuse"; reason: string };

const isPort = (value: unknown): value is number => Number.isInteger(value) && typeof value === "number" && value > 0 && value <= PORT_MAX;

export function planTokenPort(gatewayPort: unknown, tokenFileText: string | null, mainPort: number): TokenPortPlan {
  const token = tokenFileText?.trim() ?? null;
  if (gatewayPort === undefined) {
    return token ? { kind: "refuse", reason: "remote-token exists but gatewayPort is not set in config.json, so no port asks for it" } : { kind: "off" };
  }
  if (!isPort(gatewayPort)) return { kind: "refuse", reason: "gatewayPort must be a port number" };
  if (gatewayPort === mainPort) return { kind: "refuse", reason: "gatewayPort must differ from the port MulmoTerminal itself listens on" };
  if (!token) return { kind: "refuse", reason: "gatewayPort is set but ~/.mulmoterminal/remote-token is missing or empty (run: mulmoterminal remote-token)" };
  if (!isRemoteToken(token)) return { kind: "refuse", reason: "~/.mulmoterminal/remote-token is not a token (run: mulmoterminal remote-token)" };
  return { kind: "open", port: gatewayPort, token };
}
