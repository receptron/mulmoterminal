// The token port (#3620) from this user's files: `gatewayPort` in config.json, read raw like
// `remoteHosts` so POST /api/config cannot set it, and the token in ~/.mulmoterminal/remote-token,
// which no route returns. Read once at startup; a change needs a restart.
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isRecord } from "../../../common/isRecord.js";
import { readJsonFile, readTextFile } from "../../infra/fs/read-text-file.js";
import { createTokenPortServer } from "./tokenPort.js";
import { planTokenPort, type TokenPortPlan } from "./tokenPortPlan.js";

export const REMOTE_TOKEN_FILE = path.join(os.homedir(), ".mulmoterminal", "remote-token");

const readIfPresent = <T>(file: string, read: (file: string) => T): T | null => (existsSync(file) ? read(file) : null);

export function configuredTokenPortPlan(configFile: string, mainPort: number, bindHost: string): TokenPortPlan {
  try {
    const config = readIfPresent(configFile, readJsonFile);
    const gatewayPort = isRecord(config) ? config.gatewayPort : undefined;
    return planTokenPort(gatewayPort, readIfPresent(REMOTE_TOKEN_FILE, readTextFile), mainPort, bindHost);
  } catch (err) {
    return { kind: "refuse", reason: `cannot read ${configFile} or ${REMOTE_TOKEN_FILE}: ${String(err)}` };
  }
}

/** Loopback only: the token port is for the far end of an `ssh -L`, never for the network. */
export function startTokenPort(configFile: string, mainPort: number, bindHost: string): void {
  const plan = configuredTokenPortPlan(configFile, mainPort, bindHost);
  if (plan.kind === "off") return;
  if (plan.kind === "refuse") {
    console.warn(`[token-port] not opened: ${plan.reason}`);
    return;
  }
  const server = createTokenPortServer({ token: plan.token, targetHost: plan.targetHost, targetPort: mainPort });
  server.on("error", (err) => console.warn(`[token-port] cannot listen on 127.0.0.1:${plan.port}: ${err.message}`));
  server.listen(plan.port, "127.0.0.1", () => console.log(`[token-port] gateway port open on 127.0.0.1:${plan.port}`));
}
