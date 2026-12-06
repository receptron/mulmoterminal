import type { ShuttleDirection } from "./transportKeys.js";

// J / K / L as a signed rate: negative plays backward, zero is stopped. Pure.

export const MAX_SHUTTLE_RATE = 4;
const SPEED_UP = 2;

/** The rate after a press: K stops; J or L starts at normal speed, or doubles while already going that way. */
export function nextShuttleRate(rate: number, direction: ShuttleDirection): number {
  if (direction === 0) return 0;
  if (Math.sign(rate) !== direction) return direction;
  return direction * Math.min(Math.abs(rate) * SPEED_UP, MAX_SHUTTLE_RATE);
}

/** Where the play head is after going backward for `elapsed_s` at `rate`, held at the edit's start. */
export const rewoundTime = (outputTime: number, rate: number, elapsed_s: number): number => Math.max(0, outputTime - Math.abs(rate) * Math.max(0, elapsed_s));
