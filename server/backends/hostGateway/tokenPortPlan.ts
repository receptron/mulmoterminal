// Whether this server opens a token port for a gateway (#3620), from `gatewayPort` in config.json and
// the contents of ~/.mulmoterminal/remote-token. Pure.
//
// Both or neither: a port with no token would be a second door with no lock, and a token with no port
// locks nothing, so either alone is reported and nothing is opened.
import { isLoopbackAddress } from "../../infra/http/loopback.js";
import { isRemoteToken } from "./remoteToken.js";

const PORT_MAX = 65535;

/** `targetHost` is the address this server itself is bound to, so what the gate replays to is this server and nothing else on that port. */
export type TokenPortPlan = { kind: "off" } | { kind: "open"; port: number; token: string; targetHost: string } | { kind: "refuse"; reason: string };

const isPort = (value: unknown): value is number => Number.isInteger(value) && typeof value === "number" && value > 0 && value <= PORT_MAX;

const unbracketed = (host: string): string => (host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host);

export function planTokenPort(gatewayPort: unknown, tokenFileText: string | null, mainPort: number, bindHost: string): TokenPortPlan {
  const token = tokenFileText?.trim() ?? null;
  if (gatewayPort === undefined) {
    return token ? { kind: "refuse", reason: "remote-token exists but gatewayPort is not set in config.json, so no port asks for it" } : { kind: "off" };
  }
  if (!isPort(gatewayPort)) return { kind: "refuse", reason: "gatewayPort must be a port number" };
  if (gatewayPort === mainPort) return { kind: "refuse", reason: "gatewayPort must differ from the port MulmoTerminal itself listens on" };
  if (tokenFileText === null)
    return { kind: "refuse", reason: "gatewayPort is set but ~/.mulmoterminal/remote-token is missing (run: mulmoterminal remote-token)" };
  if (!token) return { kind: "refuse", reason: "~/.mulmoterminal/remote-token is empty (run: mulmoterminal remote-token --new)" };
  if (!isRemoteToken(token)) return { kind: "refuse", reason: "~/.mulmoterminal/remote-token is not a token (run: mulmoterminal remote-token --new)" };
  // A server bound beyond loopback is already reachable without the token, so a gate in front of it guards nothing.
  const targetHost = unbracketed(bindHost);
  if (!isLoopbackAddress(targetHost))
    return { kind: "refuse", reason: `MulmoTerminal is bound to ${bindHost}, not a loopback address, so a token port would protect nothing` };
  return { kind: "open", port: gatewayPort, token, targetHost };
}
