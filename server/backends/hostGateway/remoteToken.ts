// The token a gateway shows a remote's token port (#3620). Pure.
import { timingSafeEqual } from "node:crypto";

export const REMOTE_TOKEN_HEADER = "x-mulmoterminal-token";

export const REMOTE_TOKEN_MIN_LENGTH = 32;
export const REMOTE_TOKEN_MAX_LENGTH = 256;
const REMOTE_TOKEN_RE = /^[A-Za-z0-9_-]+$/;

/** Header-safe by construction, so a token never needs escaping on either side. */
export const isRemoteToken = (value: unknown): value is string =>
  typeof value === "string" && value.length >= REMOTE_TOKEN_MIN_LENGTH && value.length <= REMOTE_TOKEN_MAX_LENGTH && REMOTE_TOKEN_RE.test(value);

/** The header every connection to `host` carries, or none for a remote without a token. */
export const remoteTokenHeaders = (host: { token?: string }): Record<string, string> => (host.token ? { [REMOTE_TOKEN_HEADER]: host.token } : {});

export function tokenMatches(presented: string | string[] | undefined, expected: string): boolean {
  if (typeof presented !== "string") return false;
  const presentedBytes = Buffer.from(presented);
  const expectedBytes = Buffer.from(expected);
  return presentedBytes.length === expectedBytes.length && timingSafeEqual(presentedBytes, expectedBytes);
}
