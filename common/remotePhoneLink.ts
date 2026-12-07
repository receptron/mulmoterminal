// Handing the phone link to remote hosts opted in with `phoneLink` (#3897). The browser asks its own
// server, which reads the opt-in from config.json and calls each remote itself.

import { isRecord } from "./isRecord.js";
import { isUnknownArray } from "./isUnknownArray.js";

/** POST `{ session }`: connect every opted-in remote whose link is down. */
export const REMOTE_PHONE_LINK_ROUTE = "/api/remote-hosts/phone-link";
/** POST: disconnect every opted-in remote. */
export const REMOTE_PHONE_LINK_DISCONNECT_ROUTE = "/api/remote-hosts/phone-link/disconnect";

export type PhoneLinkResult = "linked" | "already" | "reconnecting" | "disconnected" | "failed";

export interface PhoneLinkHostResult {
  id: string;
  result: PhoneLinkResult;
  error?: string;
}

const PHONE_LINK_RESULTS: readonly PhoneLinkResult[] = ["linked", "already", "reconnecting", "disconnected", "failed"];

const isPhoneLinkHostResult = (value: unknown): value is PhoneLinkHostResult =>
  isRecord(value) &&
  typeof value.id === "string" &&
  PHONE_LINK_RESULTS.some((result) => result === value.result) &&
  (value.error === undefined || typeof value.error === "string");

export const parsePhoneLinkResults = (body: unknown): PhoneLinkHostResult[] =>
  isRecord(body) && isUnknownArray(body.hosts) ? body.hosts.filter(isPhoneLinkHostResult) : [];
