// `mulmoterminal remote-token` — the token a gateway shows this server's token port (#3620).
//
// Prints the token in ~/.mulmoterminal/remote-token, writing a new one first when there is none or
// when `--new` is given. The file is mode 600: anyone who can read it can drive this machine's
// terminals through the token port.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const TOKEN_BYTES = 32;
const OWNER_ONLY = 0o600;

const tokenFile = () => path.join(os.homedir(), ".mulmoterminal", "remote-token");

function writeNewToken(file) {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${token}\n`, { mode: OWNER_ONLY });
  // writeFileSync's mode applies only when it creates the file; --new over an existing one keeps the old mode otherwise.
  chmodSync(file, OWNER_ONLY);
  return token;
}

export async function runRemoteToken(args) {
  const file = tokenFile();
  const fresh = args.includes("--new") || !existsSync(file);
  // An existing file is narrowed too: one a user created by hand may be readable by everyone.
  if (!fresh) chmodSync(file, OWNER_ONLY);
  const token = fresh ? writeNewToken(file) : readFileSync(file, "utf8").trim();
  console.log(fresh ? `Wrote a new token to ${file}` : `The token in ${file}`);
  console.log("");
  console.log(`  ${token}`);
  console.log("");
  console.log("On this machine, set the port a gateway connects to in ~/.mulmoterminal/config.json and restart:");
  console.log('  "gatewayPort": 34600');
  console.log("On the gateway, point ssh -L at that port and give the remoteHosts entry the token:");
  console.log('  { "id": "linux1", "url": "http://127.0.0.1:<local port>", "token": "<the token above>" }');
  if (fresh && args.includes("--new")) console.log("\nThe old token no longer works once this server restarts.");
}
